// harnesses/acp/headless — Silos' chat engine for an agent that speaks the
// Agent Client Protocol: one child process per turn (the engine's command,
// its stdio the connection — protocol.ts).
//
// A turn: spawn → `initialize` → the conversation's session (`session/load`
// of the agent's own id when it has one and the agent can load; else
// `session/new`, said in the transcript when a resumed conversation lost its
// agent-side history) → `session/prompt` → the agent's `session/update`s
// become ChatEvents → its stop reason closes the turn. The conversation is
// written by Silos (records.ts): the user record before the spawn, the
// assistant record at the end.
//
// What the agent asks of Silos:
//   session/request_permission → refused when the fence denies the call's
//       path or command, or the turn is in plan mode and the call changes
//       something; else allowed once (a chat turn has nobody to ask).
//   fs/read_text_file, fs/write_text_file → the fence, then the file.
// The agent's own shell is outside this (fence.ts).
//
// No system prompt exists in the protocol: Silos' briefing, the agent's role
// and its inbox travel as a first text block of the prompt — on a
// conversation's first turn with this agent session, and whenever the inbox
// holds something.
//
// Termination: stop `cancelled` or a cancel → chat-done cancelled; a
// `refusal` stop or a failed call → chat-error; any other stop → chat-done
// success. cancel → `session/cancel`, then SIGTERM to the process group
// after CANCEL_GRACE_MS, SIGKILL after KILL_GRACE_MS more.

import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { mungePath } from '../../agent-registry.js'
import { agentProcessEnv } from '../../agent-env.js'
import type { ChatDeps, ChatSendInput } from '../../chat-service.js'
import type { ChatEvent } from '../../chat-types.js'
import { readsConversationPrefs, resolveCascade, validateTurnOverrides } from '../../cockpit.js'
import { cleanEnv } from '../../env.js'
import type { Agent } from '../../types.js'
import { silosBriefing } from '../briefing.js'
import type { ChatTurnHooks, HeadlessEngine } from '../contract.js'
import { acpFence, fenceRefusal, type AcpFence } from './fence.js'
import { AcpConnection, AcpError, AUTH_REQUIRED, PROTOCOL_VERSION } from './protocol.js'
import { appendRecord, idPrefixOf, type ToolRec } from './records.js'

const CANCEL_GRACE_MS = 3000
const KILL_GRACE_MS = 5000
const HANDSHAKE_MS = 60_000
const STDERR_TAIL = 8192
const READ_CAP = 4 * 1024 * 1024
/** Tool kinds that change something (ACP `ToolKind`): refused in plan mode. */
/** The tool kinds that change nothing: the only ones plan mode lets through. */
const READ_ONLY = new Set(['read', 'search', 'think'])

export interface AcpEngineDef {
  id: string
  label: string
  command: string[]
  env?: Record<string, string>
}
export interface AcpHeadlessOptions {
  def: AcpEngineDef
  /** The conversation's file, and the agent's own session id when known. */
  fileOf(id: string): string
  agentSessionOf(id: string): string | null
  graceMs?: { cancel?: number; kill?: number }
}

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const now = (): string => new Date().toISOString()

interface Running {
  child: ChildProcess
  conn: AcpConnection | null
  agentSession: string | null
  cancelled: boolean
  timers: NodeJS.Timeout[]
}

/** What a turn gathers from the agent's updates, for its assistant record. */
export interface TurnState {
  text: string
  thinking: string
  tools: Map<string, ToolRec>
}

/** Text of an ACP content block, or of a tool call's content list. */
function textOf(v: unknown): string {
  if (Array.isArray(v))
    return v
      .map(textOf)
      .filter((x) => x !== '')
      .join('\n')
  const c = rec(v)
  if (c.type === 'text') return str(c.text) ?? ''
  if (c.type === 'content') return textOf(c.content)
  if (c.type === 'diff') return `${str(c.path) ?? ''}\n${str(c.newText) ?? ''}`.trim()
  return ''
}

/** One `session/update` → the ChatEvents it stands for; `turn` gathers the record. */
export function toEvents(update: Rec, turnId: string, turn: TurnState): ChatEvent[] {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const text = textOf(update.content)
      if (text === '') return []
      turn.text += text
      return [{ ev: 'chat-delta', turnId, text }]
    }
    case 'agent_thought_chunk': {
      const text = textOf(update.content)
      if (text === '') return []
      turn.thinking += text
      return [{ ev: 'chat-thinking', turnId, text }]
    }
    case 'tool_call':
    case 'tool_call_update': {
      const id = str(update.toolCallId)
      if (id === undefined) return []
      const known = turn.tools.get(id)
      const t: ToolRec = known ?? { id, name: str(update.title) ?? str(update.kind) ?? 'tool' }
      if (str(update.title)) t.name = str(update.title)!
      if (str(update.kind)) t.kind = str(update.kind)!
      if (update.rawInput !== undefined) t.input = JSON.stringify(update.rawInput)
      const paths = Array.isArray(update.locations) ? update.locations.flatMap((l) => (str(rec(l).path) ? [str(rec(l).path)!] : [])) : []
      if (paths.length > 0) t.paths = paths
      const out =
        textOf(update.content) ||
        (update.rawOutput !== undefined ? (typeof update.rawOutput === 'string' ? update.rawOutput : JSON.stringify(update.rawOutput)) : '')
      if (out !== '') t.result = out
      if (update.status === 'failed') t.isError = true
      turn.tools.set(id, t)
      // announced once, as the other engines announce a tool: its name and the head of its input
      return known ? [] : [{ ev: 'chat-tool', turnId, name: t.name, ...(t.input !== undefined ? { input: t.input.slice(0, 120) } : {}) }]
    }
    default:
      return []
  }
}

/** The option the agent offered that says «no» / «yes, this once», by kind. */
function optionOf(options: unknown, want: 'allow' | 'reject'): string | null {
  const list = Array.isArray(options) ? options.map(rec) : []
  const pick = list.find((o) => o.kind === `${want}_once`) ?? list.find((o) => typeof o.kind === 'string' && o.kind.startsWith(want))
  return str(pick?.optionId) ?? null
}

export class AcpHeadless {
  private running = new Map<string, Running>()
  private activeSessions = new Set<string>()
  constructor(
    private deps: Readonly<ChatDeps>,
    private hooks: ChatTurnHooks,
    private opts: AcpHeadlessOptions,
  ) {}

  async *send(agent: Agent, cwd: string, input: ChatSendInput): AsyncGenerator<ChatEvent> {
    const { def } = this.opts
    const turnId = input.turnId
    const resume = input.resume
    const folder = mungePath(cwd)
    if (resume?.mode === 'fork') {
      yield { ev: 'chat-error', turnId, error: `${def.label} conversations cannot be branched from Silos yet` }
      return
    }
    const sessionId = resume ? resume.sessionId : `${idPrefixOf(def.id)}${randomUUID()}`
    if (this.activeSessions.has(sessionId)) throw new Error('a turn is already in progress for this session')
    this.activeSessions.add(sessionId)
    let spawned = false
    try {
      if (!existsSync(cwd)) {
        yield { ev: 'chat-error', turnId, error: `agent folder does not exist: ${cwd} — did it get moved or renamed? Update it in the agent settings.` }
        return
      }
      const turnOverrides = input.overrides !== undefined ? validateTurnOverrides(input.overrides) : undefined
      const conv = readsConversationPrefs(input) && resume && this.deps.convPrefs ? this.deps.convPrefs.get(folder, resume.sessionId) : null
      const cockpit = resolveCascade({ ...(agent.model ? { model: agent.model } : {}) }, conv, turnOverrides)
      const plan = cockpit.permissionMode === 'plan'
      const overlay = this.deps.territory?.fenceFor(agent.id) ?? null
      const fence: AcpFence | null = overlay ? acpFence(overlay) : null
      const own = agentProcessEnv(
        { vault: this.deps.vault, agentState: this.deps.agentState, silosApi: this.deps.silosApi },
        agent,
        cwd,
        sessionId,
        input.turnToken,
      )
      const env: Record<string, string> = { ...cleanEnv(), ...(def.env ?? {}), ...own }
      const file = this.opts.fileOf(sessionId)
      if (!resume) {
        this.deps.native.register(folder, sessionId, { agentId: agent.id, createdAt: now() })
        appendRecord(file, { type: 'session', id: sessionId, engine: def.id, cwd, at: now() })
      }
      appendRecord(file, { type: 'user', text: input.text, at: now() })

      const [bin, ...args] = def.command
      const child = spawn(bin!, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
      spawned = true
      const run: Running = { child, conn: null, agentSession: null, cancelled: false, timers: [] }
      this.running.set(turnId, run)

      const queue: ChatEvent[] = []
      let wake: (() => void) | null = null
      let done = false
      const push = (ev: ChatEvent): void => {
        queue.push(ev)
        wake?.()
      }
      const turn: TurnState = { text: '', thinking: '', tools: new Map() }
      let live = false // the prompt is running: updates are this turn's (a load replays history first)
      let stderrTail = ''
      child.stderr!.on('data', (c: Buffer) => {
        stderrTail = (stderrTail + c.toString('utf8')).slice(-STDERR_TAIL)
      })
      let spawnError: Error | null = null
      child.on('error', (e) => {
        spawnError = e
        conn.close(e.message)
      })

      const guard = (what: { read?: string; write?: string; command?: string }): void => {
        const refused = fenceRefusal(fence, what, cwd)
        if (refused) throw new AcpError(refused, -32000)
      }
      const conn = new AcpConnection(child, {
        notify: (method, params) => {
          if (method !== 'session/update' || !live) return
          for (const ev of toEvents(rec(params.update), turnId, turn)) push(ev)
        },
        request: async (method, params) => {
          if (method === 'session/request_permission') {
            // Fail closed: what cannot be classified is refused, never waved
            // through. The request is read together with the call the agent
            // already announced (some agents name the command only there).
            const call = rec(params.toolCall)
            const known = turn.tools.get(str(call.toolCallId) ?? '')
            let announced: Rec = {}
            try {
              announced = rec(JSON.parse(known?.input ?? '{}'))
            } catch {
              /* not JSON: nothing to read from it */
            }
            const input = { ...announced, ...rec(call.rawInput) }
            const kind = str(call.kind) ?? known?.kind ?? ''
            const rawCommand = input.command ?? input.cmd
            const command =
              typeof rawCommand === 'string'
                ? rawCommand
                : Array.isArray(rawCommand) && rawCommand.every((x) => typeof x === 'string')
                  ? rawCommand.join(' ')
                  : undefined
            const paths = [
              ...(Array.isArray(call.locations) ? call.locations.map((l) => str(rec(l).path)) : []),
              ...(known?.paths ?? []),
              str(input.path),
              str(input.file_path),
              str(input.filePath),
            ].filter((p): p is string => p !== undefined)
            const reading = READ_ONLY.has(kind)
            const unclassified = kind === 'execute' ? command === undefined : command === undefined && paths.length === 0 && kind !== 'think'
            const refused =
              (plan && !READ_ONLY.has(kind)) ||
              (fence !== null && unclassified) ||
              // a call that is not plainly a read may write: both rules apply
              paths.some((p) => fenceRefusal(fence, reading ? { read: p } : { read: p, write: p }, cwd) !== null) ||
              (command !== undefined && fenceRefusal(fence, { command }, cwd) !== null)
            const optionId = optionOf(params.options, refused ? 'reject' : 'allow')
            return { outcome: optionId !== null ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } }
          }
          if (method === 'fs/read_text_file') {
            const path = str(params.path)
            if (path === undefined || !isAbsolute(path)) throw new AcpError('path must be absolute', -32602)
            guard({ read: path })
            const text = await readFile(path, 'utf8')
            if (text.length > READ_CAP) throw new AcpError('the file is too large to hand over', -32000)
            const from = typeof params.line === 'number' ? Math.max(0, params.line - 1) : 0
            const lines = text.split('\n')
            return { content: (typeof params.limit === 'number' ? lines.slice(from, from + params.limit) : lines.slice(from)).join('\n') }
          }
          if (method === 'fs/write_text_file') {
            const path = str(params.path)
            if (path === undefined || !isAbsolute(path) || typeof params.content !== 'string')
              throw new AcpError('path must be absolute, content a string', -32602)
            if (plan) throw new AcpError('this turn is in plan mode: nothing is written', -32000)
            guard({ write: path })
            await writeFile(path, params.content, 'utf8')
            return null
          }
          throw new AcpError(`method not supported: ${method}`, -32601)
        },
        closed: () => {
          /* the turn's own flow sees its pending call fail */
        },
      })
      run.conn = conn

      let closed = false
      const finish = (ev: ChatEvent, stop: string, error?: string): void => {
        if (closed) return
        closed = true
        try {
          appendRecord(file, {
            type: 'assistant',
            at: now(),
            text: turn.text,
            ...(turn.thinking !== '' ? { thinking: turn.thinking } : {}),
            tools: [...turn.tools.values()],
            stop,
            ...(error !== undefined ? { error } : {}),
          })
        } catch {
          /* the record never breaks the turn's end */
        }
        push(ev)
        done = true
        wake?.()
        this.kill(run, 0)
      }
      const failed = (e: unknown): void => {
        if (run.cancelled) {
          finish({ ev: 'chat-done', turnId, subtype: 'cancelled', costUsd: null }, 'cancelled')
          return
        }
        const said = spawnError
          ? `${def.label} could not start: ${spawnError.message}`
          : e instanceof AcpError
            ? e.message
            : (stderrReason(stderrTail) ?? (e instanceof Error ? e.message : String(e)))
        finish({ ev: 'chat-error', turnId, error: said }, 'error', said)
      }
      const within = <T>(p: Promise<T>, what: string): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error(`${def.label} did not answer ${what}`)), HANDSHAKE_MS)
          t.unref()
          p.then(
            (v) => {
              clearTimeout(t)
              resolve(v)
            },
            (e: unknown) => {
              clearTimeout(t)
              reject(e instanceof Error ? e : new Error(String(e)))
            },
          )
        })

      void (async () => {
        const init = await within(
          conn.call('initialize', {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
            clientInfo: { name: 'silos', version: '1' },
          }),
          'the handshake',
        )
        const canLoad = rec(init.agentCapabilities).loadSession === true
        const known = resume ? this.opts.agentSessionOf(sessionId) : null
        let agentSession: string | null = null
        let lost = false
        const open = async (): Promise<string> => {
          try {
            const s = await within(conn.call('session/new', { cwd, mcpServers: [] }), 'a new session')
            const id = str(s.sessionId)
            if (id === undefined) throw new Error(`${def.label} opened a session without an id`)
            return id
          } catch (e) {
            if (e instanceof AcpError && e.code === AUTH_REQUIRED) {
              const how = (
                Array.isArray(init.authMethods) ? init.authMethods.map((m) => str(rec(m).description) ?? str(rec(m).name)).filter(Boolean) : []
              ).join(' · ')
              throw new AcpError(
                `${def.label} is not signed in on this machine: sign in to it in a terminal, then send again${how ? ` (it offers: ${how})` : ''}`,
                AUTH_REQUIRED,
              )
            }
            throw e
          }
        }
        if (known !== null && canLoad) {
          try {
            await within(conn.call('session/load', { sessionId: known, cwd, mcpServers: [] }), 'the session')
            agentSession = known
          } catch {
            lost = true
          }
        } else if (resume) lost = true
        if (agentSession === null) agentSession = await open()
        if (agentSession !== known) appendRecord(file, { type: 'agent-session', agentSessionId: agentSession, at: now() })
        run.agentSession = agentSession
        push({ ev: 'chat-init', turnId, folder, sessionId })
        if (run.cancelled) throw new Error('cancelled')
        const fresh = agentSession !== known
        const context = this.contextFor(agent, cwd, sessionId, 'SILOS_AGENT_TOKEN' in own, input, fresh)
        const prompt = [
          ...(lost
            ? [{ type: 'text', text: `(${def.label} could not reopen its own record of this conversation: what was said before is not in front of you.)` }]
            : []),
          ...(context !== '' ? [{ type: 'text', text: context }] : []),
          { type: 'text', text: input.text },
        ]
        live = true
        const answer = await conn.call('session/prompt', { sessionId: agentSession, prompt })
        const stop = str(answer.stopReason) ?? 'end_turn'
        if (stop === 'cancelled' || run.cancelled) finish({ ev: 'chat-done', turnId, subtype: 'cancelled', costUsd: null }, 'cancelled')
        else if (stop === 'refusal')
          finish({ ev: 'chat-error', turnId, error: `${def.label} refused this request` }, 'error', `${def.label} refused this request`)
        else finish({ ev: 'chat-done', turnId, subtype: 'success', costUsd: null }, stop)
      })().catch(failed)

      try {
        for (;;) {
          const ev = queue.shift()
          if (ev) {
            yield ev
            continue
          }
          if (done) break
          await new Promise<void>((r) => {
            wake = r
          })
          wake = null
        }
      } finally {
        // a consumer that stops early never leaves the agent running
        if (!closed) {
          closed = true
          this.kill(run, 0)
        }
        for (const t of run.timers) clearTimeout(t)
        this.running.delete(turnId)
      }
    } finally {
      this.activeSessions.delete(sessionId)
      if (!spawned) this.running.delete(turnId)
    }
  }

  async cancel(turnId: string): Promise<boolean> {
    const run = this.running.get(turnId)
    if (!run) return false
    run.cancelled = true
    // the protocol's own cancel first: the agent answers the prompt `cancelled`
    if (run.conn && run.agentSession !== null) run.conn.notify('session/cancel', { sessionId: run.agentSession })
    this.kill(run, this.opts.graceMs?.cancel ?? CANCEL_GRACE_MS)
    return true
  }

  isInflight(turnId: string): boolean {
    return this.running.has(turnId)
  }
  isSessionActive(sessionId: string): boolean {
    return this.activeSessions.has(sessionId)
  }

  // Silos' briefing, the role and the conversation's own notes — on a fresh
  // agent session — and the inbox whenever it holds something
  private contextFor(agent: Agent, cwd: string, conversation: string, withBearer: boolean, input: ChatSendInput, fresh: boolean): string {
    let inbox = ''
    try {
      inbox = this.deps.messageReads?.inboxFor(agent.id, { turn: input.turnToken ?? null }) ?? ''
    } catch {
      /* the inbox never breaks a turn */
    }
    if (!fresh) return inbox
    let brief = ''
    try {
      brief = silosBriefing(this.deps.registry.list(), agent.id, { withBearer, has: [], cwd })
    } catch {
      /* the briefing never breaks a turn */
    }
    const rest = this.hooks.appendFor(agent, [], { sessionId: conversation, cwd, turnId: input.turnId })
    return [brief, inbox, rest].filter((x) => x !== '').join('\n\n')
  }

  // the whole process group (detached: the child leads it), after `afterMs`
  private kill(run: Running, afterMs: number): void {
    const term = (): void => {
      signal(run.child, 'SIGTERM')
      const k = setTimeout(() => signal(run.child, 'SIGKILL'), this.opts.graceMs?.kill ?? KILL_GRACE_MS)
      k.unref()
      run.timers.push(k)
      run.child.once('exit', () => clearTimeout(k))
    }
    if (afterMs <= 0) {
      term()
      return
    }
    const t = setTimeout(term, afterMs)
    t.unref()
    run.timers.push(t)
  }
}

/** Why the agent stopped, from its stderr: its last non-empty line. */
export function stderrReason(stderr: string): string | undefined {
  return stderr
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .at(-1)
    ?.slice(0, 500)
}

function signal(child: ChildProcess, sig: NodeJS.Signals): void {
  if (child.pid === undefined || child.exitCode !== null) return
  try {
    process.kill(-child.pid, sig)
  } catch {
    try {
      child.kill(sig)
    } catch {
      /* already gone */
    }
  }
}

/** The engine through the contract: every event is emitted, then yielded. */
export function acpEngine(h: AcpHeadless, hooks: Pick<ChatTurnHooks, 'emit'>): HeadlessEngine {
  return {
    async *send(agent, input) {
      if (agent.archived) throw new Error('agent archived')
      const cwd = agent.folder ?? input.cwd
      if (cwd === undefined) throw new Error('master agent has no folder')
      for await (const ev of h.send(agent, cwd, input)) {
        hooks.emit(agent.id, ev)
        yield ev
      }
    },
    cancel: (turnId) => h.cancel(turnId),
    isInflight: (turnId) => h.isInflight(turnId),
    isSessionActive: (sessionId) => h.isSessionActive(sessionId),
  }
}

// harnesses/codex/headless — Silos' CHAT engine for a Codex agent: typed
// turns from the composer and the resident's unattended runs, as one
// `codex exec --json` child per turn (the event shapes below were read off
// codex-cli 0.180.0 running real turns).
//
// The child:
//   argv  [codex, exec, (resume <thread id> | fork <thread id>), --json,
//         --skip-git-repo-check, -c default_permissions…, -c permissions.silos…,
//         (-c model_provider…), (--model m), (-c developer_instructions…)]
//         (launch.ts: the same profile, provider and model its console gets).
//   stdin the prompt (`-` as the prompt: read it from stdin; never argv: its
//         limits and the process listing).
//   env   cleanEnv() + the agent's own (agent-env.ts: Vault, state, bearer,
//         SILOS_API, SILOS_SESSION_ID on a resume, SILOS_TURN).
//
// Session id: Codex mints it. The first stdout record is
// `{ type: "thread.started", thread_id }`; Silos knows the session as
// `codex_<thread id>`. A resume must answer the id it was asked for — any
// other is chat-error and a kill. A session born here (new, or a fork) is
// registered native to the agent the moment that record arrives, before
// anything else of the turn is read.
//
// Permissions: the sandbox profile (fence.ts, launch.ts). `codex exec`
// rejects on its own whatever would ask a person; `plan` is the read-only
// profile.
//
// The system append: Silos' briefing and the agent's inbox (served by the
// turn token's class, message-reads.ts) before the router's own append, as
// Codex's developer instructions.
//
// Termination: `turn.failed` carries the reason → chat-error; `turn.completed`
// then exit 0 → chat-done success (Codex reports tokens, never a cost: null);
// any other end — a non-zero exit, or an exit 0 that completed no turn —
// → chat-error with the last `error` record or what Codex wrote to stderr. A rate-limit text also emits
// chat-ratelimit rejected first. cancel → SIGTERM to the child's process
// group, SIGKILL after 5 s → chat-done cancelled.
//
// Bounded: stdout is split on LF by hand — a line over 8 MB is chat-error
// and a kill; at HIGH_WATER queued events stdout is paused until the
// consumer drains below LOW_WATER; of stderr only the tail is kept. The
// session lock is released when the child is dead.

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mungePath } from '../../agent-registry.js'
import { agentProcessEnv } from '../../agent-env.js'
import type { ChatDeps, ChatSendInput } from '../../chat-service.js'
import type { ChatEvent } from '../../chat-types.js'
import { resolveCascade, validateTurnOverrides } from '../../cockpit.js'
import { cleanEnv } from '../../env.js'
import type { Agent } from '../../types.js'
import { silosBriefing } from '../briefing.js'
import type { ChatTurnHooks, HeadlessEngine } from '../contract.js'
import { modelToLaunch } from '../../runs-on.js'
import { codexInstructionArgs, codexPermissionArgs, codexProviderLaunch } from './launch.js'
import { silosIdOf, threadIdOf } from './map.js'
import { codexBin } from './paths.js'

const RATE_LIMIT_RE = /rate limit|\b429\b|quota|too many requests/i
const KILL_GRACE_MS = 5000
// after the child exits, how long its stdout may stay open (a grandchild
// that escaped the group) before Silos stops waiting for it
const DRAIN_MS = 500
export const MAX_LINE_BYTES = 8 * 1024 * 1024
const STDERR_TAIL = 8192
export const HIGH_WATER = 1000
export const LOW_WATER = 200
/** What the runtime hands the factory (index.ts bootCodex). */
export interface CodexHeadlessOptions {
  home: string
  /** Default: paths.ts codexBin(), read at each turn. */
  binary?: string
  /** SIGTERM → SIGKILL grace (default KILL_GRACE_MS); tests shorten it. */
  killGraceMs?: number
}

interface Running {
  child: ChildProcess
  cancelled: boolean
  killTimer?: NodeJS.Timeout
}

type Rec = Record<string, unknown>
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' ? (v as Rec) : {})

export class CodexHeadless {
  private running = new Map<string, Running>()
  private activeSessions = new Set<string>()
  // `deps` is ChatService's live object: read its fields at use time
  constructor(
    private deps: Readonly<ChatDeps>,
    private hooks: ChatTurnHooks,
    private opts: CodexHeadlessOptions,
  ) {}

  async *send(agent: Agent, cwd: string, input: ChatSendInput): AsyncGenerator<ChatEvent> {
    const resume = input.resume
    const turnId = input.turnId
    const folder = mungePath(cwd)
    // a new conversation and a fork are born here, under an id Codex mints:
    // Silos learns it from the first record
    const born = !resume || resume.mode === 'fork'
    if (resume && this.activeSessions.has(resume.sessionId)) throw new Error('a turn is already in progress for this session')
    const locks = new Set<string>(resume ? [resume.sessionId] : [])
    for (const id of locks) this.activeSessions.add(id)
    const release = (): void => {
      for (const id of locks) this.activeSessions.delete(id)
    }
    let spawned = false
    try {
      if (!existsSync(cwd)) {
        yield { ev: 'chat-error', turnId, error: `agent folder does not exist: ${cwd} — did it get moved or renamed? Update it in the agent settings.` }
        return
      }
      // the cockpit cascade, as the other engines resolve it: an unattended
      // run ignores the conversation level
      const turnOverrides = input.overrides !== undefined ? validateTurnOverrides(input.overrides) : undefined
      const conv = !input.unattended && resume && this.deps.convPrefs ? this.deps.convPrefs.get(folder, resume.sessionId) : null
      const cockpit = resolveCascade({ ...(agent.model ? { model: agent.model } : {}) }, conv, turnOverrides)
      const fence = this.deps.territory?.fenceFor(agent.id) ?? null
      const own = agentProcessEnv(
        { vault: this.deps.vault, agentState: this.deps.agentState, silosApi: this.deps.silosApi },
        agent,
        cwd,
        resume && !born ? resume.sessionId : undefined,
        input.turnToken,
      )
      const env: Record<string, string> = { ...cleanEnv(), ...own }
      let stateDir: string | null = null
      try {
        stateDir = this.deps.agentState?.pathFor(agent.id) ?? null
      } catch {
        /* unsafe id: no state dir */
      }
      let args: string[]
      try {
        // a provider this engine cannot run, or one too long to pass: the
        // turn says so, it never runs on the operator's own login instead
        // provider and model resolved together (runs-on.ts): a model never
        // rides a provider other than the one it was chosen for
        const runsOn = this.hooks.runsOn(agent, { turn: turnOverrides, conversation: conv }, turnId)
        const provider = codexProviderLaunch(runsOn.provider, modelToLaunch(runsOn))
        // its key rides the env alone, after everything the agent's own env says
        Object.assign(env, provider.env)
        args = [
          'exec',
          ...(resume ? [resume.mode === 'fork' ? 'fork' : 'resume', threadIdOf(resume.sessionId)] : []),
          '--json',
          '--skip-git-repo-check',
          ...codexPermissionArgs({ fence, cwd, home: this.opts.home, permissionMode: cockpit.permissionMode, writable: stateDir ? [stateDir] : [] }),
          ...provider.args,
          ...codexInstructionArgs(this.appendFor(agent, cwd, resume ? resume.sessionId : '', 'SILOS_AGENT_TOKEN' in own, input)),
          // the prompt is stdin: said outright, since a fork given no prompt
          // forks and runs nothing
          '-',
        ]
      } catch (e) {
        yield { ev: 'chat-error', turnId, error: e instanceof Error ? e.message : String(e) }
        return
      }

      const child = spawn(this.opts.binary ?? codexBin(), args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
      spawned = true
      const run: Running = { child, cancelled: false }
      this.running.set(turnId, run)

      const queue: ChatEvent[] = []
      let wake: (() => void) | null = null
      let done = false
      const push = (ev: ChatEvent): void => {
        queue.push(ev)
        wake?.()
      }

      let errored = false
      const errorOut = (message: string): void => {
        if (errored) return
        errored = true
        if (RATE_LIMIT_RE.test(message)) push({ ev: 'chat-ratelimit', turnId, status: 'rejected' })
        push({ ev: 'chat-error', turnId, error: message })
      }
      const fail = (message: string): void => {
        errorOut(message)
        this.kill(run)
      }

      const turn: TurnState = { failure: null, lastError: null, wroteText: false, started: new Set(), completed: false, countsThread: resume !== undefined }
      let announced = false
      const onLine = (line: string): void => {
        if (errored) return
        const obj = parseLine(line)
        if (!obj) return
        if (obj.type === 'thread.started') {
          const id = typeof obj.thread_id === 'string' && obj.thread_id !== '' ? silosIdOf(obj.thread_id) : ''
          if (announced) return
          if (id === '' || (!born && id !== resume!.sessionId))
            return fail(`unexpected session id from codex: ${id.slice(0, 64)}${born ? '' : ` (expected ${resume!.sessionId})`}`)
          if (born) {
            if (this.activeSessions.has(id)) return fail(`codex answered a session that is already running: ${id.slice(0, 64)}`)
            locks.add(id)
            this.activeSessions.add(id)
            this.deps.native.register(folder, id, { agentId: agent.id, createdAt: new Date().toISOString() })
            if (resume) {
              this.deps.lineage?.record(`${folder}/${id}`, `${folder}/${resume.sessionId}`)
              this.deps.convPrefs?.copy(folder, resume.sessionId, folder, id)
            }
          }
          announced = true
          push({ ev: 'chat-init', turnId, folder, sessionId: id })
          return
        }
        // nothing is a turn's until Codex has said which session it writes
        if (!announced) return
        for (const ev of toEvents(obj, turnId, turn)) push(ev)
      }

      // stdout: split on LF by hand, bounded per line, paused at HIGH_WATER
      let buf: Buffer = Buffer.alloc(0)
      let stdoutEnded = false
      let paused = false
      let exited: { code: number | null } | null = null
      let closed = false
      const pump = (): void => {
        while (!errored && queue.length < HIGH_WATER) {
          const nl = buf.indexOf(0x0a)
          if (nl === -1) break
          if (nl > MAX_LINE_BYTES) return fail('output line too long')
          const line = buf.subarray(0, nl).toString('utf8')
          buf = buf.subarray(nl + 1)
          onLine(line)
        }
        if (!errored && buf.indexOf(0x0a) === -1 && buf.length > MAX_LINE_BYTES) return fail('output line too long')
        if (stdoutEnded && !errored && buf.length > 0 && buf.indexOf(0x0a) === -1 && queue.length < HIGH_WATER) {
          const line = buf.toString('utf8')
          buf = Buffer.alloc(0)
          onLine(line)
        }
        if (errored) buf = Buffer.alloc(0)
        const wantPause = queue.length >= HIGH_WATER
        if (wantPause && !paused) {
          paused = true
          child.stdout!.pause()
        } else if (!wantPause && paused && queue.length < LOW_WATER) {
          paused = false
          child.stdout!.resume()
        }
        finalize()
      }
      child.stdout!.on('data', (chunk: Buffer) => {
        buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk])
        pump()
      })
      const endStdout = (): void => {
        stdoutEnded = true
        pump()
      }
      child.stdout!.on('end', endStdout)
      child.stdout!.on('close', endStdout)

      let stderrTail = ''
      child.stderr!.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-STDERR_TAIL)
      })

      let spawnError: Error | null = null
      // the end, once the child is dead AND every buffered line is parsed
      const finalize = (): void => {
        if (closed || exited === null || !stdoutEnded) return
        if (!errored && buf.length > 0) return
        closed = true
        if (run.killTimer) clearTimeout(run.killTimer)
        this.running.delete(turnId)
        release()
        if (!errored) {
          if (run.cancelled) push({ ev: 'chat-done', turnId, subtype: 'cancelled', costUsd: null })
          else if (spawnError) errorOut(spawnError.message)
          else if (turn.failure !== null) errorOut(turn.failure)
          else if (exited.code === 0 && turn.completed) push({ ev: 'chat-done', turnId, subtype: 'success', costUsd: null })
          else errorOut(turn.lastError ?? stderrReason(stderrTail) ?? `codex exited with code ${exited.code}`)
        }
        done = true
        wake?.()
      }
      child.on('error', (err) => {
        spawnError = err
        if (child.pid === undefined) {
          exited = { code: null }
          stdoutEnded = true
          finalize()
        }
      })
      child.on('exit', () => {
        setTimeout(() => {
          child.stdout?.destroy()
          child.stderr?.destroy()
        }, DRAIN_MS).unref()
      })
      child.on('close', (code) => {
        exited = { code }
        stdoutEnded = true
        pump()
      })

      child.stdin!.on('error', () => {
        /* the child exited before reading it all: its exit says why */
      })
      child.stdin!.end(input.text)

      try {
        for (;;) {
          const ev = queue.shift()
          if (ev) {
            if (paused && queue.length < LOW_WATER) pump()
            yield ev
            continue
          }
          if (done) break
          if (paused) {
            pump()
            continue
          }
          await new Promise<void>((r) => {
            wake = r
          })
          wake = null
        }
      } finally {
        // a consumer that stops early must not leave the turn running; its
        // lock goes when the child is dead (finalize)
        if (!closed) {
          this.kill(run)
          if (paused) {
            paused = false
            child.stdout!.resume()
          }
          errored = true // nothing is read for it any more
        }
      }
    } finally {
      if (!spawned) release()
    }
  }

  async cancel(turnId: string): Promise<boolean> {
    const run = this.running.get(turnId)
    if (!run) return false
    run.cancelled = true
    this.kill(run)
    return true
  }

  isInflight(turnId: string): boolean {
    return this.running.has(turnId)
  }

  isSessionActive(sessionId: string): boolean {
    return this.activeSessions.has(sessionId)
  }

  // Silos' briefing, the agent's inbox, then the router's append (role,
  // memory, the conversation's files and news). `has` is empty: Silos does
  // not hand a Codex turn its plugin's skills, so the briefing names none.
  private appendFor(agent: Agent, cwd: string, conversation: string, withBearer: boolean, input: ChatSendInput): string {
    let brief = ''
    try {
      brief = silosBriefing(this.deps.registry.list(), agent.id, { withBearer, has: [], cwd })
    } catch {
      /* the briefing never breaks a turn */
    }
    let inbox = ''
    try {
      inbox = this.deps.messageReads?.inboxFor(agent.id, { turn: input.turnToken ?? null }) ?? ''
    } catch {
      /* the inbox never breaks a turn */
    }
    const rest = this.hooks.appendFor(agent, [], { sessionId: conversation, cwd, turnId: input.turnId })
    return [brief, inbox, rest].filter((x) => x !== '').join('\n\n')
  }

  // the whole process group (detached: the child leads it)
  private kill(run: Running): void {
    if (run.killTimer) return
    signal(run.child, 'SIGTERM')
    run.killTimer = setTimeout(() => {
      signal(run.child, 'SIGKILL')
    }, this.opts.killGraceMs ?? KILL_GRACE_MS)
    run.killTimer.unref()
  }
}

/** What a turn remembers between records: the failure it ended on, the
 *  last `error` record (Codex's reconnect notices, and what it gave up on),
 *  whether it has written text, the items whose start was announced,
 *  whether Codex said the turn completed, and whether the usage it reports
 *  counts the whole thread (a resumed or forked one: Codex adds up every
 *  turn before it, so the figure is not this turn's). */
export interface TurnState {
  failure: string | null
  lastError: string | null
  wroteText: boolean
  started: Set<string>
  completed: boolean
  countsThread: boolean
}

/** Codex shows a command as the shell it ran it in (`/bin/bash -lc '<command>'`):
 *  the command is what the model asked for. Any other shape is left as it is. */
export function shellCommand(shown: string): string {
  const m = /^\S*sh -lc '(.*)'$/s.exec(shown)
  return m ? m[1]!.replace(/'\\''/g, "'") : shown
}

/** An item that is the model using a tool → the chat-tool it stands for. */
function toolEvent(item: Rec, turnId: string): ChatEvent {
  if (item.type === 'command_execution') {
    return {
      ev: 'chat-tool',
      turnId,
      name: 'Bash',
      ...(typeof item.command === 'string' ? { input: JSON.stringify({ command: shellCommand(item.command) }).slice(0, 120) } : {}),
    }
  }
  return { ev: 'chat-tool', turnId, name: typeof item.type === 'string' ? item.type : '?' }
}

/** One `codex exec --json` record → the ChatEvents it stands for. */
export function toEvents(obj: Rec, turnId: string, turn: TurnState): ChatEvent[] {
  switch (obj.type) {
    case 'item.started':
    case 'item.completed': {
      const item = rec(obj.item)
      const id = typeof item.id === 'string' ? item.id : ''
      // a notice of Codex's own (a warning, a reconnect): not the model's
      if (item.type === 'error') return []
      if (item.type === 'agent_message') {
        if (obj.type !== 'item.completed' || typeof item.text !== 'string' || item.text === '') return []
        // a second message (after a tool call) starts a paragraph
        const text = turn.wroteText ? `\n\n${item.text}` : item.text
        turn.wroteText = true
        return [{ ev: 'chat-delta', turnId, text }]
      }
      if (item.type === 'reasoning') {
        return obj.type === 'item.completed' && typeof item.text === 'string' && item.text !== '' ? [{ ev: 'chat-thinking', turnId, text: item.text }] : []
      }
      // a tool: announced once, at its start (or its end, when no start came)
      if (id !== '' && turn.started.has(id)) return []
      if (id !== '') turn.started.add(id)
      return [toolEvent(item, turnId)]
    }
    case 'turn.completed': {
      turn.failure = null
      turn.completed = true
      return turn.countsThread ? [] : [{ ev: 'chat-usage', turnId, outputTokens: num(rec(obj.usage).output_tokens) }]
    }
    case 'turn.failed': {
      const message = rec(obj.error).message
      turn.failure = typeof message === 'string' && message !== '' ? message : 'the model’s response failed'
      return []
    }
    case 'error':
      if (typeof obj.message === 'string' && obj.message !== '') turn.lastError = obj.message
      return []
    default:
      return []
  }
}

function parseLine(line: string): Rec | null {
  const s = line.replace(/\r$/, '').trim()
  if (!s.startsWith('{')) return null
  try {
    const obj = JSON.parse(s) as unknown
    return obj !== null && typeof obj === 'object' && typeof (obj as Rec).type === 'string' ? (obj as Rec) : null
  } catch {
    return null
  }
}

/** Why Codex stopped, from its stderr: the first line that is not one of
 *  its own notices (the stdin hint, the approvals warning and its bullets). */
export function stderrReason(stderr: string): string | undefined {
  const line = stderr.split('\n').find((l) => l.trim() !== '' && !/^\s/.test(l) && !/^(WARNING:|Reading additional input|- )/.test(l))
  return line
    ?.trim()
    .replace(/^Error:\s*/, '')
    .slice(0, 500)
}

function signal(child: ChildProcess, sig: NodeJS.Signals): void {
  if (child.pid === undefined) return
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

/** The Codex engine through the contract: every event is emitted (the resident
 *  learns of turns only this way), then yielded. */
export function codexEngine(h: CodexHeadless, hooks: Pick<ChatTurnHooks, 'emit'>): HeadlessEngine {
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

// harnesses/pi-coding-agent/headless — Silos' CHAT engine for a Pi agent:
// typed turns from the composer and the resident's unattended runs, as one
// `pi --mode json` child per turn (Pi's docs: json.md, cli-integration.md;
// the event shapes below were read off Pi 1.11.0 running a stub provider).
//
// The child:
//   argv  [pi, --mode, json, <session>, --extension <Silos' extension>,
//         (--no-approve), (--append-system-prompt <text>), (--model m),
//         (--tools read,grep,find,ls)]
//         <session>: a new conversation is `--session-id pi_<uuid>` (Silos
//         chooses the id, as the console does); a resume names the session's
//         file (`--session <file>`), or its id when the reader has not
//         listed it yet; a fork is `--fork <file|id> --session-id <new id>`.
//   stdin the prompt (Pi prepends piped stdin to the first prompt; never
//         argv: its limits and the process listing).
//   env   cleanEnv() + the agent's own (agent-env.ts: Vault, state, bearer,
//         SILOS_API, SILOS_SESSION_ID, SILOS_TURN) + SILOS_PI_FENCE when the
//         agent is fenced — the same fence, extension and flags its console
//         gets (index.ts console.command).
//
// Session id: the first stdout record is Pi's session header; its id must be
// the one Silos asked for (a new one, the fork's, the resumed one) — any
// other is chat-error and a kill. A session born here is registered native
// to the agent BEFORE the spawn, so it never reads as a stranger's.
//
// Permissions: Pi has none. Every mode runs its tools unasked, inside the
// fence the extension enforces; `plan` declares only Pi's read-only tools.
//
// The system append: this engine has no SessionStart hook, so each turn
// carries Silos' briefing and the agent's inbox (served by the turn token's
// class, message-reads.ts) before the router's own append.
//
// Termination: Pi exits 0 after a failed response too (it is an event: an
// assistant message with stopReason `error`, or an `auto_retry_end` that
// gave up), so the turn's end is read from the events: a failure that no
// later assistant message cleared → chat-error; else exit 0 → chat-done
// success (cost summed over the assistant messages, null when 0); a non-zero
// exit with no failure event → chat-error with what Pi wrote to stderr. A
// rate-limit text also emits chat-ratelimit rejected first. cancel →
// SIGTERM to the child's process group, SIGKILL after 5 s → chat-done
// cancelled.
//
// Bounded: stdout is split on LF by hand (json.md: never readline) — a line
// over 8 MB is chat-error and a kill; at HIGH_WATER queued events stdout is
// paused until the consumer drains below LOW_WATER; of stderr only the tail
// is kept. The session lock is released when the child is dead.

import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mungePath } from '../../agent-registry.js'
import { modelToLaunch } from '../../runs-on.js'
import { agentProcessEnv } from '../../agent-env.js'
import type { ChatDeps, ChatSendInput } from '../../chat-service.js'
import type { ChatEvent } from '../../chat-types.js'
import { readsConversationPrefs, resolveCascade, validateTurnOverrides } from '../../cockpit.js'
import { cleanEnv } from '../../env.js'
import type { Agent } from '../../types.js'
import { silosBriefing } from '../briefing.js'
import type { ChatTurnHooks, HeadlessEngine } from '../contract.js'
import { piFence } from './fence.js'
import { ID_PREFIX, silosIdOf } from './map.js'
import { piBin, piExtensionPath } from './paths.js'
import { PI_PROVIDER_ENV, PI_PROVIDER_KEY_ENV, piProviderEnv, piProviderLaunch, type PiProviderLaunch } from './provider.js'

// 429 as a word: a session id or a path in the message holds random hex,
// and `…a4291…` is not a rate limit
const RATE_LIMIT_RE = /rate limit|\b429\b|quota|too many requests/i
/** Whether a failure's text says the provider refused for its rate limit. */
export function isRateLimit(message: string): boolean {
  return RATE_LIMIT_RE.test(message)
}
const KILL_GRACE_MS = 5000
// after the child exits, how long its stdout may stay open (a grandchild
// that escaped the group) before Silos stops waiting for it
const DRAIN_MS = 500
export const MAX_LINE_BYTES = 8 * 1024 * 1024
const STDERR_TAIL = 8192
export const HIGH_WATER = 1000
export const LOW_WATER = 200
/** What `plan` declares to the model: Pi's tools that change nothing. */
export const PLAN_TOOLS = 'read,grep,find,ls'

/** What the runtime hands the factory (index.ts bootPi). */
export interface PiHeadlessOptions {
  home: string
  /** reader.ts fileOf — the session's own file, when the reader has listed it. */
  fileOf(id: string): string | null
  /** Default: paths.ts piBin(), read at each turn. */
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

export class PiHeadless {
  private running = new Map<string, Running>()
  private activeSessions = new Set<string>()
  // `deps` is ChatService's live object: read its fields at use time
  constructor(
    private deps: Readonly<ChatDeps>,
    private hooks: ChatTurnHooks,
    private opts: PiHeadlessOptions,
  ) {}

  async *send(agent: Agent, cwd: string, input: ChatSendInput): AsyncGenerator<ChatEvent> {
    const resume = input.resume
    const turnId = input.turnId
    const folder = mungePath(cwd)
    // a new conversation and a fork are born here, under an id Silos chooses
    const bornId = !resume || resume.mode === 'fork' ? `${ID_PREFIX}${randomUUID()}` : null
    const sessionId = bornId ?? resume!.sessionId
    const locks = resume ? [resume.sessionId, sessionId] : [sessionId]
    if (resume && this.activeSessions.has(resume.sessionId)) throw new Error('a turn is already in progress for this session')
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
      // the cockpit cascade, as the other engines resolve it: a run or a
      // wake ignores the conversation level (readsConversationPrefs)
      const turnOverrides = input.overrides !== undefined ? validateTurnOverrides(input.overrides) : undefined
      const conv = readsConversationPrefs(input) && resume && this.deps.convPrefs ? this.deps.convPrefs.get(folder, resume.sessionId) : null
      const cockpit = resolveCascade({}, conv, turnOverrides)
      // the provider the cascade resolved rides the launch (provider.ts):
      // registered by Silos' extension, its key in the env alone
      let provider: PiProviderLaunch
      try {
        const runsOn = this.hooks.runsOn(agent, { turn: turnOverrides, conversation: conv }, turnId)
        provider = piProviderLaunch(runsOn.provider, modelToLaunch(runsOn))
      } catch (e) {
        // a provider whose key was invalidated: the turn says so, it never
        // runs on the operator's own login instead
        yield { ev: 'chat-error', turnId, error: e instanceof Error ? e.message : String(e) }
        return
      }
      const fence = this.deps.territory?.fenceFor(agent.id) ?? null
      const own = agentProcessEnv(
        { vault: this.deps.vault, agentState: this.deps.agentState, silosApi: this.deps.silosApi },
        agent,
        cwd,
        sessionId,
        input.turnToken,
      )
      const env: Record<string, string> = { ...cleanEnv(), ...own }
      // never the server's own (a Silos started inside a Pi console)
      delete env.SILOS_PI_FENCE
      delete env[PI_PROVIDER_ENV]
      delete env[PI_PROVIDER_KEY_ENV]
      Object.assign(env, piProviderEnv(provider))
      if (fence) env.SILOS_PI_FENCE = JSON.stringify(piFence(fence, { worktree: cwd, home: this.opts.home }))
      const append = this.appendFor(agent, cwd, resume ? resume.sessionId : sessionId, 'SILOS_AGENT_TOKEN' in own, input)
      const source = resume ? (this.opts.fileOf(resume.sessionId) ?? resume.sessionId) : null
      const session = !resume
        ? ['--session-id', sessionId]
        : resume.mode === 'fork'
          ? ['--fork', source!, '--session-id', sessionId]
          : this.opts.fileOf(sessionId)
            ? ['--session', source!]
            : ['--session-id', sessionId]
      const args = [
        '--mode',
        'json',
        ...session,
        '--extension',
        piExtensionPath(),
        ...(fence ? ['--no-approve'] : []),
        ...(append !== '' ? ['--append-system-prompt', append] : []),
        ...(provider.model ? ['--model', provider.model] : []),
        ...(cockpit.permissionMode === 'plan' ? ['--tools', PLAN_TOOLS] : []),
      ]
      if (bornId) {
        this.deps.native.register(folder, bornId, { agentId: agent.id, createdAt: new Date().toISOString() })
        if (resume) {
          this.deps.lineage?.record(`${folder}/${bornId}`, `${folder}/${resume.sessionId}`)
          this.deps.convPrefs?.copy(folder, resume.sessionId, folder, bornId)
        }
      }

      const child = spawn(this.opts.binary ?? piBin(), args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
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
        if (isRateLimit(message)) push({ ev: 'chat-ratelimit', turnId, status: 'rejected' })
        push({ ev: 'chat-error', turnId, error: message })
      }
      const fail = (message: string): void => {
        errorOut(message)
        this.kill(run)
      }

      const turn: TurnState = { cost: 0, failure: null, wroteText: false }
      let announced = false
      const onLine = (line: string): void => {
        if (errored) return
        const obj = parseLine(line)
        if (!obj) return
        if (obj.type === 'session') {
          const id = typeof obj.id === 'string' ? silosIdOf(obj.id) : ''
          if (id !== sessionId) return fail(`unexpected session id from pi: ${id.slice(0, 64)} (expected ${sessionId})`)
          if (!announced) {
            announced = true
            push({ ev: 'chat-init', turnId, folder, sessionId })
          }
          return
        }
        // nothing is a turn's until Pi has said which session it writes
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
          else if (exited.code === 0) push({ ev: 'chat-done', turnId, subtype: 'success', costUsd: turn.cost > 0 ? turn.cost : null })
          else errorOut(stderrReason(stderrTail) ?? `pi exited with code ${exited.code}`)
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
  // not hand a Pi turn its plugin's skills, so the briefing names none.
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

/** What a turn remembers between records: its cost so far, the failure no
 *  later assistant message has cleared, and whether it has written text. */
export interface TurnState {
  cost: number
  failure: string | null
  wroteText: boolean
}

/** One `pi --mode json` record → the ChatEvents it stands for (json.md). */
export function toEvents(obj: Rec, turnId: string, turn: TurnState): ChatEvent[] {
  switch (obj.type) {
    case 'message_update': {
      const e = rec(obj.assistantMessageEvent)
      // a second text block (after a tool call, or a new response) starts a paragraph
      if (e.type === 'text_start' && turn.wroteText) return [{ ev: 'chat-delta', turnId, text: '\n\n' }]
      if (e.type === 'text_delta' && typeof e.delta === 'string' && e.delta !== '') {
        turn.wroteText = true
        return [{ ev: 'chat-delta', turnId, text: e.delta }]
      }
      if (e.type === 'thinking_delta' && typeof e.delta === 'string' && e.delta !== '') return [{ ev: 'chat-thinking', turnId, text: e.delta }]
      return []
    }
    case 'tool_execution_start': {
      // the first 120 chars of the input, as the other engines send
      const input = obj.args !== undefined ? JSON.stringify(obj.args).slice(0, 120) : undefined
      return [{ ev: 'chat-tool', turnId, name: typeof obj.toolName === 'string' ? obj.toolName : '?', ...(input !== undefined ? { input } : {}) }]
    }
    case 'message_end': {
      const m = rec(obj.message)
      if (m.role !== 'assistant') return []
      if (m.stopReason === 'error') {
        turn.failure = typeof m.errorMessage === 'string' && m.errorMessage !== '' ? m.errorMessage : 'the model’s response failed'
        return []
      }
      if (m.stopReason !== 'aborted') turn.failure = null
      const u = rec(m.usage)
      turn.cost += num(rec(u.cost).total)
      return [{ ev: 'chat-usage', turnId, outputTokens: num(u.output), contextTokens: num(u.input) + num(u.cacheRead) + num(u.cacheWrite) }]
    }
    case 'auto_retry_end':
      if (obj.success === false)
        turn.failure =
          typeof obj.finalError === 'string' && obj.finalError !== '' ? obj.finalError : (turn.failure ?? 'the model’s response failed after its retries')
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

/** Why Pi stopped, from its stderr: the first line that is neither one of
 *  its `Warning:` notices nor the indented continuation of one. */
export function stderrReason(stderr: string): string | undefined {
  const line = stderr.split('\n').find((l) => l.trim() !== '' && !/^\s/.test(l) && !l.startsWith('Warning:'))
  return line?.trim().slice(0, 500)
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

/** The Pi engine through the contract: every event is emitted (the resident
 *  learns of turns only this way), then yielded. */
export function piEngine(h: PiHeadless, hooks: Pick<ChatTurnHooks, 'emit'>): HeadlessEngine {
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

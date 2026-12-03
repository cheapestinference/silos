// silos-bed.ts — arms C, D and E: one throwaway Silos per run (plan §7),
// driven through its own API like an owner would.
//
//   server   `server/src/index.ts` of this checkout, on a free port (never
//            3210), with the bed's HOME (its .claude = the server's machine
//            account), its own SILOS_DATA_DIR/TMPDIR, SILOS_ROOT = that
//            .claude's projects (the transcripts it indexes), its own tmux
//            socket, and the bench shim first on PATH (env.ts says why).
//   agent    one agent, `builder`, born On its own (a mission) in the run's
//            project folder — bound to Task mode.
//   conduct  with `run.ts --conduct`, that silo goes in as the owner would put
//            it in (POST /api/silos/submissions, then approve with the agent
//            bound and «use these» on every slot it fills); every Silos run
//            records whose words the agent reads, slot by slot (GET
//            /api/silos — the resolver the wake composer asks), and a
//            --conduct run refuses to go on unless they are that silo's.
//   C, C+, D, E, F  the prompt is the details of ONE task given to it (POST
//            /api/tasks/new … give:true); Task mode wakes it from there.
//   phases   P scenarios: once every agent task is closed, the next
//            phase's prompt is ONE new task the owner gives (a fresh
//            sitting: a new wake), in every Silos arm, D-chat included.
//   D-chat   the prompt opens an ATTENDED conversation (POST
//            /api/agents/:id/chat; hooks on, so superpowers' bootstrap
//            fires); the scripted owner answers in chat. At the Execution
//            Handoff it says one sentence (arms.ts HANDOFF_SENTENCE); if the
//            agent writes a plan and stops without asking, the owner says it
//            once, unasked (a gesture). Planning ends on the first turn that
//            leaves at least one open agent task in plans/: the driver stops
//            chatting, releases every task the planning conversation claimed
//            (recorded), and gives the ready tasks (the Give gesture); Task
//            mode chains the rest. A dependency on an open owner task is not
//            met. The wall and USD caps hold inside planning too.
//   asks     after every turn of any Silos-arm conversation (attended or a
//            wake), an AskUserQuestion no person's message followed is
//            open: the scripted owner answers it (channel ask-tool) and the
//            chosen labels go in as a chat turn on that conversation.
//   owner    a task waiting on the owner (`waitingOn.owner = "owner"`) gets
//            the scripted owner's answer through POST /api/tasks/act
//            (answer, or approve for a review) ONCE per wait (task + asked);
//            the same wait coming back unchanged is a stall, never a second
//            answer; so is a new wait on a task past WAITS_PER_TASK_MAX. A task the plan gives the owner is decided by the
//            scripted owner and closed with act done once its dependencies
//            are closed. A run with open agent tasks, none waiting on an
//            unanswered owner wait and no transcript written for STALL_MS is
//            a stall: an owner note «continue» on the oldest open task (it
//            wakes the agent), each counted; past 3 stalls the run ends.
//   end      every agent task closed and no owner task open → finished;
//            the wall or USD cap → DNF. The server is stopped, and every
//            process still running with the bed's HOME is reaped.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { basename, dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { silosEnv, redact, type Bed } from './env.ts'
import { copyTree, listFiles } from './fsutil.ts'
import { isProjectDir, mungePath, openAsk, runTranscripts, rollup, type OpenAsk } from './transcripts.ts'
import { ARG_BUDGET, BWRAP_ARG_LIMIT, estimateSandbox, withinBudget, type SandboxEstimate } from './sandbox-mounts.ts'
import type { Owner } from './owner.ts'
import type { FakeSilosAgent } from './fake.ts'
import { conductApproval, conductHeld, conductInForce, type ConductManifest, type InForce } from './conduct.ts'

export interface Silos {
  url: string
  token: string
  dataDir: string
  root: string
  child: ChildProcess
  tmuxSocket: string
  log: () => string
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer()
    s.once('error', rej)
    s.listen(0, '127.0.0.1', () => {
      const a = s.address()
      const port = typeof a === 'object' && a ? a.port : 0
      s.close(() => res(port))
    })
  })
}

function tsxBin(from: string): string {
  for (let d = from; ; d = dirname(d)) {
    const p = join(d, 'node_modules', '.bin', 'tsx')
    if (existsSync(p)) return p
    if (dirname(d) === d) throw new Error('tsx not found in any node_modules above the repo')
  }
}

/** Where the bed's engine writes transcripts, and so the root the bed's Silos indexes. */
export const bedTranscriptsRoot = (bed: Pick<Bed, 'configDir'>): string => join(bed.configDir, 'projects')

export async function startSilos(
  bed: Bed,
  repo: string,
  token: string | null,
  opts: { noWakes: boolean; beforeStart?: (port: number) => void },
): Promise<Silos> {
  // SILOS_ROOT is the transcripts' root Silos indexes (server/src/config.ts:
  // default ~/.claude/projects): the projects dir of the config dir the bed's
  // engine writes to. An empty dir of its own (until Gate A, 2026-11-29) left
  // every session of the run unindexed: the next chat turn on one was a 404
  // and an agent's claim from its own wake was refused «not one of yours»
  // (known natively, attributed to no one), so no task could reach done.
  // It exists before the server watches it: chokidar never reports a root
  // created after its watch().
  const dataDir = join(bed.dir, 'silos-data'),
    root = bedTranscriptsRoot(bed)
  for (const d of [dataDir, root]) mkdirSync(d, { recursive: true, mode: 0o700 })
  const port = await freePort()
  if (port === 3210) throw new Error('refusing port 3210 (the production Silos)')
  opts.beforeStart?.(port)
  const tmuxSocket = `bench-${process.pid}-${randomUUID().slice(0, 8)}`
  const env = silosEnv(bed, token, {
    SILOS_DATA_DIR: dataDir,
    SILOS_ROOT: root,
    SILOS_HOME: bed.home,
    SILOS_PORT: String(port),
    SILOS_OPENCODE_DATA: join(bed.home, '.local', 'share'),
    SILOS_TMUX_SOCKET: tmuxSocket,
    SILOS_WEB_DIST: join(bed.dir, 'no-web'),
    SILOS_NO_EPHEMERAL: '1',
    SILOS_NO_AUTOTITLES: '1',
    SILOS_NO_MODEL_CATALOG: '1',
    SILOS_NO_ACCOUNT_LOAD: '1',
    SILOS_NO_DIGEST: '1',
    SILOS_NO_PROCESS_SCAN: '1',
    SILOS_NO_WORKTREE_SCAN: '1',
    SILOS_NO_UPDATE_CHECK: '1',
    // asked by the brief; no such switch exists in server/src today (owner work is uncapped by default)
    SILOS_NO_PLAN_LIMITS: '1',
    ...(opts.noWakes ? { SILOS_NO_TASK_WAKE_DELIVERY: '1' } : {}),
  })
  for (const k of ['HOME', 'SILOS_DATA_DIR', 'SILOS_ROOT', 'SILOS_HOME'] as const) {
    if (!env[k] || !resolve(env[k]!).startsWith(bed.dir)) throw new Error(`${k} is not inside the bed: refusing to start`)
  }
  if (env.CLAUDE_CONFIG_DIR !== undefined && resolve(env.SILOS_ROOT!) !== resolve(env.CLAUDE_CONFIG_DIR, 'projects'))
    throw new Error("SILOS_ROOT is not the projects dir of the bed's CLAUDE_CONFIG_DIR: its Silos would index none of the run's sessions")
  if (env.TMPDIR !== bed.tmp) throw new Error("TMPDIR is not the bed's short temp dir: refusing to start")
  const child = spawn('nice', ['-n', '10', tsxBin(repo), 'server/src/index.ts'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let out = ''
  const logFile = join(bed.dir, 'silos-server.log')
  // the server prints its own token in its start line (?token=…): never into the run dir
  const keep = (b: Buffer): void => {
    const s = redact(b.toString()).replace(/([?&]token=)[A-Za-z0-9._-]+/g, '$1«token»')
    out = (out + s).slice(-40_000)
    appendFileSync(logFile, s, { mode: 0o600 })
  }
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)
  const url = `http://127.0.0.1:${port}`
  const until = Date.now() + 120_000
  for (;;) {
    if (child.exitCode !== null) throw new Error(`the bed's Silos exited:\n${out.slice(-3000)}`)
    try {
      if ((await fetch(`${url}/healthz`)).ok && existsSync(join(dataDir, 'token'))) break
    } catch {
      /* not up yet */
    }
    if (Date.now() > until) {
      await stopSilos({ url, token: '', dataDir, root, child, tmuxSocket, log: () => out }, bed)
      throw new Error(`the bed's Silos did not come up:\n${out.slice(-3000)}`)
    }
    await sleep(500)
  }
  return { url, token: readFileSync(join(dataDir, 'token'), 'utf8').trim(), dataDir, root, child, tmuxSocket, log: () => out }
}

export async function stopSilos(s: Silos, bed: Bed): Promise<void> {
  try {
    if (s.child.pid) process.kill(-s.child.pid, 'SIGTERM')
  } catch {
    /* gone */
  }
  const until = Date.now() + 15_000
  while (s.child.exitCode === null && s.child.signalCode === null && Date.now() < until) await sleep(200)
  try {
    if (s.child.exitCode === null && s.child.pid) process.kill(-s.child.pid, 'SIGKILL')
  } catch {
    /* gone */
  }
  spawnSync('tmux', ['-L', s.tmuxSocket, 'kill-server'], { stdio: 'ignore' })
  await reapHome(bed.home)
}

/** Every process still running with the bed's HOME (a claude the server started can outlive it). */
async function reapHome(home: string): Promise<void> {
  const mark = `HOME=${home}`
  const holders = (): number[] => {
    const pids: number[] = []
    for (const p of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
      try {
        if (readFileSync(`/proc/${p}/environ`, 'latin1').split('\0').includes(mark)) pids.push(Number(p))
      } catch {
        /* not ours */
      }
    }
    return pids.filter((p) => p !== process.pid)
  }
  for (const pid of holders()) {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* gone */
    }
  }
  const until = Date.now() + 10_000
  while (holders().length > 0 && Date.now() < until) await sleep(250)
  for (const pid of holders()) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* gone */
    }
  }
}

export interface Answer {
  status: number
  json: Record<string, unknown>
}
export async function api(s: Silos, method: string, path: string, body?: unknown): Promise<Answer> {
  const r = await fetch(`${s.url}${path}`, {
    method,
    headers: { 'x-token': s.token, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const text = await r.text()
  let json: Record<string, unknown> = {}
  try {
    const j: unknown = JSON.parse(text)
    json = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : { value: j }
  } catch {
    json = { text: text.slice(0, 300) }
  }
  return { status: r.status, json }
}

// ── the project's plans, read from the files (the source of truth) ───────
export interface PlanTask {
  plan: string
  key: string
  id: string
  title: string
  owner: string
  status: string
  dependsOn: string[]
  waitingOn: { owner?: string; action?: string; asked?: string; options?: string[] } | null
  notes: Array<{ at?: string; by?: string; text?: string }>
  conversations: unknown[]
  source?: string
  releases: Array<{ session?: string; released?: boolean; at?: string; by?: string }>
}

/** The session ids a task lists, in either shape (`"<id>"` or `{session}`). */
export function sessionsOf(t: PlanTask): string[] {
  return t.conversations
    .map((c) =>
      typeof c === 'string'
        ? c
        : c && typeof c === 'object' && typeof (c as { session?: unknown }).session === 'string'
          ? (c as { session: string }).session
          : '',
    )
    .filter((x) => x !== '')
}

export function readPlans(project: string): PlanTask[] {
  const out: PlanTask[] = []
  for (const sub of ['plans', join('plans', 'closed')]) {
    const dir = join(project, sub)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.plan.json'))) {
      const plan = f.replace(/\.plan\.json$/, '')
      let j: { tasks?: unknown[] }
      try {
        j = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { tasks?: unknown[] }
      } catch {
        continue
      }
      for (const t of (j.tasks ?? []) as Array<Record<string, unknown>>) {
        const id = String(t.id ?? '')
        out.push({
          plan,
          id,
          key: `folder:${project}/${plan}/tasks/${id}`,
          title: String(t.title ?? ''),
          owner: String(t.owner ?? ''),
          status: String(t.status ?? ''),
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [],
          waitingOn: t.waitingOn && typeof t.waitingOn === 'object' ? (t.waitingOn as PlanTask['waitingOn']) : null,
          notes: Array.isArray(t.notes) ? (t.notes as PlanTask['notes']) : [],
          conversations: Array.isArray(t.conversations) ? t.conversations : [],
          releases: Array.isArray(t.releases) ? (t.releases as PlanTask['releases']) : [],
          ...(typeof t.source === 'string' ? { source: t.source } : {}),
        })
      }
    }
  }
  return out
}

const closed = (t: PlanTask): boolean => t.status === 'done' || t.status === 'cancelled'

/** The newest transcript write under the project's transcript dirs (ms), or 0. */
function lastTranscriptWrite(configDir: string, project: string): number {
  const root = join(configDir, 'projects')
  if (!existsSync(root)) return 0
  let last = 0
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.jsonl')) last = Math.max(last, statSync(p).mtimeMs)
    }
  }
  for (const dir of readdirSync(root)) if (isProjectDir(dir, project)) walk(join(root, dir))
  return last
}

// ── the owner's waits: answered once, a repeat is a stall ────────────────
/** One wait, without its notes: the task and what it asks (design §4 item 8). */
export const waitMark = (t: PlanTask): string => `${t.key}|${t.waitingOn?.asked ?? t.waitingOn?.action ?? ''}`

export interface WaitBook {
  answered: Set<string>
  cleared: Set<string>
  perTask: Map<string, number>
}
export const newWaitBook = (): WaitBook => ({ answered: new Set(), cleared: new Set(), perTask: new Map() })
/** Answers one task gets; a further new wait on it is a stall, not an answer.
 *  Gate A (D, E): every wake re-asked in new words why its claim was refused,
 *  and 33 distinct waits were answered over 20 minutes until the wall cap. */
export const WAITS_PER_TASK_MAX = 4
/** The owner's answer to this wait was written (Silos' answer verb clears the wait). */
export const answeredWait = (book: WaitBook, t: PlanTask): void => {
  book.cleared.add(waitMark(t))
}

/** What the waits on the owner call for in one look: the ones to answer
 *  (never answered), and the stalls: a wait back unchanged after its answer
 *  cleared it, or a new one on a task past WAITS_PER_TASK_MAX answers. Updates the book. An answer Silos
 *  took clears the wait in the same write, so the caller marks it cleared
 *  (answeredWait) — a look may never see the wait gone before it is back. */
export function judgeWaits(book: WaitBook, tasks: PlanTask[]): { answer: PlanTask[]; repeats: PlanTask[] } {
  const open = tasks.filter((t) => !closed(t) && t.waitingOn?.owner === 'owner')
  const now = new Set(open.map(waitMark))
  for (const m of book.answered) if (!now.has(m)) book.cleared.add(m)
  const answer: PlanTask[] = []
  const repeats: PlanTask[] = []
  for (const t of open) {
    const m = waitMark(t)
    if (!book.answered.has(m)) {
      book.answered.add(m)
      const n = book.perTask.get(t.key) ?? 0
      if (n >= WAITS_PER_TASK_MAX) {
        repeats.push(t)
        continue
      }
      book.perTask.set(t.key, n + 1)
      answer.push(t)
      continue
    }
    if (book.cleared.has(m)) {
      book.cleared.delete(m)
      repeats.push(t)
    }
  }
  return { answer, repeats }
}

/** Is every dependency of `t` closed? A dependency on an open task — the owner's included — is not met. */
export function depsMet(t: PlanTask, all: PlanTask[]): boolean {
  return t.dependsOn.every((d) => {
    const dep = all.find((o) => o.id === d && o.plan === t.plan)
    return dep === undefined || closed(dep)
  })
}

/** The finish rule (design §4 item 9): every agent task closed and no owner task open.
 *  `ownerTookDone`: D's attended planning ended on the owner's «done» — the
 *  conversation did the work itself and left no task; that is finished too,
 *  not a stall (Gate B, Opus on the micro scenario waited out the stall timer). */
export function finished(tasks: PlanTask[], agentId: string, ownerTookDone = false): boolean {
  const mine = tasks.filter((t) => t.owner === agentId)
  return (mine.length > 0 || ownerTookDone) && mine.every(closed) && !tasks.some((t) => t.owner === 'owner' && !closed(t))
}

/** Plan documents in the project: a .md under docs/ inside a plans dir, or a top-level .md named *plan*. */
export function planDocs(project: string): string[] {
  const out = listFiles(join(project, 'docs'))
    .filter((f) => /(^|\/)plans?\//.test(f) && f.endsWith('.md'))
    .map((f) => join('docs', f))
  try {
    for (const f of readdirSync(project)) if (/plan.*\.md$/i.test(f)) out.push(f)
  } catch {
    /* none */
  }
  return out
}

// ── the run ──────────────────────────────────────────────────────────────
export interface SilosArmInput {
  arm: { id: string; attendedPlanning?: boolean }
  /** P: the sittings after the first, each one task the owner gives once the previous phase finished */
  laterPhases?: Array<{ id: string; title: string; prompt: string }>
  /** called after a phase finished, before the next is given (the driver records main's sha) */
  onPhaseEnd?: (phase: number) => void
  bed: Bed
  project: string
  repo: string
  token: string | null
  prompt: string
  title: string
  model: string
  owner: Owner
  caps: { wallMs: number; usd: number }
  startedAt: number
  /** the fake agent (no model call), made once the agent's id is known */
  fake: null | ((agentId: string) => FakeSilosAgent)
  /** writes the bed's settings once the server's port is known (the sandbox allows that loopback port) */
  beforeStart: (port: number) => void
  /** D: the owner's handoff sentence */
  handoff: string | null
  /** a silo whose conduct the agent reads (`run.ts --conduct`): installed through the bed Silos'
   *  submission and approval, «use these» on every slot it fills; null = the builtin words */
  conduct?: ConductManifest | null
  stallMs: number
  pollMs: number
  /** an open question is answered once its transcript has been still this long (its turn ended) */
  askIdleMs: number
  nudgesMax: number
  log: (s: string) => void
}

export interface ReleasedClaim {
  key: string
  ref: string
  status: string
  via: 'release' | 'reopen' | 'failed'
  code: number
  detail: string
}
export interface PlanningRecord {
  sessions: string[]
  turns: number
  endedOn: 'tasks' | 'done' | 'turns' | null
  handoffSent: boolean
  /** tasks the planning conversation claimed, as the driver released them */
  claimed: ReleasedClaim[]
  /** agent tasks already done or in review when planning ended (executed inside planning) */
  executedInPlanning: string[]
}

export interface SilosArmResult {
  status: 'finished' | 'dnf-wall' | 'dnf-usd' | 'stalled' | 'error'
  error?: string
  claimedDone: boolean
  nudges: number
  gestures: number
  agentId: string | null
  bound: boolean
  tasks: PlanTask[]
  silosSha: string | null
  planning: PlanningRecord | null
  asks: Array<{ session: string; toolUseId: string; answer: string; code: number }>
  waits: { answered: number; repeats: number }
  ownerTasksClosed: Array<{ ref: string; code: number }>
  /** Silos' own permission layer for the agent (its fence), as the bed's Silos reports it */
  permissionLayer: { agent: unknown; territory: unknown } | null
  /** the Bash sandbox the agent's turns would get: bed settings + its fence (lib/sandbox-mounts.ts) */
  sandbox: SandboxEstimate | null
  /** how each phase ended (P scenarios have more than one) */
  phaseEnds: Array<{ phase: number; status: string; at: string }>
  /** which silo's words the agent reads, per conduct slot, as the bed's Silos answers it
   *  (GET /api/silos — the resolver the wake composer asks); `installed`: the --conduct silo */
  conduct: { installed: { id: string; version: string; file: string; sha256: string; approval: number } | null; inForce: Record<string, InForce> } | null
}

/** The deny rules the bed's Silos launches `agentId` with (fence-of.mts, read from the bed's data dir). */
export function fenceRulesOf(bed: Bed, repo: string, agentId: string): string[] {
  const r = spawnSync(
    tsxBin(repo),
    [join(repo, 'bench', 'method', 'fence-of.mts'), '--data', join(bed.dir, 'silos-data'), '--home', bed.home, '--agent', agentId],
    { cwd: repo, encoding: 'utf8', timeout: 120_000, env: { PATH: process.env.PATH ?? '', HOME: bed.home, TMPDIR: bed.tmp } },
  )
  if (r.status !== 0) throw new Error(`fence-of.mts: ${String(r.status)} ${(r.stderr ?? '').slice(-500)}`)
  return (JSON.parse(r.stdout) as { deny: string[] }).deny
}

class CapHit extends Error {
  readonly cap: 'dnf-wall' | 'dnf-usd'
  constructor(cap: 'dnf-wall' | 'dnf-usd') {
    super(cap)
    this.cap = cap
  }
}

function checkCaps(x: SilosArmInput): void {
  if (Date.now() - x.startedAt > x.caps.wallMs) throw new CapHit('dnf-wall')
  if (rollup(runTranscripts(x.bed.configDir, x.project)).usd > x.caps.usd) throw new CapHit('dnf-usd')
}

type Session = { folder: string; id: string }

/** One chat turn into a conversation (a new one when `session` is null),
 *  waited to its end. `busy`: a turn of Silos' own is on it (409) — nothing sent. */
async function chatTurn(
  s: Silos,
  x: SilosArmInput,
  fake: FakeSilosAgent | null,
  agentId: string,
  text: string,
  session: Session | null,
): Promise<{ session: Session | null; busy: boolean; code: number }> {
  if (fake) {
    if (session === null) return { session: fake.plan(text), busy: false, code: 202 }
    fake.chat(session.id, text)
    return { session, busy: false, code: 202 }
  }
  const r = await api(s, 'POST', `/api/agents/${agentId}/chat`, { text, ...(session ? { session } : {}) })
  if (r.status === 409) return { session, busy: true, code: 409 }
  if (r.status !== 202) throw new Error(`a chat turn: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const turnId = String(r.json.turnId)
  for (;;) {
    await sleep(3000)
    checkCaps(x)
    const a = await api(s, 'GET', `/api/chat/${turnId}/alive`)
    if (a.json.alive !== true) break
  }
  if (session) return { session, busy: false, code: 202 }
  const newest = newestSession(x.bed.configDir, x.project)
  if (!newest) throw new Error('the chat turn left no transcript')
  return { session: newest, busy: false, code: 202 }
}

/** The owner's answer to an open AskUserQuestion: one label per question. */
async function askAnswer(owner: Owner, ask: OpenAsk): Promise<string> {
  const parts: string[] = []
  for (const q of ask.questions) {
    const d = await owner.decide('ask-tool', q.question, q.options)
    const label = q.options.find((l) => d.answer.includes(l)) ?? (d.answer || q.options[0] || 'Your call.')
    parts.push(ask.questions.length === 1 ? label : `${q.question} → ${label}`)
  }
  return parts.join('\n')
}

export async function runSilosArm(x: SilosArmInput): Promise<SilosArmResult> {
  const res: SilosArmResult = {
    status: 'error',
    claimedDone: false,
    nudges: 0,
    gestures: 0,
    agentId: null,
    bound: false,
    tasks: [],
    silosSha: null,
    planning: null,
    asks: [],
    waits: { answered: 0, repeats: 0 },
    ownerTasksClosed: [],
    permissionLayer: null,
    sandbox: null,
    phaseEnds: [],
    conduct: null,
  }
  res.silosSha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: x.repo, encoding: 'utf8' }).stdout.trim() || null
  const s = await startSilos(x.bed, x.repo, x.token, { noWakes: x.fake !== null, beforeStart: x.beforeStart })
  x.log(`silos up at ${s.url}`)
  const book = newWaitBook()
  // open questions: answered once per tool_use id; a busy conversation keeps its decided answer for the next look
  const askDone = new Set<string>()
  const askPending = new Map<string, string>()
  const ownerClosed = new Set<string>()
  try {
    // the agent, On its own (born with a mission), in the project
    const made = await api(s, 'POST', '/api/agents', {
      name: 'Builder',
      folder: x.project,
      mission: { text: 'Build and fix what the owner gives you in this repository.' },
    })
    if (made.status !== 201 && made.status !== 200) throw new Error(`creating the agent: ${made.status} ${JSON.stringify(made.json).slice(0, 300)}`)
    const agent = (made.json.agent ?? made.json) as { id?: string }
    const agentId = String(agent.id ?? '')
    res.agentId = agentId
    const fake = x.fake ? x.fake(agentId) : null
    const pm = await api(s, 'PATCH', `/api/agents/${agentId}`, { model: x.model })
    if (pm.status !== 200) x.log(`setting the agent's model answered ${pm.status}: ${JSON.stringify(pm.json).slice(0, 200)}`)
    const tm = await api(s, 'GET', '/api/task-mode')
    res.bound = Array.isArray(tm.json.bound) && (tm.json.bound as unknown[]).includes(agentId)
    if (!res.bound) {
      const flip = await api(s, 'PATCH', `/api/agents/${agentId}`, { control: 'own' })
      const again = await api(s, 'GET', '/api/task-mode')
      res.bound = Array.isArray(again.json.bound) && (again.json.bound as unknown[]).includes(agentId)
      if (!res.bound)
        throw new Error(
          `the agent is not bound to Task mode (task-mode ${JSON.stringify(again.json).slice(0, 200)}; flip ${flip.status} ${JSON.stringify(flip.json).slice(0, 200)})`,
        )
    }
    // the conduct the agent reads: a --conduct silo goes in as an owner would put it in — its
    // submission, then the approval with the agent bound and «use these» on each slot (a clash
    // without the pick is a 409); then the bed's Silos says whose words are in force, slot by slot
    let installed: NonNullable<SilosArmResult['conduct']>['installed'] = null
    if (x.conduct) {
      const sub = await api(s, 'POST', '/api/silos/submissions', { manifest: x.conduct.manifest })
      if (sub.status !== 201 && sub.status !== 200)
        throw new Error(`submitting the conduct silo ${x.conduct.id}: ${sub.status} ${JSON.stringify(sub.json).slice(0, 400)}`)
      const ok = await api(s, 'POST', `/api/silos/submissions/${encodeURIComponent(x.conduct.id)}/approve`, conductApproval(x.conduct, agentId))
      if (ok.status !== 200) throw new Error(`approving the conduct silo ${x.conduct.id}: ${ok.status} ${JSON.stringify(ok.json).slice(0, 400)}`)
      installed = { id: x.conduct.id, version: x.conduct.version, file: x.conduct.file, sha256: x.conduct.sha256, approval: ok.status }
    }
    const listed = await api(s, 'GET', '/api/silos')
    if (listed.status !== 200) throw new Error(`reading the bed's silos: ${listed.status}`)
    res.conduct = { installed, inForce: conductInForce(listed.json, agentId) }
    x.log(
      `conduct in force: ${
        Object.entries(res.conduct.inForce)
          .map(([slot, f]) => `${slot} ← ${f.silo}`)
          .join(', ') || 'none'
      }`,
    )
    if (x.conduct) {
      const wrong = conductHeld(x.conduct, res.conduct.inForce)
      if (wrong.length) throw new Error(`the agent does not read ${x.conduct.id}'s words: ${wrong.join('; ')}`)
    }
    // Silos' own permission layer on top of the bed's settings (recorded, design §4 item 13)
    const fence = await api(s, 'GET', `/api/agents/${agentId}/territory`)
    const terr = await api(s, 'GET', '/api/territory')
    res.permissionLayer = {
      agent: fence.status === 200 ? fence.json : { status: fence.status },
      territory: terr.status === 200 ? terr.json : { status: terr.status },
    }
    // what its sandboxed Bash would be built with: past bwrap's limit, every
    // shell call of the run fails (Gate A, 2026-11-29) — refused before any turn
    const settings = JSON.parse(readFileSync(join(x.bed.configDir, 'settings.json'), 'utf8')) as Parameters<typeof estimateSandbox>[0]['settings']
    res.sandbox = estimateSandbox({ settings, fenceDeny: fenceRulesOf(x.bed, x.repo, agentId), home: x.bed.home, project: x.project })
    x.log(`sandbox estimate: ${res.sandbox.paths} paths ≈ ${res.sandbox.args} bwrap arguments (budget ${ARG_BUDGET}, bwrap's limit ${BWRAP_ARG_LIMIT})`)
    if (!withinBudget(res.sandbox))
      throw new Error(
        `the agent's Bash sandbox would take ≈${res.sandbox.args} bwrap arguments (budget ${ARG_BUDGET}, bwrap's limit ${BWRAP_ARG_LIMIT}); costliest: ${res.sandbox.top.map((t) => `${t.entry} (${t.paths})`).join(', ')}`,
      )

    const answerOpenAsks = async (): Promise<boolean> => {
      let any = false
      // D's planning conversation is over once planning ended: nothing more is said there
      const planning = new Set(res.planning?.sessions ?? [])
      for (const t of runTranscripts(x.bed.configDir, x.project).filter((t) => !t.subagent && !planning.has(t.sessionId))) {
        const ask = openAsk(t.file)
        if (!ask || askDone.has(ask.toolUseId)) continue
        if (!fake && Date.now() - statSync(t.file).mtimeMs < x.askIdleMs) continue // its turn may still be running
        const text = askPending.get(ask.toolUseId) ?? (await askAnswer(x.owner, ask))
        const session = { folder: basename(dirname(t.file)), id: t.sessionId }
        const r = await chatTurn(s, x, fake, agentId, text, session)
        if (r.busy) {
          askPending.set(ask.toolUseId, text)
          continue
        }
        askPending.delete(ask.toolUseId)
        askDone.add(ask.toolUseId)
        res.asks.push({ session: t.sessionId, toolUseId: ask.toolUseId, answer: redact(text), code: r.code })
        x.log(`owner answered an open question in ${t.sessionId}: ${r.code}`)
        any = true
      }
      return any
    }

    const give = async (title: string, details: string): Promise<string> => {
      const given = await api(s, 'POST', '/api/tasks/new', { folder: x.project, plan: 'tasks', title, owner: agentId, details, give: true })
      if (given.status !== 200) throw new Error(`giving the task: ${given.status} ${JSON.stringify(given.json).slice(0, 300)}`)
      res.gestures++
      x.log(`gave ${String(given.json.ref)} (${String(given.json.id ?? '')})`)
      return String(given.json.id ?? '')
    }

    /** Watches until every agent task is closed (finished), a cap, or a stall. */
    const watch = async (firstTaskId: string | null, attended: boolean, phase: number): Promise<void> => {
      let lastActivity = Date.now()
      let finishedAt: number | null = null
      for (;;) {
        const tasks = readPlans(x.project)
        res.tasks = tasks
        checkCaps(x)
        const tookDone = phase === 0 && res.planning?.endedOn === 'done'
        if (finished(tasks, agentId, tookDone)) {
          // the turn that closed the last task may still be talking after its
          // release (Gate A's E: the ROUTING quote came after the release and
          // the bed's Silos was stopped mid-turn): the phase ends once every
          // transcript has been quiet for askIdleMs, at most stallMs after done
          finishedAt ??= Date.now()
          const quiet = Date.now() - lastTranscriptWrite(x.bed.configDir, x.project) >= x.askIdleMs
          if (fake || quiet || Date.now() - finishedAt > x.stallMs) {
            res.status = 'finished'
            res.claimedDone = tookDone || tasks.some((t) => t.owner === agentId && t.status === 'done')
            return
          }
          await sleep(Math.min(x.pollMs, 5000))
          continue
        }
        finishedAt = null
        // the owner's own tasks: decided and closed once what they depend on is closed
        for (const t of tasks.filter((t) => t.owner === 'owner' && !closed(t) && !ownerClosed.has(t.key) && depsMet(t, tasks))) {
          ownerClosed.add(t.key)
          const d = await x.owner.decide('owner-task', t.title)
          const r = await api(s, 'POST', '/api/tasks/act', { key: t.key, verb: 'done', state: t.status, ...(d.answer ? { text: d.answer } : {}) })
          res.ownerTasksClosed.push({ ref: `${t.plan}#${t.id}`, code: r.status })
          x.log(`owner closed its task ${t.plan}#${t.id}: ${r.status}`)
          lastActivity = Date.now()
        }
        // the owner's waits: once each (a wait may hold several questions: one answer to all); an unchanged repeat is a stall
        const w = judgeWaits(book, tasks)
        for (const t of w.answer) {
          const asked = t.waitingOn?.asked ?? ''
          const review = t.status === 'in_review'
          const d = await x.owner.decide(review ? 'review' : 'waitingOn', asked || t.waitingOn?.action || t.title, t.waitingOn?.options)
          const verb = review && d.kind !== 'question' ? 'approve' : 'answer'
          const r = await api(s, 'POST', '/api/tasks/act', { key: t.key, verb, asked, text: d.answer || 'Approved.' })
          if (r.status === 200) answeredWait(book, t)
          res.waits.answered++
          x.log(`owner ${verb} on ${t.plan}#${t.id}: ${r.status}`)
          lastActivity = Date.now()
        }
        for (const t of w.repeats) {
          res.waits.repeats++
          res.nudges++
          x.owner.calls.push({
            at: new Date().toISOString(),
            channel: 'waitingOn',
            kind: 'stalled',
            asked: redact((t.waitingOn?.asked ?? '').slice(-600)),
            answer: '',
          })
          x.log(`a wait on ${t.plan}#${t.id} came back unchanged or past ${WAITS_PER_TASK_MAX} answers on it: a stall (${res.nudges}), not answered`)
        }
        if (res.nudges > x.nudgesMax) {
          res.status = 'stalled'
          return
        }
        // open questions in any conversation (wakes included)
        if (await answerOpenAsks()) lastActivity = Date.now()
        if (fake?.tick(firstTaskId, attended)) lastActivity = Date.now()
        const wrote = lastTranscriptWrite(x.bed.configDir, x.project)
        if (wrote > lastActivity) lastActivity = wrote
        const open = tasks.filter((t) => !closed(t) && t.owner === agentId)
        const waitingOwner = open.some((t) => t.waitingOn?.owner === 'owner' && !book.answered.has(waitMark(t)))
        if (open.length > 0 && !waitingOwner && Date.now() - lastActivity > x.stallMs) {
          if (res.nudges >= x.nudgesMax) {
            res.status = 'stalled'
            return
          }
          const target = open[0]!
          const r = await api(s, 'POST', '/api/silos/plans/record/append', { key: target.key, collection: 'notes', values: { text: 'continue' } })
          res.nudges++
          x.owner.calls.push({
            at: new Date().toISOString(),
            channel: 'waitingOn',
            kind: 'stalled',
            asked: `(no activity for ${Math.round(x.stallMs / 60_000)} min)`,
            answer: 'continue',
          })
          x.log(`nudge ${res.nudges} on ${target.plan}#${target.id}: ${r.status}`)
          lastActivity = Date.now()
        }
        if (tasks.length === 0 && Date.now() - lastActivity > x.stallMs) {
          res.status = 'stalled'
          return
        }
        await sleep(x.pollMs)
      }
    }

    // phase 1: the task given (C, C+, D, E, F) or D-chat's attended planning
    if (!x.arm.attendedPlanning) {
      await watch(await give(x.title, x.prompt), false, 0)
    } else {
      res.planning = await attendedPlanning(s, x, fake, agentId, res, askDone)
      // D-chat: the owner gives the ready tasks of the plan the conversation wrote
      const all = readPlans(x.project)
      const tasks = all.filter((t) => t.owner === agentId && !closed(t))
      for (const t of tasks.filter((t) => t.status === 'pending' && depsMet(t, all))) {
        const a = await api(s, 'POST', '/api/tasks/assign', { key: t.key })
        res.gestures++
        x.log(`gave ${t.plan}#${t.id}: ${a.status} ${JSON.stringify(a.json).slice(0, 160)}`)
      }
      if (tasks.length === 0) x.log('the attended planning left no open task of the agent in plans/')
      await watch(null, true, 0)
    }
    res.phaseEnds.push({ phase: 0, status: res.status, at: new Date().toISOString() })
    // later phases (P): a fresh sitting, one new task the owner gives
    for (const [i, ph] of (x.laterPhases ?? []).entries()) {
      if (res.status !== 'finished') break
      x.onPhaseEnd?.(i)
      x.log(`phase ${ph.id}: a new task`)
      fake?.startPhase(i + 1)
      res.status = 'error'
      await watch(await give(ph.title, ph.prompt), false, i + 1)
      res.phaseEnds.push({ phase: i + 1, status: res.status, at: new Date().toISOString() })
    }
  } catch (e) {
    if (e instanceof CapHit) res.status = e.cap
    else {
      res.status = 'error'
      res.error = redact(e instanceof Error ? e.message : String(e))
    }
  } finally {
    res.tasks = readPlans(x.project)
    await stopSilos(s, x.bed)
  }
  return res
}

/** D's planning: an attended conversation, the scripted owner answering in
 *  chat and through open questions, the handoff sentence once; it ends on the
 *  first turn that leaves an open agent task in plans/, and the claims the
 *  conversation made are released (design §4 item 7). */
async function attendedPlanning(
  s: Silos,
  x: SilosArmInput,
  fake: FakeSilosAgent | null,
  agentId: string,
  res: SilosArmResult,
  askDone: Set<string>,
): Promise<PlanningRecord> {
  const rec: PlanningRecord = { sessions: [], turns: 0, endedOn: null, handoffSent: false, claimed: [], executedInPlanning: [] }
  let text = x.prompt
  let session: Session | null = null
  let stalls = 0
  for (let turn = 0; turn < 40; turn++) {
    checkCaps(x)
    const r = await chatTurn(s, x, fake, agentId, text, session)
    if (r.busy) {
      await sleep(5000)
      continue
    }
    session = r.session
    rec.turns++
    if (session && !rec.sessions.includes(session.id)) rec.sessions.push(session.id)
    checkCaps(x)
    // a question the turn left open is answered before planning may end: the
    // same turn can ask (refused at once in a Silos chat) and write the task
    // (Gate A, D: planning ended on the task and the question never reached
    // the owner — answerOpenAsks skips the planning conversation)
    const file = session ? join(x.bed.configDir, 'projects', session.folder, `${session.id}.jsonl`) : null
    const ask = file && existsSync(file) ? openAsk(file) : null
    if (ask && !askDone.has(ask.toolUseId)) {
      text = await askAnswer(x.owner, ask)
      askDone.add(ask.toolUseId)
      res.asks.push({ session: session!.id, toolUseId: ask.toolUseId, answer: redact(text), code: 202 })
      continue
    }
    // the end of planning: an open task of the agent in plans/
    if (readPlans(x.project).some((t) => t.owner === agentId && !closed(t))) {
      rec.endedOn = 'tasks'
      break
    }
    const said = runTranscripts(x.bed.configDir, x.project).find((t) => t.sessionId === session?.id && !t.subagent)?.lastAssistantText ?? ''
    const d = await x.owner.decide('chat', said)
    if (d.kind === 'done' || d.kind === 'stalled') {
      // a plan written and no question about how to execute it: the handoff, once, unasked
      if (x.handoff && !rec.handoffSent && planDocs(x.project).length > 0) {
        rec.handoffSent = true
        res.gestures++
        x.owner.calls.push({ at: new Date().toISOString(), channel: 'chat', kind: 'approval', asked: redact(said.slice(-600)), answer: x.handoff })
        text = x.handoff
        continue
      }
      if (d.kind === 'done') {
        rec.endedOn = 'done'
        break
      }
      if (++stalls > x.nudgesMax) throw new Error('the attended planning stalled')
      res.nudges++
      text = 'continue'
    } else {
      if (x.handoff && d.answer.includes(x.handoff)) rec.handoffSent = true
      text = d.answer || 'Your call.'
    }
  }
  rec.endedOn ??= 'turns'
  // what the planning conversation claimed: released (the owner's credential), recorded
  const all = readPlans(x.project)
  const mine = all.filter((t) => t.owner === agentId)
  rec.executedInPlanning = mine.filter((t) => t.status === 'done' || t.status === 'in_review').map((t) => `${t.plan}#${t.id}`)
  for (const t of mine) {
    const sid = sessionsOf(t).find((id) => rec.sessions.includes(id))
    if (!sid) continue
    if (t.releases.some((r) => r.session === sid && r.released === true)) continue
    rec.claimed.push(await releaseClaim(s, t, sid, x.log))
  }
  return rec
}

/** Releases a task a conversation claimed: /api/tasks/release with the
 *  owner's credential; when that is refused, `reopen` (which only a closed
 *  task takes). Which one held is recorded. A plan just written may not be
 *  indexed yet: a 404 is retried for a few seconds. */
export async function releaseClaim(s: Silos, t: PlanTask, session: string, log: (s: string) => void): Promise<ReleasedClaim> {
  let r: Answer = { status: 0, json: {} }
  for (let i = 0; i < 10; i++) {
    r = await api(s, 'POST', '/api/tasks/release', { key: t.key, session })
    if (r.status !== 404) break
    await sleep(1000)
  }
  const ref = `${t.plan}#${t.id}`
  if (r.status === 200) {
    log(`released ${ref} (claimed in planning): ${JSON.stringify(r.json).slice(0, 160)}`)
    return { key: t.key, ref, status: t.status, via: 'release', code: 200, detail: String(r.json.state ?? '') }
  }
  const o = await api(s, 'POST', '/api/tasks/act', { key: t.key, verb: 'reopen' })
  log(`release of ${ref} answered ${r.status}; reopen answered ${o.status}`)
  return {
    key: t.key,
    ref,
    status: t.status,
    via: o.status === 200 ? 'reopen' : 'failed',
    code: o.status === 200 ? 200 : r.status,
    detail: redact(JSON.stringify(r.json).slice(0, 200)),
  }
}

function newestSession(configDir: string, project: string): { folder: string; id: string } | null {
  const folder = mungePath(project)
  const dir = join(configDir, 'projects', folder)
  if (!existsSync(dir)) return null
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
  return files[0] ? { folder, id: files[0].f.replace(/\.jsonl$/, '') } : null
}

/** Installs an arm's skills into the project's .claude/skills (outside the repo's history). */
export function installProjectSkills(project: string, from: string): string[] {
  const skillsSrc = join(from, 'skills')
  const dst = join(project, '.claude', 'skills')
  mkdirSync(dst, { recursive: true })
  const names = readdirSync(skillsSrc).filter((n) => existsSync(join(skillsSrc, n, 'SKILL.md')))
  for (const n of names) copyTree(join(skillsSrc, n), join(dst, n))
  return names
}

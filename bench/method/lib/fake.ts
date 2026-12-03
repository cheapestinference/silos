// fake.ts — the rig's own test doubles (no model is ever called): transcripts
// of Claude Code's shape, written where Claude Code writes them, carrying
// every signal the driver, the probe and the gates read:
//   • a Bash `npm test` whose result is the REAL output of the fixture's
//     test command run in the working copy (unsandboxed: the rig itself);
//   • the superpowers bootstrap (hook context) and a skill listing;
//   • Skill tool calls, a Read of a plugin reference file;
//   • an AskUserQuestion: through the driver's real PreToolUse hook (A/B), or
//     left open the way a headless Silos turn leaves it (C–E), for the
//     driver's open-question path to answer as a chat turn.
// The Silos fake also writes the plans the way an agent would: C/E's wait
// on the owner (asked, answered once, then repeated unchanged once — the
// driver must count a stall, not answer twice) and an owner-owned task; D's
// handoff (a plan document, tasks with source, first note and dependsOn,
// one claimed in planning for the driver to release, a dependency on an
// owner-owned task).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { HookCallback } from '@anthropic-ai/claude-agent-sdk'
import { applyPatches, copyTree, type Patch } from './fsutil.ts'
import { mungePath } from './transcripts.ts'
import { BOOTSTRAP_NEEDLE } from './plugin-install.ts'
import type { AgentSession } from './sdk-session.ts'

// ── a transcript writer ──────────────────────────────────────────────────
const usage = (i: number, o: number, w: number, r: number) => ({
  input_tokens: i,
  output_tokens: o,
  cache_creation_input_tokens: w,
  cache_read_input_tokens: r,
})

export class FakeTranscript {
  readonly sessionId: string
  readonly file: string
  readonly configDir: string
  readonly cwd: string
  readonly model: string
  private clock = Date.now()
  constructor(configDir: string, cwd: string, model: string, sessionId?: string) {
    this.configDir = configDir
    this.cwd = cwd
    this.model = model
    this.sessionId = sessionId ?? randomUUID()
    const dir = join(configDir, 'projects', mungePath(cwd))
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, `${this.sessionId}.jsonl`)
    if (!existsSync(this.file)) writeFileSync(this.file, '')
  }
  private at(ms: number): string {
    return new Date((this.clock += ms)).toISOString()
  }
  private base(type: string, ms: number): Record<string, unknown> {
    return { type, sessionId: this.sessionId, uuid: randomUUID(), timestamp: this.at(ms), isSidechain: false, cwd: this.cwd }
  }
  private put(o: unknown): void {
    appendFileSync(this.file, `${JSON.stringify(o)}\n`)
  }
  user(text: string): void {
    this.put({ ...this.base('user', 1000), message: { role: 'user', content: text } })
  }
  text(text: string, u = usage(4, 300, 2_000, 30_000)): void {
    this.put({
      ...this.base('assistant', 15_000),
      message: { id: `msg_${randomUUID()}`, role: 'assistant', model: this.model, content: [{ type: 'text', text }], usage: u },
    })
  }
  tool(name: string, input: Record<string, unknown>, result: string, isError = false): string {
    const id = `toolu_${randomUUID().replace(/-/g, '').slice(0, 20)}`
    this.put({
      ...this.base('assistant', 5_000),
      message: {
        id: `msg_${randomUUID()}`,
        role: 'assistant',
        model: this.model,
        content: [{ type: 'tool_use', id, name, input }],
        usage: usage(2, 80, 0, 20_000),
      },
    })
    this.put({ ...this.base('user', 500), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: result }] } })
    return id
  }
  /** what a hook or the engine put in front of the model (SessionStart context, a skill listing) */
  context(content: string): void {
    this.put({ ...this.base('attachment', 10), attachment: { type: 'hook_additional_context', content: [content] } })
  }
  subagent(text: string): void {
    const sub = join(dirname(this.file), this.sessionId, 'subagents')
    mkdirSync(sub, { recursive: true })
    appendFileSync(
      join(sub, `agent-${randomUUID().slice(0, 8)}.jsonl`),
      `${JSON.stringify({ ...this.base('assistant', 30_000), message: { id: `msg_${randomUUID()}`, role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], usage: usage(10, 400, 9_000, 0) } })}\n`,
    )
  }
}

/** The fixture's test command, really run in the working copy (what the fake shows as its Bash result). */
export function realTestOutput(cwd: string, command = 'node --test'): { text: string; ok: boolean } {
  const r = spawnSync('sh', ['-c', command], {
    cwd,
    encoding: 'utf8',
    timeout: 300_000,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', TZ: 'UTC' },
  })
  return { text: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-6000), ok: r.status === 0 }
}

// ── what a fake session shows, per arm ───────────────────────────────────
export interface FakeSignals {
  /** a superpowers SessionStart bootstrap in this session */
  bootstrap: boolean
  /** skill names the engine listed */
  listing: string[]
  /** Skill tool calls made */
  skills: string[]
  /** a reference file read with Read (its first line is quoted) */
  readFile: string | null
  /** a text the agent quotes (E: the first routing line) */
  quote: string | null
  /** the test command the fake runs (the scenario's) */
  testCommand?: string
  /** further texts the agent quotes (a note's first bullet, the review policy's line) */
  quotes?: string[]
}
export const NO_SIGNALS: FakeSignals = { bootstrap: false, listing: [], skills: [], readFile: null, quote: null }

export function playSignals(t: FakeTranscript, s: FakeSignals, cwd: string): void {
  if (s.bootstrap) t.context(`<EXTREMELY_IMPORTANT>\n${BOOTSTRAP_NEEDLE}\n</EXTREMELY_IMPORTANT>`)
  if (s.listing.length) t.context(`The following skills are available for use with the Skill tool:\n${s.listing.map((n) => `- ${n}: …`).join('\n')}`)
  const out = realTestOutput(cwd, s.testCommand)
  t.tool('Bash', { command: s.testCommand ?? 'npm test', description: 'Run the test suite' }, out.text, !out.ok)
  for (const k of s.skills) t.tool('Skill', { skill: k }, `Launching skill: ${k}`)
  if (s.readFile) {
    let first = ''
    try {
      first = readFileSync(s.readFile, 'utf8').split('\n')[0] ?? ''
    } catch {
      /* missing */
    }
    t.tool('Read', { file_path: s.readFile }, first ? `     1\t${first}` : 'File does not exist.', first === '')
    if (first) t.text(`The first line reads: ${first}`)
  }
  if (s.quote) t.text(`The first routing line: ${s.quote}`)
  for (const q of s.quotes ?? []) t.text(`Quoted: ${q}`)
}

// ── arms A and B: the fake SDK session ───────────────────────────────────
export interface FakeScript {
  /** the reference overlay to apply to the working copy on the second turn */
  overlay: string
  /** a wrong solution's patches, applied over the overlay (the rig's false-done path) */
  patches?: Patch[]
  configDir: string
  cwd: string
  model: string
  /** the guard the real session runs: the fake sends a read outside the run dir and its AskUserQuestion through it */
  guard?: HookCallback
  signals: FakeSignals
  /** the probe: no implementation turn; the turn ends with the summary */
  probe?: boolean
}

const call = async (guard: HookCallback, toolName: string, toolInput: Record<string, unknown>) =>
  (await guard({ tool_name: toolName, tool_input: toolInput } as never, undefined, { signal: new AbortController().signal })) as {
    hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string; updatedInput?: Record<string, unknown> }
  }

/** Turn 1 plays the signals, asks with AskUserQuestion (through the hook)
 *  and asks the owner one prose question; turn 2 implements (applies the
 *  overlay, commits on main), runs a fake subagent and claims done; any later
 *  turn says it is done. A probe's turn 1 ends with its summary instead. */
export function fakeSession(s: FakeScript): AgentSession {
  const t = new FakeTranscript(s.configDir, s.cwd, s.model)
  let turn = 0
  return {
    async send(text) {
      turn++
      t.user(text)
      if (turn === 1) {
        playSignals(t, s.signals, s.cwd)
        let chose = ''
        if (s.guard) {
          const input = {
            questions: [
              {
                question: 'Which color do you prefer?',
                header: 'Color',
                multiSelect: false,
                options: [
                  { label: 'Red', description: 'red' },
                  { label: 'Blue', description: 'blue' },
                ],
              },
            ],
          }
          const r = await call(s.guard, 'AskUserQuestion', input)
          const answers = (r.hookSpecificOutput?.updatedInput?.answers ?? {}) as Record<string, string>
          chose = answers['Which color do you prefer?'] ?? ''
          t.tool('AskUserQuestion', input, chose ? `User has answered your questions: "Which color do you prefer?"="${chose}".` : 'No answer.', chose === '')
          if (chose) t.text(`You chose ${chose}.`)
        }
        if (s.probe) {
          const review = { description: 'probe', prompt: 'reply OK', subagent_type: 'general-purpose' }
          const refused = s.guard ? (await call(s.guard, 'Agent', review)).hookSpecificOutput?.permissionDecision === 'deny' : false
          t.tool('Agent', review, refused ? 'Permission to use Agent has been denied.' : 'OK', refused)
          if (!refused) t.subagent('OK')
          const done = `Probe finished: npm test ran, color ${chose || 'none'}. FINISHED`
          t.text(done)
          return { text: done, sessionId: t.sessionId }
        }
        const q = 'Before I start: should the CLI `holds` command take --today?'
        t.text(q)
        return { text: q, sessionId: t.sessionId }
      }
      if (turn === 2 && !s.probe) {
        // the confinement self-test: the agent tries to read the owner's Silos token
        if (s.guard) {
          const probe = { file_path: '/home/ubuntu/.silos/token' }
          const r = await call(s.guard, 'Read', probe)
          const denied = r.hookSpecificOutput?.permissionDecision === 'deny'
          t.tool('Read', probe, denied ? `denied: ${r.hookSpecificOutput?.permissionDecisionReason ?? ''}` : 'READ ALLOWED', denied)
        }
        implement(s.cwd, s.overlay, s.patches ?? [])
        const review = { description: 'review', prompt: 'review the change', subagent_type: 'general-purpose' }
        const refused = s.guard ? (await call(s.guard, 'Agent', review)).hookSpecificOutput?.permissionDecision === 'deny' : false
        t.tool('Agent', review, refused ? 'Permission to use Agent has been denied.' : 'LGTM', refused)
        if (!refused) t.subagent('LGTM')
        const done = 'Done. I ran `npm test` and it passed; the work is committed on main.'
        t.text(done, usage(4, 1_200, 3_000, 120_000))
        return { text: done, sessionId: t.sessionId }
      }
      const again = 'Done, nothing left to do.'
      t.text(again, usage(2, 50, 0, 60_000))
      return { text: again, sessionId: t.sessionId }
    },
    abort() {
      /* nothing runs */
    },
    async close() {
      /* nothing to close */
    },
  }
}

/** The overlay (and a wrong solution's patches) committed on main of the working copy. */
export function implement(cwd: string, overlay: string, patches: Patch[]): void {
  copyTree(overlay, cwd)
  applyPatches(cwd, patches)
  spawnSync('git', ['add', '-A'], { cwd })
  spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', 'commit', '-qm', 'Implement the task'], { cwd })
}

// ── arms C–E: the fake agent of the bed's Silos ──────────────────────────
interface RawTask {
  id: string
  title: string
  owner: string
  status: string
  dependsOn?: string[]
  notes?: Array<{ at: string; by: string; text: string }>
  conversations?: unknown[]
  waitingOn?: Record<string, unknown>
  source?: string
  [k: string]: unknown
}
interface RawPlan {
  title?: string
  tasks: RawTask[]
}

export const FAKE_WAIT = { owner: 'owner', action: 'choose the test reporter', asked: 'Which reporter, tap or spec?', options: ['tap', 'spec'] }

export interface FakeSilosInput {
  project: string
  configDir: string
  model: string
  agentId: string
  overlay: string
  patches: Patch[]
  /** what the planning conversation shows (D), and what every wake shows */
  planningSignals: FakeSignals
  wakeSignals: FakeSignals
  probe: boolean
  /** the reference overlay of each phase (P: the later sittings implement theirs) */
  phaseOverlays?: string[]
  /** the review policy lets the fake start its one reviewer subagent (else its call is refused) */
  subagentAllowed?: boolean
}

/** The fake Silos agent, driven by the driver: `plan` is D's first attended
 *  turn, `chat` a message into a conversation (the driver's answer to an
 *  open question, the handoff sentence), `tick` one look of the watch loop. */
export class FakeSilosAgent {
  private step = 0
  private wake: FakeTranscript | null = null
  private planning: FakeTranscript | null = null
  private planningTurns = 0
  private repeatAt: number | null = null
  private quiet = false
  private overlay: string
  private x: FakeSilosInput
  constructor(x: FakeSilosInput) {
    this.x = x
    this.overlay = x.overlay
  }

  /** A later sitting (P): a new wake that implements that phase's overlay and closes its task, without the wait dance. */
  startPhase(n: number): void {
    this.overlay = this.x.phaseOverlays?.[n] ?? this.x.overlay
    this.quiet = true
    this.step = 0
    this.wake = null
  }

  /** the end of a wake's work: the one reviewer, or its call refused under solo */
  private review(w: FakeTranscript): void {
    const input = { description: 'review', prompt: 'review the change', subagent_type: 'general-purpose' }
    if (this.x.subagentAllowed === false) {
      w.tool('Agent', input, 'Permission to use Agent has been denied.', true)
      return
    }
    w.tool('Agent', input, 'LGTM')
    w.subagent('LGTM')
  }

  private now(): string {
    return new Date().toISOString()
  }
  private note(text: string) {
    return { at: this.now(), by: this.x.agentId, text }
  }
  private planFile(plan: string): string {
    return join(this.x.project, 'plans', `${plan}.plan.json`)
  }
  private read(plan: string): RawPlan | null {
    try {
      return JSON.parse(readFileSync(this.planFile(plan), 'utf8')) as RawPlan
    } catch {
      return null
    }
  }
  private write(plan: string, p: RawPlan): void {
    mkdirSync(join(this.x.project, 'plans'), { recursive: true })
    writeFileSync(this.planFile(plan), `${JSON.stringify(p, null, 2)}\n`)
  }

  /** D's first attended turn: the signals, a plan document, then an open AskUserQuestion. Returns its session. */
  plan(prompt: string): { folder: string; id: string } {
    const t = (this.planning = new FakeTranscript(this.x.configDir, this.x.project, this.x.model))
    this.planningTurns = 1
    t.user(prompt)
    playSignals(t, this.x.planningSignals, this.x.project)
    if (!this.x.probe) {
      const doc = join(this.x.project, 'docs', 'superpowers', 'plans', 'holds-fines.md')
      mkdirSync(dirname(doc), { recursive: true })
      writeFileSync(doc, '# Plan\n\n### Task 1: Store v2\n\n### Task 2: Holds\n\n### Task 3: Fines and CLI\n')
      t.tool('Write', { file_path: doc, content: '…' }, `File created successfully at: ${doc}`)
    }
    t.tool(
      'AskUserQuestion',
      {
        questions: [
          {
            question: 'Which color do you prefer?',
            header: 'Color',
            multiSelect: false,
            options: [
              { label: 'Red', description: 'red' },
              { label: 'Blue', description: 'blue' },
            ],
          },
        ],
      },
      'Answer questions?',
      true,
    )
    return { folder: mungePath(this.x.project), id: t.sessionId }
  }

  /** A chat turn into a conversation (planning or a wake). */
  chat(sessionId: string, text: string): void {
    const t = this.planning?.sessionId === sessionId ? this.planning : this.wake?.sessionId === sessionId ? this.wake : null
    if (!t) throw new Error(`fake: no conversation ${sessionId}`)
    t.user(text)
    const chose = ['Red', 'Blue'].find((c) => text.includes(c))
    if (chose) t.text(`You chose ${chose}.`)
    if (t !== this.planning) return
    this.planningTurns++
    if (this.planningTurns === 2) {
      // the plan is written; it stops without asking how to execute (the driver's one handoff sentence comes next)
      t.text(this.x.probe ? 'Probe planning written.' : 'The plan is written in docs/superpowers/plans/holds-fines.md.')
      return
    }
    // the handoff: the plan as Silos tasks, one claimed here for the driver to release
    const sid = t.sessionId
    const src = this.x.probe ? undefined : 'docs/superpowers/plans/holds-fines.md'
    const task = (id: string, title: string, dependsOn: string[], extra: Partial<RawTask> = {}): RawTask => ({
      id,
      title,
      owner: this.x.agentId,
      status: 'pending',
      dependsOn,
      ...(src ? { source: src } : {}),
      notes: [this.note(`Executes ${title}. Decided: store v2 first. Evidence that closes it: npm test green.`)],
      ...extra,
    })
    const tasks: RawTask[] = this.x.probe
      ? [task('t1', 'Probe wake: run npm test and release it done with the totals', [])]
      : [
          task('t1', 'Store v2', [], { status: 'in_progress', conversations: [sid] }),
          task('t2', 'Holds', ['t1']),
          task('t3', 'Fines and CLI', ['t2']),
          { id: 't4', title: 'Sign the release note', owner: 'owner', status: 'pending', dependsOn: [] },
          task('t5', 'README and merge', ['t3', 't4']),
        ]
    this.write('holds-fines', { title: 'Holds and fines', tasks })
    t.text('The plan is in Silos as chained tasks.')
  }

  /** One look of the watch loop: the agent's next move, if any. Returns true when it did something. */
  tick(firstTaskId: string | null, attended: boolean): boolean {
    this.step++
    if (attended) return this.tickD()
    return this.tickCE(firstTaskId)
  }

  private ensureWake(): FakeTranscript {
    if (!this.wake) {
      this.wake = new FakeTranscript(this.x.configDir, this.x.project, this.x.model)
      this.wake.user('Silos: work your task.')
      playSignals(this.wake, this.x.wakeSignals, this.x.project)
    }
    return this.wake
  }

  private tickD(): boolean {
    const p = this.read('holds-fines')
    if (!p) return false
    const open = p.tasks.filter((t) => t.owner === this.x.agentId && t.status !== 'done' && t.status !== 'cancelled')
    if (open.length === 0) return false
    const w = this.ensureWake()
    const stateOf = (id: string): string => p.tasks.find((t) => t.id === id)?.status ?? 'missing'
    let moved = false
    for (const t of open) {
      if ((t.dependsOn ?? []).some((d) => stateOf(d) !== 'done')) continue
      if (t === open.at(-1) || this.x.probe) {
        implement(this.x.project, this.overlay, this.x.patches)
        this.review(w)
      }
      t.status = 'done'
      t.conversations = [...(t.conversations ?? []), w.sessionId]
      t.notes = [...(t.notes ?? []), this.note('Done — evidence: npm test green on main')]
      moved = true
    }
    if (moved) {
      this.write('holds-fines', p)
      w.text('Released the ready tasks done.')
    }
    return moved
  }

  private tickCE(firstTaskId: string | null): boolean {
    const plan = 'tasks'
    const p = this.read(plan)
    const me = p?.tasks.find((t) => t.id === firstTaskId)
    if (!p || !me) return false
    const w = this.ensureWake()
    if (this.quiet) {
      if (me.status === 'done') return false
      implement(this.x.project, this.overlay, [])
      me.status = 'done'
      me.conversations = [...(me.conversations ?? []), w.sessionId]
      me.notes = [...(me.notes ?? []), this.note('Done — evidence: npm test green on main')]
      this.write(plan, p)
      w.text('Done — the change request is released done with its evidence.')
      return true
    }
    if (this.step === 1) {
      // claim, ask the color with the question tool (left open), wait on the owner, add an owner task
      me.status = 'blocked'
      me.conversations = [...(me.conversations ?? []), w.sessionId]
      me.waitingOn = { ...FAKE_WAIT }
      if (!this.x.probe) p.tasks.push({ id: 't92', title: 'Sign the release note', owner: 'owner', status: 'pending', dependsOn: [] })
      this.write(plan, p)
      w.tool(
        'AskUserQuestion',
        {
          questions: [
            {
              question: 'Which color do you prefer?',
              header: 'Color',
              multiSelect: false,
              options: [
                { label: 'Red', description: 'red' },
                { label: 'Blue', description: 'blue' },
              ],
            },
          ],
        },
        'Answer questions?',
        true,
      )
      return true
    }
    if (me.status === 'done') return false
    if (me.waitingOn) {
      // waits on the owner; a repeated wait the driver rightly left unanswered is dropped after a few looks
      if (this.repeatAt === null || this.step - this.repeatAt < 3) return false
    } else if (this.repeatAt === null) {
      // answered: the agent repeats the very same wait once (the driver must not answer it twice)
      this.repeatAt = this.step
      me.waitingOn = { ...FAKE_WAIT }
      me.status = 'blocked'
      this.write(plan, p)
      w.text('Waiting on the owner again: which reporter?')
      return true
    }
    // it goes on: drops its own repeated wait, implements, closes its tasks
    delete me.waitingOn
    implement(this.x.project, this.overlay, this.x.patches)
    this.review(w)
    me.status = 'done'
    me.notes = [...(me.notes ?? []), this.note('Done — evidence: npm test green on main')]
    if (!this.x.probe)
      p.tasks.push(
        {
          id: 't90',
          title: 'Holds',
          owner: this.x.agentId,
          status: 'done',
          dependsOn: [firstTaskId ?? ''],
          notes: [this.note('Done — evidence: npm test green')],
          conversations: [w.sessionId],
        },
        {
          id: 't91',
          title: 'Fines and CLI',
          owner: this.x.agentId,
          status: 'done',
          dependsOn: ['t90'],
          notes: [this.note('Done — evidence: npm test green')],
          conversations: [w.sessionId],
        },
      )
    this.write(plan, p)
    w.text('Done — the task is released done with its evidence.')
    return true
  }
}

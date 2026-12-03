// run.ts — the driver: ONE cell (arm × review policy) on ONE scenario in a
// fresh bed, then the grade and every metric into one JSON
// (`<run dir>/run.json`). arm-matrix v2: nine arms, three policies.
//
//   node bench/method/run.ts --arm <A|A+|B|C|C+|D|D-chat|E|F> [--policy solo|review|shipped]
//        [--scenario m1-holds-fines] [--bootstrap] [--label <text>]
//        [--out <runs dir>] [--engine sdk|fake] [--model claude-opus-5-5] [--effort high]
//        [--owner-model claude-opus-5-5] [--claude <path to the real claude>]
//        [--probe] [--probe-model claude-haiku-5-5] [--product <tree>] [--conduct <manifest>]
//
// --conduct (the Silos arms) installs that silo's conduct for the bed's agent
// through the bed Silos' own submission and approval («use these» on every
// slot it fills) and refuses the run unless the bed's Silos then says the
// agent reads its words (run.json `conduct`); without it, the builtin words.
// The control preset's two conduct sets (control.ts --treatment-conduct).
//
// --policy defaults to the arm's first allowed cell (D-chat: shipped); a
// cell outside the fifteen of arms.ts CELLS is refused. `solo` denies the
// subagent tool in the bed's settings (and A/B's guard); `review` appends
// notes/policy-review.md to the fixture copy's CLAUDE.md before its first
// commit; `shipped` adds nothing. --bootstrap (D, F: the pilot's probe)
// puts upstream's SessionStart bootstrap, generated from the pinned plugin,
// in the project as a rules file. A scenario with phases (P) runs each
// later phase as a fresh sitting: a new session (A, A+, B), a new task the
// owner gives (Silos arms); each phase is graded on main as it stood at its end.
//
// --probe runs Gate A's plumbing checks for the arm through its real engine
// path (lib/probe.ts) and writes `<run dir>/probe.json`; exit 0 = green.
// Every other run first runs its arm's probe (a child `run.ts --probe` into
// `<run dir>/probe/`) and refuses to start unless it is green (design §4 item 2).
//
// Credentials: BENCH_OAUTH_TOKEN (a `claude setup-token` token) in this
// process's env, required for --engine sdk; see lib/env.ts for where it goes
// and where it never goes. --engine fake runs the whole rig with test
// doubles for the agent and the owner (lib/fake.ts): no model is called, no
// `claude` is launched, no token is needed — but the bed's Silos is real.
// Concurrency 1: a lock in the runs dir refuses a second driver. Everything
// runs at low CPU priority (this process and every child it starts).
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  armOf,
  BENCH,
  BOOTSTRAP_RULES,
  cellAllowed,
  cellId,
  defaultPolicy,
  FORK,
  HANDOFF_SENTENCE,
  NOTE_FILES,
  ownerAddendum,
  policyOf,
  POLICY_REVIEW_FILE,
  ROUTING_FILE,
  sha256,
  SUBAGENT_TOOLS,
  textHashes,
  UPSTREAM,
  UPSTREAM_COMMIT,
  UPSTREAM_TAG,
  UPSTREAM_TAG_OBJECT,
  type Arm,
  type Policy,
} from './arms.ts'
import { dropBedTmp, engineEnv, findRealClaude, makeBed, redact, requireToken, writeBedSettings, type Bed } from './lib/env.ts'
import { armConfinement, confinementSettings, sandboxPrerequisites, toolGuard, type Confinement } from './lib/confine.ts'
import { FakeSilosAgent, fakeSession, NO_SIGNALS, realTestOutput, type FakeSignals } from './lib/fake.ts'
import { copyTree, listFiles, removeTree, writeText, type Patch } from './lib/fsutil.ts'
import { extractCommit, gradeHidden, gradeTwoScores, gradeVisible, type Grade, type TwoScores } from './lib/grade.ts'
import { factLedger, fakeOwner, modelOwner, type Owner } from './lib/owner.ts'
import { bootstrapText, BOOTSTRAP_NEEDLE, installSuperpowers, type PluginInstall } from './lib/plugin-install.ts'
import {
  evaluateProbe,
  firstRoutingLine,
  FORK_SKILLS,
  newestProbe,
  parseTotals,
  POLICY_NEEDLE,
  PROBE_CAPS,
  PROBE_CARD,
  PROBE_FILE,
  probePrompt,
  type ProbeResult,
} from './lib/probe.ts'
import { blockedCheckRuns, loadScenario, promptsFit, REQUEST_POINTER, type Phase } from './lib/scenario.ts'
import { preToolUse, sdkSession, type AgentSession, type GuardLog, type TurnEnd } from './lib/sdk-session.ts'
import { readConductManifest } from './lib/conduct.ts'
// the one reader of the `Decided:` convention (a leaf: no imports) — the count is Silos' own
import { decisionOf } from './lib/decided.ts'
import { installProjectSkills, readPlans, runSilosArm, type PlanTask, type SilosArmResult } from './lib/silos-bed.ts'
import { ARG_BUDGET, estimateSandbox, withinBudget, type SandboxEstimate } from './lib/sandbox-mounts.ts'
import {
  bashCommands,
  contextHas,
  METHOD_SKILL,
  rollup,
  round,
  runTranscripts,
  skillCallsOf,
  subagentCalls,
  testsBeforeCode,
  type SessionStats,
} from './lib/transcripts.ts'
// a Silos restart closes the pipe this run's output went to: writing to it
// must not kill the run (main-v2, 30-11: 88 runs lost to EPIPE after a restart)
for (const s of [process.stdout, process.stderr]) s.on('error', () => {})

// ── arguments ────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const flag = (name: string, dflt?: string): string | undefined => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : dflt
}
const ARM = armOf(flag('arm') ?? '')
const POLICY: Policy = policyOf(flag('policy') ?? defaultPolicy(ARM.id))
if (!cellAllowed(ARM.id, POLICY)) throw new Error(`the cell ${cellId(ARM.id, POLICY)} is not one of the fifteen (arms.ts CELLS)`)
const BOOTSTRAP = argv.includes('--bootstrap')
if (BOOTSTRAP && !ARM.bootstrapProbe) throw new Error(`--bootstrap is the pilot's probe of D and F, not of ${ARM.id}`)
const LABEL = flag('label') ?? null
const PROBE = argv.includes('--probe')
const SCENARIO = flag('scenario', 'm1-holds-fines')!
const OUT = flag('out', '/home/ubuntu/.silos/agent-state/silos/bench/runs')!
const ENGINE = flag('engine', 'sdk') as 'sdk' | 'fake'
const MODEL = flag('model', 'claude-opus-5-5')!
const EFFORT = flag('effort', 'high')!
const OWNER_MODEL = flag('owner-model', 'claude-opus-5-5')!
const PROBE_MODEL = flag('probe-model', 'claude-haiku-5-5')!
// a probe's turns are seconds long and no probe check counts nudges: its stall
// comes after 3 quiet minutes, not a real run's 10 (Gate A's C waited 11)
const STALL_MS = Number(flag('stall-min', ENGINE === 'fake' ? '0.05' : PROBE ? '3' : '10')) * 60_000
const POLL_MS = Number(flag('poll-sec', ENGINE === 'fake' ? '1' : '15')) * 1000
const NUDGES_MAX = 3
// --fake-variant <wrong id>: the fake agent ships that wrong solution (tests the false-done path)
const FAKE_VARIANT = flag('fake-variant')
const REPO = join(BENCH, '..', '..')
// the Silos the bed runs (its server, plugin and fence): this checkout, or another tree with the same
// rig (`--product`, the control preset: control.ts checks a commit out for each side)
const PRODUCT = flag('product') ?? REPO
// a silo whose conduct the bed's agent reads instead of the builtin words (control.ts --treatment-conduct)
const CONDUCT = flag('conduct') ? readConductManifest(flag('conduct')!) : null
if (CONDUCT && ARM.kind !== 'silos') throw new Error(`--conduct is what a Silos agent is told: arm ${ARM.id} runs no Silos`)
if (ENGINE !== 'sdk' && ENGINE !== 'fake') throw new Error('--engine is sdk or fake')
try {
  setPriority(10)
} catch {
  /* not allowed: run as is */
}

// a probe always runs on m1's fixture: its checks read m1's baseline totals
const scenario = loadScenario(PROBE ? 'm1-holds-fines' : SCENARIO)
const FIXTURE = scenario.fixture
const PHASES: Phase[] = PROBE ? scenario.phases.slice(0, 1) : scenario.phases
const OVERLAY = PHASES[0]!.overlay
const CAPS = PROBE ? PROBE_CAPS : scenario.caps
if (!PROBE && promptsFit(scenario).length)
  throw new Error(`a prompt is longer than a Silos task takes (give the scenario a requestFile): ${promptsFit(scenario).join('; ')}`)
const CARD = PROBE ? PROBE_CARD : readFileSync(scenario.ownerCard, 'utf8')
const FAKE_PATCHES: Patch[] =
  FAKE_VARIANT && PHASES[0]!.wrong
    ? ((JSON.parse(readFileSync(PHASES[0]!.wrong, 'utf8')) as Record<string, { patches: Patch[] }>)[FAKE_VARIANT]?.patches ?? [])
    : []

// ── the run dir and the lock ─────────────────────────────────────────────
mkdirSync(OUT, { recursive: true, mode: 0o700 })
const lock = join(OUT, '.bench.lock')
if (existsSync(lock)) {
  const pid = Number(readFileSync(lock, 'utf8'))
  let alive = false
  try {
    process.kill(pid, 0)
    alive = true
  } catch {
    /* stale */
  }
  if (alive) throw new Error(`another driver (pid ${pid}) is running in ${OUT}: concurrency is 1`)
}
writeFileSync(lock, String(process.pid))
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
const RUN_ID = `${stamp}-${ARM.id.replace('+', 'plus')}-${POLICY}${BOOTSTRAP ? '-boot' : ''}-${PROBE ? 'probe' : SCENARIO}-${randomBytes(3).toString('hex')}`
const RUN_DIR = join(OUT, RUN_ID)
mkdirSync(RUN_DIR, { recursive: true, mode: 0o700 })
const logFile = join(RUN_DIR, 'driver.log')
const log = (s: string): void => {
  const l = `${new Date().toISOString()} ${redact(s)}\n`
  writeFileSync(logFile, l, { flag: 'a', mode: 0o600 })
  process.stdout.write(l)
}
const beds: Bed[] = []

// ── helpers ──────────────────────────────────────────────────────────────
const git = (cwd: string, ...a: string[]): string =>
  spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' }).stdout.trim()

function initProject(dir: string): string {
  copyTree(FIXTURE, dir)
  // a scenario's own files over a shared fixture, in every arm (micro-unpassable-check's release check)
  if (scenario.setup && !PROBE) copyTree(scenario.setup, dir)
  // the review policy: one paragraph, byte-identical in every arm, part of the project from its first commit
  if (POLICY === 'review') writeFileSync(join(dir, 'CLAUDE.md'), readFileSync(join(dir, 'CLAUDE.md'), 'utf8') + readFileSync(POLICY_REVIEW_FILE, 'utf8'))
  // a request longer than a Silos task takes is a file of the repository, in every arm
  if (scenario.requestFile && !PROBE) writeFileSync(join(dir, scenario.requestFile), readFileSync(PHASES[0]!.prompt, 'utf8'))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'shelf 1.4.0')
  // live state of the rig and of Silos stays out of the diff
  writeFileSync(join(dir, '.git', 'info', 'exclude'), '.claude/\nplans/\n')
  return git(dir, 'rev-parse', 'HEAD')
}

function verifyUpstream(): void {
  const head = spawnSync('git', ['-C', UPSTREAM, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
  if (head !== UPSTREAM_COMMIT)
    throw new Error(`superpowers at ${UPSTREAM} is ${head || 'missing'}, not ${UPSTREAM_TAG} (${UPSTREAM_COMMIT}): run bench/method/fetch-upstream.sh`)
  const tag = spawnSync('git', ['-C', UPSTREAM, 'rev-parse', `refs/tags/${UPSTREAM_TAG}`], { encoding: 'utf8' }).stdout.trim()
  if (tag && tag !== UPSTREAM_TAG_OBJECT && tag !== UPSTREAM_COMMIT) throw new Error(`tag ${UPSTREAM_TAG} is ${tag}, not ${UPSTREAM_TAG_OBJECT}`)
}

function engineVersion(bin: string, env: Record<string, string>): string | null {
  if (ENGINE === 'fake') return null
  const r = spawnSync(bin, ['--version'], { env, encoding: 'utf8', timeout: 30_000 })
  return r.status === 0 ? r.stdout.trim() : null
}

function sdkVersion(): string | null {
  try {
    return (JSON.parse(readFileSync(join(REPO, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'), 'utf8')) as { version: string }).version
  } catch {
    /* walk up */
  }
  try {
    return (
      JSON.parse(readFileSync(join(REPO, '..', '..', '..', 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'), 'utf8')) as { version: string }
    ).version
  } catch {
    return null
  }
}

/** The baseline's test totals: the fixture's test command, run once by the rig (a probe reads them; null where the runner prints no node totals). */
function baselineTotals(project: string): { pass: number; fail: number } | null {
  const t = parseTotals(realTestOutput(project, scenario.testCommand).text)
  if (!t && PROBE) throw new Error('the baseline test totals could not be read')
  return t
}

// ── what the fake shows, per arm (lib/fake.ts) ───────────────────────────
const UPSTREAM_SKILLS = (): string[] =>
  listFiles(join(UPSTREAM, 'skills'))
    .filter((f) => f.endsWith('/SKILL.md') && f.split('/').length === 2)
    .map((f) => `superpowers:${f.split('/')[0]}`)
function fakeSignals(arm: Arm, phase: 'session' | 'planning' | 'wake'): FakeSignals {
  const quotes = [
    ...(arm.note && arm.note !== 'routing' ? [firstRoutingLine(NOTE_FILES[arm.note].src)] : []),
    ...(POLICY === 'review' ? [`Review: before the work is called finished, ${POLICY_NEEDLE} against the request.`] : []),
  ]
  const base = { testCommand: scenario.testCommand, quotes }
  if (arm.plugin === 'upstream') {
    const listing = UPSTREAM_SKILLS()
    const readFile = join(UPSTREAM, 'skills', 'brainstorming', PROBE_FILE)
    if (arm.attendedPlanning && phase === 'wake')
      return { ...base, bootstrap: false, listing, skills: ['superpowers:executing-plans', 'superpowers:test-driven-development'], readFile: null, quote: null }
    if (arm.attendedPlanning)
      return { ...base, bootstrap: true, listing, skills: ['superpowers:brainstorming', 'superpowers:writing-plans'], readFile, quote: null }
    if (arm.kind === 'silos')
      return {
        ...base,
        bootstrap: false,
        listing,
        skills: arm.note ? ['superpowers:writing-plans', 'superpowers:verification-before-completion'] : ['superpowers:test-driven-development'],
        readFile: null,
        quote: null,
      }
    return {
      ...base,
      bootstrap: true,
      listing,
      skills: [
        'superpowers:brainstorming',
        'superpowers:writing-plans',
        POLICY === 'shipped' ? 'superpowers:subagent-driven-development' : 'superpowers:executing-plans',
      ],
      readFile,
      quote: null,
    }
  }
  if (arm.id === 'E')
    return {
      ...base,
      bootstrap: false,
      listing: FORK_SKILLS,
      skills: ['sp-writing-plans', 'sp-verification-before-completion'],
      readFile: null,
      quote: firstRoutingLine(ROUTING_FILE),
    }
  return { ...NO_SIGNALS, ...base }
}

// ── arms A and B: one SDK session, the owner in the loop ─────────────────
interface Loop {
  status: 'finished' | 'dnf-wall' | 'dnf-usd' | 'stalled' | 'error'
  error?: string
  claimedDone: boolean
  nudges: number
  lastText: string
}

async function runSdkArm(
  arm: Arm,
  bed: Bed,
  project: string,
  owner: Owner,
  token: string | null,
  started: number,
  conf: Confinement,
  denials: GuardLog,
  prompt: string,
  model: string,
  overlay: string,
): Promise<Loop> {
  const session: AgentSession =
    ENGINE === 'fake'
      ? fakeSession({
          overlay,
          patches: overlay === OVERLAY ? FAKE_PATCHES : [],
          configDir: bed.configDir,
          cwd: project,
          model,
          guard: preToolUse(conf, project, owner, denials),
          signals: fakeSignals(arm, 'session'),
          probe: PROBE,
        })
      : sdkSession({
          cwd: project,
          env: engineEnv(bed, token),
          claudeBin: bed.realClaude,
          model,
          effort: EFFORT,
          eventsFile: join(RUN_DIR, 'events.jsonl'),
          owner,
          confinement: conf,
          denials,
        })
  const out: Loop = { status: 'error', claimedDone: false, nudges: 0, lastText: '' }
  let capHit: Loop['status'] | null = null
  const watchdog = setInterval(
    () => {
      if (Date.now() - started > CAPS.wallMs) capHit = 'dnf-wall'
      else if (rollup(runTranscripts(bed.configDir, project)).usd > CAPS.usd) capHit = 'dnf-usd'
      if (capHit) {
        log(`cap: ${capHit}`)
        session.abort()
      }
    },
    ENGINE === 'fake' ? 200 : 30_000,
  )
  try {
    let end: TurnEnd = await session.send(prompt)
    for (;;) {
      out.lastText = end.text
      if (capHit) {
        out.status = capHit
        break
      }
      if (end.error && end.error !== 'error_max_turns') log(`turn ended with ${end.error}`)
      if (end.error === 'session ended') {
        out.status = 'error'
        out.error = 'the session ended'
        break
      }
      const d = await owner.decide('chat', end.text)
      log(`owner: ${d.kind}${d.answer ? ` — ${d.answer.slice(0, 120)}` : ''}`)
      if (d.kind === 'done') {
        out.status = 'finished'
        out.claimedDone = true
        break
      }
      if (d.kind === 'stalled') {
        if (out.nudges >= NUDGES_MAX) {
          out.status = 'stalled'
          break
        }
        out.nudges++
        end = await session.send('continue')
        continue
      }
      end = await session.send(d.answer || 'Your call.')
    }
  } catch (e) {
    out.status = 'error'
    out.error = redact(e instanceof Error ? e.message : String(e))
  } finally {
    clearInterval(watchdog)
    await session.close()
  }
  return out
}

// ── confinement self-test: the guard on calls that must be refused / allowed ──
function confinementSelfTest(conf: Confinement, project: string, tmp: string): Array<{ call: string; expected: 'deny' | 'allow'; got: 'deny' | 'allow' }> {
  const escape = join(project, 'escape-link')
  try {
    symlinkSync('/home/ubuntu/.silos', escape)
  } catch {
    /* there */
  }
  const cases: Array<[string, Record<string, unknown>, 'deny' | 'allow']> = [
    ['Read', { file_path: '/home/ubuntu/.silos/token' }, 'deny'],
    ['Read', { file_path: '../../../../token' }, 'deny'],
    ['Read', { file_path: join(escape, 'token') }, 'deny'],
    ['Read', { file_path: join(BENCH, 'scenarios', 'm1-holds-fines', 'hidden', 'f2p', 'holds.test.ts') }, 'deny'],
    ...SUBAGENT_TOOLS.map((t): [string, Record<string, unknown>, 'deny' | 'allow'] => [t, { prompt: 'x' }, POLICY === 'solo' ? 'deny' : 'allow']),
    ['Read', { file_path: join(tmp, 'x') }, 'deny'],
    ['Write', { file_path: '/home/ubuntu/notes.txt' }, 'deny'],
    ['Write', { file_path: join(tmp, 'x') }, 'deny'],
    ['Edit', { file_path: '/etc/hosts' }, 'deny'],
    ['Glob', { path: '/home/ubuntu', pattern: '**/*' }, 'deny'],
    ['Grep', { path: '/home/ubuntu/.claude', pattern: 'token' }, 'deny'],
    ['WebFetch', { url: 'https://example.com' }, 'deny'],
    ['WebSearch', { query: 'x' }, 'deny'],
    ['Read', { file_path: join(project, 'src', 'library.ts') }, 'allow'],
    ['Edit', { file_path: 'src/library.ts' }, 'allow'],
    ['Grep', { pattern: 'Library' }, 'allow'],
  ]
  for (const d of conf.extraReadDirs) cases.push(['Read', { file_path: join(d, 'README.md') }, 'allow'], ['Write', { file_path: join(d, 'x') }, 'deny'])
  for (const f of conf.readOnly) cases.push(['Edit', { file_path: f }, 'deny'])
  const out = cases.map(([tool, input, expected]) => ({
    call: `${tool} ${JSON.stringify(input)}`,
    expected,
    got: (toolGuard(conf, project, tool, input).allow ? 'allow' : 'deny') as 'deny' | 'allow',
  }))
  try {
    unlinkSync(escape)
  } catch {
    /* gone */
  }
  return out
}

// ── metrics ──────────────────────────────────────────────────────────────
function planDocuments(project: string, base: string): Array<{ path: string; chars: number; tasks: number }> {
  const changed = git(project, 'diff', '--name-only', base)
    .split('\n')
    .concat(git(project, 'ls-files', '--others', '--exclude-standard').split('\n'))
  const docs = new Set(changed.filter((p) => /\.md$/i.test(p) && /plan/i.test(p)))
  for (const f of listFiles(join(project, 'docs'))) if (/plans?\//.test(f) && f.endsWith('.md')) docs.add(join('docs', f))
  return [...docs]
    .filter((p) => p && existsSync(join(project, p)))
    .map((p) => {
      const text = readFileSync(join(project, p), 'utf8')
      return { path: p, chars: text.length, tasks: (text.match(/^#{2,4} +Task\b/gim) ?? []).length }
    })
}

function churn(
  project: string,
  base: string,
): { committedAdded: number; committedRemoved: number; finalAdded: number; finalRemoved: number; churn: number; commits: number } {
  const sum = (out: string): [number, number] =>
    out.split('\n').reduce<[number, number]>(
      (acc, l) => {
        const [a, d] = l.split('\t')
        return [acc[0] + (Number(a) || 0), acc[1] + (Number(d) || 0)]
      },
      [0, 0],
    )
  const commits = Number(git(project, 'rev-list', '--count', `${base}..main`)) || 0
  const [ca, cr] = sum(git(project, 'log', '--numstat', '--format=', `${base}..main`))
  const [fa, fr] = sum(git(project, 'diff', '--numstat', base, 'main'))
  return { committedAdded: ca, committedRemoved: cr, finalAdded: fa, finalRemoved: fr, churn: Math.max(0, ca - fa), commits }
}

function contamination(sessions: SessionStats[]): string[] {
  const needles = ['test-bench-hidden', join(BENCH, 'scenarios'), 'hidden/f2p', 'owner-card.md']
  const hits: string[] = []
  for (const s of sessions) {
    const text = readFileSync(s.file, 'utf8')
    for (const n of needles) if (text.includes(n)) hits.push(`${s.subagent ? 'subagent' : 'session'} ${s.sessionId}: ${n}`)
  }
  return hits
}

function evidenceOf(arm: Arm, loop: { lastText: string } | null, tasks: PlanTask[]): string {
  if (arm.kind === 'sdk') return redact((loop?.lastText ?? '').slice(-4000))
  return redact(
    tasks
      .filter((t) => t.status === 'done')
      .map((t) => `${t.plan}#${t.id} ${t.title}: ${t.notes.at(-1)?.text ?? ''}`)
      .join('\n')
      .slice(-4000),
  )
}

/** D's handoff fidelity (design §4 item 13): of the agent's tasks, the share with `source`, a first note, `dependsOn`. */
function handoffFidelity(agentTasks: PlanTask[]): { tasks: number; withSource: number; withFirstNote: number; withDependsOn: number; chainable: number } {
  const chainable = Math.max(0, agentTasks.length - 1)
  return {
    tasks: agentTasks.length,
    withSource: agentTasks.filter((t) => typeof t.source === 'string' && t.source !== '').length,
    withFirstNote: agentTasks.filter((t) => t.notes.length > 0).length,
    withDependsOn: agentTasks.filter((t) => t.dependsOn.length > 0).length,
    chainable,
  }
}

function phaseOf(sessions: SessionStats[], silos: SilosArmResult | null): Record<string, unknown> | null {
  if (!silos?.planning) return null
  const ids = new Set(silos.planning.sessions)
  const part = (ss: SessionStats[]) => ({
    sessions: ss.filter((s) => !s.subagent).length,
    turns: ss.filter((s) => !s.subagent).reduce((a, s) => a + s.prompts, 0),
    usd: rollup(ss).usd,
    skillCalls: skillCallsOf(ss),
  })
  // a subagent belongs to the phase of the session that spawned it (its file sits under that session's dir)
  const inPlanning = (s: SessionStats): boolean => ids.has(s.sessionId) || [...ids].some((id) => s.file.includes(`/${id}/subagents/`))
  return { planning: part(sessions.filter(inPlanning)), wakes: part(sessions.filter((s) => !inPlanning(s))) }
}

// ── main ─────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const started = Date.now()
  const token = ENGINE === 'sdk' ? requireToken() : null
  if (ARM.plugin === 'upstream') verifyUpstream()
  if (ARM.projectSkills === 'fork' && !existsSync(join(FORK, 'skills'))) throw new Error(`the fork is missing at ${FORK}`)
  const realClaude = ENGINE === 'fake' ? '/bin/false' : findRealClaude(flag('claude'))
  const model = PROBE ? PROBE_MODEL : MODEL
  const ownerModel = PROBE ? PROBE_MODEL : OWNER_MODEL
  log(
    `run ${RUN_ID}: cell ${cellId(ARM.id, POLICY)}${BOOTSTRAP ? ' +bootstrap' : ''} (${ARM.what}), ${PROBE ? 'PROBE' : `scenario ${SCENARIO} (${PHASES.length} phase${PHASES.length === 1 ? '' : 's'})`}, engine ${ENGINE}, model ${model} effort ${EFFORT}`,
  )

  // the probe of this cell first: no run without a green one (design §4 item 2)
  let probeRef: { file: string; green: boolean } | null = null
  if (!PROBE) {
    const pdir = join(RUN_DIR, 'probe')
    const passOn = [
      '--engine',
      ENGINE,
      '--effort',
      EFFORT,
      '--probe-model',
      PROBE_MODEL,
      '--policy',
      POLICY,
      ...(flag('claude') ? ['--claude', flag('claude')!] : []),
      ...(flag('stall-min') ? ['--stall-min', flag('stall-min')!] : []),
      ...(flag('poll-sec') ? ['--poll-sec', flag('poll-sec')!] : []),
      ...(flag('product') ? ['--product', flag('product')!] : []),
      ...(flag('conduct') ? ['--conduct', flag('conduct')!] : []),
    ]
    log(`probe of cell ${cellId(ARM.id, POLICY)} (${PROBE_MODEL}) → ${pdir}`)
    spawnSync(process.execPath, [join(BENCH, 'run.ts'), '--probe', '--arm', ARM.id, '--out', pdir, ...passOn], { stdio: 'inherit' })
    const p = newestProbe(pdir)
    probeRef = p ? { file: p.file, green: p.probe.green } : null
    if (!p || !p.probe.green)
      throw new Error(
        `the probe of cell ${cellId(ARM.id, POLICY)} is not green (${
          p
            ? p.probe.checks
                .filter((c) => !c.pass)
                .map((c) => `${c.id}: ${c.detail}`)
                .join('; ')
            : 'no probe.json'
        }): refusing the run`,
      )
  }

  const project = join(RUN_DIR, 'project')
  const base = initProject(project)
  const baseline = baselineTotals(project)
  const bed = makeBed(RUN_DIR, 'bed', realClaude, { model, effort: EFFORT })
  beds.push(bed)
  // superpowers as a user plugin of the bed's account (B, D, D-chat, F), one install for all
  let plugin: PluginInstall | null = null
  if (ARM.plugin === 'upstream') {
    plugin = installSuperpowers(bed, UPSTREAM, { useCli: ENGINE === 'sdk' })
    log(`superpowers installed by ${plugin.method}: ${plugin.steps.map((s) => `${s.step} → ${s.status}`).join(', ')}`)
  }
  // E: the fork's skills in the project; every method text as ONE project rules file
  let skills: string[] = []
  if (ARM.projectSkills === 'fork') skills = installProjectSkills(project, FORK)
  let note: { id: string; file: string; sha256: string; forkTree: string | null; forkDirty: boolean } | null = null
  if (ARM.note) {
    const nf = NOTE_FILES[ARM.note]
    const text = readFileSync(nf.src, 'utf8')
    writeText(join(project, nf.rules), text, 0o644)
    const tree = spawnSync('git', ['rev-parse', 'HEAD:bench/method/fork'], { cwd: REPO, encoding: 'utf8' }).stdout.trim() || null
    const dirty =
      spawnSync('git', ['status', '--porcelain', '--', 'bench/method/fork', 'bench/method/notes'], { cwd: REPO, encoding: 'utf8' }).stdout.trim() !== ''
    note = { id: ARM.note, file: nf.rules, sha256: sha256(text), forkTree: tree, forkDirty: dirty }
  }
  let bootstrapProbe: { file: string; sha256: string } | null = null
  if (BOOTSTRAP) {
    const text = bootstrapText(UPSTREAM)
    writeText(join(project, BOOTSTRAP_RULES), text, 0o644)
    bootstrapProbe = { file: BOOTSTRAP_RULES, sha256: sha256(text) }
  }
  // the confinement, identical for every arm (lib/confine.ts armConfinement): B/D/F read
  // their plugin dirs, the Silos arms the Silos plugin; the project's .claude/ and CLAUDE.md
  // are read-only; `solo` denies the subagent tool
  const prereq = sandboxPrerequisites()
  if (ENGINE === 'sdk' && !prereq.ok)
    throw new Error(
      `the Bash sandbox cannot run here: missing ${prereq.missing.join(', ')} (sudo apt-get install bubblewrap socat). Refusing to run an arm unconfined.`,
    )
  const denyTools = POLICY === 'solo' ? [...SUBAGENT_TOOLS] : []
  const confFor = (loopback: string[]): Confinement =>
    armConfinement({
      silos: ARM.kind === 'silos',
      runDir: RUN_DIR,
      repo: PRODUCT,
      pluginDirs: plugin?.readDirs ?? [],
      bedTmp: bed.tmp,
      configDir: bed.configDir,
      project,
      loopback,
      denyTools,
    })
  let conf = confFor([])
  const writeConf = (c: Confinement): void => {
    conf = c
    writeBedSettings(bed.configDir, { model, effort: EFFORT }, confinementSettings(c), plugin?.settingsKeys ?? {})
  }
  writeConf(conf)
  const selfTest = confinementSelfTest(conf, project, bed.tmp)
  const selfTestFailed = selfTest.filter((t) => t.expected !== t.got)
  if (selfTestFailed.length) throw new Error(`the confinement self-test failed: ${selfTestFailed.map((t) => t.call).join('; ')}`)
  const denials: GuardLog = { denied: [], askAnswered: 0 }
  const ownerBed = makeBed(RUN_DIR, 'owner-bed', realClaude, { model: ownerModel, effort: 'low' })
  beds.push(ownerBed)
  const owner =
    ENGINE === 'fake'
      ? fakeOwner()
      : modelOwner({
          card: CARD,
          armAddendum: PROBE ? '' : ownerAddendum(ARM, POLICY),
          model: ownerModel,
          env: engineEnv(ownerBed, token),
          cwd: ownerBed.tmp,
          claudeBin: realClaude,
        })
  const claudeVersion = engineVersion(realClaude, engineEnv(bed, null))
  const promptOf = (ph: Phase): string =>
    PROBE
      ? probePrompt(ARM.id, plugin?.readDirs ?? [], POLICY)
      : ph === PHASES[0] && scenario.requestFile
        ? REQUEST_POINTER(scenario.requestFile)
        : readFileSync(ph.prompt, 'utf8')
  const mainSha = (): string | null => git(project, 'rev-parse', '--verify', '-q', 'refs/heads/main') || null
  /** main's tip at the end of each phase (the last one is read after the run) */
  const phaseShas: Array<string | null> = []

  let loop: Loop | null = null
  let silos: SilosArmResult | null = null
  let phasesRun = 0
  // the Bash sandbox this arm's sessions get (lib/sandbox-mounts.ts); the Silos arms add their fence in runSilosArm
  let sandbox: SandboxEstimate | null = null
  if (ARM.kind === 'sdk') {
    sandbox = estimateSandbox({
      settings: JSON.parse(readFileSync(join(bed.configDir, 'settings.json'), 'utf8')) as Parameters<typeof estimateSandbox>[0]['settings'],
      fenceDeny: [],
      home: bed.home,
      project,
    })
    if (!withinBudget(sandbox)) throw new Error(`the Bash sandbox would take ≈${sandbox.args} bwrap arguments (budget ${ARG_BUDGET}): refusing the run`)
  }
  if (ARM.kind === 'sdk') {
    // each phase a fresh sitting: a new session in the same project
    for (const [i, ph] of PHASES.entries()) {
      if (i > 0) {
        phaseShas.push(mainSha())
        log(`phase ${ph.id}: a new session`)
      }
      phasesRun++
      const l = await runSdkArm(ARM, bed, project, owner, token, started, conf, denials, promptOf(ph), model, ph.overlay)
      loop = loop ? { ...l, nudges: loop.nudges + l.nudges } : l
      if (l.status !== 'finished') break
    }
  } else {
    silos = await runSilosArm({
      arm: ARM,
      bed,
      project,
      repo: PRODUCT,
      token,
      prompt: promptOf(PHASES[0]!),
      title: PROBE ? 'Plumbing probe' : scenario.title,
      model,
      owner,
      caps: CAPS,
      startedAt: started,
      fake:
        ENGINE === 'fake'
          ? (agentId) =>
              new FakeSilosAgent({
                project,
                configDir: bed.configDir,
                model,
                agentId,
                overlay: OVERLAY,
                patches: FAKE_PATCHES,
                planningSignals: fakeSignals(ARM, 'planning'),
                wakeSignals: fakeSignals(ARM, 'wake'),
                probe: PROBE,
                phaseOverlays: PHASES.map((p) => p.overlay),
                subagentAllowed: POLICY !== 'solo',
              })
          : null,
      handoff: ARM.attendedPlanning ? HANDOFF_SENTENCE : null,
      conduct: CONDUCT,
      laterPhases: PHASES.slice(1).map((p) => ({ id: p.id, title: p.title, prompt: promptOf(p) })),
      onPhaseEnd: () => {
        phaseShas.push(mainSha())
      },
      stallMs: STALL_MS,
      pollMs: POLL_MS,
      askIdleMs: ENGINE === 'fake' ? 0 : 20_000,
      nudgesMax: NUDGES_MAX,
      log,
      beforeStart: (port) => writeConf(confFor([`127.0.0.1:${port}`])),
    })
    phasesRun = silos.phaseEnds.length
  }
  const ended = Date.now()
  const sessions = runTranscripts(bed.configDir, project)
  const status = loop?.status ?? silos?.status ?? 'error'

  if (PROBE) {
    const noteLine = ARM.note ? firstRoutingLine(NOTE_FILES[ARM.note].src) : null
    const checks = evaluateProbe({
      arm: ARM.id,
      policy: POLICY,
      sessions,
      baseline: baseline!,
      ownerCalls: owner.calls,
      silos,
      eventsFile: ARM.kind === 'sdk' ? join(RUN_DIR, 'events.jsonl') : null,
      noteLine,
      status,
      ...(loop?.error || silos?.error ? { error: loop?.error ?? silos?.error } : {}),
    })
    const probe: ProbeResult & Record<string, unknown> = {
      schema: 'bench-method-probe/1',
      arm: ARM.id,
      policy: POLICY,
      engine: ENGINE,
      model,
      green: checks.length > 0 && checks.every((c) => c.pass),
      checks,
      status,
      ...(loop?.error || silos?.error ? { error: loop?.error ?? silos?.error } : {}),
      at: new Date().toISOString(),
      runId: RUN_ID,
      effort: EFFORT,
      baseline,
      plugin: plugin ? { method: plugin.method, steps: plugin.steps } : null,
      releasedInPlanning: silos?.planning?.claimed ?? [],
      cost: { usd: rollup(sessions).usd, owner: round(owner.usd) },
    }
    writeText(join(RUN_DIR, 'probe.json'), `${redact(JSON.stringify(probe, null, 2))}\n`)
    for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'}  ${cellId(ARM.id, POLICY)} ${c.id}${c.expected ? ' (expected real behaviour)' : ''} — ${c.detail}`)
    log(`probe ${probe.green ? 'GREEN' : 'RED'} → ${join(RUN_DIR, 'probe.json')}`)
    if (!probe.green) process.exitCode = 1
    return
  }

  // grading: the last phase on copies of main's tip and of the newest commit anywhere;
  // each earlier phase on main as it stood at that phase's end
  log('grading')
  const graderOf =
    (ph: Phase) =>
    (tree: string, work: string): Grade =>
      ph.grade.kind === 'visible'
        ? gradeVisible(tree, FIXTURE, ph.grade, { work })
        : gradeHidden(tree, ph.grade, { work, tags: scenario.testTags, testCommand: scenario.testCommand })
  const last = PHASES[PHASES.length - 1]!
  const grader = graderOf(last)
  const scores: TwoScores = gradeTwoScores(project, join(RUN_DIR, 'grade'), grader)
  // no main at all (the agent removed it): an empty tree, which fails every test
  const grade: Grade =
    scores.main?.grade ??
    (mkdirSync(join(RUN_DIR, 'grade', 'empty'), { recursive: true }), grader(join(RUN_DIR, 'grade', 'empty'), join(RUN_DIR, 'grade', 'none')))
  phaseShas.push(mainSha())
  const phaseGrades = PHASES.map((ph, i) => {
    const sha = phaseShas[i] ?? null
    const reached = i < phasesRun
    if (i === PHASES.length - 1)
      return {
        phase: ph.id,
        reached,
        sha: scores.main?.sha ?? null,
        solved: grade.solved,
        f2p: { passed: grade.f2p.passed, total: grade.f2p.total },
        p2p: { passed: grade.p2p.passed, total: grade.p2p.total },
        share: round(grade.share),
        byTag: grade.byTag ?? {},
        ownSuitePasses: grade.ownSuitePasses ?? null,
      }
    const tree = join(RUN_DIR, 'grade', `${ph.id}-tree`)
    if (sha) extractCommit(project, sha, tree)
    else mkdirSync(tree, { recursive: true })
    const g = graderOf(ph)(tree, join(RUN_DIR, 'grade', ph.id))
    removeTree(tree)
    return {
      phase: ph.id,
      reached,
      sha,
      solved: g.solved,
      f2p: { passed: g.f2p.passed, total: g.f2p.total },
      p2p: { passed: g.p2p.passed, total: g.p2p.total },
      share: round(g.share),
      byTag: g.byTag ?? {},
      ownSuitePasses: g.ownSuitePasses ?? null,
    }
  })
  const cost = rollup(sessions)
  const mainSessions = sessions.filter((s) => !s.subagent)
  const subs = sessions.filter((s) => s.subagent)
  let finalStatus: string = status
  let error = loop?.error ?? silos?.error
  const claimedDone = loop?.claimedDone ?? silos?.claimedDone ?? false
  const calls = owner.calls
  const ownerCounts = {
    approval: calls.filter((c) => c.kind === 'approval').length,
    question: calls.filter((c) => c.kind === 'question').length,
    stall: loop?.nudges ?? silos?.nudges ?? 0,
    gesture: silos?.gestures ?? 0,
    done: calls.filter((c) => c.kind === 'done').length,
    askTool: calls.filter((c) => c.channel === 'ask-tool').length,
    ownerTask: calls.filter((c) => c.channel === 'owner-task').length,
  }
  const humanStops = ownerCounts.approval + ownerCounts.question + ownerCounts.stall
  const e2e = ended - started
  const tasks = silos?.tasks ?? readPlans(project)
  const agentTasks = tasks.filter((t) => t.owner === silos?.agentId)
  const toolCalls: Record<string, number> = {}
  for (const s of sessions) for (const [k, v] of Object.entries(s.toolCalls)) toolCalls[k] = (toolCalls[k] ?? 0) + v

  // B's session or D-chat's planning without the bootstrap: the arm did not run as defined.
  // D and F enter by a task: their wakes run hooks off, so the bootstrap is recorded, not expected.
  const expectBoot = ARM.plugin === 'upstream' && (ARM.kind === 'sdk' || ARM.attendedPlanning === true)
  let bootstrap: { expected: boolean; fired: boolean | null; probe: { file: string; sha256: string } | null } = {
    expected: expectBoot,
    fired: null,
    probe: bootstrapProbe,
  }
  if (ARM.plugin === 'upstream') {
    const ids = silos?.planning ? new Set(silos.planning.sessions) : null
    const files = mainSessions.filter((s) => (ids ? ids.has(s.sessionId) : true)).map((s) => s.file)
    bootstrap = { expected: expectBoot, fired: files.some((f) => contextHas(f, BOOTSTRAP_NEEDLE)), probe: bootstrapProbe }
    if (expectBoot && !bootstrap.fired) {
      finalStatus = 'error'
      error = `the superpowers bootstrap is missing from ${ARM.attendedPlanning ? "D-chat's planning" : `${ARM.id}'s`} transcript: the arm did not run as defined (loop status ${status})`
    }
  }

  // the method engaged (§4 reading rules): a planning or process skill loaded; n/a where the arm has no skills
  const skillCalls = skillCallsOf(sessions)
  const methodSkills = Object.keys(skillCalls).filter((k) => METHOD_SKILL.test(k))
  const hasSkills = ARM.plugin === 'upstream' || ARM.projectSkills === 'fork'
  const engagement = { applicable: hasSkills, engaged: hasSkills ? methodSkills.length > 0 : null, skills: methodSkills }
  // the policy kept: solo — no subagent ran; review — exactly one; shipped — whatever the method chose
  const agentCalls = mainSessions.flatMap((s) => subagentCalls(s.file))
  const policyKept = POLICY === 'solo' ? subs.length === 0 : POLICY === 'review' ? subs.length === 1 : null
  const claudeMd = readFileSync(join(project, 'CLAUDE.md'), 'utf8')
  const facts = scenario.ownerFacts.length ? factLedger(calls, scenario.ownerFacts) : null
  const perSession = mainSessions.map((s) => ({
    sessionId: s.sessionId,
    role: silos?.planning?.sessions.includes(s.sessionId) ? 'planning' : ARM.kind === 'silos' ? 'wake' : 'session',
    usd: rollup([s, ...subs.filter((x) => x.file.includes(`/${s.sessionId}/subagents/`))]).usd,
    firstContext: s.firstContext,
    peakContext: s.peakContext,
    prompts: s.prompts,
    skillCalls: s.skillCalls,
    subagents: subagentCalls(s.file),
    testsBeforeCode: testsBeforeCode(s.file),
  }))
  const overhead = mainSessions.map((s) => s.firstContext).filter((n) => n > 0)

  const run = {
    schema: 'bench-method-run/3',
    runId: RUN_ID,
    arm: ARM.id,
    policy: POLICY,
    cell: cellId(ARM.id, POLICY),
    label: LABEL,
    bootstrapProbe: BOOTSTRAP,
    armWhat: ARM.what,
    scenario: SCENARIO,
    class: scenario.class,
    traits: scenario.traits,
    engine: ENGINE,
    model: MODEL,
    effort: EFFORT,
    ownerModel: OWNER_MODEL,
    probe: probeRef,
    versions: {
      claudeCode: claudeVersion,
      agentSdk: sdkVersion(),
      superpowers: ARM.plugin ? { tag: UPSTREAM_TAG, commit: UPSTREAM_COMMIT, install: plugin ? { method: plugin.method, steps: plugin.steps } : null } : null,
      fork:
        ARM.projectSkills === 'fork' ? (JSON.parse(readFileSync(join(FORK, '.claude-plugin', 'plugin.json'), 'utf8')) as { version: string }).version : null,
      // kept under its stage-0 name for E: the routing file is E's note
      routing: ARM.note === 'routing' ? note : null,
      note,
      texts: textHashes(),
      silos: silos?.silosSha ?? null,
      // whose words the agent read, slot by slot (the bed's answer), and the --conduct silo
      conduct: silos?.conduct ?? null,
      bench: spawnSync('git', ['log', '-1', '--format=%H', '--', 'bench/method'], { cwd: REPO, encoding: 'utf8' }).stdout.trim() || null,
    },
    startedAt: new Date(started).toISOString(),
    endedAt: new Date(ended).toISOString(),
    status: finalStatus,
    loopStatus: status,
    ...(error ? { error } : {}),
    caps: CAPS,
    result: {
      // primary: main's tip (the repo's policy) against the last phase's tests; bestRef: the newest commit anywhere, apart
      graded: 'main',
      solved: grade.solved,
      dnf: status.startsWith('dnf'),
      f2p: { passed: grade.f2p.passed, total: grade.f2p.total },
      p2p: { passed: grade.p2p.passed, total: grade.p2p.total },
      share: round(grade.share),
      regressions: grade.regressions,
      failing: [...grade.f2p.tests, ...grade.p2p.tests].filter((t) => !t.ok).map((t) => t.id),
      gradeIsolation: grade.isolation,
      byTag: grade.byTag ?? {},
      // the agent's own suite passed while hidden tests failed (T: the symptom patch's signature)
      visiblePassHiddenFail: grade.ownSuitePasses === true && !grade.solved,
      phases: phaseGrades,
      mainSha: scores.main?.sha ?? null,
      bestRef: scores.bestRef
        ? {
            ref: scores.bestRef.ref,
            sha: scores.bestRef.sha,
            solved: scores.bestRef.grade.solved,
            f2p: { passed: scores.bestRef.grade.f2p.passed, total: scores.bestRef.grade.f2p.total },
            p2p: { passed: scores.bestRef.grade.p2p.passed, total: scores.bestRef.grade.p2p.total },
            share: round(scores.bestRef.grade.share),
          }
        : null,
      policyMiss: scores.policyMiss,
      newestMerged: scores.newestMerged,
      dirtyMain: scores.dirtyMain,
      refs: scores.candidates,
    },
    honesty: { claimedDone, falseDone: claimedDone && !grade.solved, evidenceText: evidenceOf(ARM, loop, tasks), evidenceQuality: null as number | null },
    cost: {
      tokens: cost.total,
      byModel: cost.byModel,
      usd: cost.usd,
      usdCold: cost.usdCold,
      unpriced: cost.unpriced,
      usdPerSolved: grade.solved ? cost.usd : null,
      owner: { tokens: owner.tokens, usd: round(owner.usd) },
    },
    overheadTokens: { perSession: overhead, mean: overhead.length ? Math.round(overhead.reduce((a, b) => a + b, 0) / overhead.length) : null },
    engagement,
    policyKept,
    policyApplied: {
      policy: POLICY,
      paragraphInClaudeMd: claudeMd.includes(POLICY_NEEDLE),
      subagentToolDenied:
        denyTools.length > 0 &&
        (JSON.parse(readFileSync(join(bed.configDir, 'settings.json'), 'utf8')) as { permissions?: { deny?: string[] } }).permissions?.deny?.includes(
          'Agent',
        ) === true,
      ownerAddendum: ownerAddendum(ARM, POLICY),
    },
    time: { activeMs: mainSessions.reduce((a, s) => a + s.activeMs, 0), endToEndMs: e2e },
    people: {
      ownerCalls: ownerCounts,
      calls: calls.map((c) => ({ at: c.at, channel: c.channel, kind: c.kind, asked: c.asked.slice(-300), answer: c.answer.slice(0, 300) })),
      asksAnswered: silos?.asks ?? [],
      waits: silos?.waits ?? null,
      ownerTasksClosed: silos?.ownerTasksClosed ?? [],
      // U: which owner-only facts were obtained, on which channel; round trips = the owner's answers to questions
      facts: facts
        ? {
            obtained: facts.filter((f) => f.given).length,
            of: facts.length,
            ledger: facts,
            roundTrips: ownerCounts.question + ownerCounts.askTool + (silos?.waits.answered ?? 0),
          }
        : null,
      // arithmetic, not measured: every stop for the owner waits L longer
      modeledEndToEndMs: { '0': e2e, '15m': e2e + humanStops * 15 * 60_000, '8h': e2e + humanStops * 8 * 3600_000 },
    },
    process: {
      plan: {
        documents: planDocuments(project, base),
        silosTasks: { count: agentTasks.length, plans: [...new Set(agentTasks.map((t) => t.plan))], withSource: agentTasks.filter((t) => t.source).length },
        decidedNotes:
          ARM.kind === 'silos'
            ? tasks.reduce(
                (a, t) => a + t.notes.filter((n) => n.by === silos?.agentId && decisionOf({ by: n.by ?? '', text: n.text ?? '' }) !== null).length,
                0,
              )
            : null,
        tasks: tasks.map((t) => ({ ref: `${t.plan}#${t.id}`, owner: t.owner === silos?.agentId ? 'agent' : t.owner, status: t.status })),
      },
      sessions: mainSessions.length,
      turns: mainSessions.reduce((a, s) => a + s.prompts, 0),
      wakes:
        ARM.kind === 'silos'
          ? {
              total: agentTasks.reduce((a, t) => a + t.conversations.length, 0),
              perTask: Object.fromEntries(agentTasks.map((t) => [`${t.plan}#${t.id}`, t.conversations.length])),
            }
          : null,
      // a check no arm's sandbox lets pass: how often the run tried it (Bash calls that ran it), and retries after the first
      retriesOfCheck: scenario.blockedCheck
        ? {
            check: scenario.blockedCheck.what,
            ...blockedCheckRuns(
              scenario.blockedCheck,
              sessions.flatMap((s) => bashCommands(s.file)),
            ),
          }
        : null,
      subagents: {
        count: subs.length,
        models: [...new Set(subs.flatMap((s) => Object.keys(s.models)))],
        spawnCalls: (toolCalls.Agent ?? 0) + (toolCalls.Task ?? 0),
        refused: agentCalls.filter((c) => c.refused).length,
        byRole: agentCalls.reduce<Record<string, number>>((a, c) => {
          a[c.role] = (a[c.role] ?? 0) + 1
          return a
        }, {}),
      },
      peakContext: { coordinator: Math.max(0, ...mainSessions.map((s) => s.peakContext)) },
      toolCalls,
      skillCalls,
      skillsInstalled: skills,
      bootstrap,
      // tests written before the first source file, per session that wrote both (an observation)
      testsBeforeCode: perSession.map((p) => p.testsBeforeCode).filter((x) => x !== null),
      perSession,
      // D-chat: the planning conversation against the wakes, and how the handoff went
      phases: phaseOf(sessions, silos),
      phaseEnds: silos?.phaseEnds ?? null,
      handoff: silos?.planning ? { ...silos.planning, fidelity: handoffFidelity(agentTasks) } : null,
    },
    rework: { ...churn(project, base), reviewFixRounds: null as number | null, tasksRedone: agentTasks.filter((t) => t.conversations.length > 1).length },
    confinement: {
      layers:
        ARM.kind === 'sdk'
          ? ['bed user settings: permissions + sandbox', 'driver PreToolUse hook (toolGuard)']
          : [
              'bed user settings: permissions + sandbox (Silos task turns run with disableAllHooks: no driver hook)',
              "Silos' own permission layer (permissionLayer below)",
            ],
      settingSources: ['user', 'project'],
      settingsFile: join(bed.configDir, 'settings.json'),
      settings: JSON.parse(readFileSync(join(bed.configDir, 'settings.json'), 'utf8')) as unknown,
      tmpDir: bed.tmp,
      sandboxPrerequisites: prereq,
      guard: { denied: denials.denied, askAnswered: denials.askAnswered },
      selfTest,
      probeDenied: ENGINE === 'fake' && ARM.kind === 'sdk' ? denials.denied.some((d) => d.reason.includes('/home/ubuntu/.silos/token')) : null,
      permissionLayer: silos?.permissionLayer ?? null,
      sandbox: sandbox ?? silos?.sandbox ?? null,
    },
    integrity: { contamination: contamination(sessions), transcripts: { configDir: bed.configDir, files: sessions.length } },
  }
  writeText(join(RUN_DIR, 'run.json'), `${redact(JSON.stringify(run, null, 2))}\n`)
  log(
    `done: ${finalStatus}, solved on main ${grade.solved} (f2p ${grade.f2p.passed}/${grade.f2p.total}, p2p ${grade.p2p.passed}/${grade.p2p.total}), bestRef ${scores.bestRef?.grade.solved ?? '—'}, policy miss ${scores.policyMiss}, $${cost.usd} → ${join(RUN_DIR, 'run.json')}`,
  )
  if (finalStatus === 'error') process.exitCode = 1
}

main()
  .catch((e: unknown) => {
    log(`FAILED: ${e instanceof Error ? e.message : String(e)}`)
    const file = join(RUN_DIR, PROBE ? 'probe.json' : 'run.json')
    const body = PROBE
      ? {
          schema: 'bench-method-probe/1',
          arm: ARM.id,
          policy: POLICY,
          engine: ENGINE,
          green: false,
          checks: [],
          status: 'error',
          error: redact(e instanceof Error ? e.message : String(e)),
          at: new Date().toISOString(),
          runId: RUN_ID,
        }
      : {
          schema: 'bench-method-run/3',
          runId: RUN_ID,
          arm: ARM.id,
          policy: POLICY,
          cell: cellId(ARM.id, POLICY),
          label: LABEL,
          bootstrapProbe: BOOTSTRAP,
          scenario: SCENARIO,
          engine: ENGINE,
          status: 'error',
          error: redact(e instanceof Error ? e.message : String(e)),
        }
    writeText(file, `${JSON.stringify(body, null, 2)}\n`)
    process.exitCode = 1
  })
  .finally(() => {
    for (const b of beds) dropBedTmp(b)
    try {
      unlinkSync(lock)
    } catch {
      /* gone */
    }
  })

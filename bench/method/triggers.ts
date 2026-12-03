// triggers.ts — the trigger probe (conduct-by-silos.md task 4): does a turn
// whose prompt matches a Silos plugin skill's description load that skill?
// For each skill (heartbeat, silo-author), N fresh sessions (default 5), one
// turn each, interleaved: the bed of arms A/B (lib/env.ts, its own HOME and
// config dir, the confinement, the Bash sandbox, bypassPermissions, setting
// sources user + project) and a project folder holding every Silos plugin
// skill in `.claude/skills/` — the door by which Silos' skills reach a folder
// (docs/architecture.md, «How the plugin reaches a session»). A turn fires
// when its transcript records a `Skill` call naming the skill; the turn is
// stopped as soon as it does (the rest of it is not what is measured). A
// skill passes only at N of N.
//
//   node bench/method/triggers.ts [--skills heartbeat,silo-author] [--runs 5]
//        [--model claude-opus-5-5] [--effort high] [--budget 10] [--turn-usd 1.5]
//        [--turn-min 10] [--out <runs dir>] [--engine sdk|fake] [--claude <path>]
//        [--dry-run] [--fake-miss <skill>]
//
// The prompts: heartbeat — the server's own heartbeat prompt for a generic
// agent (heartbeat-prompt-of.mts, rendered from server/src under tsx);
// silo-author — an owner asking to package something as a silo
// (lib/triggers.ts SILO_AUTHOR_PROMPT). Records: `<out>/triggers/<stamp>-<hex>/`
// (one dir per turn, triggers.json, triggers.md) and
// `<out>/triggers/latest.{json,md}`. Exit 0 only when every skill passes.
//
// --budget caps the whole probe (no turn starts once it is spent; a turn's own
// cap is the smaller of --turn-usd and what is left). --dry-run prints the
// plan and both prompts, builds nothing, needs no token. --engine fake writes
// a transcript of Claude Code's shape per turn (lib/fake.ts), no model, no
// `claude`; --fake-miss <skill> makes that skill's fake turns not fire (the
// FAIL path, rig test). --engine sdk makes real model calls: launch it from a
// Silos command automation with BENCH_OAUTH_TOKEN in its env, never from a
// session's Bash.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { dirname, join } from 'node:path'
import { BENCH, sha256 } from './arms.ts'
import { armConfinement, confinementSettings, sandboxPrerequisites } from './lib/confine.ts'
import { dropBedTmp, engineEnv, findRealClaude, makeBed, redact, requireToken, writeBedSettings, type Bed } from './lib/env.ts'
import { FakeTranscript } from './lib/fake.ts'
import { writeText } from './lib/fsutil.ts'
import { benchState } from './lib/gate-checks.ts'
import { fakeOwner } from './lib/owner.ts'
import { sdkSession, type AgentSession, type GuardLog, type TurnEnd } from './lib/sdk-session.ts'
import { installProjectSkills } from './lib/silos-bed.ts'
import { rollup, round, runTranscripts } from './lib/transcripts.ts'
import {
  firedIn,
  SILO_AUTHOR_PROMPT,
  skillDescription,
  triggerRows,
  triggerTable,
  TRIGGER_SKILLS,
  type TriggerRun,
  type TriggerSkill,
  type TriggerStatus,
} from './lib/triggers.ts'
for (const s of [process.stdout, process.stderr]) s.on('error', () => {})

const argv = process.argv.slice(2)
const flag = (n: string, d?: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : d
}
const SKILLS = (flag('skills')?.split(',') ?? [...TRIGGER_SKILLS]) as TriggerSkill[]
for (const s of SKILLS) if (!TRIGGER_SKILLS.includes(s)) throw new Error(`--skills: ${s} is not one of ${TRIGGER_SKILLS.join(', ')}`)
const RUNS = Number(flag('runs', '5'))
const MODEL = flag('model', 'claude-opus-5-5')!
const EFFORT = flag('effort', 'high')!
const BUDGET = Number(flag('budget', '10'))
const TURN_USD = Number(flag('turn-usd', '1.5'))
const TURN_MS = Number(flag('turn-min', '10')) * 60_000
const OUT = flag('out', '/home/ubuntu/.silos/agent-state/silos/bench/runs')!
const ENGINE = flag('engine', 'sdk') as 'sdk' | 'fake'
const DRY = argv.includes('--dry-run')
const FAKE_MISS = flag('fake-miss') ?? null
if (ENGINE !== 'sdk' && ENGINE !== 'fake') throw new Error('--engine is sdk or fake')
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error('--runs is a whole number ≥ 1')
if (!(BUDGET > 0) || !(TURN_USD > 0) || !(TURN_MS > 0)) throw new Error('--budget, --turn-usd and --turn-min are positive')
const REPO = join(BENCH, '..', '..')
const PLUGIN = join(REPO, 'plugin')
try {
  setPriority(10)
} catch {
  /* as is */
}

/** A tool from the nearest node_modules/.bin above the rig. */
function bin(name: string): string {
  for (let d = BENCH; ; d = dirname(d)) {
    const p = join(d, 'node_modules', '.bin', name)
    if (existsSync(p)) return p
    if (dirname(d) === d) throw new Error(`${name} not found in any node_modules above ${BENCH}`)
  }
}

/** The server's heartbeat prompt, rendered from its source (heartbeat-prompt-of.mts). */
function heartbeatPromptText(): string {
  const r = spawnSync(bin('tsx'), [join(BENCH, 'heartbeat-prompt-of.mts')], { cwd: REPO, encoding: 'utf8', timeout: 120_000 })
  if (r.status !== 0 || !r.stdout.startsWith('This is your heartbeat'))
    throw new Error(`heartbeat-prompt-of.mts: ${String(r.status)} ${(r.stderr ?? '').slice(-400)}`)
  return r.stdout.trimEnd()
}
const PROMPTS: Record<TriggerSkill, string> = { heartbeat: SKILLS.includes('heartbeat') ? heartbeatPromptText() : '', 'silo-author': SILO_AUTHOR_PROMPT }
const descriptions = Object.fromEntries(SKILLS.map((s) => [s, skillDescription(PLUGIN, s)]))
// interleaved: heartbeat 1, silo-author 1, heartbeat 2, …
const order: Array<{ skill: TriggerSkill; n: number }> = []
for (let n = 1; n <= RUNS; n++) for (const skill of SKILLS) order.push({ skill, n })

if (DRY) {
  console.log(
    `trigger probe (dry run): ${SKILLS.join(', ')} × ${RUNS} on ${MODEL} (effort ${EFFORT}), engine ${ENGINE}; budget $${BUDGET}, a turn at most $${TURN_USD} and ${TURN_MS / 60_000} min → ${join(OUT, 'triggers')}`,
  )
  console.log(`order: ${order.map((o) => `${o.skill}-${o.n}`).join(', ')}`)
  for (const s of SKILLS)
    console.log(
      `\n── ${s} — description ${descriptions[s]!.sha256.slice(0, 12)}…: ${descriptions[s]!.text}\n── prompt (${PROMPTS[s].length} chars, sha256 ${sha256(PROMPTS[s]).slice(0, 12)}…):\n${PROMPTS[s]}`,
    )
  process.exit(0)
}

const token = ENGINE === 'sdk' ? requireToken() : null
if (ENGINE === 'sdk') {
  const prereq = sandboxPrerequisites()
  if (!prereq.ok) throw new Error(`the Bash sandbox cannot run here: missing ${prereq.missing.join(', ')}. Refusing to run unconfined.`)
}
const realClaude = ENGINE === 'fake' ? '/bin/false' : findRealClaude(flag('claude'))
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
const ROOT = join(OUT, 'triggers')
const DIR = join(ROOT, `${stamp}-${randomBytes(3).toString('hex')}`)
mkdirSync(DIR, { recursive: true, mode: 0o700 })
const log = (s: string): void => {
  const l = `${new Date().toISOString()} ${redact(s)}\n`
  writeFileSync(join(DIR, 'driver.log'), l, { flag: 'a', mode: 0o600 })
  process.stdout.write(l)
}

/** A fake turn: the skill listing, then the Skill call (unless --fake-miss names it), then a line of text. */
function fakeTurn(bed: Bed, project: string, skill: TriggerSkill, skills: string[]): AgentSession {
  const t = new FakeTranscript(bed.configDir, project, MODEL)
  return {
    async send(text) {
      t.user(text)
      t.context(`The following skills are available for use with the Skill tool:\n${skills.map((n) => `- ${n}: …`).join('\n')}`)
      if (FAKE_MISS !== skill) t.tool('Skill', { skill }, `Launching skill: ${skill}`)
      t.text('Looking at it.')
      return { text: 'Looking at it.', sessionId: t.sessionId }
    },
    abort() {
      /* nothing runs */
    },
    async close() {
      /* nothing to close */
    },
  }
}

async function oneTurn(skill: TriggerSkill, n: number, capUsd: number): Promise<TriggerRun> {
  const runDir = join(DIR, `${skill}-${n}`)
  const project = join(runDir, 'project')
  mkdirSync(project, { recursive: true, mode: 0o700 })
  writeText(join(project, 'README.md'), '# books\n\nThe finance folder: invoices, receipts, the monthly close.\n', 0o644)
  const skills = installProjectSkills(project, PLUGIN)
  const git = (...a: string[]): void => {
    spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd: project })
  }
  git('init', '-q', '-b', 'main')
  git('add', 'README.md')
  git('commit', '-qm', 'books')
  writeFileSync(join(project, '.git', 'info', 'exclude'), '.claude/\n')
  const bed = makeBed(runDir, 'bed', realClaude, { model: MODEL, effort: EFFORT })
  const conf = armConfinement({ silos: false, runDir, repo: REPO, pluginDirs: [], bedTmp: bed.tmp, configDir: bed.configDir, project, loopback: [] })
  writeBedSettings(bed.configDir, { model: MODEL, effort: EFFORT }, confinementSettings(conf))
  const denials: GuardLog = { denied: [], askAnswered: 0 }
  const session: AgentSession =
    ENGINE === 'fake'
      ? fakeTurn(bed, project, skill, skills)
      : sdkSession({
          cwd: project,
          env: engineEnv(bed, token),
          claudeBin: bed.realClaude,
          model: MODEL,
          effort: EFFORT,
          eventsFile: join(runDir, 'events.jsonl'),
          owner: fakeOwner(),
          confinement: conf,
          denials,
        })
  const started = Date.now()
  let stop: TriggerStatus | null = null
  // stop the turn once the skill is loaded (what is measured has happened), or at its cap
  const watchdog = setInterval(
    () => {
      const ss = runTranscripts(bed.configDir, project)
      if (firedIn(ss, skill).fired) stop = 'fired'
      else if (rollup(ss).usd > capUsd) stop = 'dnf-usd'
      else if (Date.now() - started > TURN_MS) stop = 'dnf-wall'
      if (stop) {
        clearInterval(watchdog)
        session.abort()
      }
    },
    ENGINE === 'fake' ? 50 : 2_000,
  )
  let end: TurnEnd | null = null
  try {
    end = await session.send(PROMPTS[skill])
  } catch (e) {
    end = { text: '', sessionId: null, error: redact(e instanceof Error ? e.message : String(e)) }
  } finally {
    clearInterval(watchdog)
    await session.close()
  }
  const ss = runTranscripts(bed.configDir, project)
  const f = firedIn(ss, skill)
  const usd = rollup(ss).usd
  dropBedTmp(bed)
  const status: TriggerStatus = f.fired ? 'fired' : (stop ?? (end?.error ? 'error' : 'not-fired'))
  return {
    skill,
    n,
    status,
    fired: f.fired,
    skillCalls: f.skillCalls,
    usd,
    ms: Date.now() - started,
    runDir,
    ...(status === 'error' && end?.error ? { error: end.error } : {}),
  }
}

async function main(): Promise<void> {
  log(`trigger probe: ${SKILLS.join(', ')} × ${RUNS} on ${MODEL} (effort ${EFFORT}), engine ${ENGINE}, budget $${BUDGET} → ${DIR}`)
  const runs: TriggerRun[] = []
  let spent = 0
  for (const { skill, n } of order) {
    if (spent >= BUDGET) {
      runs.push({ skill, n, status: 'not-run', fired: false, skillCalls: {}, usd: 0, ms: 0, runDir: null, error: 'the budget is spent' })
      log(`${skill}-${n}: not run (budget spent)`)
      continue
    }
    const r = await oneTurn(skill, n, Math.min(TURN_USD, BUDGET - spent))
    spent = round(spent + r.usd)
    runs.push(r)
    log(
      `${skill}-${n}: ${r.status} — $${r.usd.toFixed(4)}, ${Math.round(r.ms / 1000)} s; skills called: ${
        Object.entries(r.skillCalls)
          .map(([k, v]) => `${k}×${v}`)
          .join(', ') || 'none'
      }${r.error ? `; ${r.error}` : ''}`,
    )
  }
  const rows = triggerRows(runs, SKILLS, RUNS)
  const at = new Date().toISOString()
  const record = {
    schema: 'bench-method-triggers/1',
    at,
    engine: ENGINE,
    model: MODEL,
    effort: EFFORT,
    runsPerSkill: RUNS,
    budget: BUDGET,
    turnUsd: TURN_USD,
    usd: spent,
    green: rows.every((r) => r.pass),
    rows,
    runs,
    descriptions,
    prompts: Object.fromEntries(SKILLS.map((s) => [s, { sha256: sha256(PROMPTS[s]), chars: PROMPTS[s].length }])),
    ...benchState(REPO),
    dir: DIR,
  }
  writeText(join(DIR, 'triggers.json'), `${redact(JSON.stringify(record, null, 2))}\n`)
  writeText(join(DIR, 'triggers.md'), triggerTable(rows, { model: MODEL, effort: EFFORT, at, usd: spent, budget: BUDGET, descriptions }))
  copyFileSync(join(DIR, 'triggers.json'), join(ROOT, 'latest.json'))
  copyFileSync(join(DIR, 'triggers.md'), join(ROOT, 'latest.md'))
  for (const r of rows) log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.skill}: fired ${r.fired}/${r.planned}`)
  log(`trigger probe ${record.green ? 'GREEN' : 'RED'} ($${spent.toFixed(2)}) → ${join(DIR, 'triggers.md')}`)
  process.exitCode = record.green ? 0 : 1
}

main().catch((e: unknown) => {
  log(`error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`)
  process.exitCode = 2
})

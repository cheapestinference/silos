// matrix.ts — the pilot and the main run of arm-matrix v2 (§7, §8): a
// matrix of entries (cell × scenario × repetition, plus the pilot's
// probes), run SEQUENTIALLY one `run.ts` each, in randomised complete
// blocks (scenario × repetition: every cell once, a seeded order inside the
// block), resumable and under a budget. Meant to be launched by a Silos
// command automation with BENCH_OAUTH_TOKEN in its env, never from a
// session's Bash.
//
//   node bench/method/matrix.ts --matrix pilot [--out <dir>] [--budget 300] [--seed <n>] [--engine sdk|fake]
//   node bench/method/matrix.ts --matrix main --pilot <pilot dir> [--lean] [--drop l1-depot-large] [--budget 1500] …
//   node bench/method/matrix.ts --matrix pilot|main --out <dir> --read      (the readings and the summary only)
//   node bench/method/matrix.ts --matrix control --cell C@solo --scenarios u1-shelf-brief,t1-shelf-trap [--reps 5]
//        --control-tree <dir> --treatment-tree <dir> --out <dir>   (the control preset: ONE cell, both product
//        trees in every block; `control.ts` makes the trees from two commits and launches this)
//   node bench/method/matrix.ts --matrix control --cell C@solo --scenarios … --treatment-conduct <manifest>
//        [--control-conduct <manifest>|builtin] --out <dir>   (two conduct sets on THIS checkout's product:
//        each side's bed installs its silo's conduct for the agent, run.ts --conduct; no control
//        manifest = the builtin words)
//        [--target <scenario>] [--text-tokens <n>] [--guard-scenarios <a,b>]   (the bar's target scenario,
//        the text's own size in tokens and the scenarios its guard pools — default: the launched scenarios
//        but the target; kept in matrix.json, read back by --read)
//   node bench/method/matrix.ts --matrix control --out <dir> --read [--target <scenario>] [--text-tokens <n>]
//        [--guard-scenarios <a,b>]   (control.md rebuilt from the run folder: a row per run, passes per
//        side, the bar's reading; no runs)
//   … --dry-run      (print the order, each entry a resume would skip marked; run nothing, write nothing)
// Every other flag goes to run.ts as is (--effort, --owner-model, --claude, --stall-min, --poll-sec;
// --model sets the main run's model — the pilot's Sonnet probe names its own).
//
// Resume: an entry is found again by its label (run.json `label`); one that
// ended in anything but an error is skipped; an errored one is retried up to
// --retries times (default 1). The budget counts every labelled run in the
// out dir (arms and the scripted owner, list price): no entry starts once it
// is spent. Guard (as stage0.ts): a real run starts only on green Gate A and
// Gate B records made on this bench commit, newer than it, on a clean rig,
// covering every cell the matrix uses. The main run also needs the pilot's
// findings (`--pilot <dir>`) and refuses when they say stop (§8 step 4)
// unless `--past-stop` is given.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { BENCH, cellId } from './arms.ts'
import { writeText } from './lib/fsutil.ts'
import { stage0Allowed } from './lib/gate-checks.ts'
import {
  blockOrder,
  controlEntries,
  controlTable,
  mainEntries,
  matrixExit,
  pilotEntries,
  pilotFindings,
  readRuns,
  resumeState,
  spent,
  type Entry,
  type Findings,
} from './lib/matrix.ts'
import { loadScenario, SCENARIOS } from './lib/scenario.ts'
import { controlSides, readConductManifest, sideRunArgs, type SideSource } from './lib/conduct.ts'
// a Silos restart closes the pipe this run's output went to: writing to it
// must not kill the run (main-v2, 30-11: 88 runs lost to EPIPE after a restart)
for (const s of [process.stdout, process.stderr]) s.on('error', () => {})

const argv = process.argv.slice(2)
const flag = (n: string, d?: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : d
}
const MATRIX = flag('matrix')
if (MATRIX !== 'pilot' && MATRIX !== 'main' && MATRIX !== 'control') {
  console.error(
    'usage: node bench/method/matrix.ts --matrix pilot|main|control [--out <dir>] [--budget <usd>] [--seed <n>] [--engine sdk|fake] [--dry-run] [--read]',
  )
  process.exit(2)
}
const stamp = new Date().toISOString().slice(0, 10)
const RUNS_ROOT = '/home/ubuntu/.silos/agent-state/silos/bench/runs'
const OUT = flag('out', join(RUNS_ROOT, `${MATRIX}-${stamp}`))!
const SEED = Number(flag('seed', stamp.replace(/-/g, '')))
const BUDGET = Number(flag('budget', MATRIX === 'pilot' ? '300' : MATRIX === 'control' ? '200' : '1500'))
const RETRIES = Number(flag('retries', '1'))
const ENGINE = flag('engine', 'sdk')!
const GATES = flag('gates', join(RUNS_ROOT, 'gates'))!
const DRY = argv.includes('--dry-run')
const READ_ONLY = argv.includes('--read')
const OWN = [
  '--matrix',
  '--out',
  '--seed',
  '--budget',
  '--retries',
  '--gates',
  '--pilot',
  '--drop',
  '--only',
  '--cell',
  '--scenarios',
  '--reps',
  '--control-tree',
  '--treatment-tree',
  '--control-conduct',
  '--treatment-conduct',
  '--target',
  '--text-tokens',
  '--guard-scenarios',
]
const OWN_BOOL = ['--dry-run', '--read', '--lean', '--past-stop']
const pass = argv.filter((a, i) => !OWN.includes(a) && !OWN.includes(argv[i - 1] ?? '') && !OWN_BOOL.includes(a))
const passModel = flag('model')

// the control preset's two sides: two product trees (two commits) or two conduct sets on this checkout
let SIDES: { control: SideSource; treatment: SideSource } | null = null
if (MATRIX === 'control' && !READ_ONLY) {
  if (!flag('cell') || !flag('scenarios')) {
    console.error('the control preset needs --cell and --scenarios, and --control-tree/--treatment-tree (control.ts makes the trees) or --treatment-conduct')
    process.exit(2)
  }
  try {
    SIDES = controlSides({
      controlTree: flag('control-tree'),
      treatmentTree: flag('treatment-tree'),
      controlConduct: flag('control-conduct'),
      treatmentConduct: flag('treatment-conduct'),
    })
    // a manifest that does not read is refused before any bed is built
    for (const sd of [SIDES.control, SIDES.treatment]) if ('conduct' in sd && sd.conduct !== null) readConductManifest(sd.conduct)
  } catch (e) {
    console.error((e as Error).message)
    process.exit(2)
  }
}
const conductRecord = (sd: SideSource | undefined): unknown => {
  if (!sd || !('conduct' in sd)) return undefined
  if (sd.conduct === null) return 'builtin'
  const c = readConductManifest(sd.conduct)
  return { file: c.file, sha256: c.sha256, id: c.id, version: c.version, units: c.units.map((u) => ({ slot: u.slot, texts: u.hash })) }
}
let entries: Entry[] =
  MATRIX === 'pilot'
    ? pilotEntries()
    : MATRIX === 'control'
      ? READ_ONLY
        ? []
        : controlEntries({ cell: flag('cell')!, scenarios: flag('scenarios')!.split(','), reps: Number(flag('reps', '5')) })
      : mainEntries({ lean: argv.includes('--lean'), drop: flag('drop')?.split(',') ?? [] })
const only = flag('only')?.split(',')
if (only) entries = entries.filter((e) => only.some((o) => e.id.includes(o)))
const order = blockOrder(entries, SEED)

function findingsMd(f: Findings): string {
  const pct = (x: number | null): string => (x === null ? '—' : `${Math.round(x * 100)} %`)
  return [
    `# Pilot findings (arm-matrix v2 §8 step 3)`,
    '',
    `**Stop (§8 step 4): ${f.stop ? 'YES' : 'no'}**${f.why.length ? ` — ${f.why.join('; ')}` : ''}`,
    '',
    '## Discrimination (A@solo hidden-test share; ≥ 95 % = harden once or drop)',
    ...f.discrimination.map((d) => `- ${d.scenario}: ${pct(d.aShare)}${d.ceiling ? ' — AT THE CEILING' : ''}`),
    '',
    `## Engagement (B@solo method skills on U1 and L1): ${f.engagement.engaged === null ? 'unknown' : f.engagement.engaged ? 'engaged' : 'NOT engaged — read B and D-chat as not engaged; the question becomes text against nothing (A+, C+)'}`,
    ...Object.entries(f.engagement.bSkills).map(([sc, xs]) => `- ${sc}: ${xs.join(', ') || 'none'}`),
    '',
    `## Chain (who split L1 into tasks): ${f.chain.splitBy.join(', ') || 'nobody'}${f.chain.dropL1 ? ' — drop L1 from the main run (--drop l1-depot-large)' : ''}`,
    '',
    `## Model (B − A hidden share, Opus vs Sonnet): ${f.modelVerdict}`,
    ...f.model.map((m) => `- ${m.scenario}: Opus ${m.opus === null ? '—' : m.opus.toFixed(2)}, Sonnet ${m.sonnet === null ? '—' : m.sonnet.toFixed(2)}`),
    '',
    `## Price (mean USD per base run, arms + owner); recommended main run re-quoted: ${f.quote.mainRecommended === null ? 'not priceable yet' : `$${f.quote.mainRecommended} (with 23 % for probes, the owner and reruns)`}`,
    ...Object.entries(f.quote.perRun).map(([sc, usd]) => `- ${sc}: $${usd}`),
    '',
  ].join('\n')
}

function readAndSummarise(): Findings | null {
  const runs = readRuns(OUT).map((x) => x.run)
  spawnSync(process.execPath, [join(BENCH, 'summarize.ts'), OUT, '--out', join(OUT, 'summary.md')], { stdio: 'inherit' })
  if (MATRIX === 'control') {
    // the target and the text's size: given now, or as the matrix was launched with them
    const launched = existsSync(join(OUT, 'matrix.json'))
      ? (JSON.parse(readFileSync(join(OUT, 'matrix.json'), 'utf8')) as {
          target?: string | null
          textTokens?: number | null
          guard?: string[] | null
          entries?: Entry[]
        })
      : {}
    const target = flag('target') ?? launched.target ?? null
    const textTokens = Number(flag('text-tokens') ?? launched.textTokens ?? 0)
    // the guard pools the scenarios named, or the ones the matrix was last launched with (a folder can hold
    // runs of an earlier launch on other scenarios: they stay in the table, outside the bar)
    const launchedScenarios = launched.entries?.length ? [...new Set(launched.entries.map((e) => e.scenario))] : null
    const guard = flag('guard-scenarios')?.split(',') ?? launched.guard ?? launchedScenarios
    const md = `# Control against treatment\n\n${controlTable(runs, { ruleOf: (sc) => loadScenario(sc).pass, target, textTokens, guard })}\n`
    writeText(join(OUT, 'control.md'), md)
    console.log(`\n${md}`)
  }
  if (MATRIX !== 'pilot') return null
  const f = pilotFindings(runs)
  writeText(join(OUT, 'pilot-findings.json'), `${JSON.stringify(f, null, 2)}\n`)
  writeText(join(OUT, 'pilot-findings.md'), findingsMd(f))
  console.log(`\n${findingsMd(f)}`)
  return f
}

if (READ_ONLY) {
  readAndSummarise()
  process.exit(0)
}

// the scenarios must exist (authored and validated: Gate 0)
const missing = [...new Set(order.map((e) => e.scenario))].filter((sc) => !existsSync(join(SCENARIOS, sc, 'scenario.json')))
if (missing.length) {
  console.error(`the ${MATRIX} needs scenarios that do not exist: ${missing.join(', ')}`)
  if (!DRY) process.exit(3)
}

if (ENGINE !== 'fake' && !DRY) {
  const cells = [...new Set(order.map((e) => cellId(e.arm, e.policy)))]
  const g = stage0Allowed(GATES, join(BENCH, '..', '..'), cells)
  if (!g.ok) {
    console.error(
      `the ${MATRIX} is refused — the gates are not green for this rig:\n${g.why.map((w) => `  - ${w}`).join('\n')}\nRun \`node bench/method/gates.ts --gate A\` and \`--gate B\` (from a Silos command automation with BENCH_OAUTH_TOKEN) first.`,
    )
    process.exit(3)
  }
  if (MATRIX === 'main') {
    const pdir = flag('pilot')
    const pf = pdir ? join(pdir, 'pilot-findings.json') : ''
    if (!pdir || !existsSync(pf)) {
      console.error(
        "the main run needs the pilot's findings: --pilot <pilot dir> (with pilot-findings.json; `matrix.ts --matrix pilot --out <dir> --read` writes them)",
      )
      process.exit(3)
    }
    const f = JSON.parse(readFileSync(pf, 'utf8')) as Findings
    if (f.stop && !argv.includes('--past-stop')) {
      console.error(`the pilot says stop (§8 step 4): ${f.why.join('; ')}. Harden the scenarios and run the pilot again, or pass --past-stop.`)
      process.exit(3)
    }
  }
}

console.log(`${MATRIX} → ${OUT}; seed ${SEED}; ${order.length} entries in ${new Set(order.map((e) => e.block)).size} blocks; budget $${BUDGET}`)
if (DRY) {
  // what a resume does with each entry, and what the folder already spent; the folder is left as it is
  const runs = readRuns(OUT).map((x) => x.run)
  const st = resumeState(order, runs)
  for (const e of order) {
    const s = st.get(e.id)!
    console.log(
      `  ${e.id}  (${e.group})${s.done ? '  — finished: skipped' : s.errors > RETRIES ? `  — ${s.errors} errored: skipped (past --retries ${RETRIES})` : s.errors ? `  — ${s.errors} errored: retried` : ''}`,
    )
  }
  const todo = order.filter((e) => !st.get(e.id)!.done && st.get(e.id)!.errors <= RETRIES).length
  console.log(
    `${todo} of ${order.length} entries would run; the folder holds ${runs.length} run(s), $${spent(runs.filter((r) => r.label)).toFixed(2)} spent of the $${BUDGET} budget`,
  )
  process.exit(0)
}
try {
  setPriority(10)
} catch {
  /* as is */
}
mkdirSync(OUT, { recursive: true, mode: 0o700 })
writeText(
  join(OUT, 'matrix.json'),
  `${JSON.stringify({ schema: 'bench-method-matrix/1', matrix: MATRIX, seed: SEED, budget: BUDGET, engine: ENGINE, at: new Date().toISOString(), ...(MATRIX === 'control' ? { target: flag('target') ?? null, textTokens: flag('text-tokens') ? Number(flag('text-tokens')) : null, guard: flag('guard-scenarios')?.split(',') ?? null, ...(SIDES && 'conduct' in SIDES.treatment ? { conduct: { control: conductRecord(SIDES.control), treatment: conductRecord(SIDES.treatment) } } : {}) } : {}), entries: order }, null, 2)}\n`,
)

let stoppedOnBudget = false
entries: for (const e of order) {
  // an errored attempt is retried here, up to --retries, before the next entry
  for (;;) {
    const runs = readRuns(OUT).map((x) => x.run)
    const st = resumeState([e], runs).get(e.id)!
    if (st.done) {
      console.log(`skip ${e.id}: finished`)
      continue entries
    }
    if (st.errors > RETRIES) {
      console.log(`skip ${e.id}: ${st.errors} errored attempt(s), past --retries ${RETRIES}`)
      continue entries
    }
    const usd = spent(runs.filter((r) => r.label))
    if (usd >= BUDGET) {
      console.log(`budget spent ($${usd.toFixed(2)} of $${BUDGET}): stopping before ${e.id}`)
      stoppedOnBudget = true
      break entries
    }
    console.log(`\n=== ${e.id} (${e.group}; spent so far $${usd.toFixed(2)}${st.errors ? `; retry ${st.errors} of ${RETRIES}` : ''}) ===`)
    const model = e.model ?? passModel
    const args = [
      join(BENCH, 'run.ts'),
      '--arm',
      e.arm,
      '--policy',
      e.policy,
      '--scenario',
      e.scenario,
      '--label',
      e.id,
      '--out',
      OUT,
      '--engine',
      ENGINE,
      ...(e.bootstrap ? ['--bootstrap'] : []),
      ...(model ? ['--model', model] : []),
      ...(e.side && SIDES ? sideRunArgs(SIDES[e.side]) : []),
      ...pass.filter((a, i) => a !== '--model' && pass[i - 1] !== '--model' && a !== '--engine' && pass[i - 1] !== '--engine'),
    ]
    spawnSync(process.execPath, args, { stdio: 'inherit' })
  }
}
const runs = readRuns(OUT).map((x) => x.run)
const end = matrixExit(order, runs, { retries: RETRIES, stoppedOnBudget })
console.log(
  `\n${end.finished}/${order.length} entries finished; spent $${spent(runs.filter((r) => r.label)).toFixed(2)}${end.why.length ? `; ${end.why.join('; ')}` : ''}`,
)
readAndSummarise()
// the bar's reading (no target, a guard that breaks) is the table's to say, never the exit code's
process.exitCode = end.code

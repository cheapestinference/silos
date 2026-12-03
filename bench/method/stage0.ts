// stage0.ts — stage 0 of the method benchmark (plan §6), kept for plumbing
// (arm-matrix v2 §9; the pilot and the main run are matrix.ts): one M
// scenario, each arm once at its default policy, SEQUENTIALLY (concurrency 1), in a seeded random
// order, then the summary table. Meant to be launched by a Silos command
// automation, never from a session's Bash.
//
//   node bench/method/stage0.ts [--out <runs dir>] [--gates <gates dir>] [--engine sdk|fake] [--seed <n>] [--arms A,B,…]
// Every other flag is passed to run.ts as is (--model, --effort, --owner-model, --claude).
//
// The guard (design §3): a real stage 0 (--engine sdk, the default) starts
// only when the latest Gate A and Gate B records gates.ts wrote
// (`<gates dir>/latest-A.json`, `latest-B.json`; default
// /home/ubuntu/.silos/agent-state/silos/bench/runs/gates) are green, newer
// than the last commit touching bench/method, made on that commit, and the
// rig has no uncommitted change. The fake engine spends nothing and is not
// guarded.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { ARM_IDS, armOf, BENCH, cellId, defaultPolicy } from './arms.ts'
import { stage0Allowed } from './lib/gate-checks.ts'

const argv = process.argv.slice(2)
const flag = (n: string, d?: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : d
}
const stamp = new Date().toISOString().slice(0, 10)
const OUT = flag('out', join('/home/ubuntu/.silos/agent-state/silos/bench/runs', `stage0-${stamp}`))!
const SEED = Number(flag('seed', stamp.replace(/-/g, '')))
const ARMS = (flag('arms') ?? ARM_IDS.join(',')).split(',')
const GATES = flag('gates', '/home/ubuntu/.silos/agent-state/silos/bench/runs/gates')!
const OWN = ['--out', '--seed', '--arms', '--gates']
const pass = argv.filter((a, i) => !OWN.includes(a) && !OWN.includes(argv[i - 1] ?? ''))
if ((flag('engine') ?? 'sdk') !== 'fake') {
  const g = stage0Allowed(
    GATES,
    join(BENCH, '..', '..'),
    ARMS.map((a) => cellId(a, defaultPolicy(armOf(a).id))),
  )
  if (!g.ok) {
    console.error(
      `stage 0 refused — the gates are not green for this rig:\n${g.why.map((w) => `  - ${w}`).join('\n')}\nRun \`node bench/method/gates.ts --gate A\` and \`--gate B\` (from a Silos command automation with BENCH_OAUTH_TOKEN) first.`,
    )
    process.exit(3)
  }
}
try {
  setPriority(10)
} catch {
  /* as is */
}
mkdirSync(OUT, { recursive: true, mode: 0o700 })

// a seeded shuffle (mulberry32): the order is random but reproducible
let s = SEED >>> 0
const rand = (): number => {
  s = (s + 0x6d2b79f5) >>> 0
  let t = s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const order = [...ARMS]
for (let i = order.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1))
  ;[order[i], order[j]] = [order[j]!, order[i]!]
}
console.log(`stage 0 → ${OUT}; seed ${SEED}; order ${order.join(' → ')}`)

const results: Array<{ arm: string; exit: number | null }> = []
for (const arm of order) {
  console.log(`\n=== arm ${arm} ===`)
  const r = spawnSync(process.execPath, [join(BENCH, 'run.ts'), '--arm', arm, '--out', OUT, ...pass], { stdio: 'inherit' })
  results.push({ arm, exit: r.status })
}
spawnSync(process.execPath, [join(BENCH, 'summarize.ts'), OUT, '--out', join(OUT, 'summary.md')], { stdio: 'inherit' })
console.log(`\n${results.map((r) => `${r.arm}: exit ${r.exit}`).join(' · ')}`)
process.exitCode = results.every((r) => r.exit === 0) ? 0 : 1

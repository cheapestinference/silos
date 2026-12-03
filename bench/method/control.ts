// control.ts — the control preset (CONTRIBUTING «A sentence ships with its
// control run»): the same cell on the same scenarios, run on the product of
// two commits with THIS checkout's rig, interleaved in seeded blocks, and a
// control-against-treatment table (`<out>/control.md`).
//
//   node bench/method/control.ts --control <ref> --treatment <ref> --scenarios u1-shelf-brief,t1-shelf-trap
//        [--cell C@solo] [--reps 5] [--budget 200] [--out <dir>] [--target <scenario>] [--text-tokens <n>]
//        [--guard-scenarios <a,b>] (other flags go to matrix.ts / run.ts)
//   node bench/method/control.ts --treatment-conduct <manifest> [--control-conduct <manifest>|builtin] --scenarios …
//        (two conduct sets instead of two commits: the same product tree, this checkout; each side's bed
//        installs its silo's conduct for the agent — run.ts --conduct — and no control manifest is the
//        builtin words. conduct-by-silos.md §2 «Testing a replacement silo»)
//
// Each ref is checked out once, detached, under the repo's .worktrees/
// (bench-<sha>): the bed runs that tree's server, plugin and fence; the
// rig, the scenarios and the gates are this checkout's. Meant to be
// launched by a Silos command automation with BENCH_OAUTH_TOKEN, like
// matrix.ts. Each run passes or fails its scenario's pass rule
// (scenario.json `pass`); control.md has a row per run, the passes per side
// and the reading of CONTRIBUTING rule 7's bar on the --target scenario. The
// others are its guard, read on `solved` pooled over them (treatment ≥ 90 %
// and at most one fewer than the control; --guard-scenarios names them);
// with no --target the bar is the guard and the cost. The rig prints the
// reading; people decide. Not
// clear-cut: the same command with --reps 10 and the same --out runs 5 more
// a side. `matrix.ts --matrix control --out <dir> --read` rebuilds control.md.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BENCH } from './arms.ts'

const argv = process.argv.slice(2)
const flag = (n: string, d?: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : d
}
const REPO = join(BENCH, '..', '..')
const control = flag('control'),
  treatment = flag('treatment'),
  scenarios = flag('scenarios')
const conducts = flag('treatment-conduct') !== undefined || flag('control-conduct') !== undefined
if (!scenarios || (conducts ? control || treatment : !control || !treatment)) {
  console.error(
    'usage: node bench/method/control.ts (--control <ref> --treatment <ref> | --treatment-conduct <manifest> [--control-conduct <manifest>|builtin]) --scenarios <a,b> [--cell C@solo] [--reps 5] [--budget 200] [--out <dir>] [--target <scenario>] [--text-tokens <n>]',
  )
  process.exit(2)
}
const git = (...a: string[]): { ok: boolean; out: string; err: string } => {
  const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8' })
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() }
}

function treeOf(ref: string): string {
  const sha = git('rev-parse', '--verify', `${ref}^{commit}`)
  if (!sha.ok) {
    console.error(`no commit ${ref}: ${sha.err}`)
    process.exit(2)
  }
  const dir = join(REPO, '.worktrees', `bench-${sha.out.slice(0, 12)}`)
  if (!existsSync(dir)) {
    const add = git('worktree', 'add', '--detach', dir, sha.out)
    if (!add.ok) {
      console.error(`cannot check ${ref} out: ${add.err}`)
      process.exit(3)
    }
  }
  return dir
}

const OWN = ['--control', '--treatment', '--scenarios', '--cell', '--reps']
const pass = argv.filter((a, i) => !OWN.includes(a) && !OWN.includes(argv[i - 1] ?? ''))
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
const args = [
  join(BENCH, 'matrix.ts'),
  '--matrix',
  'control',
  '--cell',
  flag('cell', 'C@solo')!,
  '--scenarios',
  scenarios,
  '--reps',
  flag('reps', '5')!,
  // two commits: a tree each; two conduct sets: matrix.ts takes --control-conduct/--treatment-conduct as given
  ...(conducts ? [] : ['--control-tree', treeOf(control!), '--treatment-tree', treeOf(treatment!)]),
  ...(flag('out') ? [] : ['--out', join('/home/ubuntu/.silos/agent-state/silos/bench/runs', `control-${stamp}`)]),
  ...pass,
]
const r = spawnSync(process.execPath, args, { stdio: 'inherit' })
process.exitCode = r.status ?? 1

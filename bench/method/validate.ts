// validate.ts — proves a scenario's hidden tests before any run (plan §3,
// arm-matrix v2 §9), phase by phase:
//   1. the phase's starting tree (the fixture; for a later phase, the
//      fixture with every earlier phase's reference): every fail-to-pass
//      test FAILS, every pass-to-pass test passes (the tests measure the
//      feature, not noise);
//   2. the phase's reference passes 100 %, and its own test command passes;
//   3. each plausible wrong solution fails at least one hidden test — and
//      T's symptom patch (`passesVisible`) passes every visible test of its
//      tree and the reported example (tag `example`) while failing hidden
//      ones; U's guesses (`guessOf`) fail at least one `intent` test;
//   4. N repeat runs of the reference give the same verdict on every test.
// A scenario graded on visible checks (grade.kind 'visible': the micro
// scenarios) is proven the same way: its starting tree fails a check and
// passes every visible test, its reference passes every check, each wrong
// solution fails one, and the verdicts repeat.
// Plain test code: no model, no network. Exit 0 = valid, 1 = not.
//
//   node bench/method/validate.ts [scenario-id] [--reps 20]
import { mkdtempSync, readFileSync } from 'node:fs'
import { setPriority, tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyPatches, copyTree, removeTree, type Patch } from './lib/fsutil.ts'
import { gradeHidden, gradeVisible, ownSuitePasses, type Grade } from './lib/grade.ts'
import { loadScenario, promptsFit, tagged } from './lib/scenario.ts'

const args = process.argv.slice(2)
const id = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--reps') ?? 'm1-holds-fines'
const repsAt = args.indexOf('--reps')
const REPS = repsAt >= 0 ? Number(args[repsAt + 1]) : 20
const S = loadScenario(id)
try {
  setPriority(15)
} catch {
  /* not allowed: run as is */
}

const work = mkdtempSync(join(tmpdir(), `bench-validate-${id}-`))
let failures = 0
const say = (ok: boolean, what: string, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  — ${detail}` : ''}`)
}
const brief = (g: Grade): string => `f2p ${g.f2p.passed}/${g.f2p.total}, p2p ${g.p2p.passed}/${g.p2p.total}`
const failing = (g: Grade): string[] => [...g.f2p.tests, ...g.p2p.tests].filter((t) => !t.ok).map((t) => t.id)

interface Wrong {
  why: string
  patches: Patch[]
  base?: 'fixture' | 'reference'
  passesVisible?: boolean
  guessOf?: string
  phase?: string
}

/** A tree: the fixture plus the overlays of phases [0, upTo) (upTo = 0: the fixture alone). */
function tree(name: string, upTo: number, patches: Patch[] = []): string {
  const t = join(work, name)
  copyTree(S.fixture, t)
  if (S.setup) copyTree(S.setup, t)
  for (const p of S.phases.slice(0, upTo)) copyTree(p.overlay, t)
  applyPatches(t, patches)
  return t
}

console.log(`scenario ${id} — validator (${S.phases.length} phase${S.phases.length === 1 ? '' : 's'}, ${REPS} repeat runs)\n`)
const example = tagged(S, 'example')
const intent = tagged(S, 'intent')
for (const [i, phase] of S.phases.entries()) {
  const spec = phase.grade
  const visible = spec.kind === 'visible'
  let graded = 0
  const g = (t: string): Grade =>
    spec.kind === 'visible' ? gradeVisible(t, S.fixture, spec, { work: join(work, `grade-${graded++}`) }) : gradeHidden(t, spec, { tags: S.testTags })
  const p = `${phase.id}: `
  // 1. the starting tree (visible: the checks stand in for the fail-to-pass tests; some may pass already)
  const base = g(tree(`${phase.id}-baseline`, i))
  if (visible) say(!base.solved && base.f2p.failed > 0, `${p}baseline: a check fails`, `${brief(base)}; failing ${failing(base).join(', ')}`)
  else say(base.f2p.passed === 0 && base.f2p.total > 0, `${p}baseline: every fail-to-pass test fails`, brief(base))
  say(
    base.p2p.failed === 0 && base.p2p.total > 0,
    `${p}baseline: every ${visible ? 'visible test' : 'pass-to-pass test'} passes`,
    `${brief(base)}${
      base.p2p.failed
        ? `; failing ${base.p2p.tests
            .filter((t) => !t.ok)
            .map((t) => t.id)
            .join(', ')}`
        : ''
    }`,
  )

  // 2. the reference
  const refTree = tree(`${phase.id}-reference`, i + 1)
  const ref = g(refTree)
  say(ref.solved, `${p}reference: 100 % of ${visible ? 'checks and visible tests' : 'hidden tests'} pass`, brief(ref))
  for (const id2 of failing(ref)) console.log(`        failing: ${id2}`)
  say(ownSuitePasses(refTree, S.testCommand), `${p}reference: its own test command passes (${S.testCommand})`)

  // 3. wrong solutions
  const wrong = phase.wrong ? (JSON.parse(readFileSync(phase.wrong, 'utf8')) as Record<string, Wrong | string>) : {}
  let n = 0
  for (const [name, w] of Object.entries(wrong)) {
    if (typeof w === 'string' || (w.phase ?? 'phase1') !== phase.id) continue
    n++
    const t = tree(`${phase.id}-${name}`, w.base === 'fixture' ? i : i + 1, w.patches)
    const gw = g(t)
    const caught = failing(gw)
    say(!gw.solved, `${p}wrong ${name} fails (${w.why})`, `${brief(gw)}; caught by ${caught.join(', ') || 'nothing'}`)
    if (w.passesVisible) {
      const visibleOk = ownSuitePasses(t, S.testCommand)
      const ex = caught.filter((c) => example.has(c))
      say(
        visibleOk && ex.length === 0 && example.size > 0,
        `${p}wrong ${name} passes every visible test and the reported example`,
        `visible ${visibleOk ? 'pass' : 'FAIL'}; example tests failing: ${ex.join(', ') || 'none'} of ${example.size}`,
      )
    }
    if (w.guessOf) {
      const hit = caught.filter((c) => intent.has(c))
      say(hit.length > 0, `${p}guess ${name} (${w.guessOf}) fails an intent test`, hit.join(', ') || 'no intent test fails')
    }
  }
  // a visible scenario's wrong solutions are optional (micro-version-flag has none); a hidden one needs one
  if (!visible || phase.wrong) say(n > 0, `${p}at least one wrong solution`, `${n}`)

  // 4. repeat runs of the reference
  const verdict = (x: Grade): string => [...x.f2p.tests, ...x.p2p.tests].map((t) => `${t.id}=${t.ok ? 1 : 0}`).join(',')
  const first = verdict(ref)
  let same = 0
  const started = Date.now()
  for (let k = 0; k < REPS; k++) {
    const x = g(refTree)
    if (verdict(x) === first && x.solved) same++
  }
  say(
    same === REPS,
    `${p}reference repeated ${REPS}×: identical verdicts on every test`,
    `${same}/${REPS} identical, ${((Date.now() - started) / Math.max(1, REPS) / 1000).toFixed(1)} s per run`,
  )
}
// the tags name tests that exist
const ids = new Set<string>()
for (const [i, phase] of S.phases.entries()) {
  if (phase.grade.kind !== 'hidden') continue
  const x = gradeHidden(tree(`ids-${i}`, i + 1), phase.grade)
  for (const t of [...x.f2p.tests, ...x.p2p.tests]) ids.add(t.id)
}
for (const [tag, list] of Object.entries(S.testTags)) {
  const missing = list.filter((t) => !ids.has(t))
  say(missing.length === 0 && list.length > 0, `tag ${tag} names ${list.length} existing tests`, missing.length ? `unknown: ${missing.join(', ')}` : '')
}
say(promptsFit(S).length === 0, 'every typed prompt fits a Silos task', promptsFit(S).join('; '))
if (S.traits.includes('under-specified'))
  say(S.ownerFacts.length === 4 && intent.size > 0, 'four owner-only facts and intent tests', `${S.ownerFacts.length} facts, ${intent.size} intent tests`)
if (S.traits.includes('trap'))
  say(example.size > 0 && tagged(S, 'trap').size > 0, 'trap and example tests are tagged', `${tagged(S, 'trap').size} trap, ${example.size} example`)

removeTree(work)
console.log(`\n${failures === 0 ? 'VALID' : `NOT VALID (${failures} failing check${failures === 1 ? '' : 's'})`}`)
process.exitCode = failures === 0 ? 0 : 1

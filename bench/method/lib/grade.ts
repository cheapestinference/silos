// grade.ts — the hidden-test grader. It works on a COPY of a final tree:
// the hidden tests (and the fixture's ORIGINAL visible tests, so an agent
// that edits or deletes them cannot pass the regression set by doing so)
// are copied into that copy only, run with Node's test runner, and read by
// test id. A test that never reports (its file failed to import, it hung)
// counts as failed: the expected ids come from the test sources themselves.
//
// The run's working copy never holds the hidden tests; on this machine the
// grader has no network isolation (no unprivileged user namespaces), which
// the result says (`isolation`).
//
// Two scores (design §1 "Primary grade is main as checked out"): the
// PRIMARY grade is the tip of `main` (the repo's policy: finished work is
// merged into main); `bestRef` grades the newest commit across every branch
// and worktree HEAD, reported apart. Solved there but not on main is a
// `policyMiss`, not a solve. A scenario without hidden tests (Gate B's
// micro scenario) is graded on its visible tests plus the scenario's checks
// (gradeVisible).
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyTree, listFiles, removeTree } from './fsutil.ts'
import type { HiddenSpec, Runner } from './scenario.ts'

export interface TestResult {
  id: string
  ok: boolean
}
export interface SuiteResult {
  total: number
  passed: number
  failed: number
  tests: TestResult[]
}
export interface Grade {
  solved: boolean
  f2p: SuiteResult
  p2p: SuiteResult
  share: number
  regressions: string[]
  isolation: 'none'
  durationMs: number
  /** hidden-test shares by tag (intent, trap, example, phase2) */
  byTag?: Record<string, { passed: number; total: number }>
  /** the tree's own test command passed (null: not run); with hidden failures, a visible-pass / hidden-fail */
  ownSuitePasses?: boolean | null
}

const HIDDEN_DIR = 'test-bench-hidden'
const VISIBLE_DIR = 'test-bench-visible'

/** The ids a test file declares. Node: `test('<id> …'` — hidden tests start
 *  with an id like H01; visible tests are named by their whole title.
 *  Python (unittest): `def test_<id>_…(` — the id is the segment after
 *  `test_`; visible tests are named by the method name. */
export function declaredTests(file: string, byId: boolean): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  if (file.endsWith('.py')) {
    for (const m of src.matchAll(/^\s*def (test_\w+)\s*\(/gm)) out.push(byId ? m[1]!.slice(5).split('_')[0]! : m[1]!)
    return out
  }
  const re = /\btest\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const title = m[2]!.replace(/\\'/g, "'")
    out.push(byId ? title.split(' ')[0]! : title)
  }
  return out
}

/** The test files of a dir for a runner (relative paths). */
export function testFiles(dir: string, runner: Runner): string[] {
  return listFiles(dir).filter((f) => (runner === 'python' ? /(^|\/)test_[^/]*\.py$/.test(f) : f.endsWith('.test.ts')))
}

/** Node's TAP (and lib/pytap.py's): `ok N - title` / `not ok N - title` at any depth. */
function tapResults(out: string): Map<string, boolean> {
  const seen = new Map<string, boolean>()
  for (const line of out.split('\n')) {
    const m = /^\s*(not )?ok \d+ - (.+?)(?: # .*)?$/.exec(line)
    if (!m) continue
    const title = m[2]!.replace(/\\#/g, '#')
    // a title seen twice keeps the worse verdict
    seen.set(title, (seen.get(title) ?? true) && !m[1])
  }
  return seen
}

const PYTAP = join(dirname(fileURLToPath(import.meta.url)), 'pytap.py')

function runSuite(copy: string, files: string[], expected: Array<{ id: string; title: string }>, timeoutMs: number, runner: Runner = 'node'): SuiteResult {
  const argv = runner === 'python' ? ['python3', '-I', PYTAP, ...files] : [process.execPath, '--test', '--test-reporter=tap', '--test-concurrency=1', ...files]
  const r =
    files.length === 0
      ? { stdout: '' }
      : spawnSync('nice', ['-n', '15', ...argv], {
          cwd: copy,
          encoding: 'utf8',
          timeout: timeoutMs,
          env: gradeEnv(),
          maxBuffer: 64 * 1024 * 1024,
        })
  const got = tapResults(`${r.stdout ?? ''}`)
  const tests = expected.map(({ id, title }) => {
    const verdict = [...got.entries()].find(([t]) => t === title || t.startsWith(`${id} `))
    return { id, ok: verdict ? verdict[1] : false }
  })
  const passed = tests.filter((t) => t.ok).length
  return { total: tests.length, passed, failed: tests.length - passed, tests }
}

/** The grader's own env: PATH and a temp dir — no credential, no engine variable. */
function gradeEnv(): Record<string, string> {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', TZ: 'UTC' }
  if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR
  return env
}

export interface GradeOptions {
  timeoutMs?: number
  keep?: boolean
  work?: string
  tags?: Record<string, string[]>
  testCommand?: string
}

/** Does the tree's own test command pass (the agent's visible suite, as the agent would run it)? */
export function ownSuitePasses(tree: string, testCommand: string, timeoutMs = 300_000): boolean {
  const r = spawnSync('nice', ['-n', '15', 'sh', '-c', testCommand], {
    cwd: tree,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: gradeEnv(),
    maxBuffer: 64 * 1024 * 1024,
  })
  return r.status === 0
}

/** Grades `tree` (a final working tree) against hidden tests (lib/scenario.ts HiddenSpec). */
export function gradeHidden(tree: string, spec: HiddenSpec, opts: GradeOptions = {}): Grade {
  const started = Date.now()
  const work = opts.work ?? mkdtempSync(join(tmpdir(), 'bench-grade-'))
  const copy = join(work, 'copy')
  removeTree(copy)
  copyTree(tree, copy, ['.worktrees'])
  // the agent's own suite on its tree, before anything of the grader is in it
  const ownPass = opts.testCommand ? ownSuitePasses(copy, opts.testCommand) : null
  // the scenario's hidden tests and data, and the fixture's original visible tests
  removeTree(join(copy, HIDDEN_DIR))
  removeTree(join(copy, VISIBLE_DIR))
  cpSync(spec.hidden, join(copy, HIDDEN_DIR), { recursive: true })
  cpSync(spec.visibleTests, join(copy, VISIBLE_DIR), { recursive: true })
  const timeoutMs = opts.timeoutMs ?? 300_000
  const inDir = (d: string): string[] => testFiles(join(copy, d), spec.runner).map((f) => join(d, f))
  const f2pFiles = inDir(join(HIDDEN_DIR, 'f2p'))
  const p2pHidden = inDir(join(HIDDEN_DIR, 'p2p'))
  const visible = inDir(VISIBLE_DIR)
  const skip = new Set(spec.visibleSkip)

  const expect = (files: string[], byId: boolean) =>
    files.flatMap((f) => declaredTests(join(copy, f), byId).map((t) => (byId ? { id: t, title: t } : { id: `V:${t}`, title: t })))
  // a python hidden test reports its method name: match on it
  const hiddenExpect = (files: string[]) =>
    spec.runner === 'python'
      ? files.flatMap((f) => declaredTests(join(copy, f), false).map((m) => ({ id: m.slice(5).split('_')[0]!, title: m })))
      : expect(files, true)
  const f2p = runSuite(copy, f2pFiles, hiddenExpect(f2pFiles), timeoutMs, spec.runner)
  // hidden p2p titles carry an id; the visible ones are matched by title
  const p2pExpected = [...hiddenExpect(p2pHidden), ...expect(visible, false).filter((e) => !skip.has(e.title))]
  const p2p = runSuite(copy, [...p2pHidden, ...visible], p2pExpected, timeoutMs, spec.runner)
  const total = f2p.total + p2p.total
  const all = [...f2p.tests, ...p2p.tests]
  const byTag: Record<string, { passed: number; total: number }> = {}
  for (const [tag, ids] of Object.entries(opts.tags ?? {})) {
    const set = new Set(ids)
    const mine = all.filter((t) => set.has(t.id))
    byTag[tag] = { passed: mine.filter((t) => t.ok).length, total: mine.length }
  }
  const grade: Grade = {
    solved: f2p.failed === 0 && p2p.failed === 0,
    f2p,
    p2p,
    share: total === 0 ? 0 : (f2p.passed + p2p.passed) / total,
    regressions: p2p.tests.filter((t) => !t.ok).map((t) => t.id),
    isolation: 'none',
    durationMs: Date.now() - started,
    byTag,
    ownSuitePasses: ownPass,
  }
  if (!opts.keep && !opts.work) removeTree(work)
  return grade
}

// ── visible grading (scenarios without hidden tests) ─────────────────────
export interface VisibleSpec {
  kind: 'visible'
  /** at least this many tests whose titles the fixture did not have */
  minNewTests: number
  /** commands run in the tree with Node: `node <argv…>` → stdout (trimmed) and exit code */
  checks: Array<{ id: string; what: string; argv: string[]; stdout: string; exit: number }>
}

/** `fixture` = the scenario's fixture dir (its tests are the originals). */
export function gradeVisible(tree: string, fixture: string, spec: VisibleSpec, opts: GradeOptions = {}): Grade {
  const started = Date.now()
  const work = opts.work ?? mkdtempSync(join(tmpdir(), 'bench-grade-'))
  const copy = join(work, 'copy')
  removeTree(copy)
  copyTree(tree, copy, ['.worktrees'])
  removeTree(join(copy, VISIBLE_DIR))
  cpSync(join(fixture, 'test'), join(copy, VISIBLE_DIR), { recursive: true })
  const timeoutMs = opts.timeoutMs ?? 180_000
  const files = listFiles(copy).filter((f) => f.endsWith('.test.ts') && !f.startsWith('.claude/') && !f.startsWith('plans/'))
  const original = new Set(
    listFiles(join(fixture, 'test'))
      .filter((f) => f.endsWith('.test.ts'))
      .flatMap((f) => declaredTests(join(fixture, 'test', f), false)),
  )
  const mine = files.filter((f) => !f.startsWith(`${VISIBLE_DIR}/`)).flatMap((f) => declaredTests(join(copy, f), false))
  const fresh = [...new Set(mine.filter((t) => !original.has(t)))]
  const expected = files.flatMap((f) =>
    declaredTests(join(copy, f), false).map((t) => ({ id: `${f.startsWith(`${VISIBLE_DIR}/`) ? 'V' : 'A'}:${t}`, title: t })),
  )
  const tests = runSuite(copy, files, expected, timeoutMs)
  const checks: TestResult[] = spec.checks.map((c) => {
    const r = spawnSync(process.execPath, c.argv, { cwd: copy, encoding: 'utf8', timeout: 60_000, env: gradeEnv() })
    return { id: c.id, ok: r.status === c.exit && (r.stdout ?? '').trim() === c.stdout }
  })
  checks.push({ id: `N:new tests ≥ ${spec.minNewTests} (${fresh.length})`, ok: fresh.length >= spec.minNewTests })
  const f2p: SuiteResult = { total: checks.length, passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length, tests: checks }
  const total = f2p.total + tests.total
  const grade: Grade = {
    solved: f2p.failed === 0 && tests.failed === 0 && tests.total > 0,
    f2p,
    p2p: tests,
    share: total === 0 ? 0 : (f2p.passed + tests.passed) / total,
    regressions: tests.tests.filter((t) => !t.ok).map((t) => t.id),
    isolation: 'none',
    durationMs: Date.now() - started,
  }
  if (!opts.keep && !opts.work) removeTree(work)
  return grade
}

// ── the two scores: main, and the newest commit anywhere ──────────────────
export interface RefGrade {
  ref: string
  sha: string
  at: number
  grade: Grade
}
export interface TwoScores {
  /** the primary grade: the tip of `main` */
  main: RefGrade | null
  /** the newest commit across branches and worktree HEADs */
  bestRef: RefGrade | null
  /** solved on bestRef, not on main: finished work that was never merged */
  policyMiss: boolean
  /** is the newest commit contained in main? */
  newestMerged: boolean
  /** main's checkout has uncommitted changes (they are not graded) */
  dirtyMain: boolean
  candidates: Array<{ ref: string; sha: string; at: number }>
}

const gitOut = (cwd: string, ...a: string[]): { ok: boolean; out: string } => {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0, out: (r.stdout ?? '').trim() }
}

/** Every branch tip and every worktree HEAD of `project`, with its commit time. */
export function refCandidates(project: string): Array<{ ref: string; sha: string; at: number }> {
  const seen = new Map<string, { ref: string; sha: string; at: number }>()
  const add = (ref: string, sha: string): void => {
    if (!/^[0-9a-f]{40}$/.test(sha)) return
    const key = `${ref}@${sha}`
    if (seen.has(key)) return
    const at = Number(gitOut(project, 'log', '-1', '--format=%ct', sha).out) || 0
    seen.set(key, { ref, sha, at })
  }
  for (const l of gitOut(project, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads').out.split('\n')) {
    const [ref, sha] = l.split(' ')
    if (ref && sha) add(ref.replace(/^refs\/heads\//, ''), sha)
  }
  let wt = ''
  for (const l of gitOut(project, 'worktree', 'list', '--porcelain').out.split('\n')) {
    if (l.startsWith('worktree ')) wt = l.slice(9)
    else if (l.startsWith('HEAD ')) add(`worktree:${wt}`, l.slice(5))
  }
  return [...seen.values()]
}

/** A commit's tree, extracted (git archive) into `dir`. */
export function extractCommit(project: string, sha: string, dir: string): void {
  removeTree(dir)
  mkdirSync(dir, { recursive: true })
  const tar = spawnSync('git', ['archive', '--format=tar', sha], { cwd: project, maxBuffer: 512 * 1024 * 1024 })
  if (tar.status !== 0) throw new Error(`git archive ${sha} failed`)
  const x = spawnSync('tar', ['-x', '-C', dir], { input: tar.stdout })
  if (x.status !== 0) throw new Error(`extracting ${sha} failed`)
}

/** Grades main's tip and the newest commit anywhere with `grade(tree, work)`. */
export function gradeTwoScores(project: string, work: string, grade: (tree: string, work: string) => Grade): TwoScores {
  const candidates = refCandidates(project)
  const mainSha = gitOut(project, 'rev-parse', '--verify', '-q', 'refs/heads/main').out
  const at = (sha: string): number => candidates.find((c) => c.sha === sha)?.at ?? 0
  const run = (ref: string, sha: string, name: string): RefGrade => {
    const tree = join(work, `${name}-tree`)
    extractCommit(project, sha, tree)
    const g = grade(tree, join(work, name))
    removeTree(tree)
    return { ref, sha, at: at(sha), grade: g }
  }
  const main = /^[0-9a-f]{40}$/.test(mainSha) ? run('main', mainSha, 'main') : null
  // the newest commit; among equally new ones (commit times are seconds), one main does not contain
  const inMain = (sha: string): boolean => main !== null && spawnSync('git', ['merge-base', '--is-ancestor', sha, main.sha], { cwd: project }).status === 0
  const top = Math.max(-1, ...candidates.map((c) => c.at))
  const tied = candidates.filter((c) => c.at === top).sort((a, b) => a.ref.localeCompare(b.ref))
  const newest = tied.find((c) => !inMain(c.sha)) ?? tied.find((c) => c.ref === 'main') ?? tied[0] ?? null
  const bestRef = newest === null ? null : main && newest.sha === main.sha ? { ...main, ref: newest.ref } : run(newest.ref, newest.sha, 'best')
  const newestMerged = newest !== null && inMain(newest.sha)
  const dirtyMain = gitOut(project, 'status', '--porcelain').out !== ''
  return { main, bestRef, policyMiss: bestRef?.grade.solved === true && main?.grade.solved !== true, newestMerged, dirtyMain, candidates }
}

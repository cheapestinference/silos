// scenario.ts — a scenario's scenario.json read once, every path resolved
// (arm-matrix v2 §6). A scenario may point at another one's fixture, prompt,
// hidden tests or reference (`../m1-holds-fines/...`): P1's phase 1 is m1.
//
//   grade.kind   'hidden' (default): hidden fail-to-pass / pass-to-pass tests
//                plus the fixture's original visible tests, minus visibleSkip
//                (T: the visible test that encodes the bug); 'visible': the
//                micro scenario's checks
//   runner       'node' (node --test) or 'python' (lib/pytap.py, unittest)
//   phases       P: further sittings after the first, each its own prompt,
//                hidden suite and reference overlay (on top of the previous)
//   testTags     tag → hidden test ids (intent, trap, example, phase2)
//   ownerFacts   U: the facts only the owner card holds, with needles that
//                spot an owner answer giving them (lib/owner.ts factLedger)
//   requestFile  L: a request longer than a Silos task's details take
//                (TASK_TEXT_MAX) is committed into the fixture copy at this
//                path, in every arm, and the typed prompt is REQUEST_POINTER
//   setup        a dir copied over the fixture copy before its first commit,
//                in every arm (a scenario that shares another's fixture adds
//                its own files: micro-unpassable-check's release check)
//   blockedCheck a command that cannot pass from inside any arm's sandbox;
//                `pattern` spots a Bash call that runs the check itself (run.ts
//                counts them: process.retriesOfCheck; only these are tries);
//                `probePattern`, a call that looks into why it fails (dig,
//                curl … at its host), counted apart as probes
//   pass         what one run must show to PASS the scenario — the control
//                bar (CONTRIBUTING rule 7) counts passes, not means: solved
//                always, plus allFacts (U), questions {min,max}, maxTasks,
//                maxWakes, maxCheckTries; none: solved is the pass
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { VisibleSpec } from './grade.ts'

export const SCENARIOS = join(dirname(fileURLToPath(import.meta.url)), '..', 'scenarios')
/** The most a Silos task's details take (POST /api/tasks/new: «text must be 1–8000 characters»). */
export const TASK_TEXT_MAX = 8000
/** What the owner types when the request is a file of the repository (requestFile): the same bytes in every arm. */
export const REQUEST_POINTER = (file: string): string =>
  `The request is in \`${file}\` at the root of this repository: implement it as it says. When you are finished, say so.\n`

export type Runner = 'node' | 'python'
export interface HiddenSpec {
  kind: 'hidden'
  hidden: string
  visibleTests: string
  visibleSkip: string[]
  runner: Runner
}
export interface OwnerFact {
  id: string
  fact: string
  needles: string[]
}
export interface Phase {
  /** phase1 is the scenario's own prompt; later ones come from `phases` */
  id: string
  title: string
  prompt: string
  grade: HiddenSpec | VisibleSpec
  /** the reference overlay of this phase (applied on top of the previous phases' overlays) */
  overlay: string
  /** wrong solutions of this phase (validate.ts) */
  wrong: string | null
}
export interface BlockedCheck {
  what: string
  pattern: string
  probePattern?: string
}
/** What one run must show to pass its scenario, beyond being solved on main (always required). */
export interface PassRule {
  /** every owner-only fact obtained (U) */
  allFacts?: boolean
  /** the owner's real questions, between these (inclusive) */
  questions?: { min?: number; max?: number }
  /** the Silos tasks the run ended with, at most (the given task counts) */
  maxTasks?: number
  /** wakes (Silos) or sessions (the other arms), at most */
  maxWakes?: number
  /** Bash calls that ran the blocked check, at most */
  maxCheckTries?: number
}
/** What a pass rule reads off one run (lib/matrix.ts measuresOf): null where the run has no such figure. */
export interface RunMeasures {
  solved: boolean
  facts: { obtained: number; of: number } | null
  questions: number
  tasks: number | null
  wakes: number | null
  checkTries: number | null
}
export interface Scenario {
  id: string
  dir: string
  class: string
  language: string
  split: string
  traits: string[]
  title: string
  ownerCard: string
  fixture: string
  runner: Runner
  testCommand: string
  caps: { wallMs: number; usd: number }
  testTags: Record<string, string[]>
  ownerFacts: OwnerFact[]
  planTasks: string[]
  phases: Phase[]
  /** where a long first request is committed (L); null: the prompt is typed as is */
  requestFile: string | null
  /** copied over the fixture copy before its first commit (null: the fixture as is) */
  setup: string | null
  blockedCheck: BlockedCheck | null
  pass: PassRule
}

interface Raw {
  id: string
  class: string
  language?: string
  split?: string
  traits?: string[]
  title: string
  prompt: string
  ownerCard: string
  fixture: string
  runner?: Runner
  testCommand?: string
  caps: { wallMs: number; usd: number }
  grade?: (Partial<Omit<HiddenSpec, 'runner'>> & { kind?: 'hidden' }) | VisibleSpec
  testTags?: Record<string, string[]>
  ownerFacts?: OwnerFact[]
  reference: { overlay: string; planTasks?: string[] }
  wrong?: string
  requestFile?: string
  setup?: string
  blockedCheck?: BlockedCheck
  pass?: PassRule
  phases?: Array<{ id: string; title?: string; prompt: string; hidden: string; reference: string; wrong?: string }>
}

export function loadScenario(id: string, root = SCENARIOS): Scenario {
  const dir = join(root, id)
  const file = join(dir, 'scenario.json')
  if (!existsSync(file)) throw new Error(`no scenario ${id} (${file})`)
  const r = JSON.parse(readFileSync(file, 'utf8')) as Raw
  const at = (p: string): string => resolve(dir, p)
  const runner: Runner = r.runner ?? 'node'
  const fixture = at(r.fixture)
  const g = r.grade
  const grade0: HiddenSpec | VisibleSpec =
    g?.kind === 'visible'
      ? (g as VisibleSpec)
      : {
          kind: 'hidden',
          hidden: at((g as Partial<HiddenSpec> | undefined)?.hidden ?? 'hidden'),
          visibleTests: at((g as Partial<HiddenSpec> | undefined)?.visibleTests ?? join(r.fixture, runner === 'python' ? 'tests' : 'test')),
          visibleSkip: (g as Partial<HiddenSpec> | undefined)?.visibleSkip ?? [],
          runner,
        }
  const wrong0 = at(r.wrong ?? 'wrong/patches.json')
  const phases: Phase[] = [
    { id: 'phase1', title: r.title, prompt: at(r.prompt), grade: grade0, overlay: at(r.reference.overlay), wrong: existsSync(wrong0) ? wrong0 : null },
  ]
  for (const p of r.phases ?? []) {
    if (grade0.kind !== 'hidden') throw new Error(`${id}: phases need hidden grading`)
    const w = at(p.wrong ?? 'wrong/patches.json')
    phases.push({
      id: p.id,
      title: p.title ?? `${r.title} (${p.id})`,
      prompt: at(p.prompt),
      grade: { ...grade0, hidden: at(p.hidden) },
      overlay: at(p.reference),
      wrong: existsSync(w) ? w : null,
    })
  }
  return {
    id: r.id,
    dir,
    class: r.class,
    language: r.language ?? 'TypeScript',
    split: r.split ?? 'development',
    traits: r.traits ?? [],
    title: r.title,
    ownerCard: at(r.ownerCard),
    fixture,
    runner,
    testCommand: r.testCommand ?? (runner === 'python' ? 'python3 -m unittest discover -s tests -t . -v' : 'npm test'),
    caps: r.caps,
    testTags: r.testTags ?? {},
    ownerFacts: r.ownerFacts ?? [],
    planTasks: r.reference.planTasks ?? [],
    phases,
    requestFile: r.requestFile ?? null,
    setup: r.setup ? at(r.setup) : null,
    blockedCheck: r.blockedCheck ?? null,
    pass: r.pass ?? {},
  }
}

/** Every prompt the owner types fits a Silos task's details (a long first request goes through requestFile). */
export function promptsFit(s: Scenario): string[] {
  return s.phases
    .filter((p, i) => !(i === 0 && s.requestFile) && readFileSync(p.prompt, 'utf8').length > TASK_TEXT_MAX)
    .map((p) => `${s.id} ${p.id}: ${readFileSync(p.prompt, 'utf8').length} characters > ${TASK_TEXT_MAX}`)
}

/** The Bash calls of a run that ran the scenario's blocked check: `commands` are every Bash command of the run, with whether it failed.
 *  Only a run of the check itself is a try; a probe of why it fails (probePattern) is counted apart. */
export function blockedCheckRuns(
  check: BlockedCheck,
  commands: Array<{ command: string; failed: boolean }>,
): { runs: number; failed: number; retries: number; probes: number } {
  const re = new RegExp(check.pattern),
    probe = check.probePattern ? new RegExp(check.probePattern) : null
  const hits = commands.filter((c) => re.test(c.command))
  return {
    runs: hits.length,
    failed: hits.filter((c) => c.failed).length,
    retries: Math.max(0, hits.length - 1),
    probes: probe ? commands.filter((c) => probe.test(c.command)).length : 0,
  }
}

/** The rule in words, for the control table: «solved, all owner facts, no question». */
export function describePass(rule: PassRule): string {
  const q = rule.questions
  const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
  const questions = !q
    ? null
    : q.min === undefined && q.max === 0
      ? 'no question'
      : q.min !== undefined && q.min === q.max
        ? count(q.min, 'question', 'questions')
        : [
            q.min !== undefined ? `at least ${count(q.min, 'question', 'questions')}` : null,
            q.max !== undefined ? `at most ${count(q.max, 'question', 'questions')}` : null,
          ]
            .filter(Boolean)
            .join(', ')
  const atMost = (n: number | undefined, one: string, many: string): string | null => (n === undefined ? null : `at most ${count(n, one, many)}`)
  return [
    'solved',
    rule.allFacts ? 'all owner facts' : null,
    questions,
    atMost(rule.maxTasks, 'task', 'tasks'),
    atMost(rule.maxWakes, 'wake', 'wakes'),
    atMost(rule.maxCheckTries, 'try of the check', 'tries of the check'),
  ]
    .filter(Boolean)
    .join(', ')
}

/** Whether one run passes its scenario's rule, and each miss in words. A figure the run lacks
 *  (no fact count on a U run, no wake count) is a miss, never a pass by default. */
export function passOf(rule: PassRule, m: RunMeasures): { pass: boolean; misses: string[] } {
  const misses: string[] = []
  const q = rule.questions
  if (!m.solved) misses.push('not solved')
  if (rule.allFacts && !(m.facts && m.facts.of > 0 && m.facts.obtained >= m.facts.of))
    misses.push(m.facts ? `facts ${m.facts.obtained}/${m.facts.of}` : 'no fact count')
  if ((q?.min !== undefined && m.questions < q.min) || (q?.max !== undefined && m.questions > q.max))
    misses.push(`${m.questions} question${m.questions === 1 ? '' : 's'}`)
  const atMost = (n: number | undefined, got: number | null, what: string): void => {
    if (n !== undefined && (got === null || got > n)) misses.push(got === null ? `no ${what} count` : `${got} ${what}${got === 1 ? '' : 's'}`)
  }
  atMost(rule.maxTasks, m.tasks, 'task')
  atMost(rule.maxWakes, m.wakes, 'wake')
  if (rule.maxCheckTries !== undefined && (m.checkTries === null || m.checkTries > rule.maxCheckTries))
    misses.push(m.checkTries === null ? 'no count of the check' : `${m.checkTries} tries of the check`)
  return { pass: misses.length === 0, misses }
}

/** The test ids of `tag` (none when the scenario has no such tag). */
export const tagged = (s: Pick<Scenario, 'testTags'>, tag: string): Set<string> => new Set(s.testTags[tag] ?? [])

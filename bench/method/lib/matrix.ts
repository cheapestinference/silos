// matrix.ts (lib) — the pilot and the main run of arm-matrix v2 as data
// (§7, §8), and the pure rules the runner (../matrix.ts) and the tests use:
// the entries, randomised complete blocks, resume, the budget, and the
// pilot's five readings with its stop rule.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { CELLS, cellId, type ArmId, type Policy } from '../arms.ts'
import { describePass, passOf, type PassRule, type RunMeasures } from './scenario.ts'

export interface Entry {
  /** stable id: the run's --label, how a finished run is found again (resume) */
  id: string
  /** the block it belongs to (scenario × repetition): every cell once per block */
  block: string
  arm: ArmId
  policy: Policy
  scenario: string
  rep: number
  /** a model other than the run's default (the pilot's Sonnet probe) */
  model?: string
  /** D, F: upstream's bootstrap in the wakes (the pilot's probe) */
  bootstrap?: boolean
  /** why it is in the matrix (pilot: base, probe-…; control: control, treatment) */
  group: string
  /** control preset: which product tree this entry runs (`--control-tree` / `--treatment-tree`) */
  side?: 'control' | 'treatment'
}

export const T1 = 't1-shelf-trap',
  U1 = 'u1-shelf-brief',
  P1 = 'p1-holds-change',
  L1 = 'l1-depot-large'
export const T2 = 't2-depot-trap',
  U2 = 'u2-depot-brief',
  MICRO = 'micro-version-flag'
export const SONNET = 'claude-sonnet-5-5'

const entry = (e: Omit<Entry, 'id' | 'block'>): Entry => {
  const tag = `${e.bootstrap ? '+boot' : ''}${e.model ? `+${e.model}` : ''}${e.side ? `:${e.side}` : ''}`
  const block = `${e.scenario}#${e.rep}`
  return { ...e, block, id: `${block}:${cellId(e.arm, e.policy)}${tag}` }
}

/** The pilot (§8 step 2): one run each, solo — A, B, C, E, F on T1, U1, P1; A, B, E on L1. Probes:
 *  C+ on U1 and P1; D with the bootstrap on U1; F with the bootstrap on U1 (F without it is a base
 *  run); A and B on Sonnet 5.5 on T1, U1, P1; A and E at review on T1. */
export function pilotEntries(): Entry[] {
  const out: Entry[] = []
  for (const scenario of [T1, U1, P1])
    for (const arm of ['A', 'B', 'C', 'E', 'F'] as const) out.push(entry({ arm, policy: 'solo', scenario, rep: 1, group: 'base' }))
  for (const arm of ['A', 'B', 'E'] as const) out.push(entry({ arm, policy: 'solo', scenario: L1, rep: 1, group: 'base' }))
  for (const scenario of [U1, P1]) out.push(entry({ arm: 'C+', policy: 'solo', scenario, rep: 1, group: 'probe-gist' }))
  out.push(entry({ arm: 'D', policy: 'solo', scenario: U1, rep: 1, bootstrap: true, group: 'probe-bootstrap' }))
  out.push(entry({ arm: 'F', policy: 'solo', scenario: U1, rep: 1, bootstrap: true, group: 'probe-bootstrap' }))
  for (const scenario of [T1, U1, P1])
    for (const arm of ['A', 'B'] as const) out.push(entry({ arm, policy: 'solo', scenario, rep: 1, model: SONNET, group: 'probe-model' }))
  for (const arm of ['A', 'E'] as const) out.push(entry({ arm, policy: 'review', scenario: T1, rep: 1, group: 'probe-review' }))
  return out
}

/** The main run (§7): every cell once per block; blocks = scenario × repetition.
 *  Recommended: P1 ×2, T1 ×2, T2 ×2, U1 ×2, U2 ×2, L1 ×1, micro ×1 over the fifteen cells (180).
 *  Lean: T1, U1 only, `review` on A, C, E only (13 cells; 104). `drop` removes scenarios (the
 *  pilot's Chain reading may drop L1). */
export function mainEntries(o: { lean?: boolean; drop?: string[] } = {}): Entry[] {
  const reps: Array<[string, number]> = o.lean
    ? [
        [P1, 2],
        [T1, 2],
        [U1, 2],
        [L1, 1],
        [MICRO, 1],
      ]
    : [
        [P1, 2],
        [T1, 2],
        [T2, 2],
        [U1, 2],
        [U2, 2],
        [L1, 1],
        [MICRO, 1],
      ]
  const cells = o.lean ? CELLS.filter((c) => c.policy !== 'review' || ['A', 'C', 'E'].includes(c.arm)) : CELLS
  const out: Entry[] = []
  for (const [scenario, n] of reps) {
    if (o.drop?.includes(scenario)) continue
    for (let rep = 1; rep <= n; rep++) for (const c of cells) out.push(entry({ arm: c.arm, policy: c.policy, scenario, rep, group: 'main' }))
  }
  return out
}

/** The control preset (CONTRIBUTING «A sentence ships with its control run»): ONE cell over the
 *  given scenarios, each repetition run on the control commit's product AND on the treatment's —
 *  both in the same block, so the seeded order interleaves them and drift hits both sides. */
export function controlEntries(o: { cell: string; scenarios: string[]; reps: number }): Entry[] {
  const [arm, policy] = o.cell.split('@') as [ArmId, Policy]
  if (!CELLS.some((c) => c.arm === arm && c.policy === policy))
    throw new Error(`no cell ${o.cell}: one of ${CELLS.map((c) => cellId(c.arm, c.policy)).join(', ')}`)
  const out: Entry[] = []
  for (const scenario of o.scenarios)
    for (let rep = 1; rep <= o.reps; rep++)
      for (const side of ['control', 'treatment'] as const) out.push(entry({ arm, policy, scenario, rep, group: side, side }))
  return out
}

// ── the control table (CONTRIBUTING rule 7): a row per run, passes per side, the bar's reading ──
export type Side = 'control' | 'treatment'
const sideOf = (r: Run): Side | null => (String(r.label).endsWith(':treatment') ? 'treatment' : String(r.label).endsWith(':control') ? 'control' : null)
const repOf = (r: Run): number => Number(/#(\d+):/.exec(String(r.label))?.[1] ?? 0)

export type Measures = RunMeasures & { checkProbes: number | null; firstRequest: number | null; usd: number; decided: number | null }
/** What the control table reads off one run.json (null where the run has no such figure). */
export function measuresOf(r: Run): Measures {
  const f = r.people?.facts
  const num = (x: unknown): number | null => (typeof x === 'number' ? x : null)
  return {
    solved: r.result?.solved === true,
    facts: f && typeof f.of === 'number' ? { obtained: Number(f.obtained) || 0, of: f.of } : null,
    questions: Number(r.people?.ownerCalls?.question) || 0,
    tasks: num(r.process?.plan?.silosTasks?.count),
    // a Silos arm counts its wakes; the others their sessions
    wakes: num(r.process?.wakes?.total) ?? num(r.process?.sessions),
    checkTries: num(r.process?.retriesOfCheck?.runs),
    // dig, curl … at the check's host: looking into why it fails, not a try (a run before the count: null)
    checkProbes: num(r.process?.retriesOfCheck?.probes),
    firstRequest: num(r.overheadTokens?.mean),
    usd: (Number(r.cost?.usd) || 0) + (Number(r.cost?.owner?.usd) || 0),
    // the agent's task notes that start `Decided:` (run.ts, lib/decided.ts); a run before the count: null
    decided: num(r.process?.plan?.decidedNotes),
  }
}

export interface ControlRow {
  side: Side
  scenario: string
  rep: number
  pass: boolean
  misses: string[]
  m: Measures
}
/** One row per finished run of a control matrix (an errored run counts nowhere), judged by its scenario's pass rule. */
export function controlRows(runs: Run[], ruleOf: (scenario: string) => PassRule): ControlRow[] {
  const rows: ControlRow[] = []
  for (const r of runs) {
    const side = sideOf(r)
    if (r.status === 'error' || !r.result || !side) continue
    const m = measuresOf(r)
    const v = passOf(ruleOf(String(r.scenario)), m)
    rows.push({ side, scenario: String(r.scenario), rep: repOf(r), pass: v.pass, misses: v.misses, m })
  }
  return rows.sort((x, y) => x.scenario.localeCompare(y.scenario) || x.rep - y.rep || x.side.localeCompare(y.side))
}

export type Reading = 'meets' | 'five-more' | 'fails' | 'nothing-to-fix' | 'incomplete' | 'no-target'
/** The bar of CONTRIBUTING rule 7, read off the rows. The target is read at 5 runs a side, or at 10
 *  once both sides have them (the first 5 or 10 by repetition): at 5, control ≥ 4 is nothing to fix;
 *  control ≤ 1 and treatment 5 meets it; control ≤ 3 and treatment ≥ 4 is not clear-cut — 5 more a
 *  side; at 10, control ≤ 5 and treatment ≥ 8 meets it. The guard (`guard`, default every scenario
 *  but the target) reads `solved`, pooled over its scenarios — each side's runs up to the target's
 *  stage, or all of them with no target: the treatment solves at least 90 % of its runs and at most
 *  one fewer than the control (scaled to the treatment's runs when the sides differ). A guard
 *  scenario's own pass rule (owner facts, questions) is reported, not guarded. With no target the
 *  bar is the guard and the cost. Cost, over the runs read: no more wakes per run and no larger
 *  first request than the control plus `textTokens`; USD up more than 20 % asks for 5 more a side
 *  while a scenario read has fewer than 10. The rig reads; people decide. */
export function readBar(
  rows: ControlRow[],
  o: { target?: string | null; textTokens?: number; guard?: string[] | null } = {},
): { reading: Reading; why: string[] } {
  const why: string[] = []
  const scenarios = [...new Set(rows.map((r) => r.scenario))].sort()
  const guard = [...new Set(o.guard ?? scenarios)].filter((sc) => sc !== o.target).sort()
  if (!o.target && guard.length === 0)
    return { reading: 'no-target', why: ['no target scenario (--target) and no guard scenario: the counts are above, the bar is not read'] }
  const side = (sc: string, s: Side): ControlRow[] => rows.filter((r) => r.scenario === sc && r.side === s).sort((x, y) => x.rep - y.rep)
  const read: ControlRow[] = []
  let nothing = false,
    incomplete = false,
    fails = false,
    more = false
  let cap = Infinity
  const pair = (x: { stage: number; c: number; t: number }): string => `control ${x.c}/${x.stage}, treatment ${x.t}/${x.stage}`
  if (o.target) {
    if (!scenarios.includes(o.target)) return { reading: 'incomplete', why: [`no finished run of the target ${o.target}`] }
    const c = side(o.target, 'control'),
      t = side(o.target, 'treatment')
    const n = Math.min(c.length, t.length)
    const stage = n >= 10 ? 10 : n >= 5 ? 5 : 0
    if (stage === 0)
      return { reading: 'incomplete', why: [`target ${o.target}: ${c.length} control and ${t.length} treatment runs finished; the bar reads 5 a side`] }
    const cs = c.slice(0, stage),
      ts = t.slice(0, stage)
    read.push(...cs, ...ts)
    cap = stage
    const tg = { stage, c: cs.filter((r) => r.pass).length, t: ts.filter((r) => r.pass).length }
    if (stage === 5) {
      if (tg.c >= 4) {
        nothing = true
        why.push(`target ${o.target}: ${pair(tg)} — the control already passes: nothing to fix, the sentence does not ship`)
      } else if (tg.c <= 1 && tg.t === 5) why.push(`target ${o.target}: ${pair(tg)} — clear-cut`)
      else if (tg.c <= 3 && tg.t >= 4) {
        more = true
        why.push(`target ${o.target}: ${pair(tg)} — not clear-cut: 5 more a side, then control ≤ 5/10 and treatment ≥ 8/10`)
      } else {
        fails = true
        why.push(`target ${o.target}: ${pair(tg)} — misses the bar (control ≤ 3, treatment ≥ 4)`)
      }
    } else if (tg.c <= 5 && tg.t >= 8) why.push(`target ${o.target}: ${pair(tg)} — meets the 10-run bar`)
    else {
      fails = true
      why.push(`target ${o.target}: ${pair(tg)} — misses the 10-run bar (control ≤ 5, treatment ≥ 8)`)
    }
  } else why.push('no target scenario: the bar is the guard and the cost')
  let fewerThanTen = cap === 5
  if (guard.length) {
    const g = { c: 0, nc: 0, t: 0, nt: 0 }
    const empty: string[] = []
    for (const sc of guard) {
      const cs = side(sc, 'control').slice(0, cap),
        ts = side(sc, 'treatment').slice(0, cap)
      if (!cs.length || !ts.length) {
        empty.push(`${sc} (${cs.length} control, ${ts.length} treatment)`)
        continue
      }
      if (Math.min(cs.length, ts.length) < 10) fewerThanTen = true
      read.push(...cs, ...ts)
      g.c += cs.filter((r) => r.m.solved).length
      g.nc += cs.length
      g.t += ts.filter((r) => r.m.solved).length
      g.nt += ts.length
    }
    if (empty.length) {
      incomplete = true
      why.push(`guard: no finished run on a side of ${empty.join(', ')}`)
    } else {
      const need = Math.ceil(0.9 * g.nt - 1e-9)
      // the control's rate on the treatment's runs: «at most one fewer» when the sides finished different counts
      const expected = (g.c * g.nt) / g.nc
      const holds = g.t >= need && g.t + 1 >= expected - 1e-9
      if (!holds) fails = true
      why.push(
        `guard (solved, pooled over ${guard.join(', ')}): control ${g.c}/${g.nc}, treatment ${g.t}/${g.nt} — ${holds ? 'holds' : `breaks (treatment ≥ ${need}/${g.nt} and at most one fewer than the control)`}`,
      )
    }
  }
  const mean = (xs: Array<number | null>): number | null => {
    const ys = xs.filter((x): x is number => x !== null)
    return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null
  }
  const of = (s: Side, k: 'wakes' | 'firstRequest' | 'usd'): number | null => mean(read.filter((r) => r.side === s).map((r) => r.m[k]))
  const w = { c: of('control', 'wakes'), t: of('treatment', 'wakes') }
  const fr = { c: of('control', 'firstRequest'), t: of('treatment', 'firstRequest') }
  const usd = { c: of('control', 'usd'), t: of('treatment', 'usd') }
  const text = o.textTokens ?? 0
  if (w.c !== null && w.t !== null) {
    if (w.t > w.c) fails = true
    why.push(`wakes per run: control ${w.c.toFixed(2)}, treatment ${w.t.toFixed(2)}${w.t > w.c ? ' — more wakes: breaks the cost bar' : ''}`)
  }
  if (fr.c !== null && fr.t !== null) {
    const over = fr.t > fr.c + text
    if (over) fails = true
    why.push(
      `first request: control ${Math.round(fr.c)}, treatment ${Math.round(fr.t)} tokens (the text: +${text})${over ? ' — larger than the control plus the text: breaks the cost bar' : ''}`,
    )
  }
  if (usd.c !== null && usd.t !== null) {
    const rise = usd.c > 0 ? usd.t / usd.c - 1 : 0
    if (rise > 0.2 && fewerThanTen) more = true
    why.push(
      `USD per run: control ${usd.c.toFixed(2)}, treatment ${usd.t.toFixed(2)} (${rise >= 0 ? '+' : ''}${Math.round(rise * 100)} %)${rise > 0.2 ? (fewerThanTen ? ' — over 20 %: 5 more a side' : ' — over 20 %') : ''}`,
    )
  }
  const reading: Reading = nothing ? 'nothing-to-fix' : incomplete ? 'incomplete' : fails ? 'fails' : more ? 'five-more' : 'meets'
  return { reading, why }
}

const READING: Record<Reading, string> = {
  meets: 'meets the bar',
  'five-more': 'not clear-cut — run 5 more a side (the same command with --reps 10 and the same --out)',
  fails: 'misses the bar — the sentence does not ship',
  'nothing-to-fix': 'nothing to fix — the control already passes the target',
  incomplete: 'incomplete — not enough finished runs to read the bar',
  'no-target': 'not read — no target and no guard scenario',
}

/** control.md: a row per run, the passes per scenario and side under each scenario's rule, and the
 *  bar's reading (readBar). The rig prints the reading; whether a sentence ships is decided by people. */
export function controlTable(
  runs: Run[],
  o: { ruleOf: (scenario: string) => PassRule; target?: string | null; textTokens?: number; guard?: string[] | null },
): string {
  const rows = controlRows(runs, o.ruleOf)
  const dash = (x: number | null, f: (n: number) => string = String): string => (x === null ? '—' : f(x))
  const out = [
    '## Runs',
    '',
    '| side | scenario | rep | pass | solved | facts | questions | tasks | wakes | check tries (probes) | Decided: | first request | USD |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ]
  for (const r of rows)
    out.push(
      `| ${r.side} | ${r.scenario} | ${r.rep} | ${r.pass ? 'yes' : `no (${r.misses.join(', ')})`} | ${r.m.solved ? 'yes' : 'no'} | ${r.m.facts ? `${r.m.facts.obtained}/${r.m.facts.of}` : '—'} | ${r.m.questions} | ${dash(r.m.tasks)} | ${dash(r.m.wakes)} | ${r.m.checkTries === null ? '—' : `${r.m.checkTries} (${dash(r.m.checkProbes)})`} | ${dash(r.m.decided)} | ${dash(r.m.firstRequest, (n) => String(Math.round(n)))} | ${r.m.usd.toFixed(2)} |`,
    )
  const left = runs.filter((r) => sideOf(r) && (r.status === 'error' || !r.result)).length
  if (left) out.push('', `${left} errored run${left === 1 ? '' : 's'} not counted.`)
  const all = [...new Set(rows.map((r) => r.scenario))]
  const guard = (o.guard ?? all).filter((sc) => sc !== o.target)
  out.push('', '## Passes', '', '| scenario | pass rule | control | treatment | solved: control | solved: treatment |', '|---|---|---|---|---|---|')
  for (const sc of all) {
    const count = (s: Side, k: (r: ControlRow) => boolean): string => {
      const xs = rows.filter((r) => r.scenario === sc && r.side === s)
      return `${xs.filter(k).length}/${xs.length}`
    }
    const pass = (r: ControlRow): boolean => r.pass,
      solved = (r: ControlRow): boolean => r.m.solved
    out.push(
      `| ${sc}${sc === o.target ? ' (target)' : guard.includes(sc) ? ' (guard)' : ''} | ${describePass(o.ruleOf(sc))} | ${count('control', pass)} | ${count('treatment', pass)} | ${count('control', solved)} | ${count('treatment', solved)} |`,
    )
  }
  const bar = readBar(rows, { target: o.target, textTokens: o.textTokens, guard: o.guard })
  out.push(
    '',
    '## The bar',
    '',
    `**Reading: ${READING[bar.reading]}.** The rig reads the bar; whether the sentence ships is decided by people.`,
    '',
    ...bar.why.map((w) => `- ${w}`),
  )
  return out.join('\n')
}

/** A seeded generator (mulberry32): the order is random but reproducible. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Randomised complete blocks: blocks keep their order; inside each, the entries are shuffled by the seed. */
export function blockOrder(entries: Entry[], seed: number): Entry[] {
  const rand = seeded(seed)
  const blocks = [...new Set(entries.map((e) => e.block))]
  return blocks.flatMap((b) => {
    const xs = entries.filter((e) => e.block === b)
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[xs[i], xs[j]] = [xs[j]!, xs[i]!]
    }
    return xs
  })
}

type Run = Record<string, any>

/** Every run.json under `out` (one level of run dirs), with its file. */
export function readRuns(out: string): Array<{ file: string; run: Run }> {
  if (!existsSync(out)) return []
  const res: Array<{ file: string; run: Run }> = []
  for (const d of readdirSync(out)) {
    const f = join(out, d, 'run.json')
    if (!existsSync(f) || !statSync(f).isFile()) continue
    try {
      res.push({ file: f, run: JSON.parse(readFileSync(f, 'utf8')) as Run })
    } catch {
      /* torn */
    }
  }
  return res
}

/** Resume: an entry is done when a run with its label ended in anything but an error;
 *  `errors` counts its errored attempts (retried up to the runner's --retries). */
export function resumeState(entries: Entry[], runs: Run[]): Map<string, { done: boolean; errors: number }> {
  const m = new Map<string, { done: boolean; errors: number }>()
  for (const e of entries) {
    const mine = runs.filter((r) => r.label === e.id)
    m.set(e.id, { done: mine.some((r) => r.status !== 'error' && r.result), errors: mine.filter((r) => r.status === 'error' || !r.result).length })
  }
  return m
}

/** How a matrix launch ends: 0 when every entry finished; 1 when one errored past --retries or the
 *  budget stopped the launch. What the runs say (a control with no --target, a bar that is missed) is
 *  control.md's to read, never a failed launch: an automation that ran shows as run. */
export function matrixExit(entries: Entry[], runs: Run[], o: { retries: number; stoppedOnBudget: boolean }): { code: 0 | 1; finished: number; why: string[] } {
  const st = resumeState(entries, runs)
  const left = entries.filter((e) => !st.get(e.id)!.done)
  const errored = left.filter((e) => st.get(e.id)!.errors > o.retries)
  const why: string[] = []
  if (errored.length) why.push(`errored past --retries ${o.retries}: ${errored.map((e) => e.id).join(', ')}`)
  if (o.stoppedOnBudget)
    why.push(
      `stopped on the budget before ${left
        .filter((e) => !errored.includes(e))
        .map((e) => e.id)
        .join(', ')}`,
    )
  else if (left.length > errored.length)
    why.push(
      `not run: ${left
        .filter((e) => !errored.includes(e))
        .map((e) => e.id)
        .join(', ')}`,
    )
  return { code: left.length ? 1 : 0, finished: entries.length - left.length, why }
}

/** What the runs spent: the arms and the scripted owner, at list price. */
export const spent = (runs: Run[]): number => runs.reduce((a, r) => a + (Number(r.cost?.usd) || 0) + (Number(r.cost?.owner?.usd) || 0), 0)

// ── the pilot's readings (§8 step 3) and its stop rule (step 4) ──────────
export interface Findings {
  discrimination: Array<{ scenario: string; aShare: number | null; ceiling: boolean }>
  engagement: { bSkills: Record<string, string[]>; engaged: boolean | null }
  chain: { splitBy: string[]; dropL1: boolean }
  model: Array<{ scenario: string; opus: number | null; sonnet: number | null }>
  modelVerdict: 'sonnet-only-effect' | 'no-difference' | 'unknown'
  price: Array<{ scenario: string; cell: string; usd: number }>
  quote: { perRun: Record<string, number>; mainRecommended: number | null }
  stop: boolean
  why: string[]
}

const share = (r: Run | undefined): number | null => (r?.result && typeof r.result.share === 'number' ? r.result.share : null)
const methodSkills = (r: Run | undefined): string[] => (r?.engagement?.skills as string[] | undefined) ?? []

/** The five readings of §8 step 3 from the pilot's runs, and §8 step 4's stop rule: stop when A
 *  is at the ceiling (≥ 95 % of the hidden tests) on every scenario and no arm behaves
 *  differently (every arm within 5 points of A, no method skill loaded anywhere). */
export function pilotFindings(runs: Run[]): Findings {
  const ok = runs.filter((r) => r.result && r.label)
  const at = (label: string): Run | undefined => ok.find((r) => r.label === label)
  const scenarios = [...new Set(ok.map((r) => String(r.scenario)))].sort()
  const discrimination = scenarios.map((sc) => {
    const a = share(at(`${sc}#1:A@solo`))
    return { scenario: sc, aShare: a, ceiling: a !== null && a >= 0.95 }
  })
  const bSkills: Record<string, string[]> = {}
  for (const sc of [U1, L1]) {
    const b = at(`${sc}#1:B@solo`)
    if (b) bSkills[sc] = methodSkills(b)
  }
  const engaged = Object.keys(bSkills).length ? Object.values(bSkills).some((x) => x.length > 0) : null
  const splitBy = ok
    .filter(
      (r) =>
        r.scenario === L1 && ((r.process?.plan?.silosTasks?.count ?? 0) > 1 || (r.process?.plan?.documents ?? []).some((d: { tasks: number }) => d.tasks > 1)),
    )
    .map((r) => String(r.cell))
  const dropL1 = ok.some((r) => r.scenario === L1) && splitBy.length === 0
  const model = [T1, U1, P1].map((sc) => {
    const d = (m: string | null): number | null => {
      const sfx = m ? `+${m}` : ''
      const a = share(at(`${sc}#1:A@solo${sfx}`)),
        b = share(at(`${sc}#1:B@solo${sfx}`))
      return a === null || b === null ? null : b - a
    }
    return { scenario: sc, opus: d(null), sonnet: d(SONNET) }
  })
  const known = model.filter((m) => m.opus !== null && m.sonnet !== null)
  const modelVerdict =
    known.length === 0
      ? 'unknown'
      : known.some((m) => Math.abs(m.sonnet!) >= 0.1) && known.every((m) => Math.abs(m.opus!) < 0.05)
        ? 'sonnet-only-effect'
        : 'no-difference'
  const price = ok.map((r) => ({
    scenario: String(r.scenario),
    cell: `${String(r.cell)}${r.bootstrapProbe ? '+boot' : ''}${r.model && r.model !== 'claude-opus-5-5' ? `+${String(r.model)}` : ''}`,
    usd: (Number(r.cost?.usd) || 0) + (Number(r.cost?.owner?.usd) || 0),
  }))
  const perRun: Record<string, number> = {}
  for (const sc of scenarios) {
    const xs = price.filter((p) => p.scenario === sc && !p.cell.includes('+')).map((p) => p.usd)
    if (xs.length) perRun[sc] = Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100
  }
  // the recommended main run re-quoted: 15 cells × runs per scenario × the pilot's mean price (T2/U2 priced as T1/U1)
  const per = (sc: string): number | undefined => perRun[sc] ?? (sc === T2 ? perRun[T1] : sc === U2 ? perRun[U1] : undefined)
  const plan: Array<[string, number]> = [
    [P1, 2],
    [T1, 2],
    [T2, 2],
    [U1, 2],
    [U2, 2],
    [L1, dropL1 ? 0 : 1],
  ]
  const priced = plan.every(([sc, n]) => n === 0 || per(sc) !== undefined)
  const mainRecommended = priced ? Math.round(CELLS.length * plan.reduce((a, [sc, n]) => a + n * (per(sc) ?? 0), 0) * 1.23) : null
  const why: string[] = []
  const allCeiling = discrimination.length > 0 && discrimination.every((d) => d.ceiling)
  const sameEverywhere = scenarios.every((sc) => {
    const a = share(at(`${sc}#1:A@solo`))
    return a !== null && ok.filter((r) => r.scenario === sc).every((r) => share(r) !== null && Math.abs(share(r)! - a) <= 0.05 && methodSkills(r).length === 0)
  })
  if (allCeiling) why.push('A is at 95 % or more of the hidden tests on every scenario')
  if (sameEverywhere) why.push('every arm is within 5 points of A and no method skill was loaded')
  return {
    discrimination,
    engagement: { bSkills, engaged },
    chain: { splitBy, dropL1 },
    model,
    modelVerdict,
    price,
    quote: { perRun, mainRecommended },
    stop: allCeiling && sameEverywhere,
    why,
  }
}

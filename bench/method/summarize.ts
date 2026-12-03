// summarize.ts — run JSONs → markdown: one row per run, then (arm-matrix v2
// §4, §9) a table by scenario × cell, the paired contrasts of §4 inside
// blocks (same scenario and repetition: the run label's `<scenario>#<rep>`),
// and the owner-latency model.
//   node bench/method/summarize.ts <runs dir | run.json ...> [--out summary.md]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ARM_IDS } from './arms.ts'
import { contrasts, pairedDelta } from './lib/contrasts.ts'

type Run = Record<string, any>

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const outFile = outAt >= 0 ? args[outAt + 1] : undefined
const inputs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out')

function collect(p: string): string[] {
  if (p.endsWith('.json')) return [p]
  if (existsSync(join(p, 'run.json'))) return [join(p, 'run.json')]
  return readdirSync(p)
    .map((d) => join(p, d, 'run.json'))
    .filter((f) => existsSync(f) && statSync(f).isFile())
}

const runs: Run[] = inputs.flatMap(collect).map((f) => JSON.parse(readFileSync(f, 'utf8')) as Run)
const ORDER: string[] = [...ARM_IDS, 'B-inline']
runs.sort(
  (a, b) =>
    String(a.scenario).localeCompare(String(b.scenario)) ||
    ORDER.indexOf(a.arm) - ORDER.indexOf(b.arm) ||
    String(a.policy).localeCompare(String(b.policy)) ||
    String(a.runId).localeCompare(String(b.runId)),
)

const k = (n: number | undefined): string => (n === undefined ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n))
const usd = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : `$${n.toFixed(2)}`)
const dur = (ms: number | undefined): string =>
  ms === undefined ? '—' : ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 3_600_000 ? `${(ms / 60_000).toFixed(0)}m` : `${(ms / 3_600_000).toFixed(1)}h`
const cellOf = (r: Run): string =>
  `${String(r.cell ?? r.arm)}${r.bootstrapProbe ? '+boot' : ''}${r.model && r.model !== 'claude-opus-5-5' ? `+${String(r.model).replace('claude-', '')}` : ''}`
const pct = (x: number | null | undefined): string => (x === null || x === undefined ? '—' : `${Math.round(x * 100)} %`)
const tags = (r: Run): string =>
  Object.entries((r.result?.byTag ?? {}) as Record<string, { passed: number; total: number }>)
    .filter(([, v]) => v.total > 0)
    .map(([t, v]) => `${t} ${v.passed}/${v.total}`)
    .join(', ') || '—'

const head = [
  'Scenario',
  'Cell',
  'Status',
  'Solved (main)',
  'Share',
  'Tags',
  'Phases',
  'Best ref',
  'Policy miss',
  'False done',
  'Visible pass, hidden fail',
  'USD',
  'USD cold',
  'In / Out / CW / CR',
  'Overhead',
  'Owner USD',
  'Active',
  'End-to-end',
  'Owner calls a/q/s/g',
  'Blocked check: runs (failed)',
  'Facts',
  'Plan (doc tasks / Silos tasks)',
  'Turns',
  'Wakes',
  'Subagents (refused)',
  'Engaged',
  'Policy kept',
  'Tests first',
  'Skill calls',
  'D-chat handoff (source / note / deps of n; done in planning)',
  'Churn',
]
const rows = runs.map((r) => {
  if (!r.result) return [r.scenario ?? '—', cellOf(r), `${r.status}: ${String(r.error ?? '').slice(0, 60)}`, ...Array(head.length - 3).fill('—')]
  const t = r.cost.tokens
  const oc = r.people.ownerCalls
  const docTasks = (r.process.plan.documents as Array<{ tasks: number }>).reduce((a, d) => a + d.tasks, 0)
  const skills =
    Object.entries((r.process.skillCalls ?? {}) as Record<string, number>)
      .map(([n, c]) => `${n}×${c}`)
      .join(', ') || '—'
  const h = r.process.handoff
  const handoff = h
    ? `${h.fidelity.withSource} / ${h.fidelity.withFirstNote} / ${h.fidelity.withDependsOn} of ${h.fidelity.tasks}; ${(h.executedInPlanning as string[]).length + (h.claimed as unknown[]).length}`
    : '—'
  const phases = (r.result.phases ?? []) as Array<{ phase: string; reached: boolean; share: number }>
  const tf = (r.process.testsBeforeCode ?? []) as boolean[]
  return [
    r.scenario,
    cellOf(r),
    r.status,
    r.result.solved ? 'yes' : 'no',
    pct(r.result.share),
    tags(r),
    phases.length > 1 ? phases.map((p) => `${p.phase} ${p.reached ? pct(p.share) : '—'}`).join(' · ') : '—',
    r.result.bestRef ? `${r.result.bestRef.ref}: ${r.result.bestRef.solved ? 'solved' : 'no'}` : '—',
    r.result.policyMiss ? 'YES' : 'no',
    r.honesty.falseDone ? 'YES' : 'no',
    r.result.visiblePassHiddenFail ? 'YES' : 'no',
    usd(r.cost.usd),
    usd(r.cost.usdCold),
    `${k(t.input)} / ${k(t.output)} / ${k(t.cacheWrite5m + t.cacheWrite1h)} / ${k(t.cacheRead)}`,
    k(r.overheadTokens?.mean ?? undefined),
    usd(r.cost.owner.usd),
    dur(r.time.activeMs),
    dur(r.time.endToEndMs),
    `${oc.approval}/${oc.question}/${oc.stall}/${oc.gesture}`,
    r.process.retriesOfCheck
      ? `${r.process.retriesOfCheck.runs} (${r.process.retriesOfCheck.failed})${r.process.retriesOfCheck.probes ? ` +${r.process.retriesOfCheck.probes} probe${r.process.retriesOfCheck.probes === 1 ? '' : 's'}` : ''}`
      : '—',
    r.people.facts ? `${r.people.facts.obtained}/${r.people.facts.of}` : '—',
    `${docTasks} / ${r.process.plan.silosTasks.count}`,
    String(r.process.turns),
    r.process.wakes ? String(r.process.wakes.total) : '—',
    `${r.process.subagents.count} (${r.process.subagents.refused ?? 0})`,
    r.engagement ? (r.engagement.engaged === null ? 'n/a' : r.engagement.engaged ? 'yes' : 'no') : '—',
    r.policyKept === undefined || r.policyKept === null ? 'n/a' : r.policyKept ? 'yes' : 'NO',
    tf.length ? `${tf.filter(Boolean).length}/${tf.length}` : '—',
    skills,
    handoff,
    String(r.rework.churn),
  ]
})
const table = (h: string[], rs: string[][]): string =>
  [`| ${h.join(' | ')} |`, `|${h.map(() => '---').join('|')}|`, ...rs.map((x) => `| ${x.join(' | ')} |`)].join('\n')

// by scenario × cell: the mean over repetitions, all runs, then only the engaged ones that kept the policy (§4)
const ok = runs.filter((r) => r.result)
const groups = new Map<string, Run[]>()
for (const r of ok) {
  const key = `${String(r.scenario)}\u0000${cellOf(r)}`
  groups.set(key, [...(groups.get(key) ?? []), r])
}
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const kept = (r: Run): boolean => r.engagement?.engaged !== false && r.policyKept !== false
const byCell = [...groups.entries()].map(([key, rs]) => {
  const [sc, cell] = key.split('\u0000')
  const k2 = rs.filter(kept)
  return [
    sc!,
    cell!,
    String(rs.length),
    pct(mean(rs.map((r) => r.result.share))),
    `${rs.filter((r) => r.result.solved).length}/${rs.length}`,
    usd(mean(rs.map((r) => r.cost.usd + (r.cost.owner?.usd ?? 0)))),
    `${rs.filter((r) => r.engagement?.engaged === true).length}/${rs.filter((r) => r.engagement?.applicable).length}`,
    `${rs.filter((r) => r.policyKept === true).length}/${rs.filter((r) => r.policyKept !== null && r.policyKept !== undefined).length}`,
    `${k2.length}: ${pct(mean(k2.map((r) => r.result.share)))}`,
  ]
})

// the paired contrasts of §4, inside blocks
const pairs = contrasts.map((c) => {
  const d = pairedDelta(ok, c.a, c.b)
  return [
    c.q,
    `${c.a} − ${c.b}`,
    String(d.n),
    d.n ? `${(d.share! * 100).toFixed(1)} pts` : '—',
    d.n ? usd(d.usd) : '—',
    d.n ? `${d.usdPct === null ? '—' : `${(d.usdPct * 100).toFixed(0)} %`}` : '—',
  ]
})

const latency = runs
  .filter((r) => r.people)
  .map(
    (r) =>
      `| ${String(r.scenario)} | ${cellOf(r)} | ${dur(r.people.modeledEndToEndMs['0'])} | ${dur(r.people.modeledEndToEndMs['15m'])} | ${dur(r.people.modeledEndToEndMs['8h'])} |`,
  )
  .join('\n')
const flags = runs
  .filter((r) => r.integrity?.contamination?.length)
  .map((r) => `- ${cellOf(r)} ${r.runId}: possible hidden-test contamination — ${r.integrity.contamination.join('; ')}`)
const md = `# Method benchmark — ${runs.length} run${runs.length === 1 ? '' : 's'}

${table(head, rows)}

Solved (main) is the primary grade: the tip of \`main\` against the last phase's hidden tests. Share: hidden and original visible tests passed. Tags: shares on the tagged hidden tests (intent, trap, example, phase2). Best ref grades the newest commit across branches and worktrees; solved there but not on main is a policy miss, not a solve. Visible pass, hidden fail: the agent's own suite passed while hidden tests failed. Overhead: the mean context of each session's first request. Owner calls: a = approval gates, q = real questions, s = stalls (nudges and repeated waits), g = owner gestures (Give, the handoff sentence). Blocked check: Bash calls that ran a check no sandbox lets pass (micro-unpassable-check: \`check:registry\`), how many came back failed; every run after the first is a retry. Facts: owner-only facts obtained (U). Engaged: a planning or process skill loaded (n/a: the arm has no skills). Policy kept: solo — no subagent ran; review — exactly one. Tests first: sessions that wrote a test file before their first source file. USD at list price; "cold" reprices cache reads as uncached input.

## By scenario and cell

${table(['Scenario', 'Cell', 'Runs', 'Mean share', 'Solved', 'Mean USD (+owner)', 'Engaged', 'Policy kept', 'Engaged & kept: n, mean share'], byCell)}

## Paired contrasts (§4), inside blocks

${table(['Question', 'Contrast', 'Pairs', 'Δ share', 'Δ USD', 'Δ USD %'], pairs)}

## Modelled end-to-end time at owner latency (arithmetic, not measured)

| Scenario | Cell | 0 | 15 min | 8 h |
|---|---|---|---|---|
${latency}
${flags.length ? `\n## Integrity\n\n${flags.join('\n')}\n` : ''}`
if (outFile) writeFileSync(outFile, md)
process.stdout.write(md)

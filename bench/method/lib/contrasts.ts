// contrasts.ts — the questions of arm-matrix v2 §4 as paired contrasts:
// every pair is one block (same scenario, same repetition — the run label's
// `<scenario>#<rep>` prefix), cell a against cell b. Probe runs (a bootstrap
// or a model other than the default) never pair with base runs.
type Run = Record<string, any>

export interface Contrast {
  q: string
  a: string
  b: string
}

export const contrasts: Contrast[] = [
  { q: '1 superpowers in plain Claude Code', a: 'B@solo', b: 'A@solo' },
  { q: '1 superpowers in plain Claude Code', a: 'B@review', b: 'A@review' },
  { q: '2 its skills or six sentences', a: 'B@solo', b: 'A+@solo' },
  { q: '2 six sentences in Claude Code', a: 'A+@solo', b: 'A@solo' },
  { q: '3 Task mode by itself', a: 'C@solo', b: 'A@solo' },
  { q: '3 Task mode by itself', a: 'C@review', b: 'A@review' },
  { q: '4 superpowers installed in Silos, unchanged', a: 'D@solo', b: 'C@solo' },
  { q: '5 adapting superpowers to Silos', a: 'E@solo', b: 'C@solo' },
  { q: '5 adapting superpowers to Silos', a: 'E@review', b: 'C@review' },
  { q: '6 adapting Silos to superpowers', a: 'F@solo', b: 'D@solo' },
  { q: '6 adapting Silos to superpowers', a: 'F@solo', b: 'C@solo' },
  { q: '6 adapting Silos to superpowers', a: 'F@review', b: 'C@review' },
  { q: '7 which direction', a: 'E@solo', b: 'F@solo' },
  { q: '7 which direction', a: 'E@review', b: 'F@review' },
  { q: '8 against six sentences', a: 'E@solo', b: 'C+@solo' },
  { q: '8 against six sentences', a: 'F@solo', b: 'C+@solo' },
  { q: '8 six sentences in Silos', a: 'C+@solo', b: 'C@solo' },
  { q: '9 one review', a: 'A@review', b: 'A@solo' },
  { q: '9 one review', a: 'B@review', b: 'B@solo' },
  { q: '9 one review', a: 'C@review', b: 'C@solo' },
  { q: '9 one review', a: 'E@review', b: 'E@solo' },
  { q: '9 one review', a: 'F@review', b: 'F@solo' },
  { q: '10 attended planning and the handoff', a: 'D-chat@shipped', b: 'D@solo' },
  { q: '10 superpowers as shipped', a: 'B@shipped', b: 'B@solo' },
]

const blockOf = (r: Run): string | null => {
  const l = typeof r.label === 'string' ? r.label : ''
  const i = l.indexOf(':')
  return i > 0 ? l.slice(0, i) : null
}
const isBase = (r: Run): boolean => !r.bootstrapProbe && (!r.model || r.model === 'claude-opus-5-5')

/** The mean paired difference a − b over the blocks where both ran (hidden share; USD with the owner; USD relative to b). */
export function pairedDelta(runs: Run[], a: string, b: string): { n: number; share: number | null; usd: number | null; usdPct: number | null } {
  const of = (cell: string): Map<string, Run> =>
    new Map(runs.filter((r) => r.result && isBase(r) && r.cell === cell && blockOf(r)).map((r) => [blockOf(r)!, r]))
  const A = of(a),
    B = of(b)
  const ds: Array<{ share: number; usd: number; rel: number | null }> = []
  for (const [blk, ra] of A) {
    const rb = B.get(blk)
    if (!rb) continue
    const ua = ra.cost.usd + (ra.cost.owner?.usd ?? 0),
      ub = rb.cost.usd + (rb.cost.owner?.usd ?? 0)
    ds.push({ share: ra.result.share - rb.result.share, usd: ua - ub, rel: ub > 0 ? (ua - ub) / ub : null })
  }
  const m = (xs: number[]): number | null => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null)
  const rels = ds.map((d) => d.rel).filter((x): x is number => x !== null)
  return { n: ds.length, share: m(ds.map((d) => d.share)), usd: m(ds.map((d) => d.usd)), usdPct: m(rels) }
}

// pricing.ts — USD at API list price, per MTok (cached reference of
// 2026-11-03; re-check against /v1/models on freeze day, plan §1). Cache
// writes: 1.25× input for the 5-minute TTL, 2× for the 1-hour TTL.

export interface Rate {
  input: number
  output: number
  cacheRead: number
}

const RATES: Array<{ match: RegExp; rate: Rate }> = [
  { match: /fable-5-2|mythos-5-2/, rate: { input: 8, output: 40, cacheRead: 0.8 } },
  { match: /opus-5-5/, rate: { input: 4, output: 20, cacheRead: 0.2 } },
  { match: /sonnet-5-5/, rate: { input: 2, output: 10, cacheRead: 0.1 } },
  { match: /haiku-5-5/, rate: { input: 0.1, output: 0.5, cacheRead: 0.01 } },
  { match: /opus-5(?!-)/, rate: { input: 5, output: 25, cacheRead: 0.5 } },
  { match: /sonnet-5(?!-)/, rate: { input: 2, output: 10, cacheRead: 0.2 } },
  { match: /haiku-4-5/, rate: { input: 1, output: 5, cacheRead: 0.1 } },
]

export function rateOf(model: string): Rate | null {
  return RATES.find((r) => r.match.test(model))?.rate ?? null
}

export interface Tokens {
  input: number
  output: number
  cacheWrite5m: number
  cacheWrite1h: number
  cacheRead: number
}

export const zeroTokens = (): Tokens => ({ input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 })

export function addTokens(a: Tokens, b: Tokens): Tokens {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheWrite5m: a.cacheWrite5m + b.cacheWrite5m,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
    cacheRead: a.cacheRead + b.cacheRead,
  }
}

/** { billed, cold }: cold reprices cache reads as uncached input (plan §4). null rate → null. */
export function usdOf(model: string, t: Tokens): { billed: number; cold: number } | null {
  const r = rateOf(model)
  if (!r) return null
  const m = 1_000_000
  const base = (t.input * r.input + t.output * r.output + t.cacheWrite5m * r.input * 1.25 + t.cacheWrite1h * r.input * 2) / m
  return { billed: base + (t.cacheRead * r.cacheRead) / m, cold: base + (t.cacheRead * r.input) / m }
}

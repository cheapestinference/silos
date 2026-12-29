import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LIST_PRICES_REFRESH_MS, ListPricesStore, reduceCatalogue, withListPrices } from '../src/list-prices.js'

const vendor = (id: string, cost?: unknown) => ({ models: { [id]: { ...(cost ? { cost } : {}) } } })
const catalogue = {
  maker: vendor('nova-2.1', { input: 2, output: 10, cache_read: 0.2, cache_write: 2 }),
  resale: vendor('maker/Nova-2.1', { input: 2, output: 10, cache_read: 0.2 }),
  dashed: vendor('nova-2-1', { input: 3, output: 12, cache_read: 0.3 }),
  cheap: vendor('nova-2.1', { input: 0.3, output: 8 }),
  plan: vendor('nova-2.1', { input: 0, output: 0, cache_read: 0 }),
  plan2: vendor('nova-2.1', { input: 0, output: 0, cache_read: 0 }),
  plan3: vendor('nova-2.1', { input: 0, output: 0, cache_read: 0 }),
  silent: vendor('nova-2.1'),
  other: vendor('plan-only', { input: 0, output: 0 }),
  nocache: vendor('plain', { input: 1, output: 4 }),
}
const row = (model: string, usd = 0, tokens = 1_000_000) => ({
  model,
  usd,
  inputTokens: tokens,
  outputTokens: tokens,
  cacheReadTokens: tokens * 10,
  cacheCreationTokens: 0,
})

describe('list prices', () => {
  const prices = reduceCatalogue(catalogue)

  it('takes the price most vendors publish; a plan at $0 does not vote', () => {
    expect(prices['nova-2-1']).toEqual({ input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2 })
    expect(prices['plan-only']).toBeUndefined()
    expect(prices.plain).toEqual({ input: 1, output: 4, cacheRead: 1, cacheWrite: 1 })
    expect(reduceCatalogue('nonsense')).toEqual({})
  })

  it("prices a plan's tokens, cache reads at their own rate, and leaves the input object alone", () => {
    const cost = { totalUsd: 0, unknownModels: false, planPriced: true as const, byModel: [row('silos-x/nova-2.1')] }
    const out = withListPrices(cost, prices)
    expect(out.totalUsd).toBeCloseTo(2 + 10 + 2)
    expect(out).toMatchObject({ planPriced: true, unknownModels: false })
    expect(cost.byModel[0]!.usd).toBe(0)
  })

  it('names a model nobody prices, and never reads a name off Object.prototype', () => {
    const out = withListPrices({ totalUsd: 0, unknownModels: false, planPriced: true, byModel: [row('x/unheard'), row('x/constructor')] }, prices)
    expect(out).toMatchObject({ totalUsd: 0, unknownModels: true, unpricedModels: ['x/unheard', 'x/constructor'] })
  })

  it("keeps the engine's own figures and fills only what it could not price", () => {
    const out = withListPrices({ totalUsd: 7, unknownModels: true, unpricedModels: ['nova-2.1'], byModel: [row('plain', 7), row('nova-2.1')] }, prices)
    expect(out.byModel[0]!.usd).toBe(7)
    expect(out.totalUsd).toBeCloseTo(21)
    expect(out.unknownModels).toBe(false)
    expect(out.unpricedModels).toBeUndefined()
  })

  it('without a list the cost is untouched', () => {
    const cost = { totalUsd: 0, unknownModels: false, planPriced: true as const, byModel: [row('nova-2.1')] }
    expect(withListPrices(cost, null)).toBe(cost)
  })

  it('reads once a day, survives a restart, and keeps the last prices when the catalogue fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'list-prices-'))
    let now = 1_000,
      calls = 0,
      ok = true
    const fetchFn = (async () => {
      calls++
      return ok ? Response.json(catalogue) : new Response('no', { status: 500 })
    }) as typeof fetch
    const s = new ListPricesStore(dir, { fetch: fetchFn, now: () => now })
    expect(s.current()).toBeNull()
    await s.refresh()
    await s.refresh()
    expect(calls).toBe(1)
    const again = new ListPricesStore(dir, { fetch: fetchFn, now: () => now })
    expect(again.current()).toEqual(prices)
    ok = false
    now += LIST_PRICES_REFRESH_MS
    await again.refresh()
    expect(calls).toBe(2)
    expect(again.current()).toEqual(prices)
  })
})

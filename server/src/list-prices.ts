// list-prices.ts — what a model costs by the token, for the usage an engine
// left at $0: a subscription or a pool key pays a flat fee, and the operator
// still wants to know what the same tokens cost on an API. Prices are DATA,
// never a table in Silos: the public models.dev catalogue (no key, nothing of
// this machine in the request), read once a day and kept reduced in
// <data>/cache/list-prices.json.
//
// One model is sold by many vendors at different prices, and the name a
// gateway gives it says nothing of the vendor: the price is the one MOST
// vendors publish. A plan's $0 row is not a price and does not vote.
//
// Display only: a spend cap never reads this (own-turns.ts counts real money).
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { atomicWriteJson } from './json-store.js'
import type { SessionContext } from './types.js'

export const LIST_PRICES_URL = 'https://models.dev/api.json'
export const LIST_PRICES_REFRESH_MS = 24 * 60 * 60 * 1000
const BOOT_DELAY_MS = 20_000

/** USD per million tokens. */
export interface ListPrice {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}
export type ListPrices = Record<string, ListPrice>

type Cost = NonNullable<SessionContext['cost']>

/** `silos-x/moonshotai/Kimi-K3.1-Pro` and `kimi-k3-1-pro` are one model. */
export function priceKey(model: string): string {
  return model
    .slice(model.lastIndexOf('/') + 1)
    .trim()
    .toLowerCase()
    .replace(/\[1m\]$/, '')
    .replaceAll('.', '-')
}

const rec = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const usd = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

/** The most frequent item by `keyOf`; a tie goes to the lower `rank`. */
function mode<T>(items: T[], keyOf: (t: T) => string, rank: (t: T) => number): T | undefined {
  const votes = new Map<string, { item: T; n: number }>()
  for (const item of items) {
    const v = votes.get(keyOf(item))
    if (v) v.n++
    else votes.set(keyOf(item), { item, n: 1 })
  }
  return [...votes.values()].sort((a, b) => b.n - a.n || rank(a.item) - rank(b.item))[0]?.item
}

/** The catalogue (`{ vendor: { models: { id: { cost } } } }`) reduced to one
 *  price per model. A shape we don't understand gives no prices. */
export function reduceCatalogue(body: unknown): ListPrices {
  interface Offer {
    input: number
    output: number
    cacheRead?: number
    cacheWrite?: number
  }
  const offers = new Map<string, Offer[]>()
  for (const vendor of Object.values(rec(body))) {
    for (const [id, m] of Object.entries(rec(rec(vendor).models))) {
      const c = rec(rec(m).cost)
      const input = usd(c.input),
        output = usd(c.output)
      if (input === undefined || output === undefined || input + output === 0) continue
      const key = priceKey(id)
      const list = offers.get(key) ?? []
      list.push({ input, output, cacheRead: usd(c.cache_read), cacheWrite: usd(c.cache_write) })
      offers.set(key, list)
    }
  }
  const out: ListPrices = {}
  for (const [key, all] of offers) {
    // a vendor that names no cache price votes only when none does
    const cached = all.filter((o) => o.cacheRead !== undefined)
    const keyOf = (o: Offer) => `${o.input}|${o.output}|${o.cacheRead}`
    const best = mode(cached.length > 0 ? cached : all, keyOf, (o) => o.input + o.output)
    if (!best) continue
    const write = mode(
      all.filter((o) => keyOf(o) === keyOf(best) && o.cacheWrite !== undefined),
      (o) => String(o.cacheWrite),
      (o) => o.cacheWrite!,
    )
    out[key] = { input: best.input, output: best.output, cacheRead: best.cacheRead ?? best.input, cacheWrite: write?.cacheWrite ?? best.input }
  }
  return out
}

/** The cost with every model the engine left at $0 priced at list; a model
 *  nobody publishes a price for is named in unpricedModels, never $0. The
 *  engine's own figures are not touched, nor is the object it handed over. */
export function withListPrices(cost: Cost, prices: ListPrices | null): Cost {
  if (!prices) return cost
  const priced = new Set<string>()
  const missing: string[] = []
  const byModel = cost.byModel.map((m) => {
    if (m.usd !== 0 || m.inputTokens + m.outputTokens + m.cacheReadTokens + m.cacheCreationTokens === 0) return m
    const key = priceKey(m.model)
    const p = Object.hasOwn(prices, key) ? prices[key] : undefined
    if (!p) {
      missing.push(m.model)
      return m
    }
    priced.add(m.model)
    return {
      ...m,
      usd: (m.inputTokens * p.input + m.outputTokens * p.output + m.cacheReadTokens * p.cacheRead + m.cacheCreationTokens * p.cacheWrite) / 1_000_000,
    }
  })
  const unpriced = cost.planPriced ? missing : cost.unpricedModels?.filter((m) => !priced.has(m))
  if (priced.size === 0 && !cost.planPriced) return cost
  const { unpricedModels: _, ...rest } = cost
  return {
    ...rest,
    byModel,
    totalUsd: byModel.reduce((n, m) => n + m.usd, 0),
    unknownModels: unpriced ? unpriced.length > 0 : cost.unknownModels,
    ...(unpriced && unpriced.length > 0 ? { unpricedModels: unpriced } : {}),
  }
}

export class ListPricesStore {
  private prices: ListPrices | null = null
  private at = 0
  private readonly file: string
  private timers: ReturnType<typeof setTimeout>[] = []
  constructor(
    dataDir: string,
    private readonly deps: { fetch?: typeof fetch; now?: () => number; log?: (line: string) => void } = {},
  ) {
    this.file = join(dataDir, 'cache', 'list-prices.json')
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { at?: unknown; prices?: unknown }
      if (typeof raw.at === 'number' && typeof raw.prices === 'object' && raw.prices !== null) {
        this.at = raw.at
        this.prices = raw.prices as ListPrices
      }
    } catch {
      /* no cache yet, or unreadable: the next read writes it */
    }
  }

  current(): ListPrices | null {
    return this.prices
  }

  start(): void {
    if (this.timers.length > 0) return
    this.timers = [
      setTimeout(() => {
        void this.refresh()
      }, BOOT_DELAY_MS),
      setInterval(() => {
        void this.refresh()
      }, LIST_PRICES_REFRESH_MS / 4),
    ]
    for (const t of this.timers) t.unref?.()
  }

  /** Reads the catalogue when ours is a day old. No answer keeps the last
   *  prices and the next tick tries again; never throws. */
  async refresh(): Promise<void> {
    const now = (this.deps.now ?? Date.now)()
    if (this.prices && now - this.at < LIST_PRICES_REFRESH_MS) return
    try {
      const res = await (this.deps.fetch ?? fetch)(LIST_PRICES_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) })
      if (!res.ok) return
      const prices = reduceCatalogue(await res.json())
      if (Object.keys(prices).length === 0) return
      this.prices = prices
      this.at = now
      mkdirSync(dirname(this.file), { recursive: true })
      atomicWriteJson(this.file, { at: now, prices })
    } catch (err) {
      this.deps.log?.(`[list-prices] not read — ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}

// provider-models.test.ts — the gateway's model listing: where to ask, how
// to read the answer, what a PATCH may store.
import { describe, expect, it } from 'vitest'
import { MODELS_CAP, checkModelLimits, checkModels, modelsUrlFor, parseModelsList, parseModelsListing } from '../src/provider-models.js'
import { modelToLaunch, resolveRunsOn } from '../src/runs-on.js'
import type { ResolvedProvider } from '../src/providers-store.js'

describe('modelsUrlFor', () => {
  it('strips the Anthropic passthrough segment: cheapestinference serves /anthropic/v1/messages and /v1/models', () => {
    expect(modelsUrlFor('https://api.cheapestinference.com/anthropic')).toBe('https://api.cheapestinference.com/v1/models')
    expect(modelsUrlFor('https://api.cheapestinference.com/anthropic/')).toBe('https://api.cheapestinference.com/v1/models')
  })
  it('a proxy at the origin, or one mounted at /v1, lists at /v1/models too', () => {
    expect(modelsUrlFor('https://proxy.test')).toBe('https://proxy.test/v1/models')
    expect(modelsUrlFor('https://proxy.test/v1')).toBe('https://proxy.test/v1/models')
  })
  it('any other path is kept — the operator mounted it there', () => {
    expect(modelsUrlFor('https://gw.test/tenant-7')).toBe('https://gw.test/tenant-7/v1/models')
  })
})

describe('parseModelsList', () => {
  it('reads the OpenAI shape, keeps order, dedupes, drops non-string ids', () => {
    const body = { object: 'list', data: [{ id: 'kimi-k3' }, { id: 'qwen3.8-max' }, { id: 'kimi-k3' }, { id: 7 }, { name: 'x' }] }
    expect(parseModelsList(body)).toEqual(['kimi-k3', 'qwen3.8-max'])
  })
  it('accepts a bare array of ids and a { models: [...] } answer', () => {
    expect(parseModelsList(['a', 'b'])).toEqual(['a', 'b'])
    expect(parseModelsList({ models: ['glm-5.3', { id: 'minimax-m3' }] })).toEqual(['glm-5.3', 'minimax-m3'])
  })
  it('an unknown shape is an empty list, never a throw', () => {
    expect(parseModelsList(null)).toEqual([])
    expect(parseModelsList('nope')).toEqual([])
    expect(parseModelsList({ data: 'x' })).toEqual([])
  })
  it('drops empty, braced and oversize ids and caps the list', () => {
    const many = Array.from({ length: MODELS_CAP + 5 }, (_, i) => ({ id: `m${i}` }))
    expect(parseModelsList({ data: [{ id: ' ' }, { id: 'a{b}' }, { id: 'x'.repeat(101) }, ...many] })).toHaveLength(MODELS_CAP)
  })
})

describe('checkModels (PATCH models)', () => {
  it('returns the cleaned list', () => {
    expect(checkModels([' kimi-k3 ', 'glm-5.3', 'kimi-k3'])).toEqual(['kimi-k3', 'glm-5.3'])
    expect(checkModels([])).toEqual([])
  })
  it('refuses a non-array, non-string members, empty ids and braces — in plain English', () => {
    expect(() => checkModels('kimi-k3')).toThrow('array of model ids')
    expect(() => checkModels([1])).toThrow('array of model ids')
    expect(() => checkModels([''])).toThrow('empty id')
    expect(() => checkModels(['{env:X}'])).toThrow("'{'")
    expect(() => checkModels(['x'.repeat(101)])).toThrow('at most 100')
  })
})

describe('parseModelsListing — ids AND the limits the gateway publishes', () => {
  it('reads context_length (cheapestinference/OpenRouter) and the output conventions; unknown = absent', () => {
    const body = {
      data: [
        { id: 'mimo-v2.6-flash', context_length: 1048576 },
        { id: 'kimi-k3', max_context_length: 262144, max_output_tokens: 32000 },
        { id: 'glm-5.3', context_window: 1000000, top_provider: { max_completion_tokens: 16000 } },
        { id: 'bare' },
        { id: 'junk', context_length: -5 },
      ],
    }
    const l = parseModelsListing(body)
    expect(l.ids).toEqual(['mimo-v2.6-flash', 'kimi-k3', 'glm-5.3', 'bare', 'junk'])
    expect(l.limits).toEqual({
      'mimo-v2.6-flash': { context: 1048576 },
      'kimi-k3': { context: 262144, output: 32000 },
      'glm-5.3': { context: 1000000, output: 16000 },
    })
  })
  it('a bare id list has no limits; an unknown shape is empty', () => {
    expect(parseModelsListing(['a', 'b'])).toEqual({ ids: ['a', 'b'], limits: {} })
    expect(parseModelsListing(null)).toEqual({ ids: [], limits: {} })
  })
})

describe('resolveRunsOn — provider and model together', () => {
  const key = (id: string, models?: string[]): ResolvedProvider => ({
    id,
    kind: 'anthropic-compatible',
    label: id,
    baseUrl: 'https://api.example.com',
    apiKey: 'k',
    ...(models ? { models } : {}),
  })
  const store: ResolvedProvider[] = [
    { id: 'default', kind: 'claude-account', label: 'This machine', configDir: null },
    { id: 'account:alt', kind: 'claude-account', label: 'alt', configDir: '/home/user/alt' },
    key('gw', ['m-1', 'm-2']),
    key('other', ['o-1', 'm-2']),
    key('nolist'),
    { id: 'zp', kind: 'harness-provider', label: 'Z key', harness: 'opencode', providerId: 'zai', apiKey: 'k' },
    { id: 'zn', kind: 'harness-native', label: 'Z login', harness: 'opencode', providerId: 'zai' },
    { id: 'mm', kind: 'harness-native', label: 'M login', harness: 'opencode', providerId: 'mini' },
  ]
  const byId = (id: string | undefined): ResolvedProvider | null => store.find((p) => p.id === (id || 'default')) ?? null
  type L = { provider?: string; model?: string }
  const on = (levels: (L | null)[], divert?: string) => {
    const r = resolveRunsOn(levels, byId, divert ? () => byId(divert) : undefined)
    return [r.provider?.id, r.model, r.lost?.why ?? null]
  }

  it('a model runs with the provider of its own level; a dropped or foreign one never does', () => {
    // [levels narrowest first, provider, model, what is said]
    const cases: [(L | null)[], string, string | null, string | null][] = [
      [[null, { provider: 'gw', model: 'm-2' }, { model: 'own' }], 'gw', 'm-2', null],
      [[{ model: 'm-1' }, { provider: 'gw', model: 'm-2' }, {}], 'gw', 'm-1', null],
      [[{ provider: 'gw', model: 'silos-gw/m-2' }], 'gw', 'm-2', null],
      [[{ provider: 'gw' }], 'gw', 'm-1', null],
      [[{ provider: 'gw', model: 'left' }], 'gw', 'm-1', 'not-listed'],
      [[{ model: 'left' }, { provider: 'gw', model: 'm-2' }], 'gw', 'm-2', 'not-listed'],
      // chosen for the machine's login, not for this key: nothing was lost
      [[{ provider: 'gw' }, { model: 'own' }], 'gw', 'm-1', null],
      [[{ provider: 'nolist', model: 'typed' }], 'nolist', 'typed', null],
      // the provider is gone: its model goes with it, the next level's pair stands
      [[{ provider: 'gone', model: 'm-1' }, { model: 'own' }], 'default', 'own', 'provider-gone'],
      [[{ provider: 'gone', model: 'm-1' }], 'default', null, 'provider-gone'],
      [[{ model: 'm-1' }, { provider: 'gone' }], 'default', null, 'provider-gone'],
      // logins of one engine share their models; a key's never reach a login
      [[{ provider: 'account:alt' }, { model: 'own' }], 'account:alt', 'own', null],
      [[{ provider: 'default' }, { provider: 'gw', model: 'm-1' }], 'default', null, null],
      [[{ provider: 'zn' }, { provider: 'zp', model: 'z-1' }], 'zn', 'z-1', null],
      [[{ provider: 'zn' }, { model: 'zai/z-1' }], 'zn', 'zai/z-1', null],
      [[{ provider: 'mm' }, { provider: 'zp', model: 'z-1' }], 'mm', null, null],
    ]
    for (const [levels, provider, model, lost] of cases) expect(on(levels), JSON.stringify(levels)).toEqual([provider, model, lost])
  })

  it('through a fallback the model rides only if that provider runs it — and the diversion is not a lost choice', () => {
    expect(on([{ provider: 'gw', model: 'm-1' }], 'default')).toEqual(['default', null, null])
    expect(on([{ provider: 'gw', model: 'm-1' }], 'other')).toEqual(['other', 'o-1', null])
    expect(on([{ provider: 'gw', model: 'm-2' }], 'other')).toEqual(['other', 'm-2', null])
    expect(on([{ model: 'own' }], 'account:alt')).toEqual(['account:alt', 'own', null])
  })

  it('no store: the cascade as stored', () => {
    expect(resolveRunsOn([null, { model: 'a' }, { model: 'b' }], null)).toEqual({ provider: null, model: 'a', lost: null, unplaced: false, refusal: null })
  })

  it('modelToLaunch refuses a provider none of the chosen models belongs to, never a launch nobody chose a model for', () => {
    expect(() => modelToLaunch(resolveRunsOn([{ provider: 'mm' }, { provider: 'zp', model: 'z-1' }], byId))).toThrow(/M login/)
    expect(() => modelToLaunch(resolveRunsOn([{ provider: 'nolist' }, { model: 'own' }], byId))).toThrow(/nolist/)
    expect(modelToLaunch(resolveRunsOn([{ provider: 'mm' }], byId))).toBeNull()
    expect(modelToLaunch(resolveRunsOn([{ provider: 'gone', model: 'm-1' }], byId))).toBeNull()
  })
})

describe('checkModelLimits (PATCH modelLimits)', () => {
  it('accepts id → { context, output } with positive integers, refuses the rest in plain English', () => {
    expect(checkModelLimits({ 'kimi-k3': { context: 262144.7, output: 32000 } })).toEqual({ 'kimi-k3': { context: 262144, output: 32000 } })
    expect(() => checkModelLimits([])).toThrow('object of model id')
    expect(() => checkModelLimits({ '': { context: 1 } })).toThrow('invalid model id')
    expect(() => checkModelLimits({ a: { context: -1 } })).toThrow('positive integer')
    expect(() => checkModelLimits({ a: 'x' })).toThrow('must be { context, output }')
  })
})

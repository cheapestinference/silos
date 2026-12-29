// harnesses/pi-coding-agent/provider — what a Silos provider becomes on a Pi
// launch. Pi takes providers from an extension (`pi.registerProvider`, its
// docs extensions.md), so nothing is written in the operator's
// `~/.pi/agent`: the launch hands Silos' extension (extension.ts) the
// registration as JSON in SILOS_PI_PROVIDER and the key alone in
// SILOS_PROVIDER_KEY — never in argv, never in the JSON.
//
//   anthropic-compatible → its own `silos-<id>` provider on Pi's
//     `anthropic-messages` API (Pi appends `/v1/messages` to the root, the
//     form the gateway is stored in), with the models the key reaches;
//   harness-provider     → the key for a provider Pi already catalogues;
//   harness-native, none → nothing: Pi's own login and defaults stand.

import { assertProviderKey, type ResolvedProvider } from '../../providers-store.js'

export const PI_PROVIDER_ENV = 'SILOS_PI_PROVIDER'
export const PI_PROVIDER_KEY_ENV = 'SILOS_PROVIDER_KEY'

// what Pi needs to know of a model it has no catalogue entry for; the
// limits are the gateway's when it published them
const DEFAULT_CONTEXT = 200_000
const DEFAULT_OUTPUT = 16_384

interface PiModelDef {
  id: string
  name: string
  reasoning: boolean
  input: string[]
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number }
  contextWindow: number
  maxTokens: number
}
/** One `pi.registerProvider(name, config)` call; the extension adds the key. */
export interface PiProviderRegistration {
  name: string
  config: { name?: string; baseUrl?: string; api?: 'anthropic-messages'; models?: PiModelDef[] }
}

export interface PiProviderLaunch {
  registration: PiProviderRegistration | null
  /** `provider/model` for `--model` (null: Pi's own default). */
  model: string | null
  providerKey?: string
}

function silosProviderName(id: string): string {
  return `silos-${id}`
}

export function piProviderRegistration(p: ResolvedProvider | null): PiProviderRegistration | null {
  if (p?.kind === 'anthropic-compatible') {
    const models = (p.models ?? []).map((id): PiModelDef => ({
      id,
      name: id,
      reasoning: false,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: p.modelLimits?.[id]?.context ?? DEFAULT_CONTEXT,
      maxTokens: p.modelLimits?.[id]?.output ?? DEFAULT_OUTPUT,
    }))
    return {
      name: silosProviderName(p.id),
      config: { name: p.label, baseUrl: p.baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, ''), api: 'anthropic-messages', models },
    }
  }
  if (p?.kind === 'harness-provider') return { name: p.providerId, config: {} }
  return null
}

/** Everything a provider puts on a Pi launch. The model is the cockpit's,
 *  always under the provider's name, resolved with it (runs-on.ts); a
 *  gateway model Pi was never told about is declared so `--model` finds it. With no provider of
 *  Silos' only a `provider/model` id passes. An invalidated key ('') fails
 *  closed: Pi would otherwise fill the provider from the operator's login. */
export function piProviderLaunch(p: ResolvedProvider | null, model: string | null): PiProviderLaunch {
  assertProviderKey(p)
  const registration = piProviderRegistration(p)
  const prefix =
    p?.kind === 'anthropic-compatible' ? silosProviderName(p.id) : p?.kind === 'harness-provider' || p?.kind === 'harness-native' ? p.providerId : null
  let m: string | null = null
  if (p?.kind === 'anthropic-compatible') {
    const bare = model && model.startsWith(`${prefix}/`) ? model.slice(prefix!.length + 1) : model
    if (bare) {
      m = `${prefix}/${bare}`
      const models = registration!.config.models!
      if (!models.some((d) => d.id === bare))
        models.push({
          id: bare,
          name: bare,
          reasoning: false,
          input: ['text', 'image'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: DEFAULT_CONTEXT,
          maxTokens: DEFAULT_OUTPUT,
        })
    }
  } else if (model) {
    if (prefix === null) m = model.includes('/') ? model : null
    else m = model.startsWith(`${prefix}/`) ? model : `${prefix}/${model}`
  }
  const key = p && 'apiKey' in p ? p.apiKey : undefined
  return { registration, model: m, ...(key !== undefined ? { providerKey: key } : {}) }
}

/** The launch's env for a provider (empty: none). */
export function piProviderEnv(launch: PiProviderLaunch): Record<string, string> {
  return {
    ...(launch.registration ? { [PI_PROVIDER_ENV]: JSON.stringify(launch.registration) } : {}),
    ...(launch.providerKey !== undefined ? { [PI_PROVIDER_KEY_ENV]: launch.providerKey } : {}),
  }
}

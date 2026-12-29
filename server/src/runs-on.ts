// runs-on.ts — what a launch runs on: provider AND model, resolved together
// by one function for every engine and every launch (a chat turn, a console,
// a run, a wake, a resend). A model belongs to the provider it was chosen
// for: the one stored at its own level of the cascade (turn › conversation ›
// agent), else the nearest level below. It is launched only on that provider
// or on one that runs it too; a stored model whose provider is gone, or that
// its provider no longer lists, is dropped, and `lost` says so (the column's
// alert reads this answer, it never works out its own).
//
// Models are the data each key lists; no model is named here.
import { providerRefusal, type ResolvedProvider } from './providers-store.js'

/** One level of the cascade, as stored ('' = nothing chosen). */
export interface RunsOnLevel {
  provider?: string
  model?: string
}

/** A console open's own picks as a level: read before they are pinned. */
export const pickOf = (input: { pick: string; modelPick: string }): RunsOnLevel => ({
  ...(input.pick ? { provider: input.pick } : {}),
  ...(input.modelPick ? { model: input.modelPick } : {}),
})

/** The stored choice this launch could not honour. `label`: the provider's
 *  name, null when it is gone. `model`: null when none went with it. */
export interface LostChoice {
  why: 'provider-gone' | 'not-listed'
  provider: string
  label: string | null
  model: string | null
}

export interface RunsOn {
  provider: ResolvedProvider | null
  /** null: name none, the engine's own default stands */
  model: string | null
  /** about the CHOSEN provider, never about a passing diversion */
  lost: LostChoice | null
  /** a model was chosen, none of them is this provider's, and its list is
   *  unknown: an engine that would then start on another login must refuse
   *  (modelToLaunch) */
  unplaced: boolean
  /** why `provider` can run nothing (its key was cleared), or null: a launch
   *  is refused with it, a reading is not */
  refusal: string | null
}

/** The model as `on` runs it when it was chosen for `from`; null: not its own. */
export function carryModel(model: string, from: ResolvedProvider, on: ResolvedProvider): string | null {
  if (on.kind === 'anthropic-compatible') {
    // the alias a key runs under inside an engine that names `provider/model`
    const alias = `silos-${on.id}/`
    const bare = model.startsWith(alias) ? model.slice(alias.length) : model
    if (on.models && on.models.length > 0) return on.models.includes(bare) ? bare : null
    return from.id === on.id ? bare : null // nothing known about the key: its own pin stands
  }
  if (on.kind === 'claude-account') return from.kind === on.kind ? model : null // logins of the same engine
  const same = (from.kind === 'harness-provider' || from.kind === 'harness-native') && from.providerId === on.providerId
  return same || model.startsWith(`${on.providerId}/`) ? model : null
}

/** `levels`: narrowest first. `resolve`: the providers store (undefined = the
 *  machine's own login), or null when there is none. `divert`: another
 *  provider this launch goes through instead of the chosen one (the declared
 *  fallback), or null. */
export function resolveRunsOn(
  levels: ReadonlyArray<RunsOnLevel | null | undefined>,
  resolve: ((id: string | undefined) => ResolvedProvider | null) | null,
  divert?: (chosen: ResolvedProvider) => ResolvedProvider | null,
): RunsOn {
  const at = levels.map((l) => ({ provider: l?.provider || undefined, model: l?.model || undefined }))
  if (resolve === null) return { provider: null, model: at.find((l) => l.model)?.model ?? null, lost: null, unplaced: false, refusal: null }

  let gone: LostChoice | null = null
  let chosen: ResolvedProvider | null = null
  for (const [i, l] of at.entries()) {
    if (l.provider === undefined) continue
    chosen = resolve(l.provider)
    if (chosen) break
    gone ??= { why: 'provider-gone', provider: l.provider, label: null, model: at.slice(0, i + 1).find((x) => x.model)?.model ?? null }
  }
  chosen ??= resolve(undefined)
  if (chosen === null) return { provider: null, model: null, lost: gone, unplaced: false, refusal: null }

  const models = at.flatMap((l, i) =>
    l.model === undefined ? [] : [{ model: l.model, from: resolve(at.slice(i).find((x) => x.provider !== undefined)?.provider) }],
  )
  const place = (on: ResolvedProvider): { model: string | null; missed: string | null } => {
    let missed: string | null = null
    for (const m of models) {
      const carried = m.from ? carryModel(m.model, m.from, on) : null
      if (carried !== null) return { model: carried, missed }
      if (m.from?.id === on.id) missed ??= m.model
    }
    // a key always runs something it lists
    return { model: on.kind === 'anthropic-compatible' ? (on.models?.[0] ?? null) : null, missed }
  }
  const own = place(chosen)
  const on = divert?.(chosen) ?? chosen
  const { model } = on === chosen ? own : place(on)
  return {
    provider: on,
    model,
    lost: gone ?? (own.missed !== null ? { why: 'not-listed', provider: chosen.id, label: chosen.label, model: own.missed } : null),
    unplaced: model === null && models.length > 0 && on.kind !== 'claude-account',
    refusal: providerRefusal(on),
  }
}

/** The model for an engine that, given none, starts on whatever login it
 *  finds: refuses instead of moving the launch to another account. */
export function modelToLaunch(r: RunsOn): string | null {
  if (r.unplaced) throw new Error(`no model is chosen for ${r.provider?.label ?? 'this provider'} — pick one of its models for this conversation or its agent`)
  return r.model
}

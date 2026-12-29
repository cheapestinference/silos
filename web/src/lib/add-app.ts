// add-app.ts — adding an app in one gesture (components/AddAppSheet.tsx),
// read as data: which of the owner's accounts each engine it starts is
// proposed on, and what it reaches in short words. Pure; the options are the
// server's (GET /api/silos/submissions/:id/engines).
import type { EngineOffered, InstanceEngine } from './api'
import type { SiloAppDialog, SiloAvailable } from './types'

/** what the owner chose for one engine; account null = a login of its own */
export interface EnginePick {
  account: string | null
  model?: string
}
type Options = Pick<EngineOffered, 'options'>

// Proposed before the owner touches anything: the first account whose login
// stands. A provider is never proposed: running on it hands the app its key,
// which is the owner's to pick.
export function proposedPick(e: Options): EnginePick {
  return { account: e.options.find((o) => o.login === 'ok' && !o.handsKey)?.id ?? null }
}

// The engine as EngineRow draws it, on what is picked — or proposed. A pick
// that is no longer among its options is a login of its own.
export function engineOn(e: EngineOffered, pick: EnginePick = proposedPick(e)): InstanceEngine {
  const o = e.options.find((x) => x.id === pick.account)
  const model = o?.models ? (pick.model !== undefined && o.models.includes(pick.model) ? pick.model : o.models[0]) : undefined
  return {
    engine: e.engine,
    label: e.label,
    installed: e.installed,
    options: e.options,
    runsOn: o ? [{ account: o.id, label: o.label, ...(model !== undefined ? { model } : {}), ...(o.login ? { login: o.login } : {}) }] : [],
  }
}

// the Claude account an option is, by its id — the one kind of login Silos
// can sign in from its own pages (ClaudeSignIn); null: anything else
export const claudeAccountOf = (option: string): string | null =>
  option === 'default' ? 'default' : option.startsWith('account:') ? option.slice('account:'.length) : null

// it could run on an account of the owner's, and none of them is signed in
export const needsSignIn = (e: InstanceEngine): boolean =>
  e.installed && e.runsOn.length === 0 && e.options.some((o) => o.login !== undefined) && !e.options.some((o) => o.login === 'ok')

// The target's words, each cut to its first thought by the server (which
// writes them); whole where it sends no short one. The server's consent rule
// says which are `minor`: those alone are folded — nothing it does not name is.
export function reachWords(t: { says: readonly string[]; short?: readonly string[]; minor?: readonly string[] }): { open: string[]; folded: string[] } {
  const said = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`
  const all = t.short ?? t.says
  const minor = new Set(t.minor ?? [])
  return { open: all.filter((s) => !minor.has(s)).map(said), folded: all.filter((s) => minor.has(s)).map(said) }
}

// who publishes it, and the line of releases Silos follows
export function comesFrom(a: SiloAppDialog): { by: string; line: string | null } {
  const { github, npm, line } = a.upstream
  return { by: github ? `Made by ${github.split('/')[0]!} (github.com/${github}).` : `Published on npm as ${npm ?? a.id}.`, line: line ?? null }
}

export const appsOnOffer = (offers: readonly SiloAvailable[] | null): SiloAvailable[] => (offers ?? []).filter((o) => o.app === true)
export const offerName = (o: Pick<SiloAvailable, 'id' | 'name'>): string => o.name ?? o.id

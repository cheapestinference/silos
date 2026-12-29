// apps.ts — what GET /api/apps says, read for the two pages that draw it
// (Home's shelf, Map › Apps): an app's state in words, whether it opens, and
// who uses each account and provider the owner holds. Pure; labels only.
import type { AppGiven, AppsGiven } from './api'
import type { ProviderView } from './types'
import type { Page } from '../store'

// one word per state, everywhere («unhealthy» is the kernel's, never the owner's)
const STATE_WORDS: Readonly<Record<string, string>> = { absent: 'not installed', unhealthy: 'not answering', upgrading: 'updating' }
export const stateWord = (a: Pick<AppGiven, 'state'>): string => STATE_WORDS[a.state] ?? a.state
// a newer release of its upstream, said the same everywhere
export const newerWords = (version: string): string => `${version} is out`

export const stateWords = (a: AppGiven): string =>
  [stateWord(a), a.version, a.availableVersion ? newerWords(a.availableVersion) : null].filter(Boolean).join(', ')

// it opens inside Silos: it has a door and something answers behind it
export const opens = (a: Pick<AppGiven, 'door' | 'state'>): boolean => a.door && a.state === 'running'

// a silo's description cut to what the thing is: its first clause, without
// its own name in front («Notes, a place to write (upstream: …), …» → «A
// place to write.»). The whole text stays on the silo's page.
export function whatItIs(name: string, description: string | null | undefined): string | null {
  const text = (description ?? '').replace(/\s+/g, ' ').trim()
  if (text === '') return null
  const rest = text.startsWith(`${name}, `) ? text.slice(name.length + 2) : text
  const clause = rest.split(/ \(|[;:](?= )|[.!?](?= |$)/)[0]!.trim()
  return clause === '' ? null : `${clause[0]!.toUpperCase()}${clause.slice(1)}.`
}

// an app's own page: an instance's record — or, for one that is part of
// Silos, its silo's page (it has no instance)
export const itsPageOf = (a: Pick<AppGiven, 'silo' | 'id' | 'part'>): NonNullable<Page> =>
  a.part ? { kind: 'silo', id: a.silo } : { kind: 'silo', id: a.silo, recordKey: `platform/${a.id}` }

export type Held = AppsGiven['accounts'][number]

// what the owner holds, by how it is paid: a provider is reached with a key
// of its own, everything else is a login (a subscription)
const KEYED: ReadonlySet<string> = new Set<ProviderView['kind']>(['anthropic-compatible', 'harness-provider'])
export function heldByKind(accounts: readonly Held[]): { subscriptions: Held[]; providers: Held[] } {
  return { subscriptions: accounts.filter((a) => !KEYED.has(a.kind)), providers: accounts.filter((a) => KEYED.has(a.kind)) }
}

// who uses one of them: the apps it was given to (each once, however many
// engines or instances), then the agents that run on it by default, the
// first `max` by name and the rest counted. null = nobody.
export function usedBy(held: Held, nameOf: (id: string) => string, max = 4): { apps: string[]; agents: string[]; more: number } | null {
  const apps = [...new Set(held.apps)]
  if (apps.length === 0 && held.agents.length === 0) return null
  return { apps, agents: held.agents.slice(0, max).map(nameOf), more: Math.max(0, held.agents.length - max) }
}

// the providers an app was given: each label once, with how many models they
// reach between those that share it (0 = not known here)
export function givenProviders(labels: readonly string[], providers: readonly ProviderView[]): Array<{ label: string; models: number }> {
  return [...new Set(labels)].map((label) => ({
    label,
    models: new Set(providers.flatMap((p) => (p.label === label && 'models' in p ? (p.models ?? []) : []))).size,
  }))
}

/** Where an app works, in one line: the place it runs on, a few of the
 *  machines it says it has, and how many more. null: it says nothing of it. */
export function worksOn(a: Pick<AppGiven, 'where' | 'machines'>, few = 3): string | null {
  if (a.machines === undefined) return null
  const more = a.machines.length - few
  const names = [a.where, ...a.machines.slice(0, few).map((m) => m.name)]
  if (more > 0) return `${names.join(', ')} and ${more} more`
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
}

// it has a process of its own now: what an update would restart, and what one
// that is stopped, failed or never started is not
export const isUp = (a: { state: string } | null): boolean => a !== null && ['starting', 'running', 'unhealthy', 'upgrading'].includes(a.state)

// ── one app, several places ───────────────────────────────────────────────
// An app can run in more than one place (an instance each, `silo~app~target`);
// the one with a door comes first, and the places of an app stay together.
const appOf = (a: Pick<AppGiven, 'silo' | 'app'>): string => `${a.silo}~${a.app}`
export function byApp(apps: readonly AppGiven[]): AppGiven[][] {
  const groups = new Map<string, AppGiven[]>()
  for (const a of apps) groups.set(appOf(a), [...(groups.get(appOf(a)) ?? []), a])
  return [...groups.values()].map((g) => [...g].sort((x, y) => Number(y.door) - Number(x.door)))
}
/** An app's name where it is listed place by place: with its place once it has more than one. */
export const placedName = (a: AppGiven, all: readonly AppGiven[]): string =>
  all.filter((x) => appOf(x) === appOf(a)).length > 1 ? `${a.name} on ${a.where}` : a.name

// Home's headline, by app and by what is true of it: only what runs is said to
// run. An app counts once, by the best of its places.
export function headline(apps: readonly AppGiven[]): string {
  if (apps.length === 0) return 'Nothing runs here yet.'
  const is = (g: AppGiven[], states: readonly string[]): boolean => g.some((a) => states.includes(a.state))
  let running = 0,
    starting = 0,
    silent = 0,
    down = 0
  for (const g of byApp(apps)) {
    if (is(g, ['running'])) running++
    else if (is(g, ['starting', 'upgrading'])) starting++
    else if (is(g, ['unhealthy'])) silent++
    else down++
  }
  const n = (k: number): string => `${k} ${k === 1 ? 'app' : 'apps'}`
  const rest = (k: number, first: boolean, one: string, many: string): string[] => (k === 0 ? [] : [`${first ? n(k) : k} ${k === 1 ? one : many}`])
  if (running === 0 && starting === 0 && silent === 0) return `${n(down)} here, not running.`
  const parts = [...rest(running, true, 'runs here', 'run here')]
  parts.push(...rest(starting, parts.length === 0, 'is starting', 'are starting'))
  parts.push(...rest(silent, parts.length === 0, 'is not answering', 'are not answering'))
  parts.push(...rest(down, parts.length === 0, 'does not', 'do not'))
  return `${parts.join(', ')}.`
}

// what a start is doing, in a few words, with the bytes when the kernel knows them
export function stageWords(a: Pick<AppGiven, 'stage' | 'stageDone' | 'stageTotal'>): string | null {
  const word = a.stage === 'download' ? 'downloading' : a.stage === 'install' ? 'installing' : a.stage === 'health' ? 'waiting for it to answer' : null
  if (word === null) return null
  const mb = (b: number): number => Math.round(b / 1_000_000)
  return a.stageDone !== undefined && a.stageTotal ? `${word} ${mb(a.stageDone)} of ${mb(a.stageTotal)} MB` : word
}

// ── retired apps ──────────────────────────────────────────────────────────
// A retired place has left: Home, the rail and every «used by» leave it out.
// An app whose place on this machine (the one with a door) is retired is
// offered again, where apps are added.
export const listed = (apps: readonly AppGiven[]): AppGiven[] => apps.filter((a) => a.state !== 'retired')
export const removed = (apps: readonly AppGiven[]): AppGiven[] =>
  byApp(apps.filter((a) => !a.part))
    .map((places) => places[0]!)
    .filter((a) => a.door && a.state === 'retired')

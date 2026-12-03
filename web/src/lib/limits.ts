// limits.ts — how much an agent may do without you, by place (the server's
// limits-store.ts, GET/PATCH /api/limits). The narrowest place with a value
// wins: task / automation › agent › project › your defaults (global) › the
// default Silos ships. Every read says each value and where it comes from;
// a place that holds a value can let it go, and then it follows the wider
// place again — the screen says what that is before the click (`wider`).
// "none" is a value of its own: no limit. A resolved value is null only
// where the default is NO value (shellMinutes: the engine's own — Silos
// passes nothing to it).

export type LimitValue = number | 'none'
// the keys a screen sets
export type LimitKey = 'turnMinutesAsked' | 'turnMinutesOwn' | 'turnMinutes' | 'ownTurnsPerDay' | 'ownSpendPerDay' | 'shellMinutes'
export type ResolvedKey = 'turnMinutesAsked' | 'turnMinutesOwn' | 'ownTurnsPerDay' | 'ownSpendPerDay' | 'shellMinutes'
export type LimitFrom = 'global' | 'project' | 'agent' | 'task' | 'automation' | 'default'
export type LimitsPlace =
  | { kind: 'global' }
  | { kind: 'project'; folder: string }
  | { kind: 'agent'; agent: string }
  | { kind: 'task'; task: string }
  | { kind: 'automation'; automation: string }
export interface LimitResolved {
  value: LimitValue | null
  from: LimitFrom
}
export interface LimitsChain {
  agent?: string | null
  folder?: string | null
  task?: string | null
  automation?: string | null
}
export interface LimitsRead {
  resolved: Record<ResolvedKey, LimitResolved>
  here: { place: LimitsPlace; values: Partial<Record<LimitKey, LimitValue>> }
  wider: Record<ResolvedKey, LimitResolved>
  // the class of a task's or an automation's turn: which of the two caps it runs under
  class: 'asked' | 'own' | null
}

export function limitsQuery(c: LimitsChain): string {
  const q = new URLSearchParams()
  for (const k of ['agent', 'folder', 'task', 'automation'] as const) {
    const v = c[k]
    if (v) q.set(k, v)
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

export type LimitUnit = 'minutes' | 'starts' | 'usd'
export const UNIT_OF: Record<ResolvedKey, LimitUnit> = {
  turnMinutesAsked: 'minutes',
  turnMinutesOwn: 'minutes',
  ownTurnsPerDay: 'starts',
  ownSpendPerDay: 'usd',
  shellMinutes: 'minutes',
}

/** A value as the screen says it. */
export function valueWords(v: LimitValue | null, unit: LimitUnit): string {
  if (v === null) return "the engine's own"
  if (v === 'none') return 'no limit'
  if (unit === 'minutes') return v >= 60 && v % 60 === 0 ? `${v / 60} h` : `${v} min`
  if (unit === 'usd') return `up to $${v}`
  return `up to ${v}`
}

/** The kind of place a screen is at. */
export type PlaceKind = LimitsPlace['kind']

export interface OriginWords {
  words: string
  // where the wider place is edited: its door (null: here, or the default)
  door: 'settings' | 'project' | 'agent' | null
}

/** Where a value comes from, said from the place it is read at: «set here»,
 *  «follows the project», «follows Builder», «follows your defaults» — and
 *  in Settings, the default Silos ships with. */
export function originWords(from: LimitFrom, at: PlaceKind, agentName?: string | null): OriginWords {
  if (from === at) return { words: 'set here', door: null }
  if (from === 'default') return at === 'global' ? { words: 'the default', door: null } : { words: 'follows your defaults', door: 'settings' }
  if (from === 'global') return { words: 'follows your defaults', door: 'settings' }
  if (from === 'project') return { words: 'follows the project', door: 'project' }
  if (from === 'agent') return { words: `follows ${agentName ?? 'its agent'}`, door: 'agent' }
  return { words: 'set here', door: null }
}

/** The key a place writes for a resolved key: a task and an automation hold
 *  one time limit, whatever the class of their turn. */
export function keyAt(at: PlaceKind, key: ResolvedKey): LimitKey {
  return (at === 'task' || at === 'automation') && (key === 'turnMinutesAsked' || key === 'turnMinutesOwn') ? 'turnMinutes' : key
}

/** What a draft says to write: null follows the wider place, "none" is no
 *  limit, else the number typed (the server checks its range in its words). */
export type Choice = 'follow' | 'none' | 'number'
export function valueOfChoice(choice: Choice, typed: string): LimitValue | null | 'invalid' {
  if (choice === 'follow') return null
  if (choice === 'none') return 'none'
  const t = typed.trim()
  if (t === '') return 'invalid'
  const n = Number(t)
  return Number.isFinite(n) ? n : 'invalid'
}

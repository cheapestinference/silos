// limits-store.ts — how much an agent may do without the owner, by place:
// <dataDir>/limits.json, 0600, the server its only writer (seal-regimes.ts
// `restore`; a top-level `*.json`, so outside every fenced agent's tools —
// territory.ts DATA_DIR_FILES_DENIED). Never in a plan file nor in
// agents.json: an agent edits those, and could give itself time.
//
//   { "global":      { <key>: <value> },
//     "folders":     { "<project folder>": { … } },
//     "agents":      { "<agent id>": { … } },
//     "tasks":       { "<plans record key>": { … } },
//     "automations": { "<automation id>": { … } } }
//
// The keys (spec B.3 piece 9):
//   turnMinutesAsked  wall cap of an unattended turn the owner asked for  default none
//   turnMinutesOwn    …of a turn on the agent's own initiative          default 30
//   turnMinutes       a task's or an automation's own cap — whatever the
//                     class of its turn (those two places take only it)
//   ownTurnsPerDay    the agent's starts on its own a local day           default 10
//   ownSpendPerDay    its unattended spend a local day, USD              default 5
//   shellMinutes      how long a background command of its conversations
//                     may run before the engine stops it                default
//                     no value: the engine's own (Silos passes nothing).
//                     Every place takes it, task and automation too; the
//                     engine's harness turns it into its own documented
//                     launch setting (harnesses/claude-code/env.ts)
//
// `secondLook` and `codeRule` were keys once and nothing ever read them
// (superpowers-best-of#t15): a file that still carries them loads, and they
// are left out like any key this store does not know.
//
// A value "none" is no limit; a key absent follows the wider place. The
// resolver: the narrowest place that has a value wins, and every read says
// where it came from (`from`). A wake: task › agent › the task's project ›
// global. A run: automation › agent › project › global. The day's counts:
// agent › its main project › global.
import { chmodSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson, backupCorruptJson } from './json-store.js'
import { OWN_TURNS_PER_DAY, UNATTENDED_SPEND_USD_DAY, UNATTENDED_TURN_TIMEOUT_MS } from './limits.js'

export const LIMITS_FILE = 'limits.json'

/** The class of an unattended turn (spec A.2): work the owner asked for, or
 *  the agent's own initiative. */
export type WorkClass = 'asked' | 'own'

export const LIMIT_KEYS = ['turnMinutesAsked', 'turnMinutesOwn', 'turnMinutes', 'ownTurnsPerDay', 'ownSpendPerDay', 'shellMinutes'] as const
export type LimitKey = (typeof LIMIT_KEYS)[number]
/** The keys a read resolves (turnMinutes is a place's, folded into the two). */
export const RESOLVED_KEYS = ['turnMinutesAsked', 'turnMinutesOwn', 'ownTurnsPerDay', 'ownSpendPerDay', 'shellMinutes'] as const
export type ResolvedKey = (typeof RESOLVED_KEYS)[number]

export type LimitValue = number | 'none'
export type Limits = Partial<Record<LimitKey, LimitValue>>

export type PlaceKind = 'global' | 'project' | 'agent' | 'task' | 'automation'
export type Place =
  | { kind: 'global' }
  | { kind: 'project'; folder: string }
  | { kind: 'agent'; agent: string }
  | { kind: 'task'; task: string }
  | { kind: 'automation'; automation: string }
export type From = PlaceKind | 'default'
// a resolved value: null only for a key whose default is NO value (shellMinutes:
// the engine's own — Silos passes nothing, a fresh install is the engine as is)
export interface Resolved<V = LimitValue | null> {
  value: V
  from: From
}

export const LIMIT_DEFAULTS: Readonly<Record<ResolvedKey, LimitValue | null>> = {
  turnMinutesAsked: 'none',
  turnMinutesOwn: UNATTENDED_TURN_TIMEOUT_MS / 60_000,
  ownTurnsPerDay: OWN_TURNS_PER_DAY,
  ownSpendPerDay: UNATTENDED_SPEND_USD_DAY,
  shellMinutes: null,
}

// Defaults, never ceilings (owner 28-11): a value is only sane — a positive
// whole number of minutes or starts, a positive number of dollars — or
// "none"; no place caps what the owner may set.

// ── the 400s (spec B.3 piece 9: the first verbatim, its siblings alike) ──
const FOLLOWS = 'null follows the wider place'
const minutesWords = (k: string): string => `${k} must be a whole number of minutes (1 or more) or "none" — ${FOLLOWS}`
export const LIMIT_ERRORS: Readonly<Record<LimitKey, string>> = {
  turnMinutesAsked: minutesWords('turnMinutesAsked'),
  turnMinutesOwn: minutesWords('turnMinutesOwn'),
  turnMinutes: minutesWords('turnMinutes'),
  ownTurnsPerDay: `ownTurnsPerDay must be a whole number (1 or more) or "none" — ${FOLLOWS}`,
  ownSpendPerDay: `ownSpendPerDay must be a number of dollars above 0 or "none" — ${FOLLOWS}`,
  shellMinutes: minutesWords('shellMinutes'),
}
export const TASK_KEYS_ERROR = "a task takes only turnMinutes and shellMinutes: a day's count is its agent's"
export const AUTOMATION_KEYS_ERROR = 'an automation takes only turnMinutes and shellMinutes'
// not worded by the spec (said in t4's report): turnMinutes is the narrow
// places' key; the wider places name the class
export const WIDE_TURN_MINUTES_ERROR = "turnMinutes is a task's or an automation's — here it is turnMinutesAsked or turnMinutesOwn"
export const PLACE_ERROR =
  'place must be { kind: "global" } · { kind: "project", folder } · { kind: "agent", agent } · { kind: "task", task } · { kind: "automation", automation }'
export const SET_ERROR = 'set takes { <key>: <value> | null }'
export const unknownKeyError = (k: string): string => `${k} is not a limit — the keys are ${LIMIT_KEYS.join(', ')}`
export const OWNER_ONLY = "the limits are the owner's"

export class LimitsError extends Error {
  constructor(message: string) {
    super(message)
  }
}

const TASK_KEYS: ReadonlySet<LimitKey> = new Set(['turnMinutes', 'shellMinutes'])
const AUTOMATION_KEYS: ReadonlySet<LimitKey> = new Set(['turnMinutes', 'shellMinutes'])

function validValue(k: LimitKey, v: unknown): v is LimitValue {
  switch (k) {
    case 'turnMinutesAsked':
    case 'turnMinutesOwn':
    case 'turnMinutes':
    case 'ownTurnsPerDay':
    case 'shellMinutes':
      return v === 'none' || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1)
    case 'ownSpendPerDay':
      return v === 'none' || (typeof v === 'number' && Number.isFinite(v) && v > 0)
  }
}

const isKey = (k: string): k is LimitKey => (LIMIT_KEYS as readonly string[]).includes(k)
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)
const put = <T>(o: Record<string, T>, k: string, v: T): void => {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true })
}

/** The keys a place may hold. */
function allowedAt(kind: PlaceKind, k: LimitKey): string | null {
  if (kind === 'task') return TASK_KEYS.has(k) ? null : TASK_KEYS_ERROR
  if (kind === 'automation') return AUTOMATION_KEYS.has(k) ? null : AUTOMATION_KEYS_ERROR
  return k === 'turnMinutes' ? WIDE_TURN_MINUTES_ERROR : null
}

/** A place as a PATCH names it, or a 400. */
export function parsePlace(raw: unknown): Place {
  if (!isMap(raw)) throw new LimitsError(PLACE_ERROR)
  const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
  switch (raw.kind) {
    case 'global':
      return { kind: 'global' }
    case 'project':
      if (str(raw.folder)) return { kind: 'project', folder: raw.folder }
      break
    case 'agent':
      if (str(raw.agent)) return { kind: 'agent', agent: raw.agent }
      break
    case 'task':
      if (str(raw.task)) return { kind: 'task', task: raw.task }
      break
    case 'automation':
      if (str(raw.automation)) return { kind: 'automation', automation: raw.automation }
      break
    default:
      break
  }
  throw new LimitsError(PLACE_ERROR)
}

/** A PATCH's `set`, validated for its place (400s). null = follow the wider place. */
export function parseSet(place: Place, raw: unknown): Record<string, LimitValue | null> {
  if (!isMap(raw)) throw new LimitsError(SET_ERROR)
  const out: Record<string, LimitValue | null> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!isKey(k)) throw new LimitsError(unknownKeyError(k))
    const notHere = allowedAt(place.kind, k)
    if (notHere) throw new LimitsError(notHere)
    if (v !== null && !validValue(k, v)) throw new LimitsError(LIMIT_ERRORS[k])
    put(out, k, v as LimitValue | null)
  }
  return out
}

interface LimitsFile {
  global: Limits
  folders: Record<string, Limits>
  agents: Record<string, Limits>
  tasks: Record<string, Limits>
  automations: Record<string, Limits>
}
const SECTIONS = ['folders', 'agents', 'tasks', 'automations'] as const
type Section = (typeof SECTIONS)[number]

/** The entries of one place as read — a key of another shape, or one the
 *  place does not take, is not there (a hand edit never widens a place). */
function limitsOf(raw: unknown, kind: PlaceKind): Limits {
  const out: Limits = {}
  if (!isMap(raw)) return out
  for (const [k, v] of Object.entries(raw)) {
    if (!isKey(k) || allowedAt(kind, k) !== null || !validValue(k, v)) continue
    put(out as Record<string, LimitValue>, k, v)
  }
  return out
}
const SECTION_KIND: Record<Section, PlaceKind> = { folders: 'project', agents: 'agent', tasks: 'task', automations: 'automation' }
const placeSection = (p: Place): { section: Section; id: string } | null =>
  p.kind === 'project'
    ? { section: 'folders', id: p.folder }
    : p.kind === 'agent'
      ? { section: 'agents', id: p.agent }
      : p.kind === 'task'
        ? { section: 'tasks', id: p.task }
        : p.kind === 'automation'
          ? { section: 'automations', id: p.automation }
          : null

/** Where a read looks, narrowest first (absent ids are skipped). */
export interface Chain {
  task?: string | null
  automation?: string | null
  agent?: string | null
  folder?: string | null
}

export class LimitsStore {
  readonly file: string
  private data: LimitsFile | null = null

  constructor(dataDir: string) {
    this.file = join(dataDir, LIMITS_FILE)
  }

  private load(): LimitsFile {
    if (this.data) return this.data
    const empty = (): LimitsFile => ({ global: {}, folders: {}, agents: {}, tasks: {}, automations: {} })
    let d = empty()
    if (existsSync(this.file)) {
      let text = ''
      try {
        text = readFileSync(this.file, 'utf8')
        const raw = JSON.parse(text) as unknown
        if (isMap(raw)) {
          d.global = limitsOf(raw.global, 'global')
          for (const s of SECTIONS) {
            const m = raw[s]
            if (!isMap(m)) continue
            for (const [id, v] of Object.entries(m)) {
              const l = limitsOf(v, SECTION_KIND[s])
              if (Object.keys(l).length > 0) put(d[s], id, l)
            }
          }
        }
      } catch {
        backupCorruptJson(this.file, text, 'limits', { mode: 0o600 })
        d = empty()
      }
    }
    this.data = d
    return d
  }

  private save(): void {
    atomicWriteJson(this.file, this.load(), { mode: 0o600 })
    try {
      chmodSync(this.file, 0o600)
    } catch {
      /* the seal wrote it */
    }
  }

  /** What one place holds itself (no resolution). */
  at(p: Place): Limits {
    const d = this.load()
    if (p.kind === 'global') return { ...d.global }
    const s = placeSection(p)!
    return own(d[s.section], s.id) ? { ...d[s.section][s.id] } : {}
  }

  /** Writes a validated `set` on a place: a value replaces, null removes
   *  (the place follows the wider one again). Returns what it holds now. */
  set(p: Place, set: Record<string, LimitValue | null>): Limits {
    const d = this.load()
    let cur: Limits
    if (p.kind === 'global') cur = d.global
    else {
      const s = placeSection(p)!
      if (!own(d[s.section], s.id)) put(d[s.section], s.id, {})
      cur = d[s.section][s.id]!
    }
    for (const [k, v] of Object.entries(set)) {
      if (v === null) delete (cur as Record<string, unknown>)[k]
      else put(cur as Record<string, LimitValue>, k, v)
    }
    if (p.kind !== 'global' && Object.keys(cur).length === 0) {
      const s = placeSection(p)!
      delete d[s.section][s.id]
    }
    this.save()
    return { ...cur }
  }

  /** The places of a chain that exist, narrowest first, with their entries. */
  private places(c: Chain): Array<{ from: From; limits: Limits; narrow: boolean }> {
    const d = this.load()
    const out: Array<{ from: From; limits: Limits; narrow: boolean }> = []
    const get = (s: Section, id: string | null | undefined): Limits | null => (id && own(d[s], id) ? d[s][id]! : null)
    if (c.task) out.push({ from: 'task', limits: get('tasks', c.task) ?? {}, narrow: true })
    if (c.automation) out.push({ from: 'automation', limits: get('automations', c.automation) ?? {}, narrow: true })
    if (c.agent) out.push({ from: 'agent', limits: get('agents', c.agent) ?? {}, narrow: false })
    if (c.folder) out.push({ from: 'project', limits: get('folders', c.folder) ?? {}, narrow: false })
    out.push({ from: 'global', limits: d.global, narrow: false })
    return out
  }

  /** One key over a chain: the narrowest place with a value, or the
   *  default. A turn's minutes read a task's / an automation's
   *  `turnMinutes` first, whatever the class. */
  resolve(key: ResolvedKey, c: Chain): Resolved {
    for (const p of this.places(c)) {
      const v = p.narrow && (key === 'turnMinutesAsked' || key === 'turnMinutesOwn') ? p.limits.turnMinutes : p.limits[key]
      if (v !== undefined) return { value: v, from: p.from }
    }
    return { value: LIMIT_DEFAULTS[key], from: 'default' }
  }

  /** Every key over a chain. */
  resolveAll(c: Chain): Record<ResolvedKey, Resolved> {
    const out = {} as Record<ResolvedKey, Resolved>
    for (const k of RESOLVED_KEYS) out[k] = this.resolve(k, c)
    return out
  }

  /** The wall cap of an unattended turn of class `cls`, in ms — null: none. */
  turnCapMs(cls: WorkClass, c: Chain): number | null {
    const v = this.resolve(cls === 'asked' ? 'turnMinutesAsked' : 'turnMinutesOwn', c).value
    return typeof v === 'number' ? v * 60_000 : null
  }

  /** How long a background command may run, for a launch over this chain:
   *  minutes, "none" (no limit: the engine's highest), or null — no value
   *  anywhere, the engine's own default (the launch carries nothing). */
  shellMinutes(c: Chain): number | 'none' | null {
    const v = this.resolve('shellMinutes', c).value
    return typeof v === 'number' || v === 'none' ? v : null
  }

  /** An agent's day on its own: the ceiling and the spend cap (agent › its
   *  main project › global). "none" is no limit: Infinity. */
  dayCaps(agent: string, folder: string | null): { ceiling: number; spendCap: number } {
    const c = { agent, folder }
    const n = (v: LimitValue | null): number => (typeof v === 'number' ? v : Infinity)
    return { ceiling: n(this.resolve('ownTurnsPerDay', c).value), spendCap: n(this.resolve('ownSpendPerDay', c).value) }
  }
}

// apps/machines.ts — the step `machines` (catalogs.md «Steps»): how the
// kernel reads, from the JSON an app's own command prints, the machines that
// app says it works on. A closed mapping — where the list is, where each
// entry's words are — and no code: no pattern, no index, no expression, no
// format named after an app. Pure: instances.ts runs the command and keeps
// the answer.
//
// What comes out is text of the app's, for a person to read: every string is
// one line of bounded length, the list is bounded, and what is not a string
// is left out, never turned into one.

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

export interface AppMachine {
  name: string
  kind?: string
  state?: string
}

// how long the command may take, and how often it is run at most, per instance
export const MACHINES_MS = 10_000
export const MACHINES_EVERY_MS = 60_000
export const MACHINES_MAX = 100
const TEXT_MAX = 80

// the members of the step, for the validator and the review
export const MACHINES_KEYS: readonly string[] = ['command', 'args', 'list', 'name', 'kind', 'state', 'here']

// names of an object's members joined by dots
export const isDotted = (v: unknown): v is string => isStr(v) && v.length <= 200 && /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){0,7}$/.test(v)

// the value at a dotted path — own members of plain objects alone
function at(v: unknown, path: string): unknown {
  let cur = v
  for (const k of path.split('.')) {
    if (!isObj(cur) || !Object.prototype.hasOwnProperty.call(cur, k)) return undefined
    cur = cur[k]
  }
  return cur
}

// one line a person reads: control and format characters (a line break, an
// escape, a direction override, a zero-width one) are spaces, the length capped
function words(v: unknown): string | undefined {
  if (!isStr(v)) return undefined
  const t = v
    .slice(0, TEXT_MAX * 4)
    .replace(/[\p{C}\p{Z}]+/gu, ' ')
    .trim()
  if (t === '') return undefined
  const chars = [...t]
  return chars.length > TEXT_MAX ? `${chars.slice(0, TEXT_MAX - 1).join('')}…` : t
}

// The machines in `output` as the step maps them. null: it is not JSON, or
// holds no list where the step says — the reading failed. An entry with no
// name is left out, and so is the machine the app runs on itself (`here`).
export function machinesIn(step: Json, output: string): AppMachine[] | null {
  let doc: unknown
  try {
    doc = JSON.parse(output)
  } catch {
    return null
  }
  const list = step.list === undefined ? doc : at(doc, String(step.list))
  if (!Array.isArray(list)) return null
  const here = isObj(step.here) ? step.here : null
  const out: AppMachine[] = []
  for (const e of list) {
    if (out.length === MACHINES_MAX) break
    if (here && at(e, String(here.at)) === here.is) continue
    const name = words(at(e, String(step.name)))
    if (name === undefined) continue
    const kind = isStr(step.kind) ? words(at(e, step.kind)) : undefined
    const state = isStr(step.state) ? words(at(e, step.state)) : undefined
    out.push({ name, ...(kind !== undefined ? { kind } : {}), ...(state !== undefined ? { state } : {}) })
  }
  return out
}

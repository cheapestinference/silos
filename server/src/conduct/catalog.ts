// conduct/catalog.ts — the conduct slots (Silo Standard, catalogs.md
// «Conduct slots»): the places where the kernel already composes what an
// agent reads and where a silo may supply the METHOD text — never the
// kernel's facts, recipes, frames or the lines other code recognises (the
// floor: owner decision 1, superpowers-best-of#t14).
//
//   spec.conduct = [{ slot, texts: { <point>: "…" }, measured? }]
//
// A unit replaces its slot WHOLE (decision 2): no per-sentence overrides and
// no `overrides`/`type` field — the slot is the type. Which silo's unit an
// agent reads is the resolver's (resolve.ts): one per slot and agent.
//
// The texts of Silos' own units live in their reference manifests
// (task-mode.silo.json, plans.silo.json): builtinConduct() reads them from
// there, so a builtin's manifest stays the one source of its words.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REFERENCE_DIR } from '../silos/native.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

export type ConductSlot = 'task-turn' | 'tasks' | 'review'

export interface ConductPoint {
  // the cap, in characters (conformance §13: over it is an error with the figure)
  cap: number
  // where the text lands, in plain words
  says: string
}

export interface SlotSpec {
  slot: ConductSlot
  // what the slot is, in plain words (the silo's page and the approval say it)
  says: string
  // who reads it, in plain words
  reaches: string
  points: Readonly<Record<string, ConductPoint>>
  // the silo whose feature the slot comes with (its default filler)
  comesWith: string
  // a silo filling this slot also carries the slot's protocol: its
  // producer.instructions, capped (task-turn: the Task mode protocol)
  protocolCap?: number
  // words Silos reads in what agents write: a unit whose texts never name
  // one leaves that part of the product empty — the approval says so
  reads?: ReadonlyArray<{ word: string; stops: string }>
}

export const CONDUCT_SLOTS: readonly SlotSpec[] = [
  {
    slot: 'task-turn',
    says: 'What an agent is told when a turn is about one task',
    reaches: 'the agents Silos wakes on their tasks',
    points: {
      wake: { cap: 800, says: 'in a wake, after «This turn is unattended…»' },
      disposition: { cap: 300, says: 'the last line of a turn about one task' },
    },
    comesWith: 'task-mode',
    protocolCap: 2200,
    reads: [
      { word: 'asked', stops: 'the question an agent waits on is no longer shown in your words in Needs you' },
      { word: 'evidence', stops: 'a done task no longer shows its evidence' },
    ],
  },
  {
    slot: 'tasks',
    says: 'How an agent not woken by Silos leaves a task',
    reaches: 'every agent of a project with Plans',
    points: {
      disposition: { cap: 300, says: 'the last line when it takes or opens a task' },
      reference: { cap: 2000, says: 'a file it reads when it needs it' },
    },
    comesWith: 'plans',
    reads: [{ word: 'evidence', stops: 'a done task no longer shows its evidence' }],
  },
  {
    slot: 'review',
    says: 'What a reviewer is told with a review ask',
    reaches: 'the agent asked to review',
    points: { 'ask-row': { cap: 200, says: 'the review ask in its inbox' } },
    comesWith: 'plans',
  },
]

export const SLOT_NAMES: readonly ConductSlot[] = CONDUCT_SLOTS.map((s) => s.slot)
export const slotSpec = (slot: string): SlotSpec | null => CONDUCT_SLOTS.find((s) => s.slot === slot) ?? null

export interface ConductUnitSpec {
  slot: ConductSlot
  texts: Record<string, string>
  measured?: Json
}

// The units a manifest declares, as written (the validator refuses what does
// not read; this keeps only the well-formed ones).
export function conductUnits(manifest: Json): ConductUnitSpec[] {
  const spec = isObj(manifest.spec) ? manifest.spec : {}
  const out: ConductUnitSpec[] = []
  for (const u of Array.isArray(spec.conduct) ? spec.conduct : []) {
    if (!isObj(u) || !isStr(u.slot) || !slotSpec(u.slot) || !isObj(u.texts)) continue
    const texts: Record<string, string> = {}
    for (const [k, v] of Object.entries(u.texts)) if (isStr(v)) texts[k] = v
    out.push({ slot: u.slot as ConductSlot, texts, ...(isObj(u.measured) ? { measured: u.measured } : {}) })
  }
  return out
}

// The hash a `measured` record binds to: the unit's texts, point by point in
// name order — «sha256:<hex>». A record of other words is a validator error.
export function conductHash(texts: Readonly<Record<string, string>>): string {
  const canon = JSON.stringify(
    Object.keys(texts)
      .sort()
      .map((k) => [k, texts[k]]),
  )
  return `sha256:${createHash('sha256').update(canon).digest('hex')}`
}

// The protocol a task-turn filler carries, measured as the brief renders it:
// its summary, then «Protocol:» and one «- » line per rule.
export function protocolText(manifest: Json): string {
  const spec = isObj(manifest.spec) ? manifest.spec : {}
  const ins = isObj(spec.producer) && isObj(spec.producer.instructions) ? spec.producer.instructions : null
  if (!ins) return ''
  const rules = Array.isArray(ins.protocol) ? ins.protocol.filter(isStr) : []
  return [...(isStr(ins.summary) ? [ins.summary] : []), ...(rules.length > 0 ? ['Protocol:', ...rules.map((r) => `- ${r}`)] : [])].join('\n')
}

// The hash a `measured.protocol` record binds to: the protocol as the brief
// renders it, hashed as one point named «protocol».
export const protocolHash = (manifest: Json): string => conductHash({ protocol: protocolText(manifest) })

// Conduct keeps to judgment (owner decision 5): no address to fetch, no
// variable to expand, no command to run — any agent can submit a silo, and
// its conduct reaches every bound agent on every wake.
const URL_RE = /\b(?:https?|ftp|file):\/\/|\bwww\.[a-z0-9-]+\./i
const VAR_RE = /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/
const FENCE_RE = /```|~~~/
export function conductLint(text: string): string | null {
  if (URL_RE.test(text)) return 'it carries an address (a URL) — conduct says how to behave; what to fetch is a fact of the kernel'
  if (VAR_RE.test(text)) return 'it carries a variable ($NAME) — conduct is read as written, never expanded'
  if (FENCE_RE.test(text)) return "it carries a fenced command — conduct says how to behave; recipes are the kernel's"
  return null
}

// The words of a unit Silos reads that it never names (approval, the page).
export function missingWords(slot: ConductSlot, texts: Readonly<Record<string, string>>, protocol = ''): Array<{ word: string; stops: string }> {
  const all = [...Object.values(texts), protocol].join('\n')
  return (slotSpec(slot)?.reads ?? []).filter((r) => !new RegExp(`\\b${r.word}\\b`).test(all)).map((r) => ({ ...r }))
}

// Silos' own units, read from the reference manifests that ship them — the
// default every composer falls back to when no resolver is given (tests,
// tools), and what a fresh install resolves to.
const BUILTIN_FILES: readonly string[] = ['task-mode.silo.json', 'plans.silo.json']
let builtinCache: Map<ConductSlot, { silo: string; name: string; texts: Record<string, string> }> | null = null
export function builtinConduct(dir: string = REFERENCE_DIR): Map<ConductSlot, { silo: string; name: string; texts: Record<string, string> }> {
  if (dir === REFERENCE_DIR && builtinCache) return builtinCache
  const out = new Map<ConductSlot, { silo: string; name: string; texts: Record<string, string> }>()
  for (const f of BUILTIN_FILES) {
    const file = join(dir, f)
    if (!existsSync(file)) throw new Error(`conduct: the manifest ${f} that carries Silos' own conduct is not in this Silos (${dir})`)
    const m = JSON.parse(readFileSync(file, 'utf8')) as Json
    const meta = isObj(m.metadata) ? m.metadata : {}
    for (const u of conductUnits(m)) if (!out.has(u.slot)) out.set(u.slot, { silo: String(meta.id), name: String(meta.name), texts: u.texts })
  }
  if (dir === REFERENCE_DIR) builtinCache = out
  return out
}

/** One builtin text — '' when Silos ships none for that point. */
export function builtinText(slot: ConductSlot, point: string): string {
  return builtinConduct().get(slot)?.texts[point] ?? ''
}

// The texts that show a start's part carries a silo's words (At start names
// the silo behind each Silos part): its producer brief's heading
// (producer-brief.ts) and each of its conduct texts.
export function siloMarks(id: string, name: string, manifest: Json): string[] {
  return [`## Silo you produce: ${name} (${id})`, ...conductUnits(manifest).flatMap((u) => Object.values(u.texts))]
}

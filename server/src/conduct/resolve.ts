// conduct/resolve.ts — ONE answer to «which silo's words does this agent
// read for this slot?» (catalogs.md «Conduct slots»). Every composer asks
// it: the wake and the claim/work briefings (task-turn, tasks), the inbox's
// review row (review), the producer brief (task-turn's protocol), the
// silo's page, the approval and At start.
//
// The unit in force for (agent, slot) is the one of the FIRST silo in the
// operator's order for that slot that
//   - is active (approved, not off, its manifest read),
//   - has the slot on (not in its conductOff),
//   - counts the agent in its audience — the existing binding
//     (producer-brief.ts boundProducers: Task mode's derived, every other
//     silo's stored; `any-agent` with nobody bound counts every agent).
// An agent out of play (archived, gone) reads none. Never two units for one
// slot and agent; a builtin has no rank of its own — it is first only
// because nothing was approved ahead of it. A silo the stored order does
// not list comes after the listed ones, by when it was installed.
import { conductUnits, slotSpec, type ConductSlot } from './catalog.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

export interface ConductSilo {
  id: string
  name: string
  manifest: Json
  // when the operator installed it (ISO) — the order of what the stored
  // order does not list
  installedAt?: string
}

export interface ConductDeps {
  // the ACTIVE silos, with their manifests
  silos(): readonly ConductSilo[]
  // the operator's stored order for a slot
  order(slot: ConductSlot): readonly string[]
  // the slots a silo has off
  off(siloId: string): readonly string[]
  // the binding: who a silo's producer role is bound to (null: never bound)
  producersOf(siloId: string): readonly string[] | null
  // an agent in play (listed, not archived)
  inPlay(agentId: string): boolean
}

export interface ConductUnit {
  silo: string
  name: string
  slot: ConductSlot
  texts: Record<string, string>
  measured?: Json
}

const roleOf = (m: Json): string => (isObj(m.spec) && isObj((m.spec as Json).producer) ? String(((m.spec as Json).producer as Json).role ?? '') : '')

/** Does `silo` count `agentId` among the readers of its conduct? */
export function inAudience(silo: ConductSilo, agentId: string, deps: Pick<ConductDeps, 'producersOf' | 'inPlay'>): boolean {
  if (!deps.inPlay(agentId)) return false
  const bound = deps.producersOf(silo.id)
  if (bound && bound.length > 0) return bound.includes(agentId)
  return roleOf(silo.manifest) === 'any-agent'
}

/** Every active silo filling `slot` with it on, in the owner's order. */
export function fillers(slot: ConductSlot, deps: Pick<ConductDeps, 'silos' | 'order' | 'off'>): Array<ConductSilo & { unit: ConductUnit }> {
  const filling = deps.silos().flatMap((s) => {
    if (deps.off(s.id).includes(slot)) return []
    const u = conductUnits(s.manifest).find((x) => x.slot === slot)
    return u ? [{ ...s, unit: { silo: s.id, name: s.name, slot, texts: u.texts, ...(u.measured ? { measured: u.measured } : {}) } }] : []
  })
  const order = deps.order(slot)
  const rank = (id: string): number => {
    const i = order.indexOf(id)
    return i < 0 ? order.length : i
  }
  return filling.sort((a, b) => rank(a.id) - rank(b.id) || (a.installedAt ?? '').localeCompare(b.installedAt ?? '') || a.id.localeCompare(b.id))
}

/** The unit in force for this agent and slot — null when no silo's reaches it. */
export function conductFor(agentId: string, slot: ConductSlot, deps: ConductDeps): ConductUnit | null {
  if (!slotSpec(slot) || !deps.inPlay(agentId)) return null
  for (const f of fillers(slot, deps)) if (inAudience(f, agentId, deps)) return f.unit
  return null
}

/** The texts a turn about one task carries for this agent: task-turn's when
 *  Silos wakes it (bound to Task mode), tasks' otherwise. A point no unit in
 *  force fills is null — the composer says nothing there. */
export interface TurnConduct {
  wake: string | null
  disposition: string | null
}
export function turnConduct(agentId: string, bound: boolean, deps: ConductDeps): TurnConduct {
  const u = conductFor(agentId, bound ? 'task-turn' : 'tasks', deps)
  return { wake: bound ? (u?.texts.wake ?? null) : null, disposition: u?.texts.disposition ?? null }
}

/** The order a slot holds once `siloId` goes first («use these») or last
 *  («keep the one in force») — what the installer stores at approval. */
export function placeInOrder(slot: ConductSlot, siloId: string, where: 'first' | 'last', deps: Pick<ConductDeps, 'silos' | 'order' | 'off'>): string[] {
  const now = fillers(slot, deps)
    .map((f) => f.id)
    .filter((id) => id !== siloId)
  const stored = deps.order(slot).filter((id) => id !== siloId && !now.includes(id))
  const rest = [...now, ...stored]
  return where === 'first' ? [siloId, ...rest] : [...rest, siloId]
}

/** The house's deps over the registry and the operator store — `producersOf`
 *  is the ONE binding answer (index.ts boundProducersOf: Task mode derived). */
export function houseConduct(o: {
  registry: { list(): ReadonlyArray<{ id: string; manifest: Json | null; status: { state: string; manifest: { name: string | null } } }> }
  operator: { conductOrder(slot: string): string[]; conductOff(id: string): string[]; get(id: string): { installedAt?: string } | null }
  producersOf: (siloId: string) => readonly string[] | null
  inPlay: (agentId: string) => boolean
}): ConductDeps {
  return {
    silos: () =>
      o.registry.list().flatMap((e) =>
        e.status.state === 'active' && e.manifest
          ? [
              {
                id: e.id,
                name: e.status.manifest.name ?? e.id,
                manifest: e.manifest,
                ...(o.operator.get(e.id)?.installedAt ? { installedAt: o.operator.get(e.id)!.installedAt! } : {}),
              },
            ]
          : [],
      ),
    order: (slot) => o.operator.conductOrder(slot),
    off: (id) => o.operator.conductOff(id),
    producersOf: o.producersOf,
    inPlay: o.inPlay,
  }
}

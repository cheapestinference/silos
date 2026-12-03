// conduct.ts — a control between two conduct sets (superpowers-best-of#t15,
// conduct-by-silos.md §2 «Testing a replacement silo»): the bed installs a
// silo's conduct for its agent through the bed Silos' own install path (a
// submission, then the owner's approval with «use these» on every slot it
// fills), and the run records which silo's words the agent reads, slot by
// slot, as the bed's Silos answers it (GET /api/silos: the same resolver the
// wake composer asks). Pure parts here; the bed calls them (silos-bed.ts).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The hash a `measured` record binds to — the server's conductHash
 *  (server/src/conduct/catalog.ts): the texts point by point in name order. */
export function conductHash(texts: Readonly<Record<string, string>>): string {
  const canon = JSON.stringify(
    Object.keys(texts)
      .sort()
      .map((k) => [k, texts[k]]),
  )
  return `sha256:${createHash('sha256').update(canon).digest('hex')}`
}

export interface ConductManifest {
  file: string
  /** sha256 of the file's bytes */
  sha256: string
  id: string
  version: string
  role: string
  manifest: Json
  units: Array<{ slot: string; texts: Record<string, string>; hash: string }>
}

/** A silo manifest carrying conduct, read for a bed (refused when it fills no slot). */
export function conductManifestOf(text: string, file: string): ConductManifest {
  let m: unknown
  try {
    m = JSON.parse(text)
  } catch (e) {
    throw new Error(`--conduct ${file}: not JSON (${(e as Error).message})`)
  }
  if (!isObj(m) || !isObj(m.metadata) || !isObj(m.spec)) throw new Error(`--conduct ${file}: not a silo manifest (metadata, spec)`)
  const meta = m.metadata
  const spec = m.spec
  const units = (Array.isArray(spec.conduct) ? spec.conduct : []).filter(isObj).flatMap((u) => {
    if (typeof u.slot !== 'string' || !isObj(u.texts)) return []
    const texts = Object.fromEntries(Object.entries(u.texts).filter(([, v]) => typeof v === 'string')) as Record<string, string>
    return [{ slot: u.slot, texts, hash: conductHash(texts) }]
  })
  if (units.length === 0) throw new Error(`--conduct ${file}: the manifest fills no conduct slot (spec.conduct)`)
  const role = isObj(spec.producer) && typeof spec.producer.role === 'string' ? spec.producer.role : ''
  return {
    file: resolve(file),
    sha256: createHash('sha256').update(text).digest('hex'),
    id: String(meta.id ?? ''),
    version: String(meta.version ?? ''),
    role,
    manifest: m,
    units,
  }
}

export const readConductManifest = (file: string): ConductManifest => conductManifestOf(readFileSync(file, 'utf8'), file)

/** The owner's approval in the bed: the agent bound (unless the role reaches
 *  every agent or nobody is bound), «use these» on every slot it fills. */
export function conductApproval(c: ConductManifest, agentId: string): Json {
  return {
    ...(c.role !== '' && c.role !== 'any-agent' ? { producers: [agentId] } : {}),
    conduct: Object.fromEntries(c.units.map((u) => [u.slot, 'use'])),
  }
}

export interface InForce {
  silo: string
  texts: Record<string, string>
  hash: string
}

/** Which silo's words `agentId` reads, per slot, from GET /api/silos (each
 *  silo's conduct view lists the agents its unit is in force for). */
export function conductInForce(silosAnswer: unknown, agentId: string): Record<string, InForce> {
  const out: Record<string, InForce> = {}
  const silos = isObj(silosAnswer) && Array.isArray(silosAnswer.silos) ? silosAnswer.silos : []
  for (const s of silos.filter(isObj)) {
    for (const u of (Array.isArray(s.conduct) ? s.conduct : []).filter(isObj)) {
      if (typeof u.slot !== 'string' || !Array.isArray(u.inForce) || !u.inForce.includes(agentId)) continue
      const texts: Record<string, string> = {}
      for (const p of (Array.isArray(u.points) ? u.points : []).filter(isObj))
        if (typeof p.point === 'string' && typeof p.text === 'string') texts[p.point] = p.text
      if (out[u.slot]) throw new Error(`two silos are in force for ${agentId} on ${u.slot} (${out[u.slot]!.silo}, ${String(s.id)}) — the resolver gives one`)
      out[u.slot] = { silo: String(s.id), texts, hash: conductHash(texts) }
    }
  }
  return out
}

/** What is wrong with a bed where `c` was installed: every slot it fills must be
 *  in force for the agent with exactly its words. Empty = the bed reads them. */
export function conductHeld(c: ConductManifest, inForce: Record<string, InForce>): string[] {
  return c.units.flatMap((u) => {
    const f = inForce[u.slot]
    if (!f) return [`${u.slot}: no silo's words are in force for the agent`]
    if (f.silo !== c.id) return [`${u.slot}: the agent reads ${f.silo}'s words, not ${c.id}'s`]
    if (f.hash !== u.hash) return [`${u.slot}: the words in force (${f.hash.slice(0, 15)}…) are not the manifest's (${u.hash.slice(0, 15)}…)`]
    return []
  })
}

/** The control preset's two sides: two product trees (two commits) or two
 *  conduct sets on this checkout (a manifest each; the control may be the
 *  builtin words — nothing installed). Never both. */
export type SideSource = { product: string } | { conduct: string | null }
export function controlSides(o: { controlTree?: string; treatmentTree?: string; controlConduct?: string; treatmentConduct?: string }): {
  control: SideSource
  treatment: SideSource
} {
  const trees = o.controlTree !== undefined || o.treatmentTree !== undefined
  const conducts = o.controlConduct !== undefined || o.treatmentConduct !== undefined
  if (trees && conducts) throw new Error('two commits or two conduct sets, not both')
  if (conducts) {
    if (o.treatmentConduct === undefined || o.treatmentConduct === 'builtin') throw new Error('--treatment-conduct names the manifest whose words are tried')
    const ctl = o.controlConduct === undefined || o.controlConduct === 'builtin' ? null : o.controlConduct
    if (ctl !== null && resolve(ctl) === resolve(o.treatmentConduct)) throw new Error('the control and the treatment are the same manifest')
    return { control: { conduct: ctl }, treatment: { conduct: o.treatmentConduct } }
  }
  if (o.controlTree === undefined || o.treatmentTree === undefined)
    throw new Error('the control preset needs --control-tree and --treatment-tree, or --treatment-conduct')
  return { control: { product: o.controlTree }, treatment: { product: o.treatmentTree } }
}

/** The run.ts flags one side's entries carry. */
export const sideRunArgs = (s: SideSource): string[] => ('product' in s ? ['--product', s.product] : s.conduct === null ? [] : ['--conduct', s.conduct])

// CONTRIBUTING rule 7 as a test (superpowers-best-of#t15): every conduct unit
// Silos ships (docs/standard/reference/*.silo.json) carries a `measured`
// record of ITS words — a task-turn unit also one of its protocol, as the
// brief renders it. A record either has the control runs behind it
// (scenarios with n and the passes of each side), or says `unmeasured`, why —
// and that is accepted only for words that predate rule 7, listed below by
// their hash. Editing a builtin conduct sentence therefore fails here until
// the edit ships with its control run's record (bench/method/control.ts).
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { conductHash, conductUnits, protocolHash, slotSpec } from '../src/conduct/catalog.js'
import { REFERENCE_DIR } from '../src/silos/native.js'

type Json = Record<string, any>

// The words that predate rule 7 (831744d3) and were never in a control run:
// `<silo>/<slot>[/protocol]` → the hash of those words. Never add an entry
// for new or changed words: they ship with their control run's record.
const PREDATES_RULE_7: Readonly<Record<string, string>> = {
  'task-mode/task-turn/protocol': 'sha256:4a77f8def27dc5f727ac108d644d4e9f20194d00dc2653b38c7e093c1fb9b44a',
  'plans/tasks': 'sha256:406ed84b30193262d7af10d05408ec53dbeed38019bb53959ba9354b2346cb32',
  'plans/review': 'sha256:57f831b5b0289491dd1c1b6324cc6eadda76ca0877b7a44655a853df1e03d47a',
}

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** What is wrong with one record of `words` (hash `own`), filed under `key`. */
function judgeRecord(key: string, own: string, rec: unknown): string[] {
  if (!isObj(rec)) return [`${key}: no measured record — run the control preset and write it`]
  const out: string[] = []
  if (rec.texts !== own) out.push(`${key}: the record is of other words (${String(rec.texts).slice(0, 15)}… — these hash to ${own.slice(0, 15)}…)`)
  const scenarios = Array.isArray(rec.scenarios) ? rec.scenarios : []
  if (scenarios.length > 0) {
    for (const f of ['against', 'cell', 'model']) if (typeof rec[f] !== 'string' || rec[f] === '') out.push(`${key}: a measured record names its ${f}`)
    for (const s of scenarios) {
      const n = Number(s?.n),
        cn = s?.controlN === undefined ? n : Number(s.controlN)
      if (!(n >= 1 && cn >= 1 && s.treatment >= 0 && s.treatment <= n && s.control >= 0 && s.control <= cn))
        out.push(`${key}: ${String(s?.id)} counts more passes than runs`)
    }
    if (rec.unmeasured !== undefined) out.push(`${key}: measured and unmeasured at once`)
  } else if (typeof rec.unmeasured !== 'string' || rec.unmeasured === '') {
    out.push(`${key}: no scenarios and no word of why it was never measured`)
  } else if (PREDATES_RULE_7[key] !== own) {
    out.push(`${key}: these words were never measured and do not predate rule 7 — they ship with their control run (CONTRIBUTING rule 7)`)
  }
  return out
}

/** Every problem with the conduct records of one manifest. */
function judgeManifest(m: Json): string[] {
  const id = String(m.metadata?.id)
  return conductUnits(m).flatMap((u) => {
    const key = `${id}/${u.slot}`
    const rec = u.measured
    const issues = judgeRecord(key, conductHash(u.texts), rec)
    if (slotSpec(u.slot)?.protocolCap !== undefined) issues.push(...judgeRecord(`${key}/protocol`, protocolHash(m), isObj(rec) ? rec.protocol : undefined))
    return issues
  })
}

const references = (): Array<{ file: string; m: Json }> =>
  readdirSync(REFERENCE_DIR)
    .filter((f) => f.endsWith('.silo.json'))
    .map((file) => ({ file, m: JSON.parse(readFileSync(join(REFERENCE_DIR, file), 'utf8')) as Json }))
    .filter(({ m }) => conductUnits(m).length > 0)
const copy = (m: Json): Json => JSON.parse(JSON.stringify(m)) as Json
const ref = (id: string): Json => copy(references().find(({ m }) => m.metadata.id === id)!.m)

describe('rule 7 as a test: every builtin conduct unit carries the record of its words', () => {
  it('Silos ships conduct, and every unit and protocol it ships has a matching record', () => {
    const all = references()
    expect(all.map(({ m }) => m.metadata.id).sort()).toEqual(['plans', 'task-mode'])
    for (const { file, m } of all) expect(judgeManifest(m), file).toEqual([])
  })
  it('the predating list holds only words that are still shipped — a stale entry is removed, never kept', () => {
    const shipped = new Set(
      references().flatMap(({ m }) =>
        conductUnits(m).flatMap((u) => [conductHash(u.texts), ...(slotSpec(u.slot)?.protocolCap !== undefined ? [protocolHash(m)] : [])]),
      ),
    )
    for (const [key, hash] of Object.entries(PREDATES_RULE_7)) expect(shipped.has(hash), key).toBe(true)
  })
  it('editing a measured sentence without a new record fails', () => {
    const m = ref('task-mode')
    m.spec.conduct[0].texts.wake = m.spec.conduct[0].texts.wake.replace('ask it before', 'settle it before')
    expect(judgeManifest(m)).toEqual([expect.stringContaining('task-mode/task-turn: the record is of other words')])
  })
  it('a new hash with the old counts is not enough to say «unmeasured» for new words', () => {
    const m = ref('plans')
    m.spec.conduct[0].texts.disposition += ' Say what you decided alone.'
    m.spec.conduct[0].measured.texts = conductHash(m.spec.conduct[0].texts)
    expect(judgeManifest(m)).toEqual([expect.stringContaining('plans/tasks: these words were never measured and do not predate rule 7')])
  })
  it('editing the protocol or the review row fails the same way; dropping a record fails', () => {
    const t = ref('task-mode')
    t.spec.producer.instructions.protocol[0] += ' Always.'
    expect(judgeManifest(t)).toContainEqual(expect.stringContaining('task-mode/task-turn/protocol: the record is of other words'))
    const p = ref('plans')
    p.spec.conduct[1].texts['ask-row'] = 'a review: say what breaks'
    expect(judgeManifest(p)).toContainEqual(expect.stringContaining('plans/review: the record is of other words'))
    delete p.spec.conduct[0].measured
    expect(judgeManifest(p)).toContainEqual(expect.stringContaining('plans/tasks: no measured record'))
  })
  it("new words pass with their control run's record, and not with more passes than runs", () => {
    const p = ref('plans')
    p.spec.conduct[0].texts.disposition += ' Say what you decided alone.'
    p.spec.conduct[0].measured = {
      texts: conductHash(p.spec.conduct[0].texts),
      against: 'plans@0.8.4',
      cell: 'C@solo',
      model: 'claude-opus-5-5',
      scenarios: [{ id: 't1-shelf-trap', n: 5, control: 2, treatment: 5 }],
    }
    expect(judgeManifest(p)).toEqual([])
    p.spec.conduct[0].measured.scenarios[0].treatment = 6
    expect(judgeManifest(p)).toEqual([expect.stringContaining('counts more passes than runs')])
  })
})

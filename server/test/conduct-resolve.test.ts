// One resolver for conduct (conduct/resolve.ts): one unit per slot and
// agent, the operator's order, a slot off gives the next, an archived agent
// reads none, an uninstall gives the slot back.
import { approveSeen } from './approve-seen.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conductFor, fillers, inAudience, turnConduct, type ConductDeps, type ConductSilo } from '../src/conduct/resolve.js'
import { SLOT_NAMES, type ConductSlot } from '../src/conduct/catalog.js'
import { SiloRegistry } from '../src/silos/registry.js'
import { SiloReader } from '../src/silos/reader.js'
import { SiloKernel } from '../src/silos/kernel.js'
import { TransitionJournal } from '../src/silos/journal.js'
import { OverlayStore } from '../src/silos/overlay.js'
import { SiloOperatorStore } from '../src/silos/operator.js'
import { SiloInstaller } from '../src/silos/installer.js'
import { SiloEvents } from '../src/silos/actions.js'
import { producerBriefFor } from '../src/silos/producer-brief.js'

type Json = Record<string, any>
const silo = (id: string, role: string, conduct: Json[], installedAt = '2026-11-01T00:00:00Z'): ConductSilo => ({
  id,
  name: id,
  installedAt,
  manifest: { apiVersion: 'silo-standard/v0', metadata: { id, version: '0.1.0', name: id }, spec: { producer: { role }, conduct } },
})
const turn = (wake: string, disposition = `${wake} — leave it`): Json => ({ slot: 'task-turn', texts: { wake, disposition } })

function deps(o: {
  silos: ConductSilo[]
  bound: Record<string, string[] | null>
  order?: Partial<Record<ConductSlot, string[]>>
  off?: Record<string, string[]>
  archived?: string[]
}): ConductDeps {
  return {
    silos: () => o.silos,
    order: (slot) => o.order?.[slot] ?? [],
    off: (id) => o.off?.[id] ?? [],
    producersOf: (id) => o.bound[id] ?? null,
    inPlay: (a) => ['builder', 'finance', 'writer'].includes(a) && !(o.archived ?? []).includes(a),
  }
}

describe('the unit in force', () => {
  const base = {
    silos: [silo('task-mode', 'task-agent', [turn('builtin')], '2026-10-01T00:00:00Z'), silo('careful', 'task-agent', [turn('careful')])],
    bound: { 'task-mode': ['builder', 'finance'], careful: ['finance'] },
  }
  it('never two for one slot and agent; a builtin is first only because nothing was approved ahead of it', () => {
    const d = deps(base)
    // both silos count finance: exactly one of them is in force, the first in the order
    for (const a of ['builder', 'finance', 'writer'])
      for (const slot of SLOT_NAMES) {
        const reaching = fillers(slot, d).filter((f) => inAudience(f, a, d))
        expect(conductFor(a, slot, d)).toEqual(reaching[0]?.unit ?? null)
      }
    expect(fillers('task-turn', d).filter((f) => inAudience(f, 'finance', d))).toHaveLength(2)
    expect(conductFor('finance', 'task-turn', d)?.silo).toBe('task-mode')
    expect(conductFor('builder', 'task-turn', d)?.silo).toBe('task-mode')
  })
  it('the order holds: a silo first in the order is in force only for ITS agents', () => {
    const d = deps({ ...base, order: { 'task-turn': ['careful', 'task-mode'] } })
    expect(conductFor('finance', 'task-turn', d)?.texts.wake).toBe('careful')
    expect(conductFor('builder', 'task-turn', d)?.texts.wake).toBe('builtin')
    expect(conductFor('writer', 'task-turn', d)).toBeNull() // nobody binds it
  })
  it('off gives the next; off everywhere gives none', () => {
    const order = { 'task-turn': ['careful', 'task-mode'] }
    expect(conductFor('finance', 'task-turn', deps({ ...base, order, off: { careful: ['task-turn'] } }))?.silo).toBe('task-mode')
    expect(conductFor('finance', 'task-turn', deps({ ...base, order, off: { careful: ['task-turn'], 'task-mode': ['task-turn'] } }))).toBeNull()
  })
  it('an archived agent gets none, whatever binds it', () => {
    const d = deps({ ...base, archived: ['finance'] })
    for (const slot of SLOT_NAMES) expect(conductFor('finance', slot, d)).toBeNull()
  })
  it('any-agent with nobody bound counts every agent in play; a bound list narrows it', () => {
    const plans = silo('plans', 'any-agent', [
      { slot: 'tasks', texts: { disposition: 'leave it' } },
      { slot: 'review', texts: { 'ask-row': 'a review' } },
    ])
    expect(conductFor('writer', 'review', deps({ silos: [plans], bound: { plans: [] } }))?.silo).toBe('plans')
    expect(conductFor('writer', 'review', deps({ silos: [plans], bound: { plans: ['builder'] } }))).toBeNull()
  })
  it("a turn about one task: task-turn when Silos wakes the agent, tasks otherwise — never the other slot's words", () => {
    const plans = silo('plans', 'any-agent', [{ slot: 'tasks', texts: { disposition: 'unbound words' } }])
    const d = deps({ silos: [...base.silos, plans], bound: { ...base.bound, plans: null } })
    expect(turnConduct('builder', true, d)).toEqual({ wake: 'builtin', disposition: 'builtin — leave it' })
    expect(turnConduct('builder', false, d)).toEqual({ wake: null, disposition: 'unbound words' })
  })
})

describe('the operator and the installer keep the order', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'conduct-resolve-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function setup() {
    const dataDir = join(dir, 'data')
    const root = join(dataDir, 'silos')
    const operator = new SiloOperatorStore(root)
    const registry = new SiloRegistry({ dataDir, operator })
    registry.load()
    const isAgent = (v: string): boolean => ['builder', 'finance'].includes(v)
    const locations = { agentStates: () => [], projects: () => [] }
    const kernel = new SiloKernel({
      registry,
      reader: new SiloReader(locations),
      journal: new TransitionJournal(registry.conventionsDir),
      overlay: new OverlayStore(registry.conventionsDir),
      isAgent,
    })
    const installer = new SiloInstaller({
      root,
      registry,
      operator,
      kernel,
      events: new SiloEvents(root),
      locations,
      agentStateBase: join(dir, 'agent-state'),
      isAgent,
      hasBearer: () => true,
      territoriesOf: () => [],
    })
    const install = (id: string, wake: string, producers: string[], conduct?: Json): void => {
      expect(installer.submit({ manifest: silo(id, 'task-agent', [turn(wake)]).manifest }, 'owner').code).toBe(201)
      const r = approveSeen(installer, id, { producers, ...(conduct ? { conduct } : {}) })
      expect(r.code, JSON.stringify(r.body)).toBe(200)
    }
    return { operator, registry, installer, install }
  }

  it('the order and the switches survive a reload of operator.json', () => {
    const { operator, install, installer } = setup()
    install('first', 'one', ['finance'])
    install('second', 'two', ['finance'], { 'task-turn': 'use' })
    expect(operator.conductOrder('task-turn')).toEqual(['second', 'first'])
    expect(installer.operatorPatch('second', { conductOff: ['task-turn'] }).code).toBe(200)
    const again = new SiloOperatorStore(join(dir, 'data', 'silos'))
    expect(again.conductOrder('task-turn')).toEqual(['second', 'first'])
    expect(again.conductOff('second')).toEqual(['task-turn'])
    expect(conductFor('finance', 'task-turn', installer.conduct)?.silo).toBe('first')
  })
  it('uninstall gives the slot back to the next in the order, and says so', () => {
    const { install, installer } = setup()
    install('first', 'one', ['finance'])
    install('second', 'two', ['finance'], { 'task-turn': 'use' })
    expect(conductFor('finance', 'task-turn', installer.conduct)?.silo).toBe('second')
    const r = installer.uninstall('second')
    expect(r.code).toBe(200)
    expect((r.body as Json).conductBack).toEqual([{ slot: 'task-turn', to: 'first' }])
    expect(conductFor('finance', 'task-turn', installer.conduct)?.silo).toBe('first')
  })
  it("«use these instead» from a silo's page puts it first; a slot it does not fill is refused", () => {
    const { install, installer } = setup()
    install('first', 'one', ['finance'])
    install('second', 'two', ['finance'], { 'task-turn': 'keep' })
    expect(conductFor('finance', 'task-turn', installer.conduct)?.silo).toBe('first')
    expect(installer.operatorPatch('second', { conductFirst: 'task-turn' }).code).toBe(200)
    expect(conductFor('finance', 'task-turn', installer.conduct)?.silo).toBe('second')
    expect(installer.operatorPatch('second', { conductFirst: 'review' }).code).toBe(400)
  })
})

describe('the protocol of task-turn: one in force per agent, replaced, never added', () => {
  const withProtocol = (id: string, rule: string, extra: Json = {}): ConductSilo => {
    const x = silo(id, 'task-agent', [turn(id)])
    x.manifest.spec.producer.instructions = { summary: `${id} summary`, protocol: [rule] }
    Object.assign(x.manifest.spec, extra)
    return x
  }
  it('an agent bound to two task-turn fillers is briefed with the one in force only; a conduct-only silo adds no brief', () => {
    const tm = withProtocol('task-mode', 'builtin rule')
    const careful = withProtocol('careful', 'careful rule')
    const bare = silo('bare', 'reviewer', [{ slot: 'review', texts: { 'ask-row': 'a review' } }])
    const bound: Record<string, string[]> = { 'task-mode': ['finance', 'builder'], careful: ['finance'], bare: ['finance'] }
    const d = deps({ silos: [tm, careful, bare], bound, order: { 'task-turn': ['careful', 'task-mode'] } })
    const registry = { list: () => [tm, careful, bare].map((x) => ({ id: x.id, manifest: x.manifest, status: { state: 'active' } })) } as never
    const operator = { producersOf: (id: string) => bound[id] ?? null, audienceOff: () => [] }
    const brief = (a: string): string =>
      producerBriefFor(a, [], { registry, operator, inForce: (agent, slot) => conductFor(agent, slot, d)?.silo ?? null }) ?? ''
    expect(brief('finance')).toContain('careful rule')
    expect(brief('finance')).not.toContain('builtin rule')
    expect(brief('finance')).not.toContain('(bare)')
    expect(brief('builder')).toContain('builtin rule')
    expect(brief('builder')).not.toContain('careful rule')
  })
})

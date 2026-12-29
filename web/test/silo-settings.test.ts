// Settings › Silos: the three groups and their words — pure,
// from GET /api/silos as the server sends it.
import { describe, expect, it } from 'vitest'
import { groupSilos, installedFacts, isEmpty, uninstalledAction, uninstalledFacts, waitingAction } from '../src/lib/silo-settings'
import { givenProviders, heldByKind, opens, usedBy, whatItIs, type Held } from '../src/lib/apps'
import { consoleOff, goesOffWithConsole, hasSidebar, inConsole, railCurrent, railEntries } from '../src/lib/rail'
import { byApp, headline } from '../src/lib/apps'
import type { AppGiven, AppsGiven } from '../src/lib/api'
import type { ProviderView, SiloDescriptor, SiloUninstalled } from '../src/lib/types'

const d = (over: Partial<SiloDescriptor>): SiloDescriptor => ({
  id: 'invoices',
  name: 'Invoices',
  description: null,
  version: '0.1.0',
  apiVersion: 'silo-standard/v0',
  state: 'active',
  reason: 'active',
  conventions: [],
  wants: [],
  kinds: [],
  producer: { role: 'finance', sync: 'Ledgerly' },
  records: { parsed: 12, failed: 0 },
  lastWrite: null,
  freshness: null,
  slots: { requested: [], granted: [], off: [] },
  observedAt: '2026-10-30T00:00:00Z',
  ...over,
})
const u = (over: Partial<SiloUninstalled> = {}): SiloUninstalled => ({
  id: 'documents',
  name: 'Documents',
  uninstalledAt: '2026-10-28T12:00:00.000Z',
  producers: ['finance'],
  kept: { files: 4, records: null, conventions: ['project:context/documents'], overlayAndJournal: [] },
  grown: 0,
  manifest: { version: '0.1.0', keptAt: '2026-10-28T12:00:00.000Z' },
  automation: null,
  submission: null,
  ...over,
})
const NOW = Date.parse('2026-10-31T12:00:00.000Z')

describe('groupSilos', () => {
  it('within a group: installed = decided on (any state but pending), waiting = pending in the registry, uninstalled as sent', () => {
    const g = groupSilos(
      [d({ id: 'z', name: 'Zeta' }), d({ id: 'w', name: 'Waits', state: 'pending' }), d({ id: 'a', name: 'Alpha', state: 'disabled' })],
      [u()],
    )
    expect(g.yours.installed.map((x) => x.id)).toEqual(['a', 'z'])
    expect(g.yours.waiting.map((x) => x.id)).toEqual(['w'])
    expect(g.yours.uninstalled.map((x) => x.id)).toEqual(['documents'])
    expect(isEmpty(g)).toBe(false)
    expect(isEmpty(groupSilos([], undefined))).toBe(true)
  })
  it("three groups by the server's lineup — recommended, optional (with the offers), yours — whatever the state", () => {
    const g = groupSilos(
      [
        d({ id: 'f' }),
        d({ id: 'plans', name: 'Plans', lineup: 'recommended' }),
        d({ id: 'system', name: 'System', lineup: 'recommended', state: 'disabled' }),
        d({ id: 'support', name: 'Support', lineup: 'optional', provenance: 'builtin' }),
      ],
      [u({ id: 'task-mode', name: 'Task mode', lineup: 'recommended' })],
      [{ id: 'heather', name: 'Heather', description: null, version: '0.1.0' }],
    )
    expect(g.recommended.installed.map((x) => x.id)).toEqual(['plans', 'system'])
    expect(g.recommended.uninstalled.map((x) => x.id)).toEqual(['task-mode'])
    // an install that still says provenance builtin is grouped where Silos ships it now
    expect(g.optional.installed.map((x) => x.id)).toEqual(['support'])
    expect(g.optional.available.map((x) => x.id)).toEqual(['heather'])
    expect(g.yours.installed.map((x) => x.id)).toEqual(['f'])
  })
  it('an older server sends no lineup: provenance builtin reads as recommended', () => {
    expect(groupSilos([d({ id: 'p', provenance: 'builtin' })], undefined).recommended.installed.map((x) => x.id)).toEqual(['p'])
  })
})

describe('the words', () => {
  it('installed: records, the bound producers over the role, the automation; an error says its reason first', () => {
    const facts = installedFacts(
      d({ producers: ['finance', 'writer'], automation: { id: 'x', name: 'sync', paused: true }, records: { parsed: 1, failed: 2 } }),
    )
    expect(facts).toContain('finance, writer')
    expect(facts).toContain('paused')
    // nobody bound: a role is a word of the manifest, never an agent
    expect(installedFacts(d({}))).not.toContain('finance')
    expect(installedFacts(d({ producers: ['finance'] }))).toContain('finance')
    expect(installedFacts(d({ state: 'error', reason: 'silo.json is not valid JSON', producer: null }))).toMatch(/^silo\.json is not valid JSON/)
  })
  it('uninstalled: when, what stayed, who kept writing', () => {
    expect(uninstalledFacts(u(), NOW)).toContain('4 files')
    const grown = uninstalledFacts(u({ grown: 2, kept: { files: 1, records: null, conventions: [], overlayAndJournal: [] } }), NOW)
    expect(grown).toContain('finance')
    expect(grown).toContain('2 new')
    // with the parsed count recorded at uninstall, the line says records
    expect(uninstalledFacts(u({ kept: { files: 4, records: 1161, conventions: [], overlayAndJournal: [] } }), NOW)).toContain('1161 records')
  })
  it('a kernel source: kept by Silos, never «written by kernel»; uninstalled, its records stay with Silos — no files', () => {
    expect(
      installedFacts(
        d({
          producer: { role: 'kernel', sync: null },
          records: { parsed: 3, failed: 0 },
          kernel: { kind: 'process', reads: 'the processes your conversations started on this machine and the ports they listen on' },
        }),
      ),
    ).toBe('3 records · kept by Silos from the processes your conversations started on this machine and the ports they listen on')
    expect(uninstalledFacts(u({ producers: [], kept: { files: 0, records: 3, conventions: ['kernel:process'], overlayAndJournal: [] } }), NOW)).toBe(
      'Uninstalled 3d ago · 3 records stay with Silos (kernel data), with the journal',
    )
  })
  it('the uninstalled action: review a waiting reinstall, reinstall from the kept manifest, or say why not', () => {
    expect(uninstalledAction(u())).toEqual({ kind: 'reinstall', version: '0.1.0' })
    expect(uninstalledAction(u({ submission: { at: '', submittedBy: 'owner', version: '0.1.0' } }))).toEqual({
      kind: 'review',
      says: '0.1.0 waits for your approval — submitted by you',
    })
    expect(uninstalledAction(u({ manifest: null }))).toEqual({
      kind: 'none',
      says: 'No manifest was kept at the uninstall — its author has to submit it again',
    })
  })
  it('a dimension the server still serves natively (the uninstalled Plans row): its words, never Reinstall… — even with a manifest kept', () => {
    const words = 'Plans comes with Silos — it already runs natively; it becomes a silo when Silos migrates it'
    expect(uninstalledAction(u({ id: 'plans', name: 'Plans', native: words }))).toEqual({ kind: 'none', says: words })
    // a submission from before the guard can still be opened (to reject it)
    expect(uninstalledAction(u({ native: words, submission: { at: '', submittedBy: 'owner', version: '0.1.0' } }))).toMatchObject({ kind: 'review' })
    expect(waitingAction(d({ state: 'pending', native: words }))).toEqual({ kind: 'none', says: words })
    expect(waitingAction(d({ state: 'pending' }))).toEqual({ kind: 'submit' })
    expect(waitingAction(d({ state: 'pending', submission: { at: '', submittedBy: 'finance', version: '0.1.0' } }))).toEqual({ kind: 'review' })
  })
})

// what the silos' apps were given (lib/apps.ts): Home's shelf and Map › Apps
describe('the apps and what the owner holds', () => {
  const held = (over: Partial<Held>): Held => ({ id: 'default', label: 'This machine', kind: 'claude-account', agents: [], apps: [], ...over })
  it('used by: each app once, the first agents by name and the rest counted; nobody is null', () => {
    const name = (id: string): string => id.toUpperCase()
    expect(usedBy(held({}), name)).toBeNull()
    expect(usedBy(held({ apps: ['Notes', 'Notes', 'Board'] }), name)).toEqual({ apps: ['Notes', 'Board'], agents: [], more: 0 })
    expect(usedBy(held({ agents: ['a', 'b', 'c'] }), name, 2)).toEqual({ apps: [], agents: ['A', 'B'], more: 1 })
    expect(usedBy(held({ agents: ['a', 'b'] }), name, 2)).toEqual({ apps: [], agents: ['A', 'B'], more: 0 })
  })
  it('a login is a subscription, a key is a model provider — nothing held is left out', () => {
    const all = ['claude-account', 'harness-native', 'anthropic-compatible', 'harness-provider', 'a-later-kind'].map((kind) => held({ id: kind, kind }))
    const g = heldByKind(all)
    expect(g.providers.map((h) => h.id)).toEqual(['anthropic-compatible', 'harness-provider'])
    expect(g.subscriptions.map((h) => h.id)).toEqual(['claude-account', 'harness-native', 'a-later-kind'])
  })
  it('providers of one label are one, their models counted once each', () => {
    const p = (id: string, models?: string[]): ProviderView => ({
      id,
      kind: 'anthropic-compatible',
      label: 'gateway',
      baseUrl: 'https://llm.example.com',
      apiKey: '…',
      createdAt: '',
      window: null,
      ...(models ? { models } : {}),
    })
    expect(givenProviders(['gateway', 'gateway', 'other'], [p('1', ['m1', 'm2']), p('2', ['m2', 'm3']), p('3')])).toEqual([
      { label: 'gateway', models: 3 },
      { label: 'other', models: 0 },
    ])
  })
  it('opens only with a door and something running behind it', () => {
    expect(opens({ door: true, state: 'running' })).toBe(true)
    expect(opens({ door: false, state: 'running' })).toBe(false)
    for (const state of ['absent', 'starting', 'unhealthy', 'stopped', 'failed']) expect(opens({ door: true, state })).toBe(false)
  })
  it('a description is cut at its first clause, versions and addresses left whole', () => {
    expect(whatItIs('Notes', 'Notes, a place to write (upstream: example.com/notes), kept by Silos.')).toBe('A place to write.')
    expect(whatItIs('Notes', 'Writes v1.2 files. And more.')).toBe('Writes v1.2 files.')
    expect(whatItIs('Notes', '  ')).toBeNull()
    expect(whatItIs('Notes', null)).toBeNull()
  })
})

describe('the apps rail', () => {
  const door = { app: 'main', prefixes: ['/x/'], paths: [], page: '/x/' }
  const notes = d({ id: 'notes', name: 'Notes', doors: [door] })
  const own = d({ id: 'console', name: 'Console', part: { app: 'console', name: 'Console', path: '/console' } })
  const silos = [own, notes, d({ id: 'invoices' }), d({ id: 'later', name: 'Later', state: 'pending', doors: [door] })]
  const given = (over: Partial<AppGiven> = {}): AppsGiven => ({
    accounts: [],
    apps: [
      {
        id: 'notes~main~this-machine',
        silo: 'notes',
        app: 'main',
        name: 'Notes',
        where: 'this-machine',
        state: 'running',
        version: '1.0.0',
        door: true,
        reach: 'owner',
        engines: [],
        providers: null,
        secrets: [],
        ...over,
      },
    ],
  })
  const ids = (g: AppsGiven | null, refused = false): string[] => railEntries(silos, g, refused).map((e) => e.id)
  it('one entry per app with a door, of an active silo, between the Console and Add', () => {
    expect(ids(given())).toEqual(['home', 'console', 'app-notes-main', 'add', 'settings'])
    // before the first answer the doors are known, their state is not
    expect(railEntries(silos, null, false)[2]).toMatchObject({ state: null, page: { kind: 'app', silo: 'notes', app: 'main' } })
  })
  it('a session the apps are refused to gets Home and the Console alone', () => {
    expect(ids(null, true)).toEqual(['home', 'console'])
    expect(ids(given(), true)).toEqual(['home', 'console'])
  })
  it('the Console turned off leaves the rail, and every page inside it goes off with it', () => {
    const off = silos.map((s) => (s.id === 'console' ? { ...s, state: 'disabled' as const } : s))
    expect([consoleOff(silos), consoleOff(off), consoleOff([notes])]).toEqual([false, true, false])
    expect(railEntries(off, given(), false).map((e) => e.id)).toEqual(['home', 'app-notes-main', 'add', 'settings'])
    for (const page of [
      { kind: 'console' },
      { kind: 'agent', id: 'builder' },
      { kind: 'tasks' },
      { kind: 'automations' },
      { kind: 'map' },
      { kind: 'project', folder: '/home/user/shop' },
      { kind: 'settings', tab: 'engines' },
    ] as const) {
      expect(goesOffWithConsole(page, off)).toBe(true)
      expect(hasSidebar(page, off)).toBe(false)
    }
    // Home, what is shared, the other apps and the silos' own pages stay
    for (const page of [
      null,
      { kind: 'add' },
      { kind: 'vault' },
      { kind: 'settings', tab: 'silos' },
      { kind: 'settings' },
      { kind: 'app', silo: 'notes', app: 'main' },
      { kind: 'silo', id: 'console' },
      { kind: 'silo', id: 'invoices' },
    ] as const) {
      expect(goesOffWithConsole(page, off)).toBe(false)
    }
    // its own page is its entry's, not a place inside it
    expect([railCurrent({ kind: 'silo', id: 'console' }, silos), hasSidebar({ kind: 'silo', id: 'console' }, silos)]).toEqual(['console', false])
  })
  it('one that runs opens; one that does not leads to its page; a newer release is carried', () => {
    expect(railEntries(silos, given({ availableVersion: '1.1.0' }), false)[2]).toMatchObject({ state: 'running', newer: '1.1.0', page: { kind: 'app' } })
    expect(railEntries(silos, given({ state: 'stopped' }), false)[2]).toMatchObject({
      state: 'stopped',
      newer: null,
      page: { kind: 'silo', id: 'notes', recordKey: 'platform/notes~main~this-machine' },
    })
    expect(railEntries(silos, { apps: [], accounts: [] }, false)[2]).toMatchObject({ state: 'absent', page: { kind: 'silo', id: 'notes' } })
  })
  it("a second place without a door is the same app: its failure marks the entry, and its page is that app's", () => {
    const two = given()
    two.apps.push({ ...two.apps[0]!, id: 'notes~main~railway', where: 'Railway', door: false, state: 'failed' })
    expect(railEntries(silos, two, false)[2]).toMatchObject({ state: 'running', trouble: expect.stringContaining('Railway') })
    expect(railEntries(silos, given(), false)[2]).not.toHaveProperty('trouble')
    const both = silos.map((s) => (s.id === 'notes' ? { ...s, doors: [door, { ...door, app: 'other' }] } : s))
    expect(railCurrent({ kind: 'silo', id: 'notes', recordKey: 'platform/notes~other~railway' }, both)).toBe('app-notes-other')
    // only what runs is counted as running, an app once however many places it has
    expect(byApp(two.apps)).toHaveLength(1)
    expect(headline([{ ...two.apps[0]!, state: 'starting' }])).not.toMatch(/runs? here/)
    expect(headline(two.apps)).toMatch(/^1 app runs here\.$/)
  })
  it("every page is in exactly one entry; an app's own page is that app's, any other silo's is the Console's", () => {
    expect(railCurrent(null, silos)).toBe('home')
    expect(railCurrent({ kind: 'settings', tab: 'silos' }, silos)).toBe('settings')
    expect(railCurrent({ kind: 'app', silo: 'notes', app: 'main' }, silos)).toBe('app-notes-main')
    expect(railCurrent({ kind: 'silo', id: 'notes' }, silos)).toBe('app-notes-main')
    for (const page of [{ kind: 'silo', id: 'invoices' }, { kind: 'map' }, { kind: 'agent', id: 'builder' }, { kind: 'vault' }] as const) {
      expect(railCurrent(page, silos)).toBe('console')
      expect(inConsole(page, silos)).toBe(true)
      expect(hasSidebar(page, silos)).toBe(true)
    }
    expect([railCurrent({ kind: 'console' }, silos), inConsole({ kind: 'console' }, silos), hasSidebar({ kind: 'console' }, silos)]).toEqual([
      'console',
      true,
      true,
    ])
    // the Console's sidebar is its own: nowhere outside it
    for (const page of [
      null,
      { kind: 'add' },
      { kind: 'settings' },
      { kind: 'app', silo: 'notes', app: 'main' },
      { kind: 'silo', id: 'notes', recordKey: 'platform/notes~main~this-machine' },
    ] as const) {
      expect(hasSidebar(page, silos)).toBe(false)
    }
  })
})

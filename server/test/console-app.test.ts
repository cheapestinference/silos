// The Console declared as an app of Silos (reference/console.silo.json):
// what GET /api/apps carries, the owner's switch — nobody else's, hides only —
// and that only the manifest Silos ships may claim to be part of Silos.
import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { AgentRegistry } from '../src/agent-registry.js'
import { AgentTokens } from '../src/agent-tokens.js'
import { AutomationsStore } from '../src/automations-store.js'
import { ChatService } from '../src/chat-service.js'
import { CompleteService } from '../src/complete-service.js'
import { ExecService } from '../src/exec-service.js'
import { LineageStore } from '../src/lineage.js'
import { MemoryService } from '../src/memory-service.js'
import { NativeStore } from '../src/native-store.js'
import { PeopleStore } from '../src/people-store.js'
import { PrefsStore } from '../src/prefs-store.js'
import { buildServer } from '../src/server.js'
import { SessionStore } from '../src/session-store.js'
import { SessionTokenStore } from '../src/session-tokens.js'
import { TerminalService } from '../src/terminal-service.js'
import { SiloAcks, SiloActions, SiloEvents, SiloProposals } from '../src/silos/actions.js'
import { SiloInstaller } from '../src/silos/installer.js'
import { SiloKernel } from '../src/silos/kernel.js'
import { TransitionJournal } from '../src/silos/journal.js'
import { OverlayStore } from '../src/silos/overlay.js'
import { SiloOperatorStore } from '../src/silos/operator.js'
import { SiloReader } from '../src/silos/reader.js'
import { SiloRegistry } from '../src/silos/registry.js'
import { REFERENCE_DIR } from '../src/silos/native.js'
import { validateSilo } from '../src/silos/validator.js'
import { claudeSessionIndex } from '../src/harnesses/claude-code/reader.js'

type Json = Record<string, any>
const shipped = (): Json => JSON.parse(readFileSync(join(REFERENCE_DIR, 'console.silo.json'), 'utf8')) as Json

let app: FastifyInstance | undefined
let base: string | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
  if (base) rmSync(base, { recursive: true, force: true })
  base = undefined
})

async function boot() {
  base = mkdtempSync(join(tmpdir(), 'console-app-'))
  const root = join(base, 'projects')
  const dataDir = join(base, 'data')
  for (const d of [root, dataDir, join(base, 'shop')]) mkdirSync(d, { recursive: true })
  const index = claudeSessionIndex(root, join(dataDir, 'cache.json'))
  await index.init()
  const registry = new AgentRegistry(join(dataDir, 'agents.json'))
  registry.load()
  registry.create({ id: 'builder', name: 'Builder', folder: join(base, 'shop') })
  const tokens = new AgentTokens(dataDir)
  const native = new NativeStore(join(dataDir, 'native.json'))
  const terminals = new TerminalService(registry, index, undefined, undefined, { tmuxSocket: join(base, 'tmux.sock') })
  terminals.hasConsole = () => false
  const chat = new ChatService({
    registry,
    native,
    queryFn: () => ({
      async *[Symbol.asyncIterator]() {},
      async interrupt() {
        return undefined
      },
    }),
  })
  const siloRoot = join(dataDir, 'silos')
  const siloOperator = new SiloOperatorStore(siloRoot)
  const siloRegistry = new SiloRegistry({ dataDir, operator: siloOperator })
  siloRegistry.load()
  const locations = { agentStates: () => [], projects: () => [] }
  const siloKernel = new SiloKernel({
    registry: siloRegistry,
    reader: new SiloReader(locations),
    journal: new TransitionJournal(siloRegistry.conventionsDir),
    overlay: new OverlayStore(siloRegistry.conventionsDir),
    isAgent: () => true,
  })
  const siloInstaller = new SiloInstaller({
    root: siloRoot,
    registry: siloRegistry,
    operator: siloOperator,
    kernel: siloKernel,
    events: new SiloEvents(siloRoot),
    locations,
    agentStateBase: join(dataDir, 'agent-state'),
    isAgent: () => true,
    hasBearer: () => true,
    territoriesOf: () => [],
  })
  siloInstaller.installBuiltins()
  const siloActions = new SiloActions({
    registry: siloRegistry,
    kernel: siloKernel,
    events: new SiloEvents(siloRoot),
    acks: new SiloAcks(siloRoot),
    proposals: new SiloProposals(siloRoot),
    agentStateBase: join(dataDir, 'agent-state'),
    isAgent: () => true,
    agentMayReadLocation: () => false,
  })
  const automations = new AutomationsStore(dataDir)
  automations.create({
    id: 'nightly',
    name: 'Nightly check',
    agentId: 'builder',
    prompt: 'check',
    trigger: { kind: 'cron', cron: '0 3 * * *' },
    paused: false,
    createdAt: new Date().toISOString(),
  } as never)
  const people = new PeopleStore(dataDir)
  people.add('mate@example.com', ['owner@example.com'])
  const sessions = new SessionTokenStore()
  app = buildServer({
    index,
    registry,
    store: new SessionStore(root, dataDir),
    native,
    chat,
    exec: new ExecService(registry),
    complete: new CompleteService(registry, index),
    prefs: new PrefsStore(dataDir),
    memory: new MemoryService(root, dataDir, registry),
    lineage: new LineageStore(join(dataDir, 'lineage.json')),
    terminals,
    token: 't0k',
    liveMs: 120_000,
    agentTokens: tokens,
    automations,
    people,
    sessions,
    allowlist: () => ['owner@example.com'],
    siloRegistry,
    siloKernel,
    siloActions,
    siloInstaller,
    siloOperator,
    silosId: { ownerEmails: ['owner@example.com'] } as never,
  })
  const as = (token: string) => ({ 'x-token': token, 'content-type': 'application/json' })
  return {
    siloInstaller,
    siloOperator,
    automations,
    owner: as('t0k'),
    person: as(sessions.issue('mate@example.com')),
    agent: { authorization: `Bearer ${tokens.tokenFor('builder')}`, 'content-type': 'application/json' },
  }
}

const apps = async (headers: Record<string, string>) => {
  const r = await app!.inject({ method: 'GET', url: '/api/apps', headers })
  if (r.statusCode !== 200) throw new Error(r.body)
  return r.json() as { apps: Json[] }
}
const turn = (headers: Record<string, string>, disabled: boolean) =>
  app!.inject({ method: 'PATCH', url: '/api/silos/console/operator', headers, payload: JSON.stringify({ disabled }) })
const silosNow = async (headers: Record<string, string>) =>
  (await app!.inject({ method: 'GET', url: '/api/silos', headers })).json() as { silos: Json[]; available: Json[] }

describe('the Console as an app of Silos', () => {
  it('GET /api/apps lists it, built from its silo', async () => {
    const b = await boot()
    const [first] = (await apps(b.owner)).apps
    expect(first).toMatchObject({
      silo: 'console',
      app: 'console',
      name: 'Console',
      state: 'running',
      door: true,
      reach: 'owner',
      part: { path: '/console', needs: expect.any(Number), agents: ['builder'] },
    })
    expect(first!.version).toMatch(/^\d+\.\d+\.\d+/)
    expect((await apps(b.person)).apps).toHaveLength(1)
  })

  it("the switch is the owner's only; off hides it, offers it and stops nothing; on restores it", async () => {
    const b = await boot()
    for (const who of [b.person, b.agent]) expect((await turn(who, true)).statusCode).toBe(403)
    expect(b.siloOperator.get('console')?.decision).toBe('approved')
    const armed = b.automations.get('nightly')

    expect((await turn(b.owner, true)).statusCode).toBe(200)
    expect((await apps(b.owner)).apps[0]).toMatchObject({ silo: 'console', state: 'off' })
    const off = await silosNow(b.owner)
    expect(off.silos.find((s) => s.id === 'console')).toMatchObject({ state: 'disabled', part: { path: '/console' } })
    expect(off.available.find((s) => s.id === 'console')).toMatchObject({ app: true, turnsOn: true })
    expect(b.automations.get('nightly')).toEqual(armed)
    expect(armed?.paused).toBe(false)
    // an agent's own API use does not move with the switch
    expect((await app!.inject({ method: 'GET', url: '/api/agents', headers: b.agent })).statusCode).toBe(200)
    // a restart keeps it off
    expect(b.siloInstaller.installBuiltins().find((o) => o.id === 'console')?.outcome).toBe('kept')
    expect(b.siloOperator.get('console')?.decision).toBe('disabled')

    expect((await turn(b.person, false)).statusCode).toBe(403)
    expect((await turn(b.owner, false)).statusCode).toBe(200)
    expect((await apps(b.owner)).apps[0]).toMatchObject({ state: 'running' })
    expect((await silosNow(b.owner)).available.find((s) => s.id === 'console')).toBeUndefined()
  })

  it('it is never uninstalled, and a person cannot decide over its silo', async () => {
    const b = await boot()
    const uninstall = (h: Record<string, string>) => app!.inject({ method: 'POST', url: '/api/silos/console/uninstall', headers: h, payload: '{}' })
    expect((await uninstall(b.person)).statusCode).toBe(403)
    expect((await uninstall(b.owner)).statusCode).toBe(409)
    expect(b.siloOperator.get('console')?.decision).toBe('approved')
  })

  it('only the manifest Silos ships claims to be part of Silos: every other submission is refused', async () => {
    const b = await boot()
    const forged = shipped()
    forged.metadata.id = 'intruder'
    const takeover = { apiVersion: 'silo-standard/v0', metadata: { id: 'console', version: '9.0.0', name: 'Console' }, spec: { theme: {} } }
    const elsewhere = shipped()
    elsewhere.spec.apps[0].part.path = '/vault'
    for (const m of [shipped(), forged, takeover, elsewhere]) {
      for (const h of [b.owner, b.agent]) {
        const res = await app!.inject({ method: 'POST', url: '/api/silos/submissions', headers: h, payload: JSON.stringify({ manifest: m }) })
        expect(res.statusCode).toBeGreaterThanOrEqual(400)
      }
    }
    expect(b.siloInstaller.submissions()).toEqual([])
    // the validator's own word: the shipped one is valid, a copy is not
    expect(validateSilo(shipped()).ok).toBe(true)
    for (const m of [forged, takeover, elsewhere]) expect(validateSilo(m).errors.map((e) => e.check)).toContain(14)
    // and it grants no power: nothing but the app
    const greedy = shipped()
    greedy.spec.actions = [{ verb: 'ack' }]
    expect(validateSilo(greedy).ok).toBe(false)
  })
})

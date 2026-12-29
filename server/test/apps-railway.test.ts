// apps-railway.test.ts — the `railway` target (apps/railway.ts) under the
// instance engine (apps/instances.ts), over a FAKE Railway GraphQL API and a
// fake clock — never the real platform: the call sequence and its payloads
// (project → service → volume → domain → variables → image + health path →
// deploy), the placeholders resolved, RAILWAY_TOKEN only in the
// Authorization header (never a service variable, a record, an event or a
// message), ids recorded the moment they are given and reused by a later
// start, a failed upgrade rolled back by deploying the previous value again,
// Railway's refusals in plain words, the sign-in link read from the
// deployment's log into memory alone. Fixtures generic.
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InstanceRecords } from '../src/apps/instances.js'
import { railwayTarget } from '../src/apps/railway.js'

type Json = Record<string, unknown>
const T0 = Date.parse('2026-12-20T10:00:00Z')
const API = 'https://railway.example.com/graphql'
const TOKEN = 'rw-workspace-token-0123456789'
const KEY = 'sk-live-0123456789abcdef'
const LINK = '/sign-in/#one-use-0123456789'

const app = (): Json => ({
  id: 'notes',
  name: 'Notes',
  upstream: { npm: 'example-notes', line: '2' },
  targets: {
    railway: {
      image: 'ghcr.io/example/notes:1.0.0',
      env: { NOTES_VERSION: '{version}', NOTES_HOST: '{host}', NOTES_DIR: '{data}', NOTES_MODE: 'hosted' },
      port: 8080,
      health: { http: '/healthz', within: '2m' },
      data: { mount: '/data' },
      signin: { from: 'output', match: '/sign-in/#\\S+' },
    },
  },
  secrets: ['RAILWAY_TOKEN', 'NOTES_KEY', { name: 'NOTES_EXTRA', optional: true }],
})
const manifest = (): Json => ({ apiVersion: 'silo-standard/v0', metadata: { id: 'notes-silo', version: '0.1.0', name: 'Notes' }, spec: { apps: [app()] } })
const ID = 'notes-silo~notes~railway'

interface Call {
  op: string
  variables: Json
  auth: string | null
}

class FakeRailway {
  clock = T0
  calls: Call[] = []
  gets: string[] = []
  n = 0
  deployments = new Map<string, { status: string; version: string; polls: number }>()
  variables: Json[] = [] // each upsert's variables, in order
  bad = new Set<string>() // releases whose deployment never passes health
  refuse: { op: string; message: string } | null = null
  limited = 0 // the next N calls answer 429
  logs: string[] = []
  latest = '2.4.1'

  private id(kind: string): string {
    this.n += 1
    return `${kind}-${this.n}`
  }
  ops(): string[] {
    return this.calls.map((c) => c.op)
  }

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    if (url !== API) {
      this.gets.push(url)
      // the domain answers for the deployment that runs: the newest SUCCESS one
      const running = [...this.deployments.values()].filter((d) => d.status === 'SUCCESS').at(-1)
      return new Response('ok', { status: running && !this.bad.has(running.version) ? 200 : 503 })
    }
    const headers = new Headers(init?.headers)
    const body = JSON.parse(String(init?.body)) as { query: string; variables: Json }
    const op = /^\s*(?:query|mutation)?\s*(?:\([^)]*\))?\s*\{\s*(\w+)/.exec(body.query)?.[1] ?? '?'
    this.calls.push({ op, variables: body.variables, auth: headers.get('authorization') })
    if (this.limited > 0) {
      this.limited -= 1
      return new Response('slow down', { status: 429, headers: { 'retry-after': '1' } })
    }
    if (this.refuse && this.refuse.op === op) return Response.json({ errors: [{ message: this.refuse.message }] })
    const v = body.variables
    const input2 = (v.input ?? {}) as Json
    const data = ((): Json => {
      switch (op) {
        case 'apiToken':
          return { apiToken: { workspaces: [{ id: 'ws-1' }] } }
        case 'projectCreate':
          return {
            projectCreate: { id: this.id('project'), name: input2.name, environments: { edges: [{ node: { id: this.id('env'), name: 'production' } }] } },
          }
        case 'serviceCreate':
          return { serviceCreate: { id: this.id('service'), name: input2.name } }
        case 'volumeCreate':
          return { volumeCreate: { id: this.id('volume'), name: 'notes-volume' } }
        case 'serviceDomainCreate': {
          const id = this.id('domain')
          return { serviceDomainCreate: { id, domain: `notes-${id}.up.example.com` } }
        }
        case 'variableCollectionUpsert':
          this.variables.push(input2.variables as Json)
          return { variableCollectionUpsert: true }
        case 'serviceInstanceUpdate':
          return { serviceInstanceUpdate: true }
        case 'serviceInstanceDeployV2': {
          const id = this.id('deployment')
          const vars = this.variables.at(-1) ?? {}
          this.deployments.set(id, { status: 'DEPLOYING', version: String(vars.NOTES_VERSION), polls: 0 })
          return { serviceInstanceDeployV2: id }
        }
        case 'deployment': {
          const d = this.deployments.get(String(v.id))!
          d.polls += 1
          // the platform's own health check: a bad release never passes it
          if (d.status === 'DEPLOYING' && d.polls >= 2 && !this.bad.has(d.version)) d.status = 'SUCCESS'
          return { deployment: { id: v.id, status: d.status } }
        }
        case 'deploymentLogs':
          return { deploymentLogs: this.logs.map((message, i) => ({ timestamp: `2026-12-20T10:00:0${i}Z`, message })) }
        case 'deployments':
          return {
            deployments: {
              edges: [...this.deployments.entries()]
                .filter(([, d]) => ['DEPLOYING', 'SUCCESS'].includes(d.status))
                .map(([id, d]) => ({ node: { id, status: d.status } })),
            },
          }
        case 'deploymentRemove': {
          const d = this.deployments.get(String(v.id))
          if (d) d.status = 'REMOVED'
          return { deploymentRemove: true }
        }
        case 'serviceDomainDelete':
          return { serviceDomainDelete: true }
        default:
          throw new Error(`the fake has no ${op}`)
      }
    })()
    return Response.json({ data })
  }
}

let base: string
let rw: FakeRailway
let vault: Record<string, string>
let told: Array<{ to: string; text: string }>

function engine(): InstanceRecords {
  return new InstanceRecords({
    file: join(base, 'silos', 'kernel', 'instance', 'instances.json'),
    appsDir: join(base, 'apps'),
    trashDir: join(base, 'trash'),
    hosts: {},
    targets: {
      railway: railwayTarget({
        api: API,
        fetch: rw.fetch as typeof fetch,
        newest: async () => rw.latest,
        sleep: async (ms) => {
          rw.clock += ms
        },
        pollMs: 5_000,
      }),
    },
    appsOf: () => (manifest().spec as Json).apps as Json[],
    secret: (n) => vault[n] ?? null,
    keepers: () => ['builder'],
    tell: (to, text) => {
      told.push({ to, text })
    },
    now: () => rw.clock,
  })
}
const served = (e: InstanceRecords): Json => e.records('notes-silo').find((r) => r.id === ID)!.value as Json
const store = (): string => readFileSync(join(base, 'silos', 'kernel', 'instance', 'instances.json'), 'utf8')
async function started(e: InstanceRecords): Promise<void> {
  const r = await e.start(ID)
  expect(r.ok).toBe(true)
  await e.settled(ID)
}
// nothing secret anywhere Silos keeps or says
function noLeak(e: InstanceRecords): void {
  const kept = [store(), JSON.stringify(e.records('notes-silo')), JSON.stringify(told)].join('\n')
  for (const s of [TOKEN, KEY]) expect(kept).not.toContain(s)
  for (const c of rw.calls) expect(JSON.stringify(c.variables)).not.toContain(TOKEN)
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'silos-railway-'))
  rw = new FakeRailway()
  vault = { RAILWAY_TOKEN: TOKEN, NOTES_KEY: KEY }
  told = []
})

describe('railway: start', () => {
  it('creates project, service, volume, domain, variables, image and deploys — placeholders resolved, the token only in the header, ids recorded and never served', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    expect(served(e)).toMatchObject({ state: 'absent', startable: true, why: expect.stringContaining('bills') })
    rw.limited = 1 // the first call is rate-limited: waited out, then retried
    await started(e)
    const head = rw.ops().filter((o) => !['deployment', 'deploymentLogs'].includes(o))
    expect(head).toEqual([
      'apiToken',
      'apiToken',
      'projectCreate',
      'serviceCreate',
      'volumeCreate',
      'serviceDomainCreate',
      'variableCollectionUpsert',
      'serviceInstanceUpdate',
      'serviceInstanceDeployV2',
    ])
    expect(rw.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true)
    const by = (op: string): Json => rw.calls.find((c) => c.op === op)!.variables
    expect(by('projectCreate').input).toMatchObject({ workspaceId: 'ws-1' })
    expect(by('volumeCreate').input).toMatchObject({ mountPath: '/data', serviceId: 'service-3' })
    expect(by('serviceDomainCreate').input).toMatchObject({ targetPort: 8080, serviceId: 'service-3' })
    expect(by('serviceInstanceUpdate')).toMatchObject({
      serviceId: 'service-3',
      input: { source: { image: 'ghcr.io/example/notes:1.0.0' }, healthcheckPath: '/healthz' },
    })
    const domain = 'notes-domain-5.up.example.com'
    expect(by('variableCollectionUpsert').input).toMatchObject({ replace: true, skipDeploys: true, serviceId: 'service-3' })
    // exactly the declared values, PORT and the delivered secrets — never the credential
    expect(rw.variables[0]).toEqual({ NOTES_VERSION: '2.4.1', NOTES_HOST: domain, NOTES_DIR: '/data', NOTES_MODE: 'hosted', PORT: '8080', NOTES_KEY: KEY })
    expect(rw.gets.every((u) => u === `https://${domain}/healthz`)).toBe(true)
    const rec = e.get(ID)!
    expect(rec).toMatchObject({ state: 'running', health: 'ok', version: '2.4.1', url: `https://${domain}`, data: expect.stringContaining('notes-volume') })
    expect(rec.platform).toEqual({
      projectId: 'project-1',
      environmentId: 'env-2',
      serviceId: 'service-3',
      volumeId: 'volume-4',
      volumeName: 'notes-volume',
      domainId: 'domain-5',
      domain,
      deploymentId: 'deployment-6',
    })
    expect(served(e).platform).toBeUndefined()
    noLeak(e)
  })

  it('a missing RAILWAY_TOKEN refuses the start before any call to Railway', async () => {
    delete vault.RAILWAY_TOKEN
    const e = engine()
    e.approved('notes-silo', manifest())
    expect(served(e)).toMatchObject({ startable: false, why: expect.stringContaining('RAILWAY_TOKEN') })
    expect(await e.start(ID)).toMatchObject({ ok: false, code: 409, reason: expect.stringContaining('RAILWAY_TOKEN') })
    expect(rw.calls).toEqual([])
    expect(e.get(ID)!.state).toBe('absent')
  })

  it('a trial that expired reads plainly; what was made before the refusal is recorded and reused by the next start', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    rw.refuse = { op: 'projectCreate', message: 'Your trial has expired. Please select a plan to continue using Railway.' }
    await started(e)
    expect(e.get(ID)).toMatchObject({ state: 'failed', why: expect.stringContaining('Railway refused: your trial has expired — choose a plan at railway.com') })
    expect(e.get(ID)!.platform).toBeUndefined()
    // refused one step later: the project it made is on record
    rw.refuse = { op: 'serviceCreate', message: 'Your trial has expired. Please select a plan to continue using Railway.' }
    await started(e)
    expect(e.get(ID)).toMatchObject({ state: 'failed', platform: { projectId: expect.any(String), environmentId: expect.any(String) } })
    const project = e.get(ID)!.platform!.projectId
    // the owner chose a plan: the next start goes on from the project on record
    rw.refuse = null
    rw.calls = []
    await started(e)
    expect(e.get(ID)).toMatchObject({ state: 'running', platform: { projectId: project } })
    expect(rw.ops()).not.toContain('projectCreate')
    expect(rw.ops()).toContain('serviceCreate')
    noLeak(e)
  })

  it('stop removes the live deployment and keeps service, volume and address; a start again reuses every id', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    await started(e)
    const ids = { ...e.get(ID)!.platform! }
    expect(await e.stop(ID)).toMatchObject({ ok: true, value: { outcome: 'stopped' } })
    expect(rw.ops()).toContain('deploymentRemove')
    expect(rw.ops()).not.toContain('serviceDelete')
    expect(e.get(ID)).toMatchObject({ state: 'stopped', url: `https://${ids.domain}` })
    rw.calls = []
    await started(e)
    expect(rw.ops().filter((o) => o.endsWith('Create'))).toEqual([])
    const { deploymentId: _a, ...before } = ids
    const { deploymentId: _b, ...after } = e.get(ID)!.platform!
    expect(after).toEqual(before)
    expect(e.get(ID)!.state).toBe('running')
  })

  it('a deployment that never passes health is removed and the start failed, the keepers told once with secrets masked', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    rw.bad.add('2.4.1')
    await started(e)
    expect(e.get(ID)).toMatchObject({ state: 'failed', why: expect.stringContaining('health') })
    expect([...rw.deployments.values()].every((d) => d.status === 'REMOVED')).toBe(true)
    expect(told).toHaveLength(1)
    noLeak(e)
  })
})

describe('railway: the sign-in link', () => {
  it("read from the deployment log into memory alone; handed once, from anywhere, on the instance's own address", async () => {
    rw.logs = ['roam listening on :8080', `owner sign-in: https://localhost:8080${LINK} (expires in 10 minutes)`]
    const e = engine()
    e.approved('notes-silo', manifest())
    await started(e)
    expect(served(e).signable).toBe(true)
    const r = await e.signin(ID, { local: false })
    expect(r).toMatchObject({ ok: true, value: { url: `https://${e.get(ID)!.platform!.domain}${LINK}` } })
    expect(r.ok && r.value.says).not.toContain(LINK)
    expect((await e.signin(ID, { local: false })).ok).toBe(false)
    const kept = [store(), JSON.stringify(e.records('notes-silo')), JSON.stringify(told)].join('\n')
    expect(kept).not.toContain('one-use-0123456789')
  })
})

describe('railway: versions', () => {
  async function runningWithNewer(e: InstanceRecords): Promise<void> {
    e.approved('notes-silo', manifest())
    await started(e)
    rw.latest = '2.5.0'
    rw.clock += 25 * 60 * 60_000
    await e.checkUpstreams()
    expect(e.get(ID)!.availableVersion).toBe('2.5.0')
  }

  it('an upgrade that does not come up deploys the previous value again: rolled back, failedVersion, one message', async () => {
    const e = engine()
    await runningWithNewer(e)
    rw.bad.add('2.5.0')
    expect(await e.upgrade(ID)).toMatchObject({ ok: true })
    await e.settled(ID)
    expect(rw.variables.map((v) => v.NOTES_VERSION)).toEqual(['2.4.1', '2.5.0', '2.4.1'])
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1', lastUpgrade: 'rolled-back', failedVersion: '2.5.0', availableVersion: '2.5.0' })
    // the failed deployment was taken off; the one running is the previous value
    const ds = [...rw.deployments.values()]
    expect(ds.filter((d) => d.version === '2.5.0').every((d) => d.status === 'REMOVED')).toBe(true)
    expect(ds.at(-1)).toMatchObject({ version: '2.4.1', status: 'SUCCESS' })
    expect(told).toHaveLength(1)
    noLeak(e)
  })

  it("an upgrade that comes up keeps the previous release; the owner's rollback deploys it again and pins", async () => {
    const e = engine()
    await runningWithNewer(e)
    await e.upgrade(ID)
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.5.0', previousVersion: '2.4.1', lastUpgrade: 'ok' })
    expect(served(e).revertible).toBe(true)
    expect(await e.rollback(ID)).toMatchObject({ ok: true })
    await e.settled(ID)
    expect(rw.variables.map((v) => v.NOTES_VERSION)).toEqual(['2.4.1', '2.5.0', '2.4.1'])
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1', upgrades: 'pinned' })
    expect(e.get(ID)!.previousVersion).toBeUndefined()
  })
})

describe('railway: retire and supervision', () => {
  it('retire gives up the address and keeps the volume, saying it keeps billing; a later start makes a new address only', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    await started(e)
    const volume = e.get(ID)!.platform!.volumeId
    expect(await e.retire(ID)).toMatchObject({ ok: true })
    expect(rw.ops()).toContain('serviceDomainDelete')
    expect(rw.ops().some((o) => /Delete$/.test(o) && o !== 'serviceDomainDelete')).toBe(false)
    const rec = e.get(ID)!
    expect(rec).toMatchObject({ state: 'retired', data: expect.stringContaining('notes-volume'), why: expect.stringContaining('keeps billing') })
    expect(rec.url).toBeUndefined()
    expect(rec.platform).toMatchObject({ volumeId: volume })
    expect(rec.platform!.domainId).toBeUndefined()
    // the supervision never takes a retired platform volume for gone
    await e.tick()
    expect(e.get(ID)!.state).toBe('retired')
    rw.calls = []
    await started(e)
    expect(rw.ops().filter((o) => o.endsWith('Create'))).toEqual(['serviceDomainCreate'])
    expect(e.get(ID)).toMatchObject({ state: 'running', platform: { volumeId: volume } })
  })

  it('a deployment that crashed is deployed again by the supervision, same release and volume', async () => {
    const e = engine()
    e.approved('notes-silo', manifest())
    await started(e)
    const first = e.get(ID)!.platform!.deploymentId!
    rw.deployments.get(first)!.status = 'CRASHED'
    await e.tick() // seen ended: a restart is due after a wait
    expect(e.get(ID)!.state).toBe('unhealthy')
    rw.clock += 10 * 60_000
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1' })
    expect(e.get(ID)!.platform!.deploymentId).not.toBe(first)
    expect(rw.ops().filter((o) => o === 'volumeCreate')).toHaveLength(1)
  })
})

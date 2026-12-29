// apps-instances.test.ts — the kernel kind `instance` and its this-machine
// engine (apps/instances.ts) over a FAKE machine host (a fake npm, a fake
// process table, a fake clock — nothing is installed or spawned): approval
// publishes absent records and runs nothing; start carries out the approved
// steps with the placeholders resolved, in an environment of the declared
// secrets and nothing of the kernel's; the state machine (health window,
// loopback, stop, retire, supervision, a restart's take-back); the sign-in
// link held in memory alone. Fixtures generic.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { SiloInstaller } from '../src/silos/installer.js'
import { SiloOperatorStore } from '../src/silos/operator.js'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { InstanceRecords } from '../src/apps/instances.js'
import { addDeclaredApps, declaredApps } from '../src/silos/declared-apps.js'
import type { ResolvedProvider } from '../src/providers-store.js'
import { appsChange, upstreamNewest, STEP_KINDS } from '../src/apps/steps.js'
import { appsConsent, appsDialog, updateSummary, STEP_RULES } from '../src/apps/consent.js'
import { instanceRow } from '../src/apps/rows.js'
import { linuxMachine } from '../src/apps/machine.js'
import { layRelease, newestRelease } from '../src/apps/github-release.js'
import { findRuntime } from '../src/apps/node-runtime.js'
import { projectFolders } from '../src/apps/projects.js'
import { choicesDir, layEngines, writeChoice, type AppEngine } from '../src/apps/engines.js'
import type { LoginState } from '../src/harnesses/contract.js'
import { validateSilo } from '../src/silos/validator.js'
import { machinesIn } from '../src/apps/machines.js'
import { decodeAddress, isLoopbackAddress, type MachineHost, type OnceResult, type SpawnSpec } from '../src/apps/machine.js'
import { claudeSessionIndex } from '../src/harnesses/claude-code/reader.js'
import { AgentRegistry } from '../src/agent-registry.js'
import { AgentTokens } from '../src/agent-tokens.js'
import { SessionStore } from '../src/session-store.js'
import { NativeStore } from '../src/native-store.js'
import { ChatService } from '../src/chat-service.js'
import { ExecService } from '../src/exec-service.js'
import { CompleteService } from '../src/complete-service.js'
import { PrefsStore } from '../src/prefs-store.js'
import { MemoryService } from '../src/memory-service.js'
import { LineageStore } from '../src/lineage.js'
import { TerminalService } from '../src/terminal-service.js'
import { buildServer } from '../src/server.js'
import { SiloRegistry } from '../src/silos/registry.js'
import { SiloKernel } from '../src/silos/kernel.js'
import { SiloReader } from '../src/silos/reader.js'
import { TransitionJournal } from '../src/silos/journal.js'
import { SiloActions, SiloAcks, SiloEvents, SiloProposals } from '../src/silos/actions.js'

type Json = Record<string, unknown>
const T0 = Date.parse('2026-12-20T10:00:00Z')

const app = (over: Json = {}): Json => ({
  id: 'notes',
  name: 'Notes',
  upstream: { npm: 'example-notes', line: '2' },
  targets: {
    'this-machine': {
      install: { npm: '{upstream}@{version}', node: '26.1' },
      run: { command: 'notes-server', args: ['serve', '--dir', '{data}', '--port', '{port}', '--public-url={url}', '--release', '{version}'] },
      port: 'http',
      health: { http: '/healthz', within: '90s' },
      data: 'keep',
      signin: { from: 'output', match: '/sign-in/#\\S+' },
    },
    railway: {
      image: 'ghcr.io/example/notes:1.0.0',
      env: { NOTES_VERSION: '{version}' },
      port: 8080,
      health: { http: '/healthz' },
      data: { mount: '/data' },
    },
  },
  secrets: ['RAILWAY_TOKEN', 'NOTES_KEY', { name: 'NOTES_EXTRA', optional: true }],
  ...over,
})
const manifest = (apps: Json[] = [app()]): Json => ({
  apiVersion: 'silo-standard/v0',
  metadata: { id: 'notes-silo', version: '0.1.0', name: 'Notes' },
  spec: { apps },
})

class FakeHost implements MachineHost {
  clock = T0
  installs: string[] = []
  spawns: SpawnSpec[] = []
  signals: Array<[number, string]> = []
  live = new Map<number, boolean>()
  nextPid = 500
  answers = true // health answers
  listen = ['127.0.0.1:41820']
  lineCbs: Array<(l: string) => void> = []
  pending: string[] = [] // said before the process existed: heard once it does
  exitCbs: Array<() => void> = []
  runtime = async () => ({ node: '/rt/bin/node', npmCli: '/rt/npm-cli.js', binDir: '/rt/bin', version: '26.3.0' })
  latest = '2.4.1' // what the fake upstream offers
  asked = 0
  bad = new Set<string>() // releases that never answer health
  newest = async () => {
    this.asked += 1
    return this.latest
  }
  install = async (o: { spec: string; dir: string }) => {
    this.installs.push(o.spec)
    mkdirSync(join(o.dir, 'node_modules', 'example-notes'), { recursive: true })
    writeFileSync(join(o.dir, 'node_modules', 'example-notes', 'package.json'), '{}')
    return { ok: true as const }
  }
  binOf = (dir: string, pkg: string, command: string) =>
    command === 'notes-server' || command === 'pi-roam' ? join(dir, 'node_modules', pkg, 'bin', 'server.js') : null
  freePort = async (prefer?: number) => prefer ?? 41820
  launch = async (s: SpawnSpec) => {
    this.spawns.push(s)
    const pid = this.nextPid++
    this.live.set(pid, true)
    this.lineCbs = []
    return {
      pid,
      startTicks: pid * 10,
      onLine: (cb: (l: string) => void) => {
        this.lineCbs.push(cb)
        for (const l of this.pending.splice(0)) cb(l)
      },
      onExit: (cb: () => void) => {
        this.exitCbs.push(cb)
      },
    }
  }
  alive = async (pid: number, startTicks: number) => this.live.get(pid) === true && startTicks === pid * 10
  groupAlive = async (pid: number) => this.live.get(pid) === true
  signal = (pid: number, sig: 'SIGTERM' | 'SIGKILL') => {
    this.signals.push([pid, sig])
    this.live.set(pid, false)
    this.lineCbs = []
  }
  listens = async () => this.listen
  healthy = async () => {
    const args = this.spawns.at(-1)?.args ?? []
    const v = args[args.indexOf('--release') + 1]
    return this.answers && !(v !== undefined && this.bad.has(v))
  }
  sleep = async (ms: number) => {
    this.clock += ms
  }
  // what an app left outside its group: pid → the HOME it runs with; `stubborn` ones ignore SIGTERM
  left = new Map<number, string>()
  stubborn = new Set<number>()
  strayed: Array<[number, string]> = []
  strays = async (home: string) => [...this.left].filter(([, h]) => h === home).map(([pid]) => pid)
  signalStray = async (pid: number, home: string, sig: 'SIGTERM' | 'SIGKILL') => {
    if (this.left.get(pid) !== home) return
    this.strayed.push([pid, sig])
    if (sig === 'SIGKILL' || !this.stubborn.has(pid)) this.left.delete(pid)
  }
  onces: Array<Parameters<NonNullable<MachineHost['once']>>[0]> = []
  onceAnswer: OnceResult | Promise<OnceResult> = { ok: true, output: '', stdout: '' }
  once = async (s: Parameters<NonNullable<MachineHost['once']>>[0]) => {
    this.onces.push(s)
    return this.onceAnswer
  }
  say(line: string): void {
    if (this.lineCbs.length === 0) this.pending.push(line)
    else for (const cb of this.lineCbs) cb(line)
  }
}

let base: string
let host: FakeHost
let vault: Record<string, string>
let told: Array<{ to: string; text: string }>
let active: boolean
let held: ResolvedProvider[]
let current: Json
let engines: AppEngine[]
let projects: string[]
let said: number
let logins: (id: string) => Promise<Record<string, LoginState>>
let gone: boolean // the owner uninstalled the silo
const KEY = 'sk-live-0123456789abcdef'

function engine(): InstanceRecords {
  return new InstanceRecords({
    file: join(base, 'silos', 'kernel', 'instance', 'instances.json'),
    appsDir: join(base, 'apps'),
    trashDir: join(base, 'trash'),
    hosts: { 'this-machine': host },
    appsOf: () => (active ? ((current.spec as Json).apps as Json[]) : null),
    uninstalled: () => gone,
    secret: (n) => vault[n] ?? null,
    providers: () => held,
    keepers: () => ['builder'],
    projects: () => projects,
    engine: (id) => engines.find((x) => x.id === id) ?? null,
    logins: (id) => logins(id),
    gitConfig: () => '/home/user/.gitconfig',
    platform: 'linux-x64',
    tell: (to, text) => {
      told.push({ to, text })
    },
    forbidden: () => ['/home/user/project'],
    runtimeRoot: join(base, 'run'),
    baseEnv: { LANG: 'en_US.UTF-8', TZ: 'UTC' },
    now: () => host.clock,
    onSaid: () => {
      said += 1
    },
  })
}
const ID = 'notes-silo~notes~this-machine'

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'silos-apps-'))
  host = new FakeHost()
  vault = { NOTES_KEY: KEY, RAILWAY_TOKEN: 'rw-token-abcdef123456' }
  told = []
  said = 0
  active = true
  gone = false
  held = []
  engines = []
  projects = []
  logins = async () => ({})
  current = manifest()
  process.env.SILOS_TEST_KERNEL_SECRET = 'kernel-only-value'
})
afterEach(() => {
  rmSync(base, { recursive: true, force: true })
  delete process.env.SILOS_TEST_KERNEL_SECRET
})

const served = (e: InstanceRecords, id = ID): Json => e.records('notes-silo').find((r) => r.id === id)!.value

describe('approval publishes the instances and runs nothing', () => {
  it('one absent record per app, where the kernel runs; a further target is an offer the owner takes; nothing installed or spawned; internals never served; scoped to its silo', () => {
    const e = engine()
    e.approved('notes-silo', current)
    expect(e.records('notes-silo').map((r) => r.id)).toEqual([ID])
    expect(e.offers(ID)).toEqual([expect.objectContaining({ target: 'railway', placed: false })])
    expect(e.place(ID, 'railway', true).ok).toBe(true)
    // re-approving keeps the owner's placement
    e.approved('notes-silo', current)
    expect(
      e
        .records('notes-silo')
        .map((r) => r.id)
        .sort(),
    ).toEqual(['notes-silo~notes~railway', ID])
    expect(e.offers(ID)).toEqual([expect.objectContaining({ target: 'railway', placed: true, state: 'absent' })])
    expect(e.records('another-silo')).toEqual([])
    expect(host.installs).toEqual([])
    expect(host.spawns).toEqual([])
    const v = served(e)
    expect(v).toMatchObject({
      state: 'absent',
      app: 'notes',
      name: 'Notes',
      target: 'this-machine',
      where: 'this machine',
      upgrades: 'auto',
      health: 'unknown',
      startable: true,
      stoppable: false,
      retirable: false,
      signable: false,
      updatedBy: 'kernel',
    })
    for (const k of ['steps', 'stepsHash', 'silo', 'pid', 'startTicks', 'port', 'declared']) expect(v).not.toHaveProperty(k)
    // a target this Silos has no hands for yet is never startable, and says why
    expect(served(e, 'notes-silo~notes~railway')).toMatchObject({ startable: false, why: expect.stringContaining('Railway') })
  })

  it('an update that drops a target retires its instance; re-approving the same steps changes nothing', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    e.place(ID, 'railway', true)
    e.approved('notes-silo', current)
    expect(e.list('notes-silo').map((r) => r.state)).toEqual(['absent', 'absent'])
    const one = app()
    delete (one.targets as Json).railway
    one.secrets = ['NOTES_KEY']
    current = manifest([one])
    e.approved('notes-silo', current)
    expect(e.get('notes-silo~notes~railway')?.declared).toBe(false)
    expect(served(e, 'notes-silo~notes~railway').startable).toBe(false)
  })
})

describe('what a new app is born with, and what tells the web it changed', () => {
  it('a newly added app updates by itself and a further place of it follows it; a record that already exists keeps what it has', () => {
    const e = engine()
    e.approved('notes-silo', current)
    expect(e.switchOf({ silo: 'notes-silo', id: ID })).toBe('auto')
    // a record from before this default: nothing kept for it reads manual, and approving again leaves it so
    ;(e as unknown as { memSwitches: Map<string, string> }).memSwitches.clear()
    e.approved('notes-silo', current)
    expect(e.switchOf({ silo: 'notes-silo', id: ID })).toBe('manual')
    expect(e.place(ID, 'railway', true).ok).toBe(true)
    expect(e.switchOf({ silo: 'notes-silo', id: 'notes-silo~notes~railway' })).toBe('manual')
  })

  it("every persisted change of an instance moves its stamp, not only a change of state; the state's own date stays", () => {
    const e = engine()
    e.approved('notes-silo', current)
    const stamp = (): number => e.records('notes-silo').find((r) => r.id === ID)!.writtenAt
    const since = served(e).changedAt
    let last = stamp()
    const moved = (what: () => unknown): void => {
      what()
      expect(stamp()).toBeGreaterThan(last)
      last = stamp()
    }
    moved(() => e.setSwitch(ID, 'pinned'))
    moved(() => {
      const r = (e as unknown as { recs: Map<string, object> }).recs.get(ID)!
      ;(e as unknown as { set(r: object, p: object): void }).set(r, { availableVersion: '2.5.0' })
    })
    expect(served(e).changedAt).toBe(since)
    expect(served(e)).not.toHaveProperty('touchedAt')
    // written again with nothing new: it did not change
    e.approved('notes-silo', current)
    expect(stamp()).toBe(last)
  })
})

describe('start-instance carries out exactly the approved steps', () => {
  it("argv element for element, the minimal environment with the declared secrets and none of the kernel's, the release resolved and installed", async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const r = await e.start(ID)
    expect(r).toMatchObject({ ok: true, value: { outcome: 'starting' } })
    await e.settled(ID)
    expect(host.installs).toEqual(['example-notes@2.4.1'])
    const s = host.spawns[0]!
    const data = join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'data')
    expect(s.node).toBe('/rt/bin/node')
    expect(s.script).toBe(join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'releases', '2.4.1', 'node_modules', 'example-notes', 'bin', 'server.js'))
    expect(s.args).toEqual(['serve', '--dir', data, '--port', '41820', '--public-url=http://127.0.0.1:41820', '--release', '2.4.1'])
    expect(s.cwd).toBe(data)
    expect(s.env).toEqual({
      PATH: '/rt/bin:/usr/local/bin:/usr/bin:/bin',
      HOME: data,
      XDG_RUNTIME_DIR: expect.stringMatching(/\/run\/silos-app-[0-9a-f]{12}$/),
      LANG: 'en_US.UTF-8',
      TZ: 'UTC',
      NOTES_KEY: KEY,
    })
    // the runtime directory: short, private, made before the start
    expect(s.env.XDG_RUNTIME_DIR!.slice(join(base, 'run').length).length).toBeLessThanOrEqual(30)
    expect(statSync(s.env.XDG_RUNTIME_DIR!).mode & 0o777).toBe(0o700)
    // the target's credential never reaches the app; neither does the kernel's environment
    expect(JSON.stringify(s.env)).not.toContain('rw-token')
    expect(JSON.stringify(s.env)).not.toContain('kernel-only-value')
    expect(served(e)).toMatchObject({
      state: 'running',
      health: 'ok',
      version: '2.4.1',
      url: 'http://127.0.0.1:41820',
      data,
      openable: true,
      stoppable: true,
      startable: false,
    })
  })

  it('a missing required secret starts nothing and says which; a missing optional one starts without it', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    delete vault.NOTES_KEY
    expect(served(e)).toMatchObject({ startable: false, why: 'add NOTES_KEY to the Vault to start it' })
    const r = await e.start(ID)
    expect(r).toMatchObject({ ok: false, code: 409, reason: expect.stringContaining('NOTES_KEY') })
    expect(host.spawns).toEqual([])
    expect(e.get(ID)?.state).toBe('absent')
    vault.NOTES_KEY = KEY
    vault.NOTES_EXTRA = 'extra-value-123'
    await e.start(ID)
    await e.settled(ID)
    expect(host.spawns[0]!.env.NOTES_EXTRA).toBe('extra-value-123')
  })

  it('steps on record that are not the ones the silo approves now, or a silo turned off: refused, nothing touched', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const changed = app()
    ;((changed.targets as Json)['this-machine'] as Json).run = { command: 'notes-server', args: ['serve', '--verbose'] }
    current = manifest([changed])
    expect(await e.start(ID)).toMatchObject({ ok: false, code: 409 })
    current = manifest()
    active = false
    expect(await e.start(ID)).toMatchObject({ ok: false, code: 409 })
    expect(host.spawns).toEqual([])
  })

  it('a start that does not answer within its window is stopped and failed, the step named, the keepers told once with secrets masked', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    host.answers = false
    await e.start(ID)
    host.say(`booting with key ${KEY}`)
    await e.settled(ID)
    const rec = e.get(ID)!
    expect(rec.state).toBe('failed')
    expect(rec.why).toMatch(/^health: Notes did not answer \/healthz within 90s/)
    expect(rec.why).not.toContain(KEY)
    expect(rec.why).toContain('[NOTES_KEY]')
    expect(host.signals).toEqual([[500, 'SIGTERM']])
    expect(told).toHaveLength(1)
    expect(told[0]!.to).toBe('builder')
    expect(told[0]!.text).not.toContain(KEY)
    expect(readFileSync(join(base, 'silos', 'kernel', 'instance', 'instances.json'), 'utf8')).not.toContain(KEY)
  })

  it('a process listening beyond loopback fails its start, saying the address', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    host.listen = ['0.0.0.0:41820']
    await e.start(ID)
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'failed', why: expect.stringMatching(/^port: .*0\.0\.0\.0:41820/) })
    expect(host.signals[0]).toEqual([500, 'SIGTERM'])
  })
})

describe('stop, retire, supervision', () => {
  it('stop signals the group, the record stays stopped — the supervisor never starts it', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    const r = await e.stop(ID)
    expect(r).toMatchObject({ ok: true, value: { outcome: 'stopped' } })
    expect(host.signals).toEqual([[500, 'SIGTERM']])
    expect(served(e)).toMatchObject({ state: 'stopped', why: 'stopped by you', startable: true, stoppable: false })
    host.clock += 3600_000
    await e.tick()
    await e.tick()
    expect(host.spawns).toHaveLength(1)
    expect(e.get(ID)!.state).toBe('stopped')
  })

  it('a retired app says its data is still there only while it is', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    await e.retire(ID)
    expect(e.given()[0]).toMatchObject({ state: 'retired', dataKept: true })
    rmSync(e.get(ID)!.data!, { recursive: true, force: true })
    expect(e.given()[0]).not.toHaveProperty('dataKept')
  })

  it('retire moves the releases to the trash and leaves the data byte for byte; a later start resumes over it', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    const data = e.get(ID)!.data!
    writeFileSync(join(data, 'notes.db'), 'precious')
    const run = host.spawns[0]!.env.XDG_RUNTIME_DIR!
    writeFileSync(join(run, 'state'), 'x')
    const r = await e.retire(ID)
    expect(r.ok).toBe(true)
    expect(existsSync(run)).toBe(false)
    expect(readdirSync(join(base, 'trash', 'apps', readdirSync(join(base, 'trash', 'apps'))[0]!)).sort()).toEqual(['releases', 'runtime'])
    expect(readFileSync(join(data, 'notes.db'), 'utf8')).toBe('precious')
    expect(existsSync(join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'releases'))).toBe(false)
    expect(readdirSync(join(base, 'trash', 'apps'))).toHaveLength(1)
    expect(served(e)).toMatchObject({ state: 'retired', data, startable: true, retirable: false })
    expect(served(e)).not.toHaveProperty('url')
    await e.start(ID)
    await e.settled(ID)
    expect(host.spawns[1]!.cwd).toBe(data)
    expect(host.spawns[1]!.env.XDG_RUNTIME_DIR).toBe(run)
    expect(readFileSync(join(data, 'notes.db'), 'utf8')).toBe('precious')
    // empty at the next retire: removed, nothing for the trash
    await e.retire(ID)
    expect(existsSync(run)).toBe(false)
    // the release it last ran, installed again
    expect(host.installs).toEqual(['example-notes@2.4.1', 'example-notes@2.4.1'])
  })

  it('a process that ended is started again after a wait, same release and data; after a restart of the kernel a live one is taken back by pid and start', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    // the kernel restarts: a new engine over the same store takes the live process back
    const again = engine()
    await again.tick()
    expect(host.spawns).toHaveLength(1)
    expect(again.get(ID)!.state).toBe('running')
    // the process ends: unhealthy, then started again after the wait
    host.live.set(500, false)
    await again.tick()
    expect(again.get(ID)!.state).toBe('unhealthy')
    expect(host.spawns).toHaveLength(1)
    host.clock += 10_000
    await again.tick()
    await again.settled(ID)
    expect(host.spawns).toHaveLength(2)
    expect(host.spawns[1]!.cwd).toBe(host.spawns[0]!.cwd)
    expect(again.get(ID)).toMatchObject({ state: 'running', version: '2.4.1' })
    expect(host.installs).toHaveLength(1)
  })
})

describe('an update takes effect at once', () => {
  it('a running instance whose approved steps changed is started again under them, over the same data', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    const changed = app()
    ;((changed.targets as Json)['this-machine'] as Json).run = { command: 'notes-server', args: ['serve', '--dir', '{data}', '--port', '{port}', '--verbose'] }
    current = manifest([changed])
    e.approved('notes-silo', current)
    await new Promise((r) => setTimeout(r, 0))
    await e.settled(ID)
    expect(host.signals[0]).toEqual([500, 'SIGTERM'])
    expect(host.spawns).toHaveLength(2)
    expect(host.spawns[1]!.args).toEqual(['serve', '--dir', host.spawns[0]!.cwd, '--port', '41820', '--verbose'])
    expect(e.get(ID)!.state).toBe('running')
  })

  const changedSteps = (): Json => {
    const changed = app()
    ;((changed.targets as Json)['this-machine'] as Json).run = { command: 'notes-server', args: ['serve', '--dir', '{data}', '--port', '{port}', '--verbose'] }
    return manifest([changed])
  }

  it('one that is not running is never started by it: stopped, never started', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    current = changedSteps()
    e.approved('notes-silo', current)
    expect(e.get(ID)!.state).toBe('absent')
    await e.start(ID)
    await e.settled(ID)
    await e.stop(ID)
    current = manifest()
    e.approved('notes-silo', current)
    await new Promise((r) => setTimeout(r, 0))
    await e.settled(ID)
    expect(e.get(ID)!.state).toBe('stopped')
    expect(host.spawns).toHaveLength(1)
  })

  it('a running one reads `starting` the moment the approval returns, keeps its account, and a tick meanwhile does not take it for running', async () => {
    const e = engine()
    engines = [
      {
        id: 'fake-engine',
        label: 'Fake',
        command: 'fake',
        path: join(base, 'fake'),
        appChoice: [],
        accounts: [{ id: 'account:work', label: 'Work', env: {} }],
      },
    ]
    const given = app()
    ;((given.targets as Json)['this-machine'] as Json).engines = ['fake-engine']
    current = manifest([given])
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    expect(e.setAccount(ID, 'fake-engine', 'account:work').ok).toBe(true)
    const changed = structuredClone(given)
    ;((changed.targets as Json)['this-machine'] as Json).health = { http: '/ready', within: '90s' }
    current = manifest([changed])
    e.approved('notes-silo', current)
    expect(e.get(ID)!.state).toBe('starting')
    await e.tick()
    expect(e.get(ID)!.state).not.toBe('running')
    await new Promise((r) => setTimeout(r, 0))
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', accounts: { 'fake-engine': 'account:work' } })
    expect(host.spawns).toHaveLength(2)
  })
})

describe('the stage a start is in', () => {
  it('install, start, health, in that order, and none once it runs, fails or is stopped', async () => {
    const e = engine()
    const seen: Array<string | undefined> = []
    const at = (): void => {
      seen.push(e.get(ID)?.stage)
    }
    const { install, launch, healthy } = host
    host.install = async (o) => {
      at()
      return install(o)
    }
    host.launch = async (s) => {
      at()
      return launch(s)
    }
    host.healthy = async () => {
      at()
      return healthy()
    }
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    expect(seen).toEqual(['install', 'start', 'health'])
    expect(served(e)).not.toHaveProperty('stage')
    await e.stop(ID)
    host.answers = false
    await e.start(ID)
    await e.settled(ID)
    expect(e.get(ID)!.state).toBe('failed')
    expect(served(e)).not.toHaveProperty('stage')
  })
})

describe("loopback only, read from the kernel's socket table", () => {
  it('decodes /proc/net/tcp{,6} addresses and tells loopback from the rest', () => {
    const cases: Array<[string, boolean, string, boolean]> = [
      ['0100007F:1F90', false, '127.0.0.1:8080', true],
      ['00000000:1F90', false, '0.0.0.0:8080', false],
      ['0101A8C0:1F90', false, '192.168.1.1:8080', false],
      ['00000000000000000000000001000000:1F90', true, '[::1]:8080', true],
      ['00000000000000000000000000000000:1F90', true, '[::]:8080', false],
      ['0000000000000000FFFF00000100007F:1F90', true, '[::ffff:127.0.0.1]:8080', true],
    ]
    for (const [hex, v6, addr, loop] of cases) {
      expect(decodeAddress(hex, v6)).toBe(addr)
      expect(isLoopbackAddress(addr)).toBe(loop)
    }
  })
})

describe('the sign-in link lives in memory alone', () => {
  it("the first match becomes the door; handed once on the instance's own address; never in the store, the records, the tail or a message", async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    host.say('listening')
    host.say('\u001b[32mopen http://127.0.0.1:41820/sign-in/#tok-SECRET-1\u001b[0m')
    host.say('again /sign-in/#tok-SECRET-2')
    await e.settled(ID)
    expect(served(e).signable).toBe(true)
    const everything = (): string =>
      [readFileSync(join(base, 'silos', 'kernel', 'instance', 'instances.json'), 'utf8'), JSON.stringify(e.records('notes-silo')), JSON.stringify(told)].join(
        '\n',
      )
    expect(everything()).not.toContain('tok-SECRET')
    const a = await e.signin(ID, { local: true })
    expect(a).toMatchObject({ ok: true, value: { url: 'http://127.0.0.1:41820/sign-in/#tok-SECRET-1' } })
    expect(a.ok && a.value.says).not.toContain('tok-SECRET')
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false, code: 409 })
    expect(served(e).signable).toBe(false)
    expect(everything()).not.toContain('tok-SECRET')
  })

  it('gone after 10 minutes, or when the instance stops; asked from another machine it opens nothing', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    host.say('/sign-in/#tok-A')
    await e.settled(ID)
    expect(await e.signin(ID, { local: false })).toMatchObject({ ok: false, reason: expect.stringContaining('this machine only') })
    expect(await e.open(ID, { local: false })).toMatchObject({ ok: false, reason: expect.stringContaining('this machine only') })
    expect(await e.open(ID, { local: true })).toMatchObject({ ok: true, value: { url: 'http://127.0.0.1:41820' } })
    host.clock += 10 * 60_000
    expect(served(e).signable).toBe(false)
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false })
    await e.stop(ID)
    await e.start(ID)
    host.say('/sign-in/#tok-B')
    await e.settled(ID)
    expect(served(e).signable).toBe(true)
    await e.stop(ID)
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false })
  })
})

describe('signin.mint — a fresh link when none waits', () => {
  const minting = (): Json => {
    const a = app()
    ;((a.targets as Json)['this-machine'] as Json).signin = {
      from: 'output',
      match: '/sign-in/#\\S+',
      mint: { command: 'notes-server', args: ['link', '--dir', '{data}', '--port', '{port}'] },
    }
    return manifest([a])
  }
  const written = (e: InstanceRecords): string => {
    const files = (readdirSync(base, { recursive: true }) as string[]).map((f) => join(base, f)).filter((f) => statSync(f).isFile())
    return [
      ...files.map((f) => readFileSync(f, 'utf8')),
      JSON.stringify(e.records('notes-silo')),
      JSON.stringify(e.list('notes-silo')),
      JSON.stringify(told),
    ].join('\n')
  }
  async function running(): Promise<InstanceRecords> {
    current = minting()
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(ID)
    await e.settled(ID)
    return e
  }

  it('the link that waits goes first; then each ask runs the declared command as `run` runs and hands ITS link, written nowhere', async () => {
    current = minting()
    const e = engine()
    e.approved('notes-silo', current)
    expect(served(e).signable).toBe(false)
    await e.start(ID)
    host.say('/sign-in/#tok-START')
    await e.settled(ID)
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: true, value: { url: 'http://127.0.0.1:41820/sign-in/#tok-START' } })
    expect(host.onces).toHaveLength(0)
    expect(served(e).signable).toBe(true)
    for (const tok of ['tok-MINT-1', 'tok-MINT-2']) {
      host.onceAnswer = { ok: true, output: `ready\n\u001b[32mopen http://127.0.0.1:41820/sign-in/#${tok}\u001b[0m\n`, stdout: '' }
      const a = await e.signin(ID, { local: true })
      expect(a).toMatchObject({ ok: true, value: { url: `http://127.0.0.1:41820/sign-in/#${tok}` } })
      expect(a.ok && a.value.says).not.toContain(tok)
    }
    const run = host.spawns[0]!
    expect(host.onces).toHaveLength(2)
    expect(host.onces[0]).toMatchObject({ node: run.node, script: run.script, cwd: run.cwd, env: run.env, args: ['link', '--dir', run.cwd, '--port', '41820'] })
    expect(host.spawns).toHaveLength(1)
    expect(written(e)).not.toContain('tok-')
  })

  it('a command that fails, outlasts its time or prints no link of its own address answers in words, without its output; from another machine it is not run', async () => {
    const e = await running()
    expect(await e.signin(ID, { local: false })).toMatchObject({ ok: false, reason: expect.stringContaining('this machine only') })
    expect(host.onces).toHaveLength(0)
    const cases: Array<[OnceResult, string]> = [
      [{ ok: false, why: 'did not end within 20 seconds' }, 'did not end within 20 seconds'],
      [{ ok: false, why: 'ended with code 1' }, 'ended with code 1'],
      [{ ok: true, output: 'secret-output and no link', stdout: '' }, 'printed none'],
    ]
    for (const [answer, words] of cases) {
      host.onceAnswer = answer
      const r = await e.signin(ID, { local: true })
      expect(r).toMatchObject({ ok: false, code: 409, reason: expect.stringContaining(words) })
      expect(JSON.stringify(r)).not.toContain('secret-output')
    }
  })

  it('never run against an app that does not answer or is stopped, nor under steps the silo no longer approves; a stop cuts one in flight and no link comes out', async () => {
    const e = await running()
    host.answers = false
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false, reason: expect.stringContaining('not answering') })
    host.answers = true
    active = false
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false, code: 409 })
    active = true
    expect(host.onces).toHaveLength(0)
    let end: (r: OnceResult) => void = () => {}
    host.onceAnswer = new Promise<OnceResult>((done) => {
      end = done
    })
    const asked = e.signin(ID, { local: true })
    await expect.poll(() => host.onces.length).toBe(1)
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false, reason: expect.stringContaining('try again') })
    host.onces[0]!.signal.addEventListener('abort', () => {
      expect(host.signals).toEqual([]) // cut before the app is signalled
      end({ ok: true, output: '/sign-in/#tok-LATE', stdout: '' })
    })
    await e.stop(ID)
    expect(await asked).toMatchObject({ ok: false })
    expect(served(e).signable).toBe(false)
    expect(await e.signin(ID, { local: true })).toMatchObject({ ok: false })
    expect(host.onces).toHaveLength(1)
  })

  it("what the log masks is in no process's environment, and is masked all the same", async () => {
    const m = linuxMachine({ runtimesDir: join(base, 'rt'), cacheDir: join(base, 'cache') })
    const secret = `rw-${'q7'.repeat(12)}`
    const script = join(base, 'says.cjs')
    writeFileSync(script, `console.log("token " + ${JSON.stringify(secret.split(''))}.join("")); setInterval(() => {}, 1000)`)
    const log = join(base, 'out.log')
    const up = await m.launch({ node: process.execPath, script, args: [], cwd: base, env: {}, log, masks: [{ name: 'RAILWAY_TOKEN', value: secret }] })
    try {
      await expect.poll(() => existsSync(log) && readFileSync(log, 'utf8'), { timeout: 10_000 }).toContain('token [RAILWAY_TOKEN]')
      const holding = readdirSync('/proc')
        .filter((n) => /^\d+$/.test(n))
        .filter((n) => {
          try {
            return readFileSync(`/proc/${n}/environ`, 'utf8').includes(secret)
          } catch {
            return false
          }
        })
      expect(holding).toEqual([])
    } finally {
      m.signal(up.pid, 'SIGKILL')
    }
  })

  it('the machine runs it to its end with its environment alone, and kills it past its time or when cut', async () => {
    const m = linuxMachine({ runtimesDir: join(base, 'rt'), cacheDir: join(base, 'cache') })
    const run = (code: string, timeoutMs: number, signal = new AbortController().signal): Promise<OnceResult> => {
      const script = join(base, 'once.cjs')
      writeFileSync(script, code)
      return m.once!({ node: process.execPath, script, args: ['a b'], cwd: base, env: { ONLY: 'this' }, timeoutMs, signal })
    }
    const ok = await run('console.log(process.argv[2], process.env.ONLY, String(process.env.SILOS_TEST_KERNEL_SECRET))', 20_000)
    expect(ok).toMatchObject({ ok: true, output: expect.stringContaining('a b this undefined') })
    // its standard output told apart; past the cap it is cut, never whole
    expect(await run('console.error("noise"); console.log("[]")', 20_000)).toMatchObject({ ok: true, stdout: '[]\n' })
    const long = await run('process.stdout.write("x".repeat(5_000_000))', 20_000)
    expect(long.ok && long.stdout.length).toBeLessThan(5_000_000)
    expect(await run('console.error("secret-output"); process.exit(3)', 20_000)).toEqual({ ok: false, why: 'ended with code 3' })
    const hang = 'require("fs").writeFileSync("pid", String(process.pid)); setInterval(() => {}, 1000)'
    const dead = async (): Promise<void> => {
      const pid = Number(readFileSync(join(base, 'pid'), 'utf8'))
      await expect.poll(() => m.groupAlive(pid)).toBe(false)
    }
    expect(await run(hang, 1_500)).toMatchObject({ ok: false, why: expect.stringContaining('did not end') })
    await dead()
    rmSync(join(base, 'pid'))
    const cut = new AbortController()
    const going = run(hang, 20_000, cut.signal)
    await expect.poll(() => existsSync(join(base, 'pid')) && readFileSync(join(base, 'pid'), 'utf8') !== '', { timeout: 10_000 }).toBe(true)
    cut.abort()
    expect(await going).toMatchObject({ ok: false })
    await dead()
  })
})

describe("providers — the operator's keyed providers, given at every start", () => {
  const PKEY = 'sk-provider-one-0123456789'
  const PKEY2 = 'sk-provider-two-0123456789'
  const one: ResolvedProvider = {
    id: 'p-1',
    kind: 'anthropic-compatible',
    label: 'Pool one',
    baseUrl: 'https://gateway.example.com/anthropic/',
    apiKey: PKEY,
    models: ['model-a', 'model-b'],
    modelLimits: { 'model-a': { context: 500_000, output: 32_000 } },
  }
  const two: ResolvedProvider = {
    id: "../o'dd",
    kind: 'anthropic-compatible',
    label: 'Pool two',
    baseUrl: 'https://two.example.com/v1',
    apiKey: PKEY2,
    models: ['model-c'],
  }
  const others: ResolvedProvider[] = [
    { id: 'default', kind: 'claude-account', label: 'This machine', configDir: null },
    { id: 'h-1', kind: 'harness-native', label: 'Own login', harness: 'engine', providerId: 'cloud' },
    { id: 'h-2', kind: 'harness-provider', label: 'Catalogue key', harness: 'engine', providerId: 'cloud', apiKey: 'sk-catalogue-0123456789' },
    { ...one, id: 'p-nokey', apiKey: '' },
    { ...one, id: 'p-nomodels', models: [] },
  ]
  const data = (): string => join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'data')
  const file = (): string => join(data(), 'conf', 'models.json')
  const keys = (): string => join(data(), '.silos', 'providers')
  const read = (): Json => (JSON.parse(readFileSync(file(), 'utf8')) as Json).providers as Json
  async function up(e: InstanceRecords): Promise<void> {
    await e.start(ID)
    await e.settled(ID)
    expect(e.get(ID)!.state).toBe('running')
  }
  function given(): InstanceRecords {
    const a = app()
    ;((a.targets as Json)['this-machine'] as Json).providers = { format: 'pi-models', into: 'conf/models.json' }
    current = manifest([a])
    const e = engine()
    e.approved('notes-silo', current)
    return e
  }

  it("none held: no file; one, then two: the file follows at the next start, each key by the command that reads its own private file, a gone provider's key gone", async () => {
    held = [...others]
    const e = given()
    await up(e)
    expect(existsSync(file())).toBe(false)
    expect(existsSync(keys())).toBe(false)
    held = [...others, one]
    await e.stop(ID)
    await up(e)
    expect(read()).toEqual({
      [Object.keys(read())[0]!]: {
        name: 'Pool one',
        baseUrl: 'https://gateway.example.com/anthropic',
        api: 'anthropic-messages',
        apiKey: `!cat '${join(keys(), 'p-1.key')}'`,
        models: [
          { id: 'model-a', name: 'model-a', input: ['text', 'image'], contextWindow: 500_000, maxTokens: 32_000 },
          { id: 'model-b', name: 'model-b', input: ['text', 'image'] },
        ],
      },
    })
    held = [one, two]
    await e.stop(ID)
    await up(e)
    expect(Object.keys(read())).toHaveLength(2)
    // the command, run as the app runs it, prints the key — whatever the id held
    const { execFileSync } = await import('node:child_process')
    const said = Object.values(read()).map((p) => execFileSync('/bin/sh', ['-c', String((p as Json).apiKey).slice(1)], { encoding: 'utf8' }))
    expect(said).toEqual([PKEY, PKEY2])
    for (const n of readdirSync(keys())) expect(statSync(join(keys(), n)).mode & 0o777).toBe(0o600)
    // one label twice: still two entries
    held = [one, { ...two, label: one.label }]
    await e.stop(ID)
    await up(e)
    expect(Object.keys(read())).toHaveLength(2)
    held = [two]
    await e.stop(ID)
    await up(e)
    expect(Object.values(read()).map((p) => (p as Json).name)).toEqual(['Pool two'])
    expect(readdirSync(keys())).toHaveLength(1)
    held = []
    await e.stop(ID)
    await up(e)
    expect(existsSync(file())).toBe(false)
    expect(existsSync(keys())).toBe(false)
  })

  const settings = (): string => join(data(), 'conf', 'pi.json')
  const chosen = (): Json =>
    (((JSON.parse(readFileSync(settings(), 'utf8')) as Json).kinds as Json)['pi.sessions.defaults'] as { value: { model: Json } }).value.model

  it("an entry's key reads as the provider's label and is told apart by its id: one per provider whatever the label holds, the same whatever its neighbours or its models; every model of every provider is there, told apart when two give the same", async () => {
    const at = (id: string, label: string, models: string[]): ResolvedProvider => ({
      id,
      kind: 'anthropic-compatible',
      label,
      baseUrl: 'https://gateway.example.com/anthropic',
      apiKey: PKEY,
      models,
    })
    const labels = ['Pool · a.1, b-2 (x/y)', '', '\u6a21\u578b \u{1f9ea}', 'same', 'same', '__proto__', 'x'.repeat(5000), 'line\nbreak "q" \'s\' ~ :']
    held = labels.map((l, i) => at(`id-${i}`, l, [`m-${i}`, 'shared', 'shared']))
    const e = given()
    await up(e)
    const before = read()
    const ids = Object.keys(before)
    expect(new Set(ids).size).toBe(labels.length)
    for (const k of ids) expect(k).toMatch(/^silos-(?:[a-z0-9]+-)*[0-9a-f]{6,12}$/)
    for (const k of ids) expect(k.length).toBeLessThanOrEqual(64)
    expect(ids[0]).toMatch(/^silos-pool-a-1-b-2-x-y-[0-9a-f]{6}$/)
    const models = Object.values(before).map((p) => (p as { models: { id: string; name: string }[] }).models)
    expect(models.map((m) => m.map((x) => x.id))).toEqual(labels.map((_, i) => [`m-${i}`, 'shared']))
    expect(models[0]![0]!.name).toBe('m-0')
    expect(models[0]![1]!.name).toContain(labels[0])
    // other models, other neighbours, one gone: who stays keeps its key
    held = labels
      .map((l, i) => at(`id-${i}`, l, ['other']))
      .slice(1)
      .reverse()
    await e.stop(ID)
    await up(e)
    expect(Object.keys(read())).toEqual(ids.slice(1).reverse())
    // a new label is a new entry, still one per provider
    held = labels.map((_, i) => at(`id-${i}`, 'renamed', ['other']))
    await e.stop(ID)
    await up(e)
    const after = Object.keys(read())
    expect(new Set(after).size).toBe(labels.length)
    expect(after.filter((k) => ids.includes(k))).toEqual([])
  })

  it("the default is a position, never a name: the first model of the first provider given, following the operator's order", async () => {
    held = [{ ...one, id: 'p-nokey', apiKey: '' }, { ...one, models: ['z-model', 'a-model'] }, two]
    const e = given()
    await up(e)
    const key = (i: number): string => `pi.providers.compatible:${Object.keys(read())[i]!}`
    expect(chosen()).toMatchObject({ provider: { thing: key(0) }, model: 'z-model' })
    held = [{ ...one, models: ['a-model'] }, two]
    await e.stop(ID)
    await up(e)
    expect(chosen()).toMatchObject({ provider: { thing: key(0) }, model: 'a-model' })
    held = [two, one]
    await e.stop(ID)
    await up(e)
    expect(chosen()).toMatchObject({ provider: { thing: key(0) }, model: 'model-c' })
    held = []
    await e.stop(ID)
    await up(e)
    expect(existsSync(settings())).toBe(false)
  })

  it('settings the operator wrote are left byte for byte, the providers given all the same; what an earlier Silos laid, with no default, is still its own', async () => {
    held = [one]
    const e = given()
    mkdirSync(join(data(), 'conf'), { recursive: true })
    writeFileSync(settings(), '{"port":1}')
    await up(e)
    expect(readFileSync(settings(), 'utf8')).toBe('{"port":1}')
    expect(Object.keys(read())).toHaveLength(1)
    expect(served(e).why).toMatch(/conf\/pi\.json .* left as it is/)
    // the note now names the first file alone, as an earlier Silos left it
    rmSync(settings())
    held = [one, two]
    await e.stop(ID)
    await up(e)
    expect(Object.keys(read())).toHaveLength(2)
    expect(chosen().model).toBe('model-a')
    expect(served(e)).not.toHaveProperty('why')
    await e.retire(ID)
    expect(existsSync(settings())).toBe(false)
  })

  it("no key outside its own file: not in the app's file, the environment, the store, the records, a message or the dialog; at retire none is left in the data", async () => {
    held = [one]
    const e = given()
    host.answers = false
    await e.start(ID)
    host.say(`using ${PKEY}`)
    await e.settled(ID)
    expect(e.get(ID)!.why).toContain('[provider key]')
    host.answers = true
    await up(e)
    const files = (readdirSync(base, { recursive: true }) as string[]).map((f) => join(base, f)).filter((f) => statSync(f).isFile())
    expect(files.filter((f) => readFileSync(f, 'utf8').includes(PKEY))).toEqual([join(keys(), 'p-1.key')])
    expect(
      JSON.stringify([e.records('notes-silo'), e.list('notes-silo'), told, host.spawns.map((s) => s.env), appsDialog(current.spec as Json)]),
    ).not.toContain(PKEY)
    await e.retire(ID)
    expect(existsSync(data())).toBe(true)
    expect(existsSync(file())).toBe(false)
    expect(existsSync(keys())).toBe(false)
  })

  it('a file Silos did not write, or one changed since, is left byte for byte and the record says so; a link is never written through', async () => {
    held = [one]
    const e = given()
    mkdirSync(join(data(), 'conf'), { recursive: true })
    writeFileSync(file(), '{"mine":true}')
    await up(e)
    expect(readFileSync(file(), 'utf8')).toBe('{"mine":true}')
    expect(existsSync(keys())).toBe(false)
    expect(served(e).why).toMatch(/conf\/models\.json .* left as it is/)
    rmSync(file())
    await e.stop(ID)
    await up(e)
    expect(served(e)).not.toHaveProperty('why')
    writeFileSync(file(), `${readFileSync(file(), 'utf8')}// mine now\n`)
    held = [one, two]
    await e.stop(ID)
    await up(e)
    expect(readFileSync(file(), 'utf8')).toMatch(/\/\/ mine now\n$/)
    expect(served(e).why).toMatch(/left as it is/)
    // a folder that leads out of the data
    const { symlinkSync } = await import('node:fs')
    const outside = join(base, 'outside')
    mkdirSync(outside)
    rmSync(join(data(), 'conf'), { recursive: true })
    symlinkSync(outside, join(data(), 'conf'))
    await e.stop(ID)
    await e.start(ID)
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'failed', why: expect.stringMatching(/^providers: /) })
    expect(readdirSync(outside)).toEqual([])
  })
})

describe("the kernel-verbs of instance through the route: the owner's alone", () => {
  let server: FastifyInstance | null = null
  afterEach(async () => {
    await server?.close()
    server = null
  })
  const TOKEN = 't0k'
  const OWNER = { 'x-token': TOKEN, 'content-type': 'application/json' }
  const REF = join(import.meta.dirname, '..', '..', 'docs', 'standard', 'reference', 'roam.silo.json')

  // `installer`: nothing installed yet — the silo arrives through the door
  async function boot(
    o: { installer?: boolean } = {},
  ): Promise<{ registry: AgentRegistry; tokens: AgentTokens; e: InstanceRecords; events: () => string; operator: SiloOperatorStore | null; manifest: Json }> {
    const root = join(base, 'projects')
    const dataDir = join(base, 'data')
    mkdirSync(root, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    const index = claudeSessionIndex(root, join(dataDir, 'cache.json'))
    await index.init()
    const registry = new AgentRegistry(join(dataDir, 'agents.json'))
    registry.load()
    registry.create({ id: 'builder', name: 'Builder', folder: '/home/user/project' })
    const tokens = new AgentTokens(dataDir)
    const native = new NativeStore(join(dataDir, 'native.json'))
    const terminals = new TerminalService(registry, index, undefined, undefined, { tmuxSocket: join(base, 'tmux.sock') })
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
    const m = JSON.parse(readFileSync(REF, 'utf8')) as Json
    const operator = o.installer ? new SiloOperatorStore(join(dataDir, 'silos')) : null
    if (!operator) {
      mkdirSync(join(dataDir, 'silos', 'registry', 'roam'), { recursive: true })
      writeFileSync(join(dataDir, 'silos', 'registry', 'roam', 'silo.json'), JSON.stringify(m))
    }
    const siloRegistry = new SiloRegistry({ dataDir, operator: operator ?? { decisionFor: () => 'approved' as const, slotsOff: () => [] } })
    siloRegistry.load()
    vault = { ROAM_PROVIDER_KEY: KEY }
    let kernel: SiloKernel | null = null
    const e = new InstanceRecords({
      onChange: (silo) => kernel?.refresh(silo),
      file: join(dataDir, 'silos', 'kernel', 'instance', 'instances.json'),
      appsDir: join(dataDir, 'apps'),
      trashDir: join(dataDir, 'trash'),
      projects: () => projects,
      hosts: { 'this-machine': host },
      appsOf: () => (siloRegistry.get('roam') ? ((m.spec as Json).apps as Json[]) : null),
      secret: (n) => vault[n] ?? null,
      now: () => host.clock,
      ...(operator
        ? {
            switches: {
              get: (silo: string, id: string) => operator.instanceSwitch(silo, id),
              set: (silo: string, id: string, mode: 'manual' | 'auto' | 'pinned') => {
                operator.setInstanceSwitch(silo, id, mode)
              },
            },
          }
        : {}),
    })
    if (!operator) e.approved('roam', m)
    const siloJournal = new TransitionJournal(siloRegistry.conventionsDir)
    const siloKernel = new SiloKernel({
      registry: siloRegistry,
      journal: siloJournal,
      reader: new SiloReader({ agentStates: () => [], projects: () => [] }, (k, silo) => (k === 'instance' && silo ? e.forSilo(silo) : null)),
    })
    siloKernel.refresh()
    kernel = siloKernel
    const siloActions = new SiloActions({
      registry: siloRegistry,
      kernel: siloKernel,
      events: new SiloEvents(siloRegistry.root),
      acks: new SiloAcks(siloRegistry.root),
      proposals: new SiloProposals(siloRegistry.root),
      agentStateBase: join(dataDir, 'agent-state'),
      isAgent: (v) => v === 'builder',
      agentMayReadLocation: () => false,
    })
    const siloInstaller = operator
      ? new SiloInstaller({
          root: siloRegistry.root,
          registry: siloRegistry,
          operator,
          kernel: siloKernel,
          events: new SiloEvents(siloRegistry.root),
          locations: { agentStates: () => [], projects: () => [] },
          agentStateBase: join(dataDir, 'agent-state'),
          isAgent: (v) => v === 'builder',
          hasBearer: () => true,
          territoriesOf: () => [],
          apps: e,
        })
      : undefined
    server = buildServer({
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
      token: TOKEN,
      liveMs: 120_000,
      agentTokens: tokens,
      siloRegistry,
      siloKernel,
      siloJournal,
      siloActions,
      instances: e,
      doorApps: () => e.doorApps(),
      ...(siloInstaller ? { siloInstaller, siloOperator: operator! } : {}),
    })
    const events = (): string => {
      const f = join(siloRegistry.root, 'events.jsonl')
      return existsSync(f) ? readFileSync(f, 'utf8') : ''
    }
    return { registry, tokens, e, events, operator, manifest: m }
  }
  const verb = (name: string, headers: Record<string, string> = OWNER) =>
    server!.inject({
      method: 'POST',
      url: '/api/silos/roam/record/kernel-verb',
      headers,
      payload: JSON.stringify({ key: 'platform/roam~roam~this-machine', name }),
    })

  it("an agent bearer never starts an instance or gets its link; the owner does — once, at Silos' own address for an app with a door, from wherever Silos is reached — and no event keeps the link", async () => {
    const b = await boot()
    const bearer = await verb('start-instance', { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' })
    expect(bearer.statusCode).toBe(403)
    expect(host.spawns).toEqual([])
    const started = await verb('start-instance')
    expect(started.statusCode).toBe(200)
    host.say('owner link /_pi-roam/sign-in/owner/#tok-ROUTE-1')
    await b.e.settled('roam~roam~this-machine')
    expect(host.spawns).toHaveLength(1)
    expect((await verb('signin-instance', { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' })).statusCode).toBe(
      403,
    )
    // Roam has a door: its link is a path of Silos' own address, opened in Silos' frame — through the tunnel too
    const remote = await verb('signin-instance', { ...OWNER, 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7' })
    expect(remote.statusCode).toBe(200)
    expect(remote.json().url).toBe('/_pi-roam/sign-in/owner/#tok-ROUTE-1')
    // asked again: Roam's own command makes another, through the same door, for the owner alone
    host.onceAnswer = { ok: true, output: 'Pi Roam on x, port 41820. Open http://127.0.0.1:41820/_pi-roam/sign-in/owner/#tok-ROUTE-2', stdout: '' }
    expect((await verb('signin-instance', { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' })).statusCode).toBe(
      403,
    )
    expect(host.onces).toHaveLength(0)
    const again = await verb('signin-instance', { ...OWNER, host: '127.0.0.1:3210' })
    expect(again.json().url).toBe('/_pi-roam/sign-in/owner/#tok-ROUTE-2')
    host.onceAnswer = { ok: false, why: 'ended with code 1' }
    expect((await verb('signin-instance')).statusCode).toBe(409)
    expect(b.events()).toContain('signin-instance')
    expect(b.events()).not.toContain('tok-ROUTE')
  })

  it("the door stands before Silos' routes: from outside the machine Roam's addresses open with the pass the signed-in owner is handed (or once opened to anyone), Silos' own stay behind its auth and are never framed; Silos' routes are addresses of its own", async () => {
    const { createServer } = await import('node:http')
    const { kernelSegments } = await import('../src/apps/door.js')
    const fake = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain', 'x-frame-options': 'DENY' })
      res.end(`roam:${req.url ?? ''}:${req.headers['x-forwarded-proto'] ?? ''}`)
    })
    await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
    const appPort = (fake.address() as { port: number }).port
    host.freePort = async () => appPort
    try {
      const b = await boot()
      expect(kernelSegments().has('api')).toBe(true) // read from the routes the server registered
      await server!.listen({ port: 0, host: '127.0.0.1' })
      const at = `http://127.0.0.1:${(server!.server.address() as { port: number }).port}`
      const bare = { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' }
      // from outside, without the pass: one line, 401, running or not — and Silos' own credential in a header is no pass
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: bare })).status).toBe(401)
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: { ...bare, ...OWNER } })).status).toBe(401)
      // the pass is handed to the owner alone
      expect(
        (await server!.inject({ method: 'POST', url: '/api/apps/pass', headers: { ...bare, 'content-type': 'application/json' }, payload: '{}' })).statusCode,
      ).toBe(401)
      expect(
        (
          await server!.inject({
            method: 'POST',
            url: '/api/apps/pass',
            headers: { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' },
            payload: '{}',
          })
        ).statusCode,
      ).toBe(403)
      const handed = await server!.inject({
        method: 'POST',
        url: '/api/apps/pass',
        headers: { ...OWNER, ...bare, 'content-type': 'application/json' },
        payload: '{}',
      })
      expect(handed.statusCode).toBe(200)
      const tunnel = { ...bare, cookie: String(handed.headers['set-cookie']).split(';')[0]! }
      // with it — stopped: one line, 503
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: tunnel })).status).toBe(503)
      // from this machine nothing stands in front
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`)).status).toBe(503)
      expect((await verb('start-instance')).statusCode).toBe(200)
      await b.e.settled('roam~roam~this-machine')
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: bare })).status).toBe(401)
      // opened to anyone by the owner (never by an agent): the app's own sign-in is all that stands there
      const reach = (headers: Record<string, string>, to: string) =>
        server!.inject({
          method: 'POST',
          url: '/api/silos/roam/record/reach',
          headers: { ...headers, 'content-type': 'application/json' },
          payload: JSON.stringify({ key: 'platform/roam~roam~this-machine', reach: to }),
        })
      expect((await reach({ authorization: `Bearer ${b.tokens.tokenFor('builder')}` }, 'app')).statusCode).toBe(403)
      expect((await reach(OWNER, 'app')).statusCode).toBe(200)
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: bare })).status).toBe(200)
      expect((await reach(OWNER, 'owner')).statusCode).toBe(200)
      expect((await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: bare })).status).toBe(401)
      // what the apps were given is the owner's to read — and the project
      // folders, each with the agents that work in it; an agent reads neither
      projects = [base, join(base, 'not-there')]
      b.registry.create({ id: 'tester', name: 'Tester', folder: join(base, 'projects') })
      expect((await server!.inject({ method: 'GET', url: '/api/apps', headers: OWNER })).json().projects).toEqual([
        { folder: base, name: basename(base), there: true, agents: ['tester'] },
        { folder: join(base, 'not-there'), name: 'not-there', there: false, agents: [] },
      ])
      expect((await server!.inject({ method: 'GET', url: '/api/apps', headers: { authorization: `Bearer ${b.tokens.tokenFor('builder')}` } })).statusCode).toBe(
        403,
      )
      expect((await server!.inject({ method: 'GET', url: '/api/apps', headers: OWNER })).json().apps).toEqual([
        expect.objectContaining({ name: 'Roam', reach: 'owner' }),
      ])
      const r = await fetch(`${at}/_pi-roam/sign-in/owner/`, { headers: tunnel })
      expect(r.status).toBe(200)
      expect(await r.text()).toBe('roam:/_pi-roam/sign-in/owner/:https')
      expect(r.headers.get('x-frame-options')).toBeNull()
      expect(r.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
      const framed = await fetch(`${at}/?app=x`, { headers: { ...tunnel, 'sec-fetch-dest': 'iframe' } })
      expect(await framed.text()).toBe('roam:/?app=x:https')
      // Silos' own: behind its auth, and its pages never framed
      expect((await fetch(`${at}/api/silos`, { headers: tunnel })).status).toBe(401)
      const home = await fetch(`${at}/`, { headers: { 'sec-fetch-dest': 'document' } })
      expect(await home.text()).not.toContain('roam:')
      expect(home.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      // an agent's bearer (Silos' credential) never reaches the app — proved in apps-door.test.ts; here: the offers are the owner's
      const offers = await server!.inject({ method: 'GET', url: '/api/silos/roam/record/offers?key=platform/roam~roam~this-machine', headers: OWNER })
      expect(offers.json().offers).toEqual([expect.objectContaining({ target: 'railway', placed: false })])
      expect(
        (
          await server!.inject({
            method: 'POST',
            url: '/api/silos/roam/record/place',
            headers: { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' },
            payload: JSON.stringify({ key: 'platform/roam~roam~this-machine', target: 'railway', place: true }),
          })
        ).statusCode,
      ).toBe(403)
    } finally {
      await new Promise((done) => fake.close(done))
    }
  })

  it("the add gesture is one request: approve, start — the owner's alone, refused whole on a pick that cannot be given; an update keeps the upgrade switch", async () => {
    const b = await boot({ installer: true })
    const ID_ = 'roam~roam~this-machine'
    const post = (url: string, payload: unknown, headers: Record<string, string> = OWNER) =>
      server!.inject({ method: 'POST', url, headers, payload: JSON.stringify(payload) })
    const digestOf = async (): Promise<string> =>
      (await server!.inject({ method: 'GET', url: '/api/silos/submissions/roam/consequences', headers: OWNER })).json().digest
    expect((await post('/api/silos/submissions', { manifest: b.manifest })).statusCode).toBe(201)
    const digest = await digestOf()
    const approve = (body: Record<string, unknown>, headers?: Record<string, string>) =>
      post('/api/silos/submissions/roam/approve', { digest, producers: [], ...body }, headers)
    expect((await approve({ start: true }, { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' })).statusCode).toBe(
      403,
    )
    expect((await approve({ start: true, accounts: { roam: { 'no-such-engine': { account: 'default' } } } })).statusCode).toBe(409)
    // ids the manifest does not declare, a prototype's among them: refused, and nothing is written on any prototype
    const pick = '{"account":"default"}'
    for (const [accounts, code] of [
      [`{"__proto__":{"polluted":${pick}}}`, 400],
      [`{"constructor":{"prototype":${pick}}}`, 400],
      [`{"prototype":{"polluted":${pick}}}`, 400],
      [`{"roam":{"__proto__":${pick}}}`, 400],
      [`{"roam":{"constructor":${pick}}}`, 400],
      [`{"other":{"polluted":${pick}}}`, 409],
      [`{"toString":{"polluted":${pick}}}`, 409],
    ] as const) {
      const r = await server!.inject({
        method: 'POST',
        url: '/api/silos/submissions/roam/approve',
        headers: OWNER,
        payload: `{"digest":"${digest}","producers":[],"start":true,"accounts":${accounts}}`,
      })
      expect(r.statusCode, accounts).toBe(code)
    }
    expect(Object.keys(Object.prototype)).toEqual([])
    expect(({} as Json).polluted).toBeUndefined()
    expect(b.operator!.get('roam')).toBeNull() // nothing was approved
    const added = await approve({ start: true })
    expect(added.statusCode).toBe(200)
    expect(added.json().apps).toEqual([expect.objectContaining({ id: ID_, app: 'roam', started: true })])
    await b.e.settled(ID_)
    expect(host.spawns).toHaveLength(1)
    expect(b.e.get(ID_)!.state).toBe('running')
    expect(b.events()).toContain('start-instance')
    // newly added: it updates by itself
    expect(b.operator!.instanceSwitch('roam', ID_)).toBe('auto')

    // the owner pins it; approving a newer version of its silo leaves that as it is
    b.e.setSwitch(ID_, 'pinned')
    const newer = { ...b.manifest, metadata: { ...(b.manifest.metadata as Json), version: '99.0.0' } }
    expect((await post('/api/silos/submissions', { manifest: newer })).statusCode).toBe(201)
    expect((await post('/api/silos/submissions/roam/approve', { digest: await digestOf(), producers: [] })).statusCode).toBe(200)
    expect(b.operator!.instanceSwitch('roam', ID_)).toBe('pinned')
    expect(b.e.switchOf({ silo: 'roam', id: ID_ })).toBe('pinned')
  })

  it("the deploy's declared apps: added once at the first start as the gesture adds them, only apps Silos ships, never again after the owner's word", async () => {
    const b = await boot({ installer: true })
    const ID_ = 'roam~roam~this-machine'
    const dataDir = join(base, 'data')
    const said: string[] = []
    const add = (id: string) => server!.addDeclaredApp!(id)
    // a Silos that is not at its first start acts on nothing, and says so
    const late = declaredApps({ dataDir, value: 'roam', fresh: false })
    expect(late.pending).toEqual([])
    expect(late.note).toContain('roam')
    // no manifest, address or path is an id
    const first = declaredApps({ dataDir, value: ' Roam,, nope https://example.com/x.silo.json ', fresh: true })
    expect(first.pending).toEqual(['roam', 'nope', 'https://example.com/x.silo.json'])
    // cut short before anything was added: the next start finishes it only while the variable still names it
    expect(declaredApps({ dataDir, value: undefined, fresh: false }).pending).toEqual([])
    expect(declaredApps({ dataDir, value: 'roam', fresh: false }).pending).toEqual(['roam'])
    await addDeclaredApps(first, add, (line) => said.push(line))
    await b.e.settled(ID_)
    expect(host.spawns).toHaveLength(1)
    expect(b.e.get(ID_)!.state).toBe('running')
    expect(b.operator!.instanceSwitch('roam', ID_)).toBe('auto')
    expect(said.filter((l) => l.includes('refused'))).toHaveLength(2)
    expect(said.join('\n')).toContain('not an app Silos ships')
    expect(b.operator!.list().map((o) => o.id)).toEqual(['roam'])

    // the owner retires it: a restart with the same variable adds nothing, and asked again it is left as it is
    expect((await verb('retire-instance')).statusCode).toBe(200)
    await b.e.settled(ID_)
    expect(declaredApps({ dataDir, value: 'roam,nope', fresh: false }).pending).toEqual([])
    expect((await add('roam')).state).toBe('kept')
    expect(b.e.get(ID_)!.state).toBe('retired')
    // …nor after an uninstall
    expect((await server!.inject({ method: 'POST', url: '/api/silos/roam/uninstall', headers: { 'x-token': TOKEN } })).statusCode).toBe(200)
    expect((await add('roam')).state).toBe('kept')
    expect(host.spawns).toHaveLength(1)
  })

  it("the upgrade switch is the owner's: an agent bearer never moves it, the owner does, on an instance of that silo only", async () => {
    const b = await boot()
    const set = (upgrades: string, headers: Record<string, string> = OWNER, key = 'platform/roam~roam~this-machine') =>
      server!.inject({ method: 'POST', url: '/api/silos/roam/record/upgrades', headers, payload: JSON.stringify({ key, upgrades }) })
    expect((await set('manual', { authorization: `Bearer ${b.tokens.tokenFor('builder')}`, 'content-type': 'application/json' })).statusCode).toBe(403)
    expect(b.e.switchOf({ silo: 'roam', id: 'roam~roam~this-machine' })).toBe('auto')
    expect((await set('manual')).statusCode).toBe(200)
    expect((await set('auto')).statusCode).toBe(200)
    expect(b.e.switchOf({ silo: 'roam', id: 'roam~roam~this-machine' })).toBe('auto')
    expect((await set('sideways')).statusCode).toBe(400)
    expect((await set('pinned', OWNER, 'platform/other~roam~this-machine')).statusCode).toBe(404)
    // what a pending app's engines could run on is the owner's to read too
    expect(
      (
        await server!.inject({
          method: 'GET',
          url: '/api/silos/submissions/roam/engines',
          headers: { authorization: `Bearer ${b.tokens.tokenFor('builder')}` },
        })
      ).statusCode,
    ).toBe(403)
    expect((await server!.inject({ method: 'GET', url: '/api/silos/submissions/nothing-pending/engines', headers: OWNER })).statusCode).toBe(404)
  })
})

describe("what the owner consents to: the dialog's steps and secrets", () => {
  const REF = join(import.meta.dirname, '..', '..', 'docs', 'standard', 'reference', 'roam.silo.json')
  it("every step of every target as written, argv whole; a target's credential goes to that target alone, never to the app nor to another target", () => {
    const m = JSON.parse(readFileSync(REF, 'utf8')) as Json
    const [roam] = appsDialog(m.spec as Json)
    const machine = roam!.targets.find((t) => t.target === 'this-machine')!
    const railway = roam!.targets.find((t) => t.target === 'railway')!
    expect(machine.steps.find((s) => s.step === 'run')!.says).toBe('pi-roam server --dir {data}/roam --port {port}')
    expect(railway.steps.filter((s) => s.step === 'env').map((s) => s.says)).toEqual([
      'ROAM_VERSION = {version}',
      'ROAM_PUBLIC_HOST = {host}',
      'ROAM_PRINT_LINK = 1',
    ])
    expect(railway.steps.find((s) => s.step === 'image')!.says).toBe((((m.spec as Json).apps as Json[])[0]!.targets as Json).railway!.image)
    expect(machine.secrets.map((x) => [x.name, x.optional])).toEqual([['ROAM_PROVIDER_KEY', true]])
    expect(railway.secrets.map((x) => [x.name, x.optional, /never handed/.test(x.goes)])).toEqual([
      ['RAILWAY_TOKEN', false, true],
      ['ROAM_PROVIDER_KEY', true, false],
    ])
    expect(railway.keepsBilling).toBeTruthy()
    expect(machine.keepsBilling).toBeUndefined()
  })

  it('an uninstall names each live instance and where its data stays; one never started is not retired', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    expect(e.retiresAt('notes-silo')).toEqual([])
    await e.start(ID)
    await e.settled(ID)
    expect(e.retiresAt('notes-silo')).toEqual([
      { id: ID, name: e.get(ID)!.name, where: 'this machine', data: join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'data') },
    ])
  })
})

describe('versions: the upstream, the switch, upgrade and rollback', () => {
  const DAY = 24 * 60 * 60_000
  const rec = (e: InstanceRecords): Json => served(e)
  // the tests of the upgrade path start from `manual` and move the switch
  async function running(e: InstanceRecords): Promise<void> {
    e.approved('notes-silo', current)
    e.setSwitch(ID, 'manual')
    await e.start(ID)
    await e.settled(ID)
    expect(e.get(ID)!.state).toBe('running')
  }

  it("the line is honoured: the publisher's latest when inside the line, else the newest stable of the line — asked anonymously at the registry the installs use", async () => {
    const doc = { 'dist-tags': { latest: '3.0.0' }, versions: { '1.9.0': {}, '2.4.1': {}, '2.5.0': {}, '2.6.0-beta.1': {}, '3.0.0': {} } }
    expect(upstreamNewest(doc, '2')).toBe('2.5.0')
    expect(upstreamNewest(doc)).toBe('3.0.0')
    expect(upstreamNewest({ ...doc, 'dist-tags': { latest: '2.4.1' } }, '2')).toBe('2.4.1') // a backport published later is not «newer»
    expect(upstreamNewest(doc, '2.4')).toBe('2.4.1')
    expect(upstreamNewest(doc, '4')).toBeNull()
    const asked: Array<{ url: string; headers: unknown }> = []
    const m = linuxMachine({
      runtimesDir: join(base, 'rt'),
      cacheDir: join(base, 'cache'),
      registry: 'http://127.0.0.1:4873',
      fetch: (async (url: string, init?: { headers?: unknown }) => {
        asked.push({ url, headers: init?.headers })
        return new Response(JSON.stringify(doc))
      }) as unknown as typeof fetch,
    })
    expect(await m.newest('@example/notes', '2')).toBe('2.5.0')
    expect(asked).toEqual([{ url: 'http://127.0.0.1:4873/@example%2fnotes', headers: { accept: 'application/vnd.npm.install-v1+json' } }])
  })

  it('upstreams are asked at most once a day, never when the check is off; a newer release raises the manual row and moves nothing', async () => {
    const e = engine()
    await running(e)
    host.latest = '2.5.0'
    await e.tick()
    await e.tick()
    expect(host.asked).toBe(2) // the start's own read, then one check
    expect(rec(e)).toMatchObject({ availableVersion: '2.5.0', upgrades: 'manual', upgradable: true })
    expect(instanceRow(rec(e))).toMatchObject({ text: 'Notes 2.5.0 available', why: 'available' })
    expect(host.installs).toEqual(['example-notes@2.4.1'])
    host.clock += DAY
    await e.tick()
    expect(host.asked).toBe(3)
    const off = new InstanceRecords({ ...(e as unknown as { o: object }).o, upstreamCheck: false } as never)
    host.clock += DAY
    await off.tick()
    expect(host.asked).toBe(3)
  })

  it('pinned never moves and raises no row', async () => {
    const e = engine()
    await running(e)
    expect(e.setSwitch(ID, 'pinned').ok).toBe(true)
    host.latest = '2.5.0'
    for (let i = 0; i < 3; i++) {
      await e.tick()
      await e.settled(ID)
      host.clock += DAY
    }
    expect(e.get(ID)).toMatchObject({ version: '2.4.1', availableVersion: '2.5.0', state: 'running' })
    expect(host.installs).toEqual(['example-notes@2.4.1'])
    expect(instanceRow(rec(e))).toBeNull()
    expect(e.setSwitch(ID, 'sideways').ok).toBe(false)
  })

  it('auto upgrades: the new release installed beside the old, the old stopped, the new started over the same data; the old kept as previous', async () => {
    const e = engine()
    await running(e)
    e.setSwitch(ID, 'auto')
    host.latest = '2.5.0'
    const oldPid = e.get(ID)!.pid!
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.5.0', previousVersion: '2.4.1', lastUpgrade: 'ok' })
    expect(e.get(ID)!.availableVersion).toBeUndefined()
    expect(host.installs).toEqual(['example-notes@2.4.1', 'example-notes@2.5.0'])
    expect(host.signals[0]).toEqual([oldPid, 'SIGTERM'])
    const newest = host.spawns.at(-1)!
    expect(newest.args.slice(-1)).toEqual(['2.5.0'])
    expect(newest.cwd).toBe(host.spawns[0]!.cwd)
    const releases = join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'releases')
    expect(readdirSync(releases).sort()).toEqual(['2.4.1', '2.5.0'])
    expect(rec(e)).toMatchObject({ revertible: true })
    expect(instanceRow(rec(e))).toBeNull()
  })

  it('an upgrade that does not answer goes back to the previous release, says so once, and the switch never tries that release again', async () => {
    const e = engine()
    await running(e)
    e.setSwitch(ID, 'auto')
    host.latest = '2.5.0'
    host.bad.add('2.5.0')
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1', failedVersion: '2.5.0', lastUpgrade: 'rolled-back', availableVersion: '2.5.0' })
    expect(host.spawns.map((x) => x.args.at(-1))).toEqual(['2.4.1', '2.5.0', '2.4.1'])
    expect(told).toHaveLength(1)
    expect(told[0]!.text).toContain('put 2.4.1 back')
    expect(told[0]!.text).not.toContain(KEY)
    expect(instanceRow(rec(e))).toMatchObject({ text: "Notes's update to 2.5.0 did not come up — back on 2.4.1", why: 'rolled-back' })
    const spawns = host.spawns.length
    for (let i = 0; i < 3; i++) {
      host.clock += DAY
      await e.tick()
      await e.settled(ID)
    }
    expect(host.spawns.length).toBe(spawns)
    expect(told).toHaveLength(1)
    expect((await e.upgrade(ID, 'silos')).ok).toBe(false)
    // a newer release than the failed one is tried
    host.latest = '2.5.1'
    host.clock += DAY
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ version: '2.5.1', previousVersion: '2.4.1', lastUpgrade: 'ok' })
  })

  it("the owner's rollback returns the previous release over the same data and pins it there", async () => {
    const e = engine()
    await running(e)
    host.latest = '2.5.0'
    await e.tick()
    expect((await e.upgrade(ID)).ok).toBe(true)
    await e.settled(ID)
    expect(e.get(ID)!.version).toBe('2.5.0')
    expect((await e.rollback(ID)).ok).toBe(true)
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1', upgrades: 'pinned', availableVersion: '2.5.0' })
    expect(e.get(ID)!.previousVersion).toBeUndefined()
    expect(e.switchOf({ silo: 'notes-silo', id: ID })).toBe('pinned')
    expect(host.spawns.at(-1)!.cwd).toBe(host.spawns[0]!.cwd)
    expect((await e.rollback(ID)).ok).toBe(false)
    host.clock += DAY
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)!.version).toBe('2.4.1')
  })

  it('a stopped instance is neither started nor upgraded by the kernel, whatever its switch', async () => {
    const e = engine()
    await running(e)
    e.setSwitch(ID, 'auto')
    await e.stop(ID)
    host.latest = '2.5.0'
    host.clock += DAY
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'stopped', version: '2.4.1' })
    expect(host.installs).toEqual(['example-notes@2.4.1'])
  })
})

// An app its publisher releases on GitHub, which starts the engines of the
// kernel: the files named are the only ones laid, each against the checksum
// GitHub publishes; the engine reaches it unmodified, on the account the
// OWNER picked and no other.
describe("an app from GitHub releases that starts the kernel's engines", () => {
  const tracker = (over: Json = {}): Json => ({
    id: 'tracker',
    name: 'Tracker',
    upstream: { github: 'example/tracker', line: '3' },
    targets: {
      'this-machine': {
        install: {
          release: {
            'linux-x64': [
              { asset: 'tracker-{version}-x64.tar.gz', take: 'tracker-{version}', into: 'server' },
              { asset: 'tracker_{version}_amd64.deb', take: 'opt/tracker/web', into: 'web' },
            ],
          },
          bins: { trackerd: 'server/main.js', tracker: 'server/cli.js' },
          node: '26.1',
        },
        run: { command: 'trackerd', args: ['--port', '{port}', '--web', '{release}/web'], env: { TRACKER_HOME: '{data}', TRACKER_QUIET: '1' } },
        engines: ['fake-engine'],
        port: 'http',
        health: { http: '/healthz' },
        data: 'keep',
        signin: { from: 'output', match: '/t/#\\S+', mint: { command: 'tracker', args: ['pair', '--address', '{origin}/t/'] } },
        door: { mount: '/t/', page: '/t/index.html' },
        ...over,
      },
    },
  })
  const TID = 'notes-silo~tracker~this-machine'
  const MACHINES = {
    command: 'tracker',
    args: ['host', 'list', '--json'],
    list: 'result.hosts',
    name: 'name',
    kind: 'kind',
    state: 'link.status',
    here: { at: 'kind', is: 'local' },
  }
  const issues = (over: Json): string =>
    validateSilo({ ...manifest([tracker(over)]), spec: { apps: [tracker(over)], kinds: {}, sources: [] } }, { kernelSegments: new Set(['api']) })
      .errors.map((e) => e.message)
      .join('\n')
  const inst = (v: Json): Json => ({ ...(((tracker().targets as Json)['this-machine'] as Json).install as Json), ...v })

  it('the manifest names files, scripts and variables — never a path out, a name the kernel sets, or an account', () => {
    expect(issues({})).not.toMatch(/release|bins|env|engines|mount|origin/)
    expect(issues({ home: 'apart', projects: { into: 'work/projects' } })).toBe(issues({}))
    expect(issues({ machines: MACHINES })).toBe(issues({}))
    expect(issues({ machines: { command: 'tracker', name: 'name' } })).toBe(issues({}))
    for (const [over, says] of [
      [{ install: inst({ release: { 'linux-x64': [{ asset: 'a.tar.gz', take: '../etc', into: 'server' }] } }) }, /take/],
      [{ install: inst({ release: { 'linux-x64': [{ asset: 'a.tar.gz', take: '--to-command=sh', into: 'server' }] } }) }, /take/],
      [{ install: inst({ release: { 'linux-x64': [{ asset: 'a.tar.gz', take: 'x/-y', into: 'server' }] } }) }, /take/],
      [{ install: inst({ release: { 'linux-x64': [{ asset: 'a.zip', into: 'server' }] } }) }, /asset/],
      [{ install: inst({ release: { 'plan9-x64': [{ asset: 'a.tar.gz', into: 'server' }] } }) }, /plan9-x64/],
      [{ install: inst({ bins: { trackerd: '../../bin/sh.js' } }) }, /bins/],
      [{ install: { npm: '{upstream}@{version}', node: '26.1' } }, /release/],
      [{ run: { command: 'trackerd', args: [], env: { PATH: '/x' } } }, /PATH/],
      [{ run: { command: 'trackerd', args: [], env: { NODE_OPTIONS: '--require=/x' } } }, /NODE_OPTIONS/],
      [{ run: { command: 'trackerd', args: [], env: { A: '{data}/{port}' } } }, /never a mix/],
      [{ run: { command: 'trackerd', args: ['{origin}'] } }, /origin/],
      [{ run: { command: 'node', args: [] } }, /node/],
      [{ engines: [{ id: 'fake-engine', account: 'account:work' }] }, /engines/],
      [{ door: { mount: '/t/', prefixes: ['/u/'], page: '/t/' } }, /mount/],
      [{ door: { mount: '/api/', page: '/api/' } }, /api/],
      [{ home: 'shared' }, /home is "apart"/],
      [{ home: true }, /home is "apart"/],
      [{ projects: { into: 'projects' } }, /declare home/],
      [{ home: 'apart', projects: { into: 'projects', only: ['/home/user/app'] } }, /no key only/],
      ...['/home/user', '../up', 'a/../b', '.hidden', 'a/.b', ''].map((into): [Json, RegExp] => [
        { home: 'apart', projects: { into } },
        /into is a relative path/,
      ]),
      [{ home: 'apart', projects: { into: 'work' }, providers: { format: 'pi-models', into: 'home/work/models.json' } }, /share a place/],
      [{ home: 'apart', add: [{ npm: 'example-plugin@1.2.0', into: 'home' }] }, /is the app's home/],
      [{ machines: { ...MACHINES, command: 'node' } }, /install\.bins/],
      [{ machines: { ...MACHINES, args: ['--dir', '{data}'] } }, /literal/],
      [{ machines: { ...MACHINES, args: ['/etc/passwd'] } }, /names a place/],
      [{ machines: { ...MACHINES, args: 'list --json' } }, /args is a list/],
      [{ machines: { ...MACHINES, env: { A: '1' } } }, /no key env/],
      [{ machines: { command: 'tracker', list: 'result.hosts' } }, /name is where/],
      ...['result..hosts', 'hosts[0]', '$.hosts', 'a b', '', 'a.b.c.d.e.f.g.h.i', 7].map((list): [Json, RegExp] => [
        { machines: { ...MACHINES, list } },
        /list is where/,
      ]),
      [{ machines: { ...MACHINES, here: 'local' } }, /here is \{at, is\}/],
      [{ machines: { ...MACHINES, here: { at: 'kind', is: true } } }, /is is the text/],
    ] as Array<[Json, RegExp]>)
      expect(issues(over), JSON.stringify(over)).toMatch(says)
  })

  function hosted(): void {
    current = manifest([tracker()])
    host.latest = '3.2.0'
    Object.assign(host, {
      layRelease: async (o: { repo: string; version: string; assets: Array<{ asset: string; into: string }>; dir: string }) => {
        host.installs.push(`${o.repo}@${o.version}:${o.assets.map((a) => a.asset).join('+')}`)
        mkdirSync(join(o.dir, 'server'), { recursive: true })
        mkdirSync(join(o.dir, 'web'), { recursive: true })
        for (const f of ['main.js', 'cli.js']) writeFileSync(join(o.dir, 'server', f), '')
        return { ok: true as const }
      },
    })
    mkdirSync(join(base, 'bin'), { recursive: true })
    writeFileSync(join(base, 'bin', 'fake'), STUB, { mode: 0o755 })
    engines = [
      {
        id: 'fake-engine',
        label: 'Fake',
        command: 'fake',
        path: join(base, 'bin', 'fake'),
        appChoice: ['FAKE_CONFIG_DIR'],
        accounts: [
          { id: 'account:work', label: 'Work', env: { FAKE_CONFIG_DIR: '/home/user/accounts/work' } },
          { id: 'gateway', label: 'Gateway', env: { FAKE_BASE_URL: 'https://llm.example.com', FAKE_AUTH_TOKEN: KEY }, key: KEY },
        ],
      },
    ]
  }

  it('the picks of the add gesture are judged before anything is written, and kept on the record a start reads', () => {
    const e = engine()
    hosted()
    const pick = (account: string, engineId = 'fake-engine', app = 'tracker') => ({ [app]: { [engineId]: { account } } })
    expect(e.checkPicks(current, pick('account:work'))).toBeNull()
    expect(e.checkPicks(current, pick('account:gone'))).toMatch(/no longer there/)
    expect(e.checkPicks(current, pick('account:work', 'other-engine'))).toMatch(/does not start/)
    expect(e.checkPicks(current, pick('account:work', 'fake-engine', 'other'))).toMatch(/no app other/)
    e.approved('notes-silo', current)
    expect(e.takePicks('notes-silo', pick('account:work'))).toEqual([{ id: TID, app: 'tracker', name: 'Tracker' }])
    expect(e.get(TID)!.accounts).toEqual({ 'fake-engine': 'account:work' })
    expect(engine().get(TID)!.accounts).toEqual({ 'fake-engine': 'account:work' })
  })

  it('a release the kernel fetches says its bytes of the total, written in steps and never past it; a fetch cut by a stop says nothing', async () => {
    const e = engine()
    hosted()
    const told: number[] = []
    let release!: () => void
    const held = new Promise<void>((r) => {
      release = r
    })
    let late: ((done: number, total: number) => void) | undefined
    Object.assign(host, {
      layRelease: async (o: { onProgress?: (done: number, total: number) => void }) => {
        late = o.onProgress
        for (let done = 1; done <= 1000; done++) {
          o.onProgress!(done, 1000)
          const v = e.get(TID)!.stageDone!
          if (v !== told.at(-1)) told.push(v)
        }
        o.onProgress!(5000, 1000)
        expect(e.get(TID)).toMatchObject({ stage: 'download', stageDone: 1000, stageTotal: 1000 })
        await held
        return { ok: false as const, output: 'cut' }
      },
    })
    e.approved('notes-silo', current)
    expect((await e.start(TID)).ok).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(told.length).toBeLessThanOrEqual(21)
    const stopping = e.stop(TID)
    release()
    await stopping
    late!(10, 1000)
    expect(e.get(TID)).toMatchObject({ state: 'stopped' })
    expect(served(e, TID)).not.toHaveProperty('stage')
    expect(served(e, TID)).not.toHaveProperty('stageDone')
  })

  // the engine as the app finds it, run with what the environment of a launch adds
  const STUB = `#!/bin/sh
printf 'dir=%s\\nurl=%s\\nkey=%s\\n' "$FAKE_CONFIG_DIR" "$FAKE_BASE_URL" "$FAKE_AUTH_TOKEN"
[ -z "$FAKE_MODEL" ] || printf 'model=%s\\n' "$FAKE_MODEL"
for a in "$@"; do printf 'arg=%s\\n' "$a"; done
`
  const launched = (data: string, args: string[] = [], env: Record<string, string> = {}): string[] => {
    const ran = spawnSync(join(data, '.silos', 'bin', 'fake'), args, { env: { PATH: '/usr/bin:/bin', ...env }, encoding: 'utf8' })
    expect([ran.status, ran.stderr]).toEqual([0, ''])
    return ran.stdout.split('\n').slice(0, -1)
  }
  const choiceOf = (data: string): string => join(choicesDir(data), 'fake-engine.env')

  it("start lays the release's named files and runs its declared script; the engine is at the head of PATH, on no account until the owner picks one", async () => {
    hosted()
    const e = engine()
    e.approved('notes-silo', current)
    expect(await e.start(TID)).toMatchObject({ ok: true })
    await e.settled(TID)
    expect(host.installs).toEqual(['example/tracker@3.2.0:tracker-3.2.0-x64.tar.gz+tracker_3.2.0_amd64.deb'])
    const first = host.spawns[0]!
    const release = join(base, 'apps', 'notes-silo', 'tracker', 'this-machine', 'releases', '3.2.0')
    expect(first.script).toBe(join(release, 'server', 'main.js'))
    expect(first.args).toEqual(['--port', '41820', '--web', join(release, 'web')])
    expect(first.env).toMatchObject({ TRACKER_HOME: first.cwd, TRACKER_QUIET: '1', GIT_CONFIG_GLOBAL: '/home/user/.gitconfig' })
    expect(first.env.PATH!.split(':')[0]).toBe(join(first.cwd, '.silos', 'bin'))
    const data = first.cwd
    const on = {
      nothing: ['dir=', 'url=', 'key='],
      work: ['dir=/home/user/accounts/work', 'url=', 'key='],
      gateway: ['dir=', 'url=https://llm.example.com', `key=${KEY}`],
    }
    expect(launched(data)).toEqual(on.nothing)
    expect(existsSync(choiceOf(data))).toBe(false)
    expect(e.engineAccounts(TID)).toEqual([
      {
        engine: 'fake-engine',
        label: 'Fake',
        installed: true,
        runsOn: [],
        options: [
          { id: 'account:work', label: 'Work' },
          { id: 'gateway', label: 'Gateway', handsKey: true },
        ],
      },
    ])

    // an account that is not one of the owner's to give is refused
    expect(e.setAccount(TID, 'fake-engine', 'account:stranger')).toMatchObject({ ok: false, code: 409 })
    expect(e.setAccount(TID, 'other-engine', 'account:work')).toMatchObject({ ok: false, code: 409 })
    // each pick reaches the engine's next launch, and the app that runs is not touched
    const signals = host.signals.length
    expect(await e.giveAccount(TID, 'fake-engine', 'account:work')).toMatchObject({ ok: true })
    expect(launched(data)).toEqual(on.work)
    expect(served(e, TID)).not.toHaveProperty('accounts')
    // what an earlier choice left in the app's inherited environment does not ride along with this one
    expect(launched(data, [], { FAKE_BASE_URL: 'https://stale.example.com', FAKE_AUTH_TOKEN: 'stale' })).toEqual(on.work)
    // a keyed provider hands its address and key: in a private file alone, never served
    expect(await e.giveAccount(TID, 'fake-engine', 'gateway')).toMatchObject({ ok: true })
    expect(launched(data)).toEqual(on.gateway)
    expect(statSync(choiceOf(data)).mode & 0o777).toBe(0o600)
    expect(readdirSync(choicesDir(data))).toEqual(['fake-engine.env'])
    expect(JSON.stringify([e.records('notes-silo'), e.given(), e.engineAccounts(TID)])).not.toContain(KEY)
    expect(await e.giveAccount(TID, 'fake-engine', null)).toMatchObject({ ok: true })
    expect(launched(data)).toEqual(on.nothing)
    expect(existsSync(choiceOf(data))).toBe(false)
    expect(await e.giveAccount(TID, 'fake-engine', 'gateway')).toMatchObject({ ok: true })
    expect(host.spawns).toHaveLength(1)
    expect(host.signals).toHaveLength(signals)
    expect(served(e, TID).state).toBe('running')

    // a kernel that takes a running app back lays today's launcher over what an earlier one left (a link), without touching the app
    const bin = join(data, '.silos', 'bin', 'fake')
    rmSync(bin)
    symlinkSync(join(base, 'bin', 'fake'), bin)
    e.relayEngines()
    expect(lstatSync(bin).isSymbolicLink()).toBe(false)
    expect(launched(data)).toEqual(on.gateway)
    expect(host.spawns).toHaveLength(1)
    // a provider changed in Settings: its new key reaches the next launch without a pick; one that is gone is taken away with its choice
    const gw = engines[0]!.accounts.find((x) => x.id === 'gateway')!
    const had = { env: gw.env, all: engines[0]!.accounts }
    gw.env = { ...gw.env, FAKE_AUTH_TOKEN: 'sk-replaced-0123456789' }
    e.refreshChoices()
    expect(readFileSync(choiceOf(data), 'utf8')).toContain('sk-replaced-0123456789')
    engines[0]!.accounts = had.all.filter((x) => x.id !== 'gateway')
    e.refreshChoices()
    expect(existsSync(choiceOf(data))).toBe(false)
    expect(e.engineAccounts(TID)[0]!.runsOn).toEqual([])
    gw.env = had.env
    engines[0]!.accounts = had.all
    expect(await e.giveAccount(TID, 'fake-engine', 'gateway')).toMatchObject({ ok: true })
    expect(host.spawns).toHaveLength(1)
    // a start writes it again from the record; the app's own environment holds none of it, and its log masks the key
    await e.stop(TID)
    rmSync(join(data, '.silos'), { recursive: true })
    await e.start(TID)
    await e.settled(TID)
    expect(launched(data)).toEqual(on.gateway)
    expect(Object.keys(host.spawns.at(-1)!.env).filter((k) => k.startsWith('FAKE_'))).toEqual([])
    expect(JSON.stringify(host.spawns.at(-1)!.env)).not.toContain(KEY)
    expect(host.spawns.at(-1)!).toMatchObject({ masks: [{ name: 'provider key', value: KEY }], choices: choicesDir(data) })
    // a key an agent may still run on is masked after the owner picked another
    expect(await e.giveAccount(TID, 'fake-engine', 'account:work')).toMatchObject({ ok: true })
    await e.stop(TID)
    host.answers = false
    host.pending.push(`refused ${KEY}`)
    await e.start(TID)
    await e.settled(TID)
    expect(served(e, TID)).toMatchObject({ state: 'failed', why: expect.stringContaining('refused [provider key]') })
    host.answers = true
    await e.start(TID)
    await e.settled(TID)
    // who reaches its door is the owner's switch: closed until they open it, never served as a field
    expect(e.reachOf(TID)).toBe('owner')
    expect(e.doorApps().find((d) => d.id === TID)).not.toHaveProperty('open')
    expect(e.setReach(TID, 'everyone')).toMatchObject({ ok: false, code: 400 })
    expect(e.setReach(TID, 'app').ok).toBe(true)
    expect(e.doorApps().find((d) => d.id === TID)).toMatchObject({ open: true })
    expect(
      new InstanceRecords({
        file: join(base, 'silos', 'kernel', 'instance', 'instances.json'),
        appsDir: join(base, 'apps'),
        trashDir: join(base, 'trash'),
        hosts: { 'this-machine': host },
        appsOf: () => (current.spec as Json).apps as Json[],
        secret: () => null,
        now: () => host.clock,
      }).reachOf(TID),
    ).toBe('app')
    expect(served(e, TID)).not.toHaveProperty('reach')
    // opened to anyone, then retired: added again it is behind the sign-in
    await e.retire(TID)
    expect(e.reachOf(TID)).toBe('owner')
    await e.start(TID)
    await e.settled(TID)
    expect(e.doorApps().find((d) => d.id === TID)).not.toHaveProperty('open')
    // what it was given, said by label and name — never a value
    vault.NOTES_KEY = KEY
    const given = e.given().find((g) => g.id === TID)!
    expect(given).toMatchObject({
      name: 'Tracker',
      state: 'running',
      door: true,
      reach: 'owner',
      engines: [{ engine: 'fake-engine', runsOn: [{ account: 'account:work', label: 'Work' }] }],
      providers: null,
    })
    expect(JSON.stringify(e.given())).not.toContain('/home/user/accounts/work')
    // an account that is gone since is not handed
    engines[0]!.accounts = []
    expect(e.engineAccounts(TID)[0]).toMatchObject({ runsOn: [], options: [] })
    await e.stop(TID)
    await e.start(TID)
    await e.settled(TID)
    expect(launched(data)).toEqual(on.nothing)

    // mint: the link is asked for the address the owner is at
    host.onceAnswer = { ok: true, output: 'open https://silos.example.com/t/#tok-1', stdout: '' }
    expect(await e.signin(TID, { local: false, origin: 'https://silos.example.com' })).toMatchObject({ ok: true, value: { url: '/t/#tok-1' } })
    expect(host.onces.at(-1)).toMatchObject({ script: join(release, 'server', 'cli.js'), args: ['pair', '--address', 'https://silos.example.com/t/'] })
  })

  it("the owner picks which of a provider's models an app's engine runs on: one it lists, its first until then; a login says whether it stands", async () => {
    hosted()
    const gw = {
      id: 'gateway',
      label: 'Gateway',
      env: { FAKE_AUTH_TOKEN: KEY, FAKE_MODEL: 'model-a' },
      key: KEY,
      models: ['model-a', 'model-b'],
      on: (m: string) => ({ env: { FAKE_AUTH_TOKEN: KEY, FAKE_MODEL: m } }),
    }
    engines[0]!.accounts = [engines[0]!.accounts[0]!, gw]
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const data = host.spawns[0]!.cwd
    const on = (): unknown => e.engineAccounts(TID)[0]!.runsOn
    const model = (): string | undefined => launched(data).find((l) => l.startsWith('model='))
    expect(await e.giveAccount(TID, 'fake-engine', 'gateway')).toMatchObject({ ok: true })
    expect([on(), model()]).toEqual([[{ account: 'gateway', label: 'Gateway', model: 'model-a' }], 'model=model-a'])
    // a model it does not list, or one for an account that has none: refused, nothing moves
    for (const [account, m] of [
      ['gateway', 'model-z'],
      ['account:work', 'model-a'],
      [null, 'model-a'],
    ] as const)
      expect(await e.giveAccount(TID, 'fake-engine', account, m)).toMatchObject({ ok: false, code: 409 })
    expect(model()).toBe('model=model-a')
    expect(await e.giveAccount(TID, 'fake-engine', 'gateway', 'model-b')).toMatchObject({ ok: true, value: { says: expect.stringContaining('next agent') } })
    expect([on(), model()]).toEqual([[{ account: 'gateway', label: 'Gateway', model: 'model-b' }], 'model=model-b'])
    expect(served(e, TID)).not.toHaveProperty('models')
    // it outlives a start, and another list falls back to that list's first
    await e.stop(TID)
    rmSync(join(data, '.silos'), { recursive: true })
    await e.start(TID)
    await e.settled(TID)
    expect(model()).toBe('model=model-b')
    Object.assign(gw, { models: ['model-c'], env: { ...gw.env, FAKE_MODEL: 'model-c' } })
    e.refreshChoices()
    expect([on(), model()]).toEqual([[{ account: 'gateway', label: 'Gateway', model: 'model-c' }], 'model=model-c'])
    // the pick goes with the account
    Object.assign(gw, { models: ['model-a', 'model-b'], env: { ...gw.env, FAKE_MODEL: 'model-a' } })
    await e.giveAccount(TID, 'fake-engine', 'account:work')
    await e.giveAccount(TID, 'fake-engine', 'gateway')
    expect(model()).toBe('model=model-a')
    // a login that ended is said on the option and on what runs on it; a key has none; nothing answered = nothing said
    expect(JSON.stringify(e.engineAccounts(TID))).not.toContain('login')
    logins = async () => ({ 'account:work': 'signed-out' })
    await e.giveAccount(TID, 'fake-engine', 'account:work')
    await e.readLogins()
    expect(e.engineAccounts(TID)[0]).toMatchObject({
      runsOn: [{ account: 'account:work', login: 'signed-out' }],
      options: [
        { id: 'account:work', login: 'signed-out' },
        { id: 'gateway', models: ['model-a', 'model-b'] },
      ],
    })
    expect(e.engineAccounts(TID)[0]!.options[1]).not.toHaveProperty('login')
    expect(e.given().find((g) => g.id === TID)!.engines[0]!.runsOn).toEqual([{ account: 'account:work', label: 'Work', login: 'signed-out' }])
    expect(JSON.stringify([e.given(), e.engineAccounts(TID), e.records('notes-silo')])).not.toContain(KEY)
    logins = async () => {
      throw new Error('busy')
    }
    await e.readLogins()
    expect(e.engineAccounts(TID)[0]!.runsOn).toEqual([{ account: 'account:work', label: 'Work' }])
  })

  it('retiring leaves no key in the data it keeps', async () => {
    hosted()
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const data = host.spawns[0]!.cwd
    await e.giveAccount(TID, 'fake-engine', 'gateway')
    expect(existsSync(choiceOf(data))).toBe(true)
    expect((await e.retire(TID)).ok).toBe(true)
    expect(existsSync(data)).toBe(true)
    expect(existsSync(choiceOf(data))).toBe(false)
    expect(e.setAccount(TID, 'fake-engine', 'gateway').ok).toBe(true)
    expect(existsSync(choiceOf(data))).toBe(false)
  })

  it('the launcher: arguments and values arrive as they are, nothing of the file is executed, and an app that chose for itself is left alone', () => {
    hosted()
    const data = join(base, "it's data")
    mkdirSync(data)
    const odd = `a b $HOME \`touch ${base}/ran\` $(touch ${base}/ran) "q" 'q' ; touch ${base}/ran \\n = é  `
    const e: AppEngine = {
      ...engines[0]!,
      accounts: [
        { id: 'odd', label: 'Odd', env: { FAKE_BASE_URL: odd, FAKE_AUTH_TOKEN: KEY }, key: KEY },
        { id: 'two', label: 'Two', env: { FAKE_BASE_URL: 'x\nPATH=/home/user' } },
      ],
    }
    // what an earlier Silos laid was a link; the engine behind it stays as it is
    mkdirSync(join(data, '.silos', 'bin'), { recursive: true })
    symlinkSync(e.path!, join(data, '.silos', 'bin', 'fake'))
    layEngines(data, [e])
    layEngines(data, [e])
    expect(readFileSync(e.path!, 'utf8')).toBe(STUB)
    expect(statSync(join(data, '.silos', 'bin', 'fake')).mode & 0o777).toBe(0o755)
    writeChoice(data, e, 'odd')
    const args = ['--flag', 'two words', '', '--', `say "hi" and 'bye' $HOME; ls *`]
    expect(launched(data, args)).toEqual(['dir=', `url=${odd}`, `key=${KEY}`, ...args.map((a) => `arg=${a}`)])
    expect(launched(data, [], { FAKE_CONFIG_DIR: '/home/user/own' })).toEqual(['dir=/home/user/own', 'url=', 'key='])
    // a name that is not a variable's is skipped; the last line counts without its newline
    writeFileSync(choiceOf(data), `fake_base=x\n9A=x\nA-B=x\n$(touch ${base}/ran)=x\n=x\nno sign\n\nFAKE_AUTH_TOKEN=last`)
    expect(launched(data)).toEqual(['dir=', 'url=', 'key=last'])
    expect(existsSync(join(base, 'ran'))).toBe(false)
    // a value of two lines would name a variable of its own: refused, what was there stays
    expect(() => writeChoice(data, e, 'two')).toThrow(/one line/)
    expect(launched(data)).toEqual(['dir=', 'url=', 'key=last'])
    // a file of the app's own in the launcher's place is not written over
    writeFileSync(join(data, '.silos', 'bin', 'fake'), 'theirs')
    expect(() => layEngines(data, [e])).toThrow(/not Silos' own/)
  })

  it.runIf(process.platform === 'linux').each(['in the choice', 'in a file of the choice'])(
    'the log masks a key the owner picked after the app started, %s',
    async (where) => {
      hosted()
      if (where !== 'in the choice')
        engines[0]!.accounts = [{ id: 'gateway', label: 'Gateway', env: { FAKE_BASE_URL: '{dir}/key-gw' }, files: { 'key-gw': KEY }, key: KEY }]
      const data = join(base, 'data')
      mkdirSync(data)
      const script = join(base, 'talks.cjs')
      writeFileSync(
        script,
        `process.stdin.resume(); console.log('up'); const t = setInterval(() => { if (require('fs').existsSync('go')) { clearInterval(t); console.log('with ${KEY} on https://llm.example.com'); process.exit(0) } }, 20)`,
      )
      const log = join(base, 'log', 'output.log')
      const m = linuxMachine({ runtimesDir: join(base, 'rt'), cacheDir: join(base, 'cache') })
      const p = await m.launch({
        node: process.execPath,
        script,
        args: [],
        cwd: data,
        env: { PATH: '/usr/bin:/bin' },
        log,
        masks: [],
        choices: choicesDir(data),
      })
      const ended = new Promise<void>((done) => {
        p.onExit(() => done())
      })
      writeChoice(data, engines[0]!, 'gateway')
      writeFileSync(join(data, 'go'), '')
      await ended
      await expect.poll(() => readFileSync(log, 'utf8'), { timeout: 10_000 }).toContain('with [provider key] on https://llm.example.com')
      expect(readFileSync(log, 'utf8')).not.toContain(KEY)
    },
  )

  it("what an engine may be given: an account by its place — the machine's own in the operator's home —, a keyed provider by address and key, never an empty key", async () => {
    const { findHarness } = await import('../src/harnesses/registry.js')
    const rules = findHarness('claude-code')!.providers
    const give = (p: ResolvedProvider, model?: string) => rules.accountEnv!(p, '/home/user', model)
    expect(rules.appChoiceEnv).toEqual(['CLAUDE_CONFIG_DIR'])
    expect(give({ id: 'default', kind: 'claude-account', label: 'Claude (this machine)', configDir: null })).toEqual({
      env: { CLAUDE_CONFIG_DIR: '/home/user/.claude' },
    })
    expect(give({ id: 'account:work', kind: 'claude-account', label: 'Claude · work', configDir: '/home/user/accounts/work' })).toEqual({
      env: { CLAUDE_CONFIG_DIR: '/home/user/accounts/work' },
    })
    const keyed = {
      id: 'gw',
      kind: 'anthropic-compatible' as const,
      label: 'Gateway',
      baseUrl: 'https://llm.example.com',
      apiKey: KEY,
      models: ['model-a', 'model-b'],
    }
    const reach = { ANTHROPIC_BASE_URL: 'https://llm.example.com', ANTHROPIC_AUTH_TOKEN: KEY }
    // the engine's own names of a model reach one the provider has: the big ones its main model, the small one its second
    const tiers = (main: string, small: string) => ({
      ANTHROPIC_MODEL: main,
      ANTHROPIC_DEFAULT_OPUS_MODEL: main,
      ANTHROPIC_DEFAULT_SONNET_MODEL: main,
      ANTHROPIC_DEFAULT_FABLE_MODEL: main,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: small,
      ANTHROPIC_SMALL_FAST_MODEL: small,
    })
    expect(give(keyed)).toEqual({ env: { ...reach, ...tiers('model-a', 'model-b') }, key: KEY, models: ['model-a', 'model-b'] })
    expect(give(keyed, 'model-b')!.env).toEqual({ ...reach, ...tiers('model-b', 'model-b') })
    expect(give(keyed, 'model-z')!.env).toEqual({ ...reach, ...tiers('model-a', 'model-b') })
    expect(give({ ...keyed, models: ['model-a'] })!.env).toEqual({ ...reach, ...tiers('model-a', 'model-a') })
    expect(give({ ...keyed, models: [] })).toEqual({ env: reach, key: KEY })
    // …and the launcher clears each of them when the app's engine runs on an account
    const launchers = join(base, 'tiers')
    const given = [{ id: 'gw', label: 'Gateway', ...give(keyed)! }]
    layEngines(launchers, [{ id: 'x', label: 'X', command: 'x', path: '/bin/true', accounts: given }])
    const cleared = /^ {2}unset (.*)$/m.exec(readFileSync(join(launchers, '.silos', 'bin', 'x'), 'utf8'))![1]!.split(' ')
    expect(cleared).toEqual(Object.keys({ ...reach, ...tiers('', '') }).sort())
    expect(give({ ...keyed, apiKey: '' })).toBeNull()
    expect(give({ id: 'n', kind: 'harness-native', label: 'Native', harness: 'opencode', providerId: 'x' } as ResolvedProvider)).toBeNull()
  })

  it("OpenCode for an app: a config file with one provider and its main model, the key in a file of its own; the operator's own login is never given", async () => {
    const { findHarness } = await import('../src/harnesses/registry.js')
    const rules = findHarness('opencode')!.providers
    const give = (p: ResolvedProvider, model?: string) => rules.accountEnv!(p, '/home/user', model)
    const keyed = {
      id: 'gw',
      kind: 'anthropic-compatible' as const,
      label: 'Gateway',
      baseUrl: 'https://llm.example.com',
      apiKey: KEY,
      models: ['model-a', 'vendor/model-b'],
    }
    const read = (p: ResolvedProvider, model?: string): { key: string; config: Json } => {
      const g = give(p, model)!
      const [[keyFile, key], [config, text]] = Object.entries(g.files!) as [[string, string], [string, string]]
      expect(g.env).toEqual({ OPENCODE_CONFIG: `{dir}/${config}` })
      expect(text).not.toContain(KEY)
      expect(text).toContain(`"{file:${keyFile}}"`)
      expect([key, g.key]).toEqual([KEY, KEY])
      return { key: `{file:${keyFile}}`, config: JSON.parse(text) as Json }
    }
    const a = read(keyed)
    expect(a.config).toMatchObject({
      model: 'silos-gw/model-a',
      provider: {
        'silos-gw': {
          npm: '@ai-sdk/anthropic',
          name: 'Gateway',
          options: { baseURL: 'https://llm.example.com/v1', apiKey: a.key },
          models: { 'model-a': { name: 'model-a' }, 'vendor/model-b': { name: 'vendor/model-b' } },
        },
      },
    })
    expect(Object.keys(a.config.provider as Json)).toHaveLength(1)
    expect(give(keyed)!.models).toEqual(['model-a', 'vendor/model-b'])
    expect(read(keyed, 'vendor/model-b').config.model).toBe('silos-gw/vendor/model-b')
    expect(read(keyed, 'model-z').config.model).toBe('silos-gw/model-a')
    expect(read({ ...keyed, models: [] }).config).not.toHaveProperty('model')
    // another provider's key never sits under this one's name
    expect(read({ ...keyed, id: 'gw2' }).key).not.toBe(a.key)
    // a key for a provider of OpenCode's own catalogue
    const own = { id: 'zai', kind: 'harness-provider', label: 'Z', harness: 'opencode', providerId: 'zai', apiKey: KEY } as ResolvedProvider
    const o = read(own)
    expect(o.config.provider).toEqual({ zai: { options: { apiKey: o.key } } })
    // text that OpenCode would read as a file of this machine is never in the config
    const odd = give({ ...keyed, label: 'G {file:/home/user/secret}', models: ['{file:/home/user/secret}', 'model-a'] })!
    expect(Object.values(odd.files!)[1]).not.toContain('{file:/')
    expect(odd.models).toEqual(['model-a'])
    expect(give({ ...keyed, baseUrl: 'https://llm.example.com/{env:HOME}' })).toBeNull()
    expect(give({ ...keyed, apiKey: '' })).toBeNull()
    expect(give({ id: 'n', kind: 'harness-native', label: 'Own', harness: 'opencode', providerId: 'zai' } as ResolvedProvider)).toBeNull()
    expect(give({ id: 'default', kind: 'claude-account', label: 'Claude', configDir: null })).toBeNull()
    expect(give({ ...own, harness: 'pi' } as ResolvedProvider)).toBeNull()
  })

  it("stop and start reach what the app left outside its group — by the HOME the kernel gave it, never another instance's or a stranger's", async () => {
    hosted()
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const home = host.spawns[0]!.cwd
    host.left.set(9001, home)
    host.left.set(9002, home)
    host.stubborn.add(9002)
    host.left.set(9003, '/home/user')
    host.left.set(9004, `${home}-other`)
    expect((await e.stop(TID)).ok).toBe(true)
    expect(host.strayed).toEqual([
      [9001, 'SIGTERM'],
      [9002, 'SIGTERM'],
      [9002, 'SIGKILL'],
    ])
    expect([...host.left.keys()]).toEqual([9003, 9004])
    // one born while it was stopped does not outlive the next start
    host.left.set(9005, home)
    host.strayed = []
    await e.start(TID)
    await e.settled(TID)
    expect(host.strayed).toEqual([[9005, 'SIGTERM']])
    expect(served(e, TID).state).toBe('running')
  })

  it("a home apart: the app's HOME is a folder of its data and nothing else moves; what an update started before it is still found and stopped", async () => {
    hosted()
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const data = host.spawns[0]!.cwd
    const home = join(data, 'home')
    expect(host.spawns[0]!.env.HOME).toBe(data)
    expect(existsSync(home)).toBe(false)
    // the update: what ran with the old home is stopped, the app starts with the new one
    host.left.set(9001, data)
    current = manifest([tracker({ home: 'apart' })])
    e.approved('notes-silo', current)
    await expect.poll(() => host.spawns.length).toBe(2)
    await e.settled(TID)
    expect(host.strayed).toEqual([[9001, 'SIGTERM']])
    const now = host.spawns[1]!
    expect([now.cwd, now.env.HOME, now.env.TRACKER_HOME]).toEqual([data, home, data])
    expect(now.env.PATH!.split(':')[0]).toBe(join(data, '.silos', 'bin'))
    expect(statSync(home).mode & 0o777).toBe(0o700)
    // the command beside it runs in the same home
    host.onceAnswer = { ok: true, output: '/t/#tok-1', stdout: '' }
    expect((await e.signin(TID, { local: true })).ok).toBe(true)
    expect(host.onces[0]!.env.HOME).toBe(home)
    host.left.set(9002, home)
    host.left.set(9003, `${home}/other`)
    host.strayed = []
    expect((await e.stop(TID)).ok).toBe(true)
    expect(host.strayed).toEqual([[9002, 'SIGTERM']])
    // a home that leads out of the data starts nothing
    rmSync(home, { recursive: true })
    mkdirSync(join(base, 'elsewhere'))
    symlinkSync(join(base, 'elsewhere'), home)
    await e.start(TID)
    await e.settled(TID)
    expect(served(e, TID)).toMatchObject({ state: 'failed', why: expect.stringContaining('leads out of its data') })
    expect(host.spawns).toHaveLength(2)
  })

  it('projects: one link per project, two names told apart, following the list while the app runs; nothing it did not lay is touched, there or outside', async () => {
    hosted()
    const at = (...p: string[]): string => {
      const d = join(base, 'work', ...p)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'README'), p.join('/'))
      return d
    }
    const [a, b, c] = [at('one', 'app'), at('two', 'app'), at('site')]
    projects = [a, c, join(base, 'work', 'not-there')]
    current = manifest([tracker({ home: 'apart', projects: { into: 'projects' } })])
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const dir = join(host.spawns[0]!.env.HOME!, 'projects')
    const links = (): Record<string, string> =>
      Object.fromEntries(
        readdirSync(dir)
          .sort()
          .filter((n) => lstatSync(join(dir, n)).isSymbolicLink())
          .map((n) => [n, readlinkSync(join(dir, n))]),
      )
    expect(links()).toEqual({ app: a, site: c })
    // a project of the same name takes the next one, and the first keeps its own
    projects = [b, a, c]
    e.refreshProjects()
    expect(links()).toEqual({ app: a, 'app-2': b, site: c })
    // gone: its link goes, its folder does not
    projects = [b, c]
    e.refreshProjects()
    expect(links()).toEqual({ 'app-2': b, site: c })
    expect(readFileSync(join(a, 'README'), 'utf8')).toBe('one/app')
    // what the app or the user puts there is theirs, a link of their own over ours included
    mkdirSync(join(dir, 'app'))
    writeFileSync(join(dir, 'app', 'mine'), 'x')
    rmSync(join(dir, 'site'))
    symlinkSync('/home/user/other', join(dir, 'site'))
    projects = [a]
    e.refreshProjects()
    expect(links()).toEqual({ 'app-2': a, site: '/home/user/other' })
    expect(readFileSync(join(dir, 'app', 'mine'), 'utf8')).toBe('x')
    // a link taken away comes back at the next start alone
    rmSync(join(dir, 'app-2'))
    e.refreshProjects()
    expect(links()).toEqual({ site: '/home/user/other' })
    await e.stop(TID)
    await e.start(TID)
    await e.settled(TID)
    expect(links()).toEqual({ 'app-2': a, site: '/home/user/other' })
    // a note the app rewrote leads nowhere else
    const note = join(host.spawns[0]!.cwd, '.silos', 'projects.json')
    symlinkSync('/home/user/x', join(base, 'theirs'))
    writeFileSync(note, JSON.stringify({ into: '../../../../..', links: { theirs: '/home/user/x' } }))
    e.refreshProjects()
    await e.stop(TID)
    await e.start(TID)
    await e.settled(TID)
    expect(readlinkSync(join(base, 'theirs'))).toBe('/home/user/x')
    // a folder that leads out is not followed: nothing is laid there, the app runs and its page says so
    const out = join(base, 'outside')
    mkdirSync(out)
    rmSync(dir, { recursive: true })
    symlinkSync(out, dir)
    await e.stop(TID)
    await e.start(TID)
    await e.settled(TID)
    expect(readdirSync(out)).toEqual([])
    expect(served(e, TID)).toMatchObject({ state: 'running', why: expect.stringContaining('leads out of its data') })
    expect(served(e, TID)).not.toHaveProperty('projectsLeft')
    // retired: the data stays, the links into the operator's folders do not
    rmSync(dir)
    await e.stop(TID)
    await e.start(TID)
    await e.settled(TID)
    expect(links()).toEqual({ app: a })
    await e.retire(TID)
    expect(links()).toEqual({})
    expect(readdirSync(a)).toEqual(['README'])
  })

  it("the operator's projects: folders that nest are one, an archived agent's and one that holds the operator's own home are none", () => {
    const agent = (id: string, folder: string | null, over: Json = {}) => ({ id, folder, ...over })
    expect(
      projectFolders(
        [
          agent('builder', '/home/user/shop'),
          agent('writer', '/home/user/shop/docs', { folders: ['/home/user/site/'] }),
          agent('finance', '/home/user/shop-web'),
          agent('old', '/home/user/gone', { archived: true }),
          agent('wide', '/home/user'),
          agent('master', '/home/user/desk'),
          agent('none', null),
          agent('tree', '/home/user/trees/shop-x'),
        ],
        { main: (f) => (f === '/home/user/trees/shop-x' ? '/home/user/shop' : f), never: ['/home/user', '/home/user/.silos'] },
      ),
    ).toEqual(['/home/user/shop', '/home/user/shop-web', '/home/user/site'])
  })

  it("an account that comes as files: private, in the choice's own folder, the key alone in one and in no environment; gone with the choice", async () => {
    hosted()
    const files = (m: string, key = KEY) => ({
      env: { FAKE_BASE_URL: '{dir}/fake.json' },
      files: { 'key-gw': key, 'fake.json': `{"key":"{dir}/key-gw","model":"${m}"}` },
    })
    const gw = { id: 'gateway', label: 'Gateway', ...files('model-a'), key: KEY, models: ['model-a', 'model-b'], on: (m: string) => files(m) }
    const two = {
      id: 'two',
      label: 'Two',
      env: { FAKE_BASE_URL: '{dir}/fake.json' },
      files: { 'key-two': 'sk-two-0123456789', 'fake.json': 'two' },
      key: 'sk-two-0123456789',
    }
    engines[0]!.accounts = [engines[0]!.accounts[0]!, gw, two]
    const e = engine()
    e.approved('notes-silo', current)
    await e.start(TID)
    await e.settled(TID)
    const data = host.spawns[0]!.cwd
    const own = join(choicesDir(data), 'fake-engine')
    const read = (n: string): string => readFileSync(join(own, n), 'utf8')
    expect(existsSync(own)).toBe(false)
    expect((await e.giveAccount(TID, 'fake-engine', 'gateway')).ok).toBe(true)
    expect(launched(data)).toEqual(['dir=', `url=${own}/fake.json`, 'key='])
    expect([read('key-gw'), JSON.parse(read('fake.json'))]).toEqual([KEY, { key: `${own}/key-gw`, model: 'model-a' }])
    expect([own, join(own, 'key-gw'), join(own, 'fake.json')].map((p) => statSync(p).mode & 0o777)).toEqual([0o700, 0o600, 0o600])
    expect(readFileSync(choiceOf(data), 'utf8')).not.toContain(KEY)
    expect((await e.giveAccount(TID, 'fake-engine', 'gateway', 'model-b')).ok).toBe(true)
    expect(JSON.parse(read('fake.json')).model).toBe('model-b')
    // a replaced key reaches the next launch; another provider's files take the place of these
    Object.assign(gw, { ...files('model-a', 'sk-replaced-0123456789'), key: 'sk-replaced-0123456789', on: (m: string) => files(m, 'sk-replaced-0123456789') })
    e.refreshChoices()
    expect(read('key-gw')).toBe('sk-replaced-0123456789')
    expect((await e.giveAccount(TID, 'fake-engine', 'two')).ok).toBe(true)
    expect([readdirSync(own).sort(), read('fake.json')]).toEqual([['fake.json', 'key-two'], 'two'])
    // a start writes them again; the app's environment holds none of it
    await e.stop(TID)
    rmSync(join(data, '.silos'), { recursive: true })
    await e.start(TID)
    await e.settled(TID)
    expect(read('key-two')).toBe('sk-two-0123456789')
    expect(JSON.stringify(host.spawns.at(-1)!.env)).not.toMatch(/sk-|FAKE_/)
    expect(host.spawns.at(-1)!.masks).toContainEqual({ name: 'provider key', value: 'sk-two-0123456789' })
    // an account with none, no account, and a retire: no file stays
    await e.giveAccount(TID, 'fake-engine', 'account:work')
    expect(existsSync(own)).toBe(false)
    await e.giveAccount(TID, 'fake-engine', 'two')
    await e.giveAccount(TID, 'fake-engine', null)
    expect(readdirSync(choicesDir(data))).toEqual([])
    await e.giveAccount(TID, 'fake-engine', 'two')
    await e.retire(TID)
    expect(readdirSync(choicesDir(data))).toEqual([])
    // refused: a name that leads out, a key that is not alone in its file
    for (const bad of [{ '../up': 'x' }, { 'fake.json': `{"key":"${KEY}"}` }])
      expect(() => writeChoice(data, { ...engines[0]!, accounts: [{ id: 'bad', label: 'Bad', env: {}, files: bad, key: KEY }] }, 'bad')).toThrow(
        /cannot be handed/,
      )
    expect(readdirSync(choicesDir(data))).toEqual([])
  })

  it('an update that gains or drops the home or the projects says so: it waits for the owner', () => {
    const [without, withThem] = [manifest([tracker()]), manifest([tracker({ home: 'apart', projects: { into: 'projects' } })])]
    for (const [from, to] of [
      [without, withThem],
      [withThem, without],
    ] as const)
      expect(appsChange(from, to)).toEqual([expect.stringMatching(/^home, /), expect.stringMatching(/^your projects, /)])
    expect(appsChange(withThem, withThem)).toEqual([])
  })

  it('the machines of an app: a change of the step is a line for the owner, and the review shows the command and the places as written', () => {
    const [without, withThem, other] = [
      manifest([tracker()]),
      manifest([tracker({ machines: MACHINES })]),
      manifest([tracker({ machines: { ...MACHINES, args: ['host', 'rm'] } })]),
    ]
    for (const [from, to] of [
      [without, withThem],
      [withThem, without],
      [withThem, other],
    ] as const)
      expect(appsChange(from, to)).toEqual([expect.stringMatching(/^the machines it says it has, /)])
    expect(appsChange(withThem, withThem)).toEqual([])
    const said = appsDialog(withThem.spec as Json)[0]!.targets[0]!.steps.find((s) => s.step === 'machines')!.says
    for (const w of ['tracker host list --json', 'result.hosts', 'link.status', 'kind is "local"']) expect(said).toContain(w)
  })

  // the consent rule (apps/consent.ts): every difference in what an app is
  // given, reaches, runs or downloads is said and classified
  const effects = (from: Json, to: Json): string[] => [...new Set(appsConsent(from, to).differences.map((d) => d.effect))].sort()
  const bare = (): Json => manifest([tracker()])
  const has = (over: Json): Json => manifest([tracker(over)])

  it('every step kind of the catalog has its consent rule', () => {
    expect(STEP_KINDS.filter((k) => !Object.keys(STEP_RULES).includes(k))).toEqual([])
  })

  it('what an app is handed: gaining it or changing what is run widens, losing it narrows', () => {
    const home = { home: 'apart' }
    const cases: Array<[string, Json, Json]> = [
      ['projects', home, { ...home, projects: { into: 'projects' } }],
      ['providers', {}, { providers: { format: 'openai', into: 'providers.json' } }],
      ['machines', {}, { machines: MACHINES }],
      ['another engine', {}, { engines: ['fake-engine', 'other-engine'] }],
      ['an added package', {}, { add: [{ npm: 'example-plugin@1.0.0', into: 'plugins/example' }] }],
    ]
    for (const [what, without, withIt] of cases) {
      expect(effects(has(without), has(withIt)), what).toContain('widens')
      expect(effects(has(withIt), has(without)), what).toEqual(expect.arrayContaining(['narrows']))
      expect(updateSummary(has(withIt), has(without)).widens, what).toBe(false)
      expect(updateSummary(has(withIt), has(withIt)), what).toMatchObject({ widens: false })
      expect(appsConsent(has(withIt), has(withIt)).differences, what).toEqual([])
    }
    // a home of its own is handed; taken back, nothing widens
    expect(updateSummary(bare(), has(home)).widens).toBe(true)
    expect(updateSummary(has(home), bare()).widens).toBe(false)
  })

  it('a changed command, variable, download, source or door widens', () => {
    const steps = (tracker().targets as Json)['this-machine'] as Json
    const run = steps.run as Json
    for (const over of [
      { run: { ...run, args: ['--port', '{port}'] } },
      { run: { ...run, env: { TRACKER_HOME: '{data}' } } },
      { run: { ...run, command: 'tracker' } },
      { install: inst({ bins: { trackerd: 'server/other.js', tracker: 'server/cli.js' } }) },
      { signin: { from: 'output', match: '/t/#\\S+', mint: { command: 'tracker', args: ['open'] } } },
      { door: { prefixes: ['/t/', '/more/'], page: '/t/index.html' } },
      { door: { mount: '/elsewhere/', page: '/elsewhere/index.html' } },
    ])
      expect(updateSummary(bare(), has(over)).widens, JSON.stringify(over)).toBe(true)
    for (const up of [
      { github: 'someone/else', line: '3' },
      { npm: 'tracker', line: '3' },
      { github: 'example/tracker', line: '4' },
      { github: 'example/tracker' },
    ]) {
      expect(updateSummary(bare(), manifest([{ ...tracker(), upstream: up }])).widens, JSON.stringify(up)).toBe(true)
    }
    // fewer releases, no door: narrower
    expect(effects(bare(), manifest([{ ...tracker(), upstream: { github: 'example/tracker', line: '3.1' } }]))).toEqual(['narrows'])
    expect(effects(bare(), has({ door: undefined }))).toEqual(['narrows'])
    // what only starts and checks it gives nothing
    expect(effects(bare(), has({ health: { http: '/ready' } }))).toEqual(['changes'])
  })

  it('a new app, a new target and a new secret widen; a retired one narrows', () => {
    expect(updateSummary(bare(), manifest([tracker(), app()])).widens).toBe(true)
    expect(effects(manifest([tracker(), app()]), bare())).toEqual(['narrows'])
    const one = app({ targets: { 'this-machine': (app().targets as Json)['this-machine'] }, secrets: [] })
    expect(updateSummary(manifest([one]), manifest([app({ secrets: ['RAILWAY_TOKEN'] })])).widens).toBe(true)
    for (const secrets of [['RAILWAY_TOKEN', 'NOTES_KEY', { name: 'NOTES_EXTRA', optional: true }, 'NEW_KEY']]) {
      expect(
        updateSummary(manifest(), manifest([app({ secrets })]))
          .lines.filter((l) => l.effect === 'widens')
          .map((l) => l.says)
          .join(' '),
      ).toContain('NEW_KEY')
    }
    expect(effects(manifest(), manifest([app({ secrets: ['RAILWAY_TOKEN', 'NOTES_KEY'] })]))).toEqual(['narrows'])
  })

  it('what the rule does not know widens — added, changed or removed — and never applies by itself', () => {
    const cases: Array<[Json, Json]> = [
      [bare(), has({ sandbox: 'none' })],
      [has({ sandbox: 'handed' }), has({ sandbox: 'none' })],
      [has({ sandbox: 'handed' }), bare()],
      [bare(), has({ home: "the operator's" })],
      [bare(), has({ door: { mount: '/t/', page: '/t/index.html', hosts: ['example.com'] } })],
      [bare(), manifest([{ ...tracker(), grants: ['everything'] }])],
      [bare(), manifest([{ ...tracker(), upstream: { github: 'example/tracker', line: '3', mirror: 'example.com' } }])],
    ]
    for (const [from, to] of cases) {
      expect(updateSummary(from, to).widens, JSON.stringify(to)).toBe(true)
      expect(appsChange(from, to).length).toBeGreaterThan(0)
    }
    expect(updateSummary(has({ sandbox: 'handed' }), has({ sandbox: 'handed' })).widens).toBe(false)
  })

  it('Orca 0.4.0 → the shipped manifest: the project folders and the home are named', () => {
    const shipped = JSON.parse(readFileSync(new URL('../../docs/standard/reference/orca.silo.json', import.meta.url), 'utf8')) as Json
    const before = structuredClone(shipped)
    const steps = (((before.spec as Json).apps as Json[])[0]!.targets as Json)['this-machine'] as Json
    for (const k of ['home', 'projects', 'machines']) delete steps[k]
    steps.engines = ['claude-code', 'codex']
    const s = updateSummary(before, shipped)
    expect(s.widens).toBe(true)
    const wider = s.lines
      .filter((l) => l.effect === 'widens')
      .map((l) => l.says)
      .join('\n')
      .toLowerCase()
    for (const word of ['project folders', 'home', 'opencode', 'machines']) expect(wider).toContain(word)
    expect(updateSummary(shipped, shipped)).toMatchObject({ widens: false })
    // the same list is what the first add says
    const says = appsDialog(shipped.spec as Json)[0]!
      .targets[0]!.says.join('\n')
      .toLowerCase()
    for (const word of ['project folders', 'opencode', 'which machines', 'home is a folder']) expect(says).toContain(word)
  })

  it("what hands an app something of the owner's or reaches outside is never folded away; only the consent rule marks a line minor", () => {
    const one = tracker({ home: 'apart', projects: { into: 'projects' }, providers: { format: 'openai', into: 'p.json' }, unheard: { of: 1 } })
    const [t] = appsDialog({ apps: [{ ...one, secrets: ['TRACKER_KEY'] }] })[0]!.targets
    const open = t!.short.filter((s) => !t!.minor.includes(s)).join('\n')
    for (const word of ['it can reach what Silos can reach', 'providers you hold', 'project folders', 'TRACKER_KEY', 'cannot describe'])
      expect(open).toContain(word)
    expect(t!.minor.join('\n')).toContain('home is a folder')
  })

  it('the first add says the providers and secrets an app is given', () => {
    const says = appsDialog({
      apps: [tracker({ providers: { format: 'openai', into: 'p.json' } })].map((a) => ({ ...a, secrets: ['TRACKER_KEY'] })),
    })[0]!.targets[0]!.says.join('\n')
    for (const word of ['providers you hold', 'TRACKER_KEY']) expect(says).toContain(word)
  })

  it('the mapping: what is there and is text comes out as one bounded line; no list where it says is a failed reading', () => {
    const read = (doc: unknown, step: Json = MACHINES): unknown => machinesIn(step, typeof doc === 'string' ? doc : JSON.stringify(doc))
    const hosts = (...h: unknown[]): Json => ({ ok: true, result: { hosts: h } })
    expect(read(hosts({ name: 'this machine', kind: 'local' }))).toEqual([])
    expect(
      read(
        hosts(
          { name: 'this machine', kind: 'local' },
          { name: 'build-box', kind: 'ssh', link: { status: 'connected' } },
          { name: 'gpu', kind: 7, link: 'x' },
          { kind: 'ssh' },
          { name: { a: 1 } },
          'text',
          null,
        ),
      ),
    ).toEqual([{ name: 'build-box', kind: 'ssh', state: 'connected' }, { name: 'gpu' }])
    for (const bad of ['', 'not json', '{"result":{"hosts":[', { result: {} }, { result: { hosts: { name: 'x' } } }, [], null, hosts().result as Json])
      expect(read(bad)).toBeNull()
    // the output itself as the list; only own members of an object are read
    expect(read([{ name: 'a' }], { command: 'tracker', name: 'name' })).toEqual([{ name: 'a' }])
    expect(read([{ name: 'a' }], { command: 'tracker', name: 'constructor.name' })).toEqual([])
    const [m] = read(hosts({ name: `a\n\u001b[31mb\u202e${'x'.repeat(5000)}`, kind: ' \u200b ' })) as Array<{ name: string; kind?: string }>
    expect([...m!.name]).toHaveLength(80)
    expect(m!.name).not.toMatch(/\p{C}/u)
    expect(m).not.toHaveProperty('kind')
    expect(read(hosts(...Array.from({ length: 5000 }, (_, i) => ({ name: `m${i}` }))))).toHaveLength(100)
  })

  describe('machines: the command beside the running app', () => {
    const answer = (...names: string[]): OnceResult => {
      const stdout = JSON.stringify({
        result: { hosts: [{ name: 'here', kind: 'local' }, ...names.map((name) => ({ name, kind: 'ssh', link: { status: 'connected' } }))] },
      })
      return { ok: true, output: `${stdout}\na warning`, stdout }
    }
    const names = (e: InstanceRecords): string[] | undefined =>
      e
        .given()
        .find((a) => a.id === TID)!
        .machines?.map((m) => m.name)
    async function up(): Promise<InstanceRecords> {
      hosted()
      current = manifest([tracker({ machines: MACHINES })])
      const e = engine()
      e.approved('notes-silo', current)
      return e
    }
    const started = async (e: InstanceRecords): Promise<void> => {
      await e.start(TID)
      await e.settled(TID)
    }

    it("never before the app runs; once a minute however often it is asked; the reading that could not run then is the next tick's; a failed one keeps the last list", async () => {
      const e = await up()
      e.readMachines()
      await e.tick()
      expect(host.onces).toHaveLength(0)
      expect(e.given()[0]).not.toHaveProperty('machines')
      await started(e)
      host.onceAnswer = answer('build-box')
      e.readMachines()
      await expect.poll(() => names(e)).toEqual(['build-box'])
      expect(e.given()[0]!.machines).toEqual([{ name: 'build-box', kind: 'ssh', state: 'connected' }])
      // the declared command, as `run` runs — and no engine laid for it
      const run = host.spawns[0]!
      expect(host.onces[0]).toMatchObject({
        script: expect.stringContaining('server/cli.js'),
        args: ['host', 'list', '--json'],
        cwd: run.cwd,
        env: { HOME: run.env.HOME, TRACKER_HOME: run.cwd },
      })
      expect(host.onces[0]!.env.PATH).not.toContain('.silos')
      host.onceAnswer = answer('build-box', 'gpu-box')
      host.clock += 59_000
      e.readMachines()
      e.readMachines()
      await e.tick()
      expect(host.onces).toHaveLength(1)
      host.clock += 1_000
      await e.tick()
      await expect.poll(() => names(e)).toEqual(['build-box', 'gpu-box'])
      expect(host.onces).toHaveLength(2)
      // nobody looks: the tick does not ask again
      host.clock += 600_000
      await e.tick()
      await e.tick()
      expect(host.onces).toHaveLength(2)
      for (const bad of [
        { ok: false, why: 'ended with code 1' },
        { ok: true, output: 'oops', stdout: 'oops' },
      ] as OnceResult[]) {
        host.onceAnswer = bad
        host.clock += 60_000
        const n = host.onces.length
        e.readMachines()
        await expect.poll(() => host.onces.length).toBe(n + 1)
        expect(names(e)).toEqual(['build-box', 'gpu-box'])
      }
      expect(said).toBe(2) // once per list that changed: an open page reads again, and no reading calls the next
    })

    it('a stop cuts the reading before it signals the app and none starts after; stopped, the names stay and say nothing of how they stand', async () => {
      const e = await up()
      await started(e)
      host.onceAnswer = answer('build-box')
      await e.tick() // the first reading waits for nobody to ask
      await expect.poll(() => names(e)).toEqual(['build-box'])
      host.clock += 60_000
      let end: (r: OnceResult) => void = () => {}
      host.onceAnswer = new Promise<OnceResult>((done) => {
        end = done
      })
      e.readMachines()
      await expect.poll(() => host.onces.length).toBe(2)
      host.onces[1]!.signal.addEventListener('abort', () => {
        expect(host.signals).toEqual([])
        e.readMachines()
        end(answer('late-box'))
      })
      await e.stop(TID)
      host.clock += 600_000
      e.readMachines()
      await e.tick()
      expect(host.onces).toHaveLength(2)
      expect(e.given()[0]!.machines).toEqual([{ name: 'build-box', kind: 'ssh' }])
    })
  })

  it('a platform the silo names no files for does not start; a silo of another approves no engine for it', async () => {
    hosted()
    const e = new InstanceRecords({
      file: join(base, 'i.json'),
      appsDir: join(base, 'apps'),
      trashDir: join(base, 'trash'),
      hosts: { 'this-machine': host },
      appsOf: () => (current.spec as Json).apps as Json[],
      secret: () => null,
      platform: 'darwin-arm64',
      now: () => host.clock,
    })
    e.approved('notes-silo', current)
    expect(await e.start(TID)).toMatchObject({ ok: false })
    expect(host.installs).toEqual([])
    expect(e.engineAccounts(TID)).toEqual([])
  })

  // GitHub's API and download, faked: a release with one tarball and one .deb
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
  function published(): { fetch: typeof fetch; files: Record<string, Buffer>; digests: Record<string, string> } {
    const src = join(base, 'src')
    mkdirSync(join(src, 'tracker-3.2.0'), { recursive: true })
    writeFileSync(join(src, 'tracker-3.2.0', 'main.js'), 'main')
    writeFileSync(join(src, 'outside.js'), 'outside')
    execFileSync('tar', ['-czf', join(src, 'a.tar.gz'), '-C', src, 'tracker-3.2.0', 'outside.js'])
    mkdirSync(join(src, 'deb', 'opt', 'tracker', 'web'), { recursive: true })
    writeFileSync(join(src, 'deb', 'opt', 'tracker', 'web', 'index.html'), 'web')
    writeFileSync(join(src, 'deb', 'opt', 'tracker', 'binary'), 'elf')
    execFileSync('tar', ['-czf', join(src, 'data.tar.gz'), '-C', join(src, 'deb'), './opt'])
    const member = (name: string, body: Buffer): Buffer =>
      Buffer.concat([
        Buffer.from(`${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(body.length).padEnd(10)}\`\n`),
        body,
        Buffer.alloc(body.length % 2, '\n'),
      ])
    const deb = Buffer.concat([
      Buffer.from('!<arch>\n'),
      member('debian-binary', Buffer.from('2.0\n')),
      member('control.tar.gz', Buffer.from('odd')),
      member('data.tar.gz', readFileSync(join(src, 'data.tar.gz'))),
    ])
    const files: Record<string, Buffer> = { 'tracker-3.2.0-x64.tar.gz': readFileSync(join(src, 'a.tar.gz')), 'tracker_3.2.0_amd64.deb': deb }
    const digests = Object.fromEntries(Object.entries(files).map(([n, b]) => [n, `sha256:${sha(b)}`]))
    const f = (async (u: string | URL) => {
      const url = String(u)
      if (url.endsWith('/repos/example/tracker/releases/tags/v3.2.0'))
        return new Response(
          JSON.stringify({
            tag_name: 'v3.2.0',
            assets: Object.keys(files).map((name) => ({ name, digest: digests[name], browser_download_url: `https://dl.example.com/${name}` })),
          }),
        )
      if (url.includes('/releases?'))
        return new Response(
          JSON.stringify([
            { tag_name: 'v4.0.0' },
            { tag_name: 'v3.9.0-rc.1', prerelease: true },
            { tag_name: 'v3.3.0', draft: true },
            { tag_name: 'v3.2.0' },
            { tag_name: 'v3.1.9' },
            { tag_name: 'nightly' },
          ]),
        )
      const name = url.split('/').pop()!
      return files[name] ? new Response(files[name]) : new Response('', { status: 404 })
    }) as typeof fetch
    return { fetch: f, files, digests }
  }
  const assets = [
    { asset: 'tracker-3.2.0-x64.tar.gz', take: 'tracker-3.2.0', into: 'server' },
    { asset: 'tracker_3.2.0_amd64.deb', take: 'opt/tracker/web', into: 'web' },
  ]

  it('the newest release is the newest STABLE one of the line; the folders named are laid alone, a .deb opened and never installed', async () => {
    const p = published()
    expect(await newestRelease('example/tracker', '3', p.fetch)).toBe('3.2.0')
    expect(await newestRelease('example/tracker', undefined, p.fetch)).toBe('4.0.0')
    const dir = join(base, 'laid')
    mkdirSync(dir)
    expect(await layRelease({ repo: 'example/tracker', version: '3.2.0', assets, dir, fetch: p.fetch })).toEqual({ ok: true })
    expect(readdirSync(dir).sort()).toEqual(['server', 'web'])
    expect(readdirSync(join(dir, 'server'))).toEqual(['main.js'])
    expect(readdirSync(join(dir, 'web'))).toEqual(['index.html'])
  })

  it('a file that does not match the checksum GitHub publishes, or has none, or is not in the release, is not laid', async () => {
    for (const spoil of [
      (p: ReturnType<typeof published>) => {
        p.files['tracker-3.2.0-x64.tar.gz'] = Buffer.concat([p.files['tracker-3.2.0-x64.tar.gz']!, Buffer.from('x')])
      },
      (p: ReturnType<typeof published>) => {
        delete p.digests['tracker-3.2.0-x64.tar.gz']
      },
      (p: ReturnType<typeof published>) => {
        delete p.files['tracker-3.2.0-x64.tar.gz']
      },
    ]) {
      const p = published()
      spoil(p)
      const dir = mkdtempSync(join(base, 'laid-'))
      expect(await layRelease({ repo: 'example/tracker', version: '3.2.0', assets, dir, fetch: p.fetch })).toMatchObject({ ok: false })
      expect(existsSync(join(dir, 'server'))).toBe(false)
    }
  })
})

// a step of the fake host held until it is let go: the moment something else happens
function gate<T>(): { wait: Promise<T>; open: (v: T) => void } {
  let open!: (v: T) => void
  const wait = new Promise<T>((res) => {
    open = res
  })
  return { wait, open }
}
const until = async (what: () => boolean): Promise<void> => {
  while (!what()) await new Promise((r) => setImmediate(r))
}
const RT = { node: '/rt/bin/node', npmCli: '/rt/npm-cli.js', binDir: '/rt/bin', version: '26.3.0' }
const alive = (): number => [...host.live.values()].filter(Boolean).length
const releasesDir = (): string => join(base, 'apps', 'notes-silo', 'notes', 'this-machine', 'releases')
async function started(e = engine()): Promise<InstanceRecords> {
  e.approved('notes-silo', current)
  expect((await e.start(ID)).ok).toBe(true)
  await e.settled(ID)
  return e
}

describe('what was in flight never undoes or strands a later word', () => {
  it('a stop while supervision waits for a health answer stays a stop', async () => {
    const e = await started()
    const held = gate<boolean>()
    let asked = false
    const answer = host.healthy
    host.healthy = async () => {
      asked = true
      return held.wait
    }
    const looking = e.tick()
    await until(() => asked)
    expect((await e.stop(ID)).ok).toBe(true)
    held.open(false)
    await looking
    host.healthy = answer
    for (let i = 0; i < 3; i++) {
      host.clock += 10 * 60_000
      await e.tick()
      await e.settled(ID)
    }
    expect([e.get(ID)!.state, host.spawns.length, alive()]).toEqual(['stopped', 1, 0])
  })

  it("a stop while a start waits for what it needs — the owner's or supervision's — starts nothing, and does not wait for it", async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const held = gate<typeof RT>()
    host.runtime = () => held.wait
    const first = e.start(ID)
    expect((await e.stop(ID)).ok).toBe(true) // the runtime is still on its way
    expect(await first).toMatchObject({ ok: false, code: 409 })
    held.open(RT)
    await e.settled(ID)
    expect([e.get(ID)!.state, host.installs.length, host.spawns.length]).toEqual(['stopped', 0, 0])

    host.runtime = async () => RT
    await e.start(ID)
    await e.settled(ID)
    host.live.set(e.get(ID)!.pid!, false) // its process ends
    await e.tick()
    host.clock += 60_000
    const again = gate<typeof RT>()
    host.runtime = () => again.wait
    await e.tick()
    expect((await e.stop(ID)).ok).toBe(true)
    again.open(RT)
    await e.settled(ID)
    expect([e.get(ID)!.state, host.spawns.length]).toEqual(['stopped', 1])
  })

  it('two starts at once prepare and install once', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const [a, b] = await Promise.all([e.start(ID), e.start(ID)])
    await e.settled(ID)
    expect([a.ok, b.ok, host.installs.length, host.spawns.length]).toEqual([true, false, 1, 1])
  })

  it('a stop cuts the download it was waiting on, and leaves no half of it', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    let aborted = false
    host.install = async (o: { dir: string; signal?: AbortSignal }) => {
      mkdirSync(o.dir, { recursive: true })
      await new Promise<void>((res) =>
        o.signal!.addEventListener('abort', () => {
          aborted = true
          res()
        }),
      )
      return { ok: false as const, output: 'aborted' }
    }
    await e.start(ID)
    await until(() => existsSync(releasesDir()))
    expect((await e.stop(ID)).ok).toBe(true)
    expect([aborted, readdirSync(releasesDir()), e.get(ID)!.state]).toEqual([true, [], 'stopped'])
  })

  it('an uninstall during a first start, or during an upgrade, leaves nothing running', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const held = gate<typeof RT>()
    host.runtime = () => held.wait
    const first = e.start(ID)
    await e.uninstalled('notes-silo')
    held.open(RT)
    await first
    await e.settled(ID)
    expect([e.get(ID)!.state, host.spawns.length]).toEqual(['retired', 0])

    host.runtime = async () => RT
    await started(e)
    host.latest = '2.5.0'
    host.clock += 25 * 3600_000
    await e.checkUpstreams()
    const fetch = gate<void>()
    const install = host.install
    host.install = async (o) => {
      await fetch.wait
      return install(o)
    }
    expect((await e.upgrade(ID)).ok).toBe(true)
    expect(e.records('notes-silo')[0]!.value).toMatchObject({ state: 'upgrading', stoppable: true, retirable: true })
    const gone = e.uninstalled('notes-silo')
    fetch.open()
    await gone
    await e.settled(ID)
    expect([e.get(ID)!.state, host.spawns.length, alive()]).toEqual(['retired', 1, 0])
  })

  it('a silo turned off stops what it keeps running, at once and at the next look, and does not start it again', async () => {
    const e = await started()
    active = false
    await e.standing('notes-silo')
    expect([e.get(ID)!.state, alive(), e.doorApps().length]).toEqual(['stopped', 0, 0])
    active = true
    await started(e)
    active = false
    await e.tick()
    expect([e.get(ID)!.state, alive()]).toEqual(['stopped', 0])
  })

  it('who reaches it, said during a start, leaves the start to finish', async () => {
    const roam = app()
    ;(roam.targets as Json)['this-machine'] = {
      ...((roam.targets as Json)['this-machine'] as Json),
      door: { prefixes: ['/_notes/'], paths: [], page: '/_notes/' },
    }
    current = manifest([roam])
    const e = engine()
    e.approved('notes-silo', current)
    const held = gate<typeof RT>()
    host.runtime = () => held.wait
    const first = e.start(ID)
    expect(e.setReach(ID, 'owner').ok).toBe(true)
    held.open(RT)
    await first
    await e.settled(ID)
    expect(e.get(ID)!.state).toBe('running')
  })
})

describe('a restart of the kernel finishes what it cut', () => {
  // the kernel dies while the new release is being asked: its job never ends
  async function cutUpgrade(): Promise<void> {
    const e = await started()
    host.latest = '2.5.0'
    host.clock += 25 * 3600_000
    await e.checkUpstreams()
    const answer = host.healthy
    let asked = false
    host.healthy = async () => {
      asked = true
      return new Promise<boolean>(() => {})
    }
    await e.upgrade(ID)
    await until(() => asked)
    host.healthy = answer
  }

  it('an upgrade cut while the new release was being asked is carried out again, Rollback kept', async () => {
    await cutUpgrade()
    const e = engine()
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.5.0', previousVersion: '2.4.1' })
    expect([alive(), e.records('notes-silo')[0]!.value.revertible]).toEqual([1, true])
  })

  it('…and one whose new release does not answer is put back', async () => {
    await cutUpgrade()
    host.bad.add('2.5.0')
    const e = engine()
    await e.tick()
    await e.settled(ID)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.1', failedVersion: '2.5.0', lastUpgrade: 'rolled-back' })
  })

  it('a first start cut in its health window is started again through the loopback check, never adopted', async () => {
    const e = engine()
    e.approved('notes-silo', current)
    const answer = host.healthy
    let asked = false
    host.healthy = async () => {
      asked = true
      return new Promise<boolean>(() => {})
    }
    await e.start(ID)
    await until(() => asked)
    host.healthy = answer
    host.listen = ['0.0.0.0:41820']
    const e2 = engine()
    await e2.tick()
    await e2.settled(ID)
    expect([e2.get(ID)!.state, alive()]).toEqual(['failed', 0])
  })

  it('an uninstall, or a retire, cut before it was done is done: nothing runs that no silo owns', async () => {
    await started()
    active = false
    gone = true // the decision was written; the retire never was
    const e = engine()
    await e.tick()
    await e.settled(ID)
    expect([e.get(ID)!.state, alive()]).toEqual(['retired', 0])
  })

  it('new steps approved and never started under: started under them', async () => {
    const e = await started()
    const next = app()
    ;((next.targets as Json)['this-machine'] as Json).run = { command: 'notes-server', args: ['serve', '--new', '--port', '{port}', '--release', '{version}'] }
    current = manifest([next])
    let asked = false
    host.runtime = () => {
      asked = true
      return new Promise(() => {})
    } // it dies before the restart got anywhere
    e.approved('notes-silo', current)
    await until(() => asked)
    host.runtime = async () => RT
    const e2 = engine()
    await e2.tick()
    await e2.settled(ID)
    expect([e2.get(ID)!.state, host.spawns.at(-1)!.args.includes('--new'), alive()]).toEqual(['running', true, 1])
  })
})

describe('a release that does not come up', () => {
  it("a first one that fails is not the one it keeps: the publisher's fix is what the next start runs", async () => {
    host.bad.add('2.4.1')
    const e = await started()
    expect(e.get(ID)!.state).toBe('failed')
    expect(e.get(ID)!.version).toBeUndefined()
    expect(told.at(-1)!.text).toContain('example-notes@2.4.1')
    host.latest = '2.4.2'
    await started(e)
    expect(e.get(ID)).toMatchObject({ state: 'running', version: '2.4.2' })
    expect(readdirSync(releasesDir())).toEqual(['2.4.2']) // the one that never ran went to the trash
  })

  it('one that answers and ends again, over and over, is given up on and the keepers hear it', async () => {
    const e = await started()
    for (let i = 0; i < 12 && e.get(ID)!.state !== 'failed'; i++) {
      host.live.set(e.get(ID)!.pid!, false)
      await e.tick()
      host.clock += 6 * 60_000
      await e.tick()
      await e.settled(ID)
      await e.tick() // it answers, for a moment
    }
    expect([e.get(ID)!.state, host.spawns.length, told.length]).toEqual(['failed', 6, 1])
  })

  it('an install that fails leaves no folder behind, however often it is tried', async () => {
    host.install = async (o: { dir: string }) => {
      mkdirSync(o.dir, { recursive: true })
      writeFileSync(join(o.dir, 'half'), 'x')
      return { ok: false as const, output: 'no network' }
    }
    const e = await started()
    await started(e)
    expect([e.get(ID)!.state, readdirSync(releasesDir())]).toEqual(['failed', []])
  })
})

describe("the kernel's own Node", () => {
  it('asked twice at once it is fetched once, moved into place whole, and nothing partial stays — a broken archive leaves no runtime', async () => {
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
    const name = `node-v99.2.0-linux-${arch}`
    const src = join(base, 'dist', name)
    mkdirSync(join(src, 'bin'), { recursive: true })
    mkdirSync(join(src, 'lib', 'node_modules', 'npm', 'bin'), { recursive: true })
    writeFileSync(join(src, 'bin', 'node'), '#!/bin/sh\necho v99.2.0\n', { mode: 0o755 })
    writeFileSync(join(src, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), '')
    const archive = join(base, 'node.tar.gz')
    execFileSync('tar', ['-czf', archive, '-C', join(base, 'dist'), name])
    const serve = (bytes: Buffer, asked: string[]) =>
      (async (url: string) => {
        asked.push(url)
        if (url.endsWith('index.json')) return new Response(JSON.stringify([{ version: 'v99.2.0', files: [`linux-${arch}`] }]))
        if (url.endsWith('SHASUMS256.txt')) return new Response(`${createHash('sha256').update(bytes).digest('hex')}  ${name}.tar.gz\n`)
        return new Response(new Uint8Array(bytes))
      }) as unknown as typeof fetch

    const broken = join(base, 'rt-broken')
    const cut = readFileSync(archive).subarray(0, 60)
    expect(await findRuntime('99.1', { runtimesDir: broken, pathEnv: '', fetch: serve(Buffer.from(cut), []) })).toHaveProperty('missing')
    expect(readdirSync(broken)).toEqual([])

    const dir = join(base, 'rt')
    const asked: string[] = []
    const o = { runtimesDir: dir, pathEnv: '', fetch: serve(readFileSync(archive), asked) }
    const [a, b] = await Promise.all([findRuntime('99.1', o), findRuntime('99.1', o)])
    expect([a, b]).toEqual([expect.objectContaining({ version: '99.2.0' }), expect.objectContaining({ version: '99.2.0' })])
    expect(asked.filter((u) => u.endsWith('.tar.gz'))).toHaveLength(1)
    expect(readdirSync(dir)).toEqual([name])
  })
})

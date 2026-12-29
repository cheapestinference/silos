// apps/instances.ts — the kernel kind `instance` (catalogs.md «Kernel kinds»,
// `instance`; silo-standard-v0.md «Apps»): one record per app a silo
// declares (spec.apps) and per target it declares for it, from the approval
// on — `absent` until the owner starts it — and the engine that runs the
// app's steps, as the owner approved them and nothing else, through the
// hands of its target (target.ts): `this-machine` here over a MachineHost,
// `railway` in railway.ts. The state machine, the guards, the versions, the
// sign-in capture and the keepers' messages are the engine's, one for all
// targets.
//
// THE RECORDS. `<silo>~<app>~<target>`, kept in one store under the data
// directory (<dataDir>/silos/kernel/instance/instances.json, 0600). Each
// record carries, besides the catalog's fields, the approved steps it runs
// (a snapshot taken at approval) and the facts the engine needs (pid and
// start time, port) — never served. Scoped: a silo reads its own records only
// (forSilo). Guards are computed at every read from the facts.
//
// THE VERBS (kernel-verbs, the owner's gesture alone — the route lets no
// agent through): start-instance, stop-instance, retire-instance,
// open-instance, signin-instance, upgrade-instance, rollback-instance.
//
// VERSIONS. Each upstream (npm package × line) is asked at most once a day,
// anonymously, silent on failure (checkedAt), never with the check off;
// availableVersion is its newest stable release in the line while newer.
// The switch (manual · auto · pinned) is the operator's (`switches`). An app
// newly added is born auto (a record that exists keeps what it has; with
// nothing kept it reads manual): manual raises the kernel's row (apps/rows.ts), auto takes the
// upgrade path by itself from running, pinned moves nothing. An upgrade
// installs the new release beside the old, stops the old, starts the new
// over the same data and asks health; not up → the old put back,
// failedVersion (the switch never tries it again), one message to the
// keepers. The owner's rollback returns previousVersion and pins.
//
// START. Refused in words with nothing touched: not a startable state, the
// silo no longer approves these steps, a required secret the Vault does not
// hold, a runtime that cannot be had, a target this Silos cannot run yet.
// Then `starting` (answered at once — an install can take minutes; the page
// follows the record) and in the background: resolve the release (over data
// still there, the one it last ran; else the newest of the line), install it
// beside any other (one folder per release, scripts off), check the package
// provides the bin, make the data directory (0700), pick a free loopback
// port (the one it had, when free), spawn ONE process (no shell, minimal
// environment, its own process group — it survives a kernel restart), ask
// health within the window, verify it listens on loopback alone. Healthy:
// `running`. Not: what was started is stopped and the record is `failed`,
// `why` naming the step with the tail of its output (secrets masked), and
// the keepers get ONE message.
//
// ONE HOLDER. Whatever moves an instance — a start, an upgrade, a rollback, a
// restart under new steps, a stop, a retire, supervision's own start again —
// claims it (`claim`) before its first await. A claim cancels the holder before
// it (its `signal` aborts the download it waits on) and supervision's look at
// it, and does nothing before that holder has ended. A holder that was
// cancelled touches the record no more: after every await it asks. A retire is
// never superseded. So a stop, a retire, an uninstall or a silo turned off can
// be neither undone nor left half done by what was in flight.
//
// AFTER A RESTART OF THE KERNEL (`recover`, before the first look). The record
// says what was under way: `retiring` is finished; `pending` (an upgrade or a
// rollback) is carried out again, the release it left still on disk, so the
// usual put-back and Rollback hold; a `starting` one is stopped and started
// again through health and the loopback check — never adopted unverified.
// Records are then held against the approved manifests: uninstalled → retired,
// a dropped app or target → retired, changed steps → started under them, a silo
// not active → stopped. Half-downloaded folders are removed.
//
// SUPERVISION (every SUPERVISE_MS): a running instance whose process ended
// (pid AND start time) is started again — same release, same data — after a
// growing wait; one that does not answer is `unhealthy` while the kernel
// tries, `failed` once it gives up (and the keepers hear it once). A stopped
// instance is never started by the kernel. On boot, the same tick takes back
// a live process by pid and start time, or starts a gone one again.
//
// THE SIGN-IN LINK. The first match of the target's `signin` step in the
// process's output, after a start, is held in THIS object's memory alone —
// never in a record, an event, a journal or a log (the pump masks it in the
// log; the kernel's tail masks it too) — handed once through
// signin-instance, dropped when used, after SIGNIN_TTL_MS, or when the
// instance stops. With none waiting and a `mint` declared, signin-instance
// runs that command of the installed release beside the live app (same
// runtime, environment and data; MINT_MS at most) and hands the link it
// prints at once: it is never held at all. Never against an app that does not
// answer (its command could start one of its own), and cut before a stop.
//
// THE MACHINES an app says it has (`machines`): its own command, run the same
// way, never inside a request — a reading of the apps (readMachines) asks for
// it and the answer comes with the next one, the tick takes what could not run
// then. Once in MACHINES_EVERY_MS at most; a reading that fails keeps the last
// good list. In memory alone.
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { runInNewContext } from 'node:vm'
import { atomicWriteJson, backupCorruptJson } from '../json-store.js'
import type { KernelRecord, KernelRecordSource } from '../silos/kernel-kinds.js'
import { isLoopbackAddress, type MachineHost, type OnceResult, type Runtime } from './machine.js'
import { choicesDir, layEngines, takeChoicesAway, writeChoice, type AppEngine } from './engines.js'
import { scriptIn } from './github-release.js'
import {
  appEnv,
  approvedStepsOf,
  bundledDir,
  compareVersions,
  enginesOf,
  HOME_APART,
  homeOf,
  maskSecrets,
  MINT_MS,
  platformHere,
  projectsPlace,
  releaseAssets,
  releaseInstallOf,
  resolveArgs,
  resolveInstall,
  runEnv,
  upstreamName,
  stepsHash,
  TARGETS,
  targetEntry,
  withinMs,
  type ApprovedSteps,
} from './steps.js'
import { doorOf, firstSegment, kernelSegments, type DoorApp } from './door.js'
import { MACHINES_EVERY_MS, MACHINES_MS, machinesIn, type AppMachine } from './machines.js'
import { insideDir, keyedProviders, layProviders, takeProvidersAway } from './providers.js'
import { layProjects, linkable, takeProjectsAway } from './projects.js'
import type { LoginState } from '../harnesses/contract.js'
import type { ResolvedProvider } from '../providers-store.js'
import type { StepFailure, TargetContext, TargetFactory, TargetHands, TargetJob } from './target.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

export const SIGNIN_TTL_MS = 10 * 60_000
export const SUPERVISE_MS = 30_000
export const STOP_GRACE_MS = 5_000
const HEALTH_POLL_MS = 1_000
const RESTART_BASE_MS = 5_000
const RESTART_MAX_MS = 5 * 60_000
const RESTART_GIVE_UP = 5 // starts again before the kernel gives up
export const RESTART_STABLE_MS = 10 * 60_000 // up this long: its earlier restarts are forgotten
const UNHEALTHY_GIVE_UP = 10 // consecutive health checks unanswered (~5 min)
const TAIL_LINES = 20
const UNFINISHED = /\.(partial|stale)-\d+(\.pack)?$/ // a folder a fetch or an install never finished
const STARTED: readonly InstanceState[] = ['starting', 'running', 'unhealthy', 'upgrading']
const LINE_CAP = 1024
const MATCH_BUDGET_MS = 50
export const UPSTREAM_CHECK_MS = 24 * 60 * 60_000 // at most once a day per upstream

// in the order a start goes through them; `download` and `install` are the two
// ways a release is put in place (fetched by the kernel, or by npm)
export type InstanceStage = 'download' | 'install' | 'start' | 'health'
const STAGED: readonly InstanceState[] = ['starting', 'upgrading']
const PROGRESS_STEPS = 20 // the record is written this often at most while a release downloads

export type UpgradeSwitch = 'manual' | 'auto' | 'pinned'
export const UPGRADE_SWITCHES: readonly UpgradeSwitch[] = ['manual', 'auto', 'pinned']

export type InstanceState = 'absent' | 'starting' | 'running' | 'unhealthy' | 'upgrading' | 'stopped' | 'failed' | 'retired'

export interface InstanceRecord {
  id: string
  state: InstanceState
  changedAt: string
  updatedBy: 'kernel'
  app: string
  name: string
  target: string
  where: string
  url?: string
  door?: boolean // its steps declare a door: it answers on the kernel's own address
  version?: string
  availableVersion?: string
  previousVersion?: string
  upgrades: UpgradeSwitch // mirrors the operator's switch (switchOf) — never the manifest's
  health: 'ok' | 'failing' | 'unknown'
  healthAt?: string
  checkedAt?: string
  upgradedAt?: string
  lastUpgrade?: string
  failedVersion?: string
  why?: string
  data?: string
  // while it is starting or upgrading: what the kernel is doing now, and —
  // for a release it fetches itself — the bytes it has of the bytes there are
  stage?: InstanceStage
  stageDone?: number
  stageTotal?: number
  // ── internal: never served ──
  silo: string
  // when anything of it last changed on disk — what tells the web to read
  // again (`changedAt` is when its STATE moved, and says so on its page)
  touchedAt?: number
  steps: ApprovedSteps
  stepsHash: string
  declared: boolean // the app and target are still in the approved manifest
  port?: number
  pid?: number
  startTicks?: number
  restarts?: number // times supervision started it again since it last stayed up
  upSince?: string // when its last start came up
  nextRestartAt?: number
  unanswered?: number // consecutive health checks unanswered
  // what is under way, so a restart of the kernel can finish it
  pending?: { kind: 'upgrade' | 'rollback'; from: string; to: string; by: string }
  retiring?: string // the words it is being retired with
  // what a platform target lent the instance, by its ids (railway: project,
  // environment, service, volume, domain, the deployment it runs) — the
  // kernel's state, reused by every later start; never served
  platform?: Record<string, string>
  // what its page says while the step `providers` left a file it did not write
  providersLeft?: string
  // …and while the step `projects` could not lay its links
  projectsLeft?: string
  // the owner placed it on a further target of its app (an offer taken on
  // the instance's page) — the operator's, never a manifest's
  placed?: boolean
  // who reaches its door from outside this machine: absent = whoever signed in
  // to the kernel; 'app' = anyone, the app's own sign-in alone in front
  reach?: 'app'
  // the account the owner picked for each engine the app may start (`engines`)
  accounts?: Record<string, string>
  // …and, of an account that has models to pick from, the main one they picked
  models?: Record<string, string>
}

// What an engine an app starts runs on. A LIST, in the order they would be
// used: today it holds one account or none — an engine that goes on with the
// next account when one reaches its limit needs no other shape.
export type RunsOn = Array<{ account: string; label: string; model?: string; login?: LoginState }>
export interface EngineOption {
  id: string
  label: string
  handsKey?: boolean
  models?: string[]
  login?: LoginState
}
export interface EngineAccounts {
  engine: string
  label: string
  installed: boolean
  runsOn: RunsOn
  options: EngineOption[]
}

const INTERNAL = new Set([
  'silo',
  'steps',
  'stepsHash',
  'declared',
  'port',
  'pid',
  'startTicks',
  'restarts',
  'nextRestartAt',
  'unanswered',
  'upSince',
  'pending',
  'retiring',
  'platform',
  'providersLeft',
  'projectsLeft',
  'placed',
  'accounts',
  'models',
  'reach',
  'touchedAt',
])

// the target an app is born on: where the kernel runs when it declares it,
// else its one target (catalogs.md «Targets», where the kernel runs)
export function homeTarget(targets: readonly string[]): string | null {
  return targets.includes('this-machine') ? 'this-machine' : (targets[0] ?? null)
}

// the Silos page an app with a door opens in (web: /app/<silo>/<app>)
export function framePage(silo: string, app: string): string {
  return `/app/${encodeURIComponent(silo)}/${encodeURIComponent(app)}`
}

// the accounts the owner picked while adding, by app and engine
export type AccountPicks = Record<string, Record<string, { account: string; model?: string }>>

export interface VerbAnswer {
  says: string
  outcome?: string
  url?: string
}
export type VerbResult = { ok: true; value: VerbAnswer } | { ok: false; code: number; reason: string }

export interface InstanceRecordsOptions {
  file: string // the store
  appsDir: string // <dataDir>/apps — each instance's folder under it
  trashDir: string // Silos' trash — retired releases go under apps/
  // the hands of each target this kernel runs: a machine host for
  // `this-machine` (machine.ts), a factory for a platform target (`railway`:
  // railway.ts). A target with neither cannot run here (said on its record).
  hosts: Partial<Record<string, MachineHost>>
  targets?: Partial<Record<string, TargetFactory>>
  // the apps of a silo's APPROVED manifest while it is active (null: not
  // installed, off or uninstalled) — what a verb checks its steps against
  appsOf: (silo: string) => Json[] | null
  // whether the owner uninstalled it (a silo merely off, or whose manifest
  // does not read, is not): what recover() retires. Absent: never
  uninstalled?: (silo: string) => boolean
  // a Vault entry the owner keeps for the whole install, by name (null: none)
  secret: (name: string) => string | null
  // the providers the operator holds, as a launch resolves them: the step
  // `providers` gives an app the keyed ones (providers.ts). Absent: none
  providers?: () => readonly ResolvedProvider[]
  // the operator's project folders, each project once: the step `projects`
  // links them in an app's home (projects.ts). Absent: none
  projects?: () => readonly string[]
  // an engine this kernel runs, as an app is given it (engines.ts). Absent: none
  engine?: (id: string) => AppEngine | null
  // whether the login of each account that engine can be given stands
  // (engines.ts accountLogins). Absent: not told
  logins?: (engine: string) => Promise<Record<string, LoginState>>
  // the operator's git identity file, read by the engines an app starts
  gitConfig?: () => string | null
  // the keepers of a silo (its bound producers) and how a message reaches one
  keepers?: (silo: string) => string[]
  tell?: (to: string, text: string) => void
  // places an instance's data must never be inside (agents' territories, projects)
  forbidden?: () => string[]
  // where the instances' short runtime directories live (default: the
  // system's temporary folder) — XDG_RUNTIME_DIR, catalogs.md «Targets»
  runtimeRoot?: string
  // the few variables of the kernel's environment an app inherits (locale, zone)
  baseEnv?: Readonly<Record<string, string | undefined>>
  // the platform a release's files are picked for (default: this machine's)
  platform?: string
  now?: () => number
  onChange?: (silo: string) => void
  // what an app says of itself moved and no record did (its machines): whoever
  // draws the apps reads them again
  onSaid?: () => void
  // the operator's upgrade switch per instance (catalogs.md `instance`: kept
  // in the operator's store, changed on the instance's page, never declared
  // by a manifest). Absent: an in-memory switch (tests). Nothing kept: `manual`.
  switches?: { get(silo: string, id: string): UpgradeSwitch | null; set(silo: string, id: string, mode: UpgradeSwitch): void }
  // ask the upstreams (false: never — SILOS_NO_UPDATE_CHECK, tests)
  upstreamCheck?: boolean
  // the kernel's own loopback address (127.0.0.1:<port>): what an app with a
  // door is told a health check came to (X-Forwarded-Host), as the door does
  doorHost?: () => string
  // where packages the kernel ships are read from (`add`, bundled; default steps.ts BUNDLED_DIR)
  bundledRoot?: string
  // the kernel's own first segments, read now (default door.ts kernelSegments)
  kernelSegments?: () => ReadonlySet<string>
}

// one holder of an instance (see ONE HOLDER)
interface Job extends TargetJob {
  cancelled: boolean
  supervised: boolean // supervision's start again: a failure is retried
  version?: string // the release it is bringing up
  done: Promise<void> // it, and every holder before it, ended
  prior: Promise<void> // the holders before it ended
  cancel(): void
  release(): void
}

// `p`, or undefined as soon as `signal` aborts (p goes on: another may wait for it)
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise((done, fail) => {
    const onAbort = (): void => done(undefined)
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(done, fail).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
interface MachineCtx {
  host: MachineHost
  runtime: Runtime
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

// a folder's files and their bytes, as one hash (what `add` laid, compared)
function treeHash(dir: string): string {
  const h = createHash('sha256')
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n)
      const st = lstatSync(p)
      if (st.isDirectory()) {
        h.update(`d:${rel}${n}\0`)
        walk(p, `${rel}${n}/`)
      } else if (st.isFile()) {
        h.update(`f:${rel}${n}\0`)
        h.update(readFileSync(p))
        h.update('\0')
      }
    }
  }
  walk(dir, '')
  return h.digest('hex')
}

// no write for any other user over what `add` laid
function noWriteForOthers(path: string): void {
  const st = lstatSync(path)
  if (st.isSymbolicLink()) return
  chmodSync(path, st.mode & 0o755 & ~0o022)
  if (st.isDirectory()) for (const n of readdirSync(path)) noWriteForOthers(join(path, n))
}

// remove terminal control sequences; one line, capped
function plainLine(l: string): string {
  return l
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '')
    .slice(0, LINE_CAP)
}

// The first match of `re` in `line`, within a time budget (a pathological
// pattern is cut off, never left to spin the kernel). null: none, or cut.
export function boundedMatch(source: string, line: string): string | null {
  try {
    const r = runInNewContext('(() => { const m = new RegExp(src).exec(line); return m ? m[0] : null })()', { src: source, line }, { timeout: MATCH_BUDGET_MS })
    return typeof r === 'string' ? r : null
  } catch {
    return null
  }
}

export class InstanceRecords {
  private recs = new Map<string, InstanceRecord>()
  private loaded = false
  private seen = new Map<string, string>() // each record as last written (persist)
  private written: number | null = null
  private jobs = new Map<string, Job>()
  private exited = new Set<string>() // a process the kernel saw end (its own child)
  private signins = new Map<string, { link: string; at: number }>()
  private mints = new Map<string, { abort: AbortController; done: Promise<unknown> }>() // a sign-in link being made
  // the keys the owner's choices handed each instance, since the kernel started: masked (masks)
  private handed = new Map<string, Set<string>>()
  private tails = new Map<string, string[]>()
  private ticker: NodeJS.Timeout | null = null
  private ticking = false
  private memSwitches = new Map<string, UpgradeSwitch>()
  private logins = new Map<string, Record<string, LoginState>>() // engine → what readLogins was last told
  private linked = new Map<string, string>() // instance → the projects its links were last laid for
  private asked = new Map<string, number>() // upstream → when the kernel last asked it

  // the machines each app said it has, under the step that read them; when it
  // was last asked; who waits for the next asking; the commands running
  private machines = new Map<string, { step: string; list: AppMachine[] }>()
  private machinesAt = new Map<string, number>()
  private machinesWanted = new Set<string>()
  private machineReads = new Map<string, { abort: AbortController; done: Promise<unknown> }>()
  private halting = new Set<string>() // being stopped: no command starts beside it
  private watching = new Map<string, { cancelled: boolean }>() // supervision looking at it
  private recovered = false

  private handsOf = new Map<string, TargetHands>()

  constructor(private o: InstanceRecordsOptions) {}

  // ── the targets' hands (target.ts) ──

  private hands(target: string): TargetHands | null {
    const had = this.handsOf.get(target)
    if (had) return had
    const host = this.o.hosts[target]
    const factory = this.o.targets?.[target]
    const made = host ? this.machineHands(host) : factory ? factory(this.context()) : null
    if (made) this.handsOf.set(target, made)
    return made
  }

  private context(): TargetContext {
    return {
      set: (r, patch) => {
        const cur = this.recs.get(r.id)
        if (cur) this.set(cur, patch)
      },
      secret: (n) => this.o.secret(n),
      masks: (r) => this.masks(r),
      output: (r, signin, url) => this.outputSink(r, signin, url),
      now: () => this.now(),
    }
  }

  // `this-machine`: a process of the kernel's OS user over its data
  // directory, one release folder per version (catalogs.md «Targets»)
  private machineHands(host: MachineHost): TargetHands {
    return {
      localOnly: true,
      prepare: async (_r, steps, job) => {
        const install = isObj(steps.steps.install) ? steps.steps.install : {}
        const rel = releaseInstallOf(steps.steps)
        if (rel && (releaseAssets(rel, this.platform(), '0') === null || !host.layRelease))
          return {
            ok: false,
            refused: `its publisher's files for ${this.platform()} are not named by its silo — it runs on ${Object.keys(rel.release).join(' and ')}`,
          }
        const runtime = await untilAborted(host.runtime(String(install.node)), job.signal)
        if (!runtime) return { ok: false, refused: 'it was stopped' }
        return 'missing' in runtime ? { ok: false, refused: `it needs ${runtime.missing}` } : { ok: true, ctx: { host, runtime } satisfies MachineCtx }
      },
      newest: (pkg, line) => host.newest(pkg, line),
      hasRelease: (r, v) => this.installed(r, r.steps, v),
      put: (r, steps, ctx, v, job) => this.installRelease(r, host, steps, (ctx as MachineCtx).runtime, v, job as Job),
      run: (r, steps, ctx, v, job) => this.runRelease(r, host, steps, (ctx as MachineCtx).runtime, v, job as Job),
      switchOver: async (r) => {
        await this.stopProcess(r.id, host)
      },
      halt: (r) => this.stopProcess(r.id, host),
      ...(host.once
        ? {
            mint: (r: InstanceRecord, steps: ApprovedSteps, signal: AbortSignal, origin?: string) => this.mintOn(r, host, steps, signal, origin),
            machines: async (r: InstanceRecord, steps: ApprovedSteps, signal: AbortSignal) => {
              const ran = await this.commandOn(r, host, steps, steps.steps.machines as Json, { timeoutMs: MACHINES_MS, signal, engines: false })
              return ran.ok ? ran.stdout : null
            },
          }
        : {}),
      live: async (r) => r.pid !== undefined && r.startTicks !== undefined && !this.exited.has(r.id) && (await host.alive(r.pid, r.startTicks)),
      healthy: async (r) => r.url !== undefined && (await host.healthy(`${r.url}${this.healthPath(r)}`, this.healthHeaders(r))),
      takeDown: async (r, trashFolder) => {
        // the copies of the operator's keys go with it: its data stays, they do not
        takeProvidersAway({ data: this.dataDir(r), noteFile: this.providersNote(r) })
        takeChoicesAway(this.dataDir(r))
        takeProjectsAway(this.dataDir(r))
        // its installed releases into Silos' trash — never its data
        const releases = join(this.instanceDir(r), 'releases')
        if (existsSync(releases)) renameSync(releases, join(trashFolder(), 'releases'))
        try {
          this.retireRuntimeDir(r, trashFolder)
        } catch {
          /* left where it is: the next retire or a reboot's tmp cleaning */
        }
        return existsSync(this.dataDir(r)) ? { data: this.dataDir(r) } : {}
      },
      dataGone: (r) => r.data === undefined || !existsSync(r.data),
      ran: (r, v) => `install ${upstreamName(r.steps.upstream)}@${v}, run ${String((r.steps.steps.run as Json | undefined)?.command ?? '?')}`,
    }
  }

  // an app with a door is asked the way the door asks: under its own
  // loopback name, told the request came to the kernel's loopback address
  private healthHeaders(r: InstanceRecord): Record<string, string> | undefined {
    if (doorOf(r.steps.steps) === null) return undefined
    return { 'x-forwarded-host': this.o.doorHost?.() ?? '127.0.0.1', 'x-forwarded-proto': 'http' }
  }

  // ── the door (door.ts): the apps that answer on the kernel's own address ──

  // every instance whose silo is installed and whose steps declare a door —
  // it holds its addresses whatever its state; its port only while started
  doorApps(): DoorApp[] {
    this.ensure()
    const out: DoorApp[] = []
    for (const r of this.recs.values()) {
      const door = r.declared ? doorOf(r.steps.steps) : null
      if (!door) continue
      const started = ['starting', 'running', 'unhealthy', 'upgrading'].includes(r.state) && r.pid !== undefined && r.port !== undefined
      out.push({ id: r.id, name: r.name, door, ...(started ? { port: r.port! } : {}), ...(r.reach === 'app' ? { open: true } : {}) })
    }
    return out
  }

  // the door's addresses the kernel itself now uses (its own always win)
  private doorTaken(r: InstanceRecord): string[] {
    const door = doorOf(r.steps.steps)
    if (!door) return []
    const own = (this.o.kernelSegments ?? kernelSegments)()
    return [...door.prefixes, ...door.paths].filter((a) => own.has(firstSegment(a)))
  }

  private healthPath(r: InstanceRecord): string {
    return isObj(r.steps.steps.health) && isStr(r.steps.steps.health.http) ? r.steps.steps.health.http : '/'
  }

  // ── the upgrade switch (the operator's) ──

  switchOf(r: { silo: string; id: string }): UpgradeSwitch {
    const v = this.o.switches ? this.o.switches.get(r.silo, r.id) : this.memSwitches.get(r.id)
    return v ?? 'manual'
  }

  // the owner's gesture on the instance's page — never an agent's, never a
  // manifest's. `auto` with a newer release waiting starts on the next pass.
  setSwitch(id: string, mode: string): VerbResult {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    if (!(UPGRADE_SWITCHES as readonly string[]).includes(mode)) return { ok: false, code: 400, reason: `upgrades is one of ${UPGRADE_SWITCHES.join(', ')}` }
    this.writeSwitch(r, mode as UpgradeSwitch)
    this.set(r, { upgrades: mode as UpgradeSwitch })
    const name = `${r.name} on ${r.where}`
    return {
      ok: true,
      value: {
        says:
          mode === 'auto'
            ? `${name} follows its upstream by itself`
            : mode === 'pinned'
              ? `${name} stays on ${r.version ?? 'its release'}`
              : `${name} waits for you on each new release`,
        outcome: mode,
      },
    }
  }

  // the switch a record is born with: the one kept for it, if any; else the
  // one given — an app newly added updates by itself, a further place of one
  // follows the app. A record that already exists keeps what it has.
  private bornWith(r: { silo: string; id: string }, mode: UpgradeSwitch): UpgradeSwitch {
    const kept = this.o.switches ? this.o.switches.get(r.silo, r.id) : this.memSwitches.get(r.id)
    if (kept) return kept
    if (mode !== 'manual') this.writeSwitch(r, mode)
    return mode
  }

  private writeSwitch(r: { silo: string; id: string }, mode: UpgradeSwitch): void {
    if (this.o.switches) this.o.switches.set(r.silo, r.id, mode)
    else this.memSwitches.set(r.id, mode)
  }

  static fileIn(silosRoot: string): string {
    return join(silosRoot, 'kernel', 'instance', 'instances.json')
  }

  private now(): number {
    return this.o.now?.() ?? Date.now()
  }

  // ── the store ──

  load(): void {
    this.loaded = true
    this.recs.clear()
    this.seen.clear()
    if (!existsSync(this.o.file)) return
    let text = ''
    try {
      text = readFileSync(this.o.file, 'utf8')
      const raw = JSON.parse(text) as { records?: unknown; writtenAt?: unknown }
      for (const r of Array.isArray(raw.records) ? raw.records : []) {
        if (isObj(r) && isStr(r.id) && isStr(r.state) && isStr(r.silo) && isObj(r.steps)) this.recs.set(r.id, r as unknown as InstanceRecord)
      }
      this.written = typeof raw.writtenAt === 'number' ? raw.writtenAt : null
      for (const r of this.recs.values()) {
        const { touchedAt: _at, ...rest } = r
        this.seen.set(r.id, JSON.stringify(rest))
      }
    } catch {
      if (text !== '') backupCorruptJson(this.o.file, text, 'apps', { mode: 0o600 })
      this.recs.clear()
    }
  }

  private ensure(): void {
    if (!this.loaded) this.load()
  }

  private persist(silo: string): void {
    this.written = this.now()
    // every persisted change of a record moves its stamp, whatever moved it
    for (const r of this.recs.values()) {
      const { touchedAt, ...rest } = r
      const now = JSON.stringify(rest)
      if (this.seen.get(r.id) === now) continue
      this.seen.set(r.id, now)
      r.touchedAt = Math.max(this.written, (touchedAt ?? 0) + 1)
    }
    mkdirSync(dirname(this.o.file), { recursive: true, mode: 0o700 })
    atomicWriteJson(this.o.file, { version: 1, writtenAt: this.written, records: [...this.recs.values()] }, { mode: 0o600 })
    try {
      this.o.onChange?.(silo)
    } catch {
      /* read at the kernel's next pass */
    }
  }

  private set(r: InstanceRecord, patch: Partial<InstanceRecord>): void {
    const moved = patch.state !== undefined && patch.state !== r.state
    Object.assign(r, patch)
    // a stage belongs to a start or an upgrade under way
    if (!STAGED.includes(r.state)) {
      delete r.stage
      delete r.stageDone
      delete r.stageTotal
    }
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (r as unknown as Json)[k]
    if (moved) r.changedAt = iso(this.now())
    this.persist(r.silo)
  }

  private stage(r: InstanceRecord, stage: InstanceStage, job: Job): void {
    if (job.cancelled || !STAGED.includes(r.state) || r.stage === stage) return
    this.set(r, { stage, stageDone: undefined, stageTotal: undefined })
  }

  private progress(r: InstanceRecord, done: number, total: number, job: Job): void {
    if (job.cancelled || r.stage !== 'download' || total <= 0) return
    const step = (n: number): number => Math.floor((n * PROGRESS_STEPS) / total)
    if (r.stageTotal === total && step(done) === step(r.stageDone ?? 0)) return
    this.set(r, { stageDone: Math.min(done, total), stageTotal: total })
  }

  get(id: string): InstanceRecord | null {
    this.ensure()
    const r = this.recs.get(id)
    return r ? structuredClone(r) : null
  }

  list(silo?: string): InstanceRecord[] {
    this.ensure()
    return [...this.recs.values()].filter((r) => silo === undefined || r.silo === silo).map((r) => structuredClone(r))
  }

  // the engines an app may start and the accounts the owner can give each
  // (this-machine alone: an account is a place on this machine)
  engineAccounts(id: string): EngineAccounts[] {
    this.ensure()
    const r = this.recs.get(id)
    if (!r || !r.declared) return []
    return this.enginesGiven(r, r.steps).map((e) => {
      const login = (account: string): { login?: LoginState } => {
        const s = this.logins.get(e.id)?.[account]
        return s ? { login: s } : {}
      }
      const on = e.accounts.find((a) => a.id === r.accounts?.[e.id])
      const model = on && this.modelOf(r, e.id, on)
      return {
        engine: e.id,
        label: e.label,
        installed: e.path !== null,
        runsOn: on ? [{ account: on.id, label: on.label, ...(model !== undefined ? { model } : {}), ...login(on.id) }] : [],
        options: e.accounts.map((a) => ({
          id: a.id,
          label: a.label,
          ...(a.key !== undefined ? { handsKey: true } : {}),
          ...(a.models?.length ? { models: [...a.models] } : {}),
          ...login(a.id),
        })),
      }
    })
  }

  // what the engines named could run on here, before an instance exists (the
  // sheet where an app is added picks each one's account ahead of approval):
  // the same options engineAccounts gives, with nothing chosen yet
  async enginesOffered(ids: readonly string[]): Promise<Array<Omit<EngineAccounts, 'runsOn'>>> {
    const engines = [...new Set(ids)].flatMap((id) => {
      const e = this.o.engine?.(id) ?? null
      return e ? [e] : []
    })
    const ask = this.o.logins
    const logins = new Map<string, Record<string, LoginState>>()
    if (ask)
      await Promise.all(
        engines.map(async (e) => {
          try {
            logins.set(e.id, await ask(e.id))
          } catch {
            /* said as unknown: no word */
          }
        }),
      )
    return engines.map((e) => ({
      engine: e.id,
      label: e.label,
      installed: e.path !== null,
      options: e.accounts.map((a) => {
        const s = logins.get(e.id)?.[a.id]
        return {
          id: a.id,
          label: a.label,
          ...(a.key !== undefined ? { handsKey: true } : {}),
          ...(a.models?.length ? { models: [...a.models] } : {}),
          ...(s ? { login: s } : {}),
        }
      }),
    }))
  }

  // the main model of the account given: the owner's pick while the account
  // still has it, else its first (undefined: it has none to pick from)
  private modelOf(r: InstanceRecord, engine: string, a: AppEngine['accounts'][number]): string | undefined {
    const picked = r.models?.[engine]
    return picked !== undefined && a.models?.includes(picked) ? picked : a.models?.[0]
  }

  // asks whether the logins of the accounts the apps can be given stand; the
  // answers are what engineAccounts and given say from then on
  async readLogins(): Promise<void> {
    this.ensure()
    const ask = this.o.logins
    if (!ask) return
    const ids = new Set([...this.recs.values()].filter((r) => r.declared).flatMap((r) => this.enginesGiven(r, r.steps).map((e) => e.id)))
    await Promise.all(
      [...ids].map(async (id) => {
        try {
          this.logins.set(id, await ask(id))
        } catch {
          this.logins.delete(id)
        }
      }),
    )
  }

  private enginesGiven(r: InstanceRecord, steps: ApprovedSteps): AppEngine[] {
    if (r.target !== 'this-machine') return []
    return enginesOf(steps.steps).flatMap((id) => {
      const e = this.o.engine?.(id) ?? null
      return e ? [e] : []
    })
  }

  // the owner gives an app one of their accounts (null: takes it back). The
  // engine's next launch reads it (engines.ts): the app is not touched, and
  // an agent already running keeps the one it has.
  // `model`: the main one of the account's own (absent: its first).
  setAccount(id: string, engine: string, account: string | null, model?: string): VerbResult {
    const row = this.engineAccounts(id).find((e) => e.engine === engine)
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    if (!row) return { ok: false, code: 409, reason: `${r.name} does not start ${engine}` }
    const opt = account === null ? null : row.options.find((o) => o.id === account)
    if (opt === undefined) return { ok: false, code: 409, reason: `${account} is not an account ${row.label} can be given` }
    if (model !== undefined && !opt?.models?.includes(model))
      return { ok: false, code: 409, reason: `${model} is not a model ${opt ? opt.label : 'no account'} has` }
    // an app with no data yet, or retired, is given it at its start
    if (!['absent', 'retired'].includes(r.state) && existsSync(this.dataDir(r))) {
      try {
        this.choose(
          r,
          this.enginesGiven(r, r.steps).find((e) => e.id === engine)!,
          account,
          model,
        )
      } catch (e) {
        return { ok: false, code: 409, reason: `${r.name} was not given it: ${e instanceof Error ? e.message : String(e)}` }
      }
    }
    const { [engine]: _had, ...rest } = r.accounts ?? {}
    const { [engine]: _model, ...others } = r.models ?? {}
    this.set(r, { accounts: opt ? { ...rest, [engine]: opt.id } : rest, models: model !== undefined ? { ...others, [engine]: model } : others })
    return {
      ok: true,
      value: {
        says: `${r.name} ${opt ? `runs ${row.label} on ${opt.label}${model !== undefined ? `, ${model}` : ''}` : `has no ${row.label} account of yours`}`,
        outcome: 'account',
      },
    }
  }

  // ── the add gesture (one request: approve, give the accounts, start) ──

  // why the picks cannot be given to what this manifest brings (null: they
  // can) — asked before the approval writes anything
  checkPicks(manifest: Json, picks: AccountPicks): string | null {
    const apps = isObj(manifest.spec) && Array.isArray((manifest.spec as Json).apps) ? ((manifest.spec as Json).apps as unknown[]).filter(isObj) : []
    for (const [appId, byEngine] of Object.entries(picks)) {
      const app = apps.find((a) => a.id === appId)
      const steps = app ? approvedStepsOf(app, 'this-machine') : null
      if (!steps) return `no app ${appId} here to give an account to`
      for (const [id, pick] of Object.entries(byEngine)) {
        const e = enginesOf(steps.steps).includes(id) ? (this.o.engine?.(id) ?? null) : null
        if (!e) return `${String(app!.name)} does not start ${id}`
        const a = e.accounts.find((x) => x.id === pick.account)
        if (!a) return `the account you chose for ${e.label} is no longer there — choose again`
        if (pick.model !== undefined && !a.models?.includes(pick.model)) return `${pick.model} is not a model ${a.label} has — choose again`
      }
    }
    return null
  }

  // Gives each app of the silo, where the kernel runs it, the accounts picked
  // — kept on its record, so every later start has them — and answers the
  // ones a start is for.
  takePicks(silo: string, picks: AccountPicks): Array<{ id: string; app: string; name: string }> {
    this.ensure()
    const out: Array<{ id: string; app: string; name: string }> = []
    for (const r of [...this.recs.values()]) {
      if (r.silo !== silo || !r.declared || r.target !== 'this-machine') continue
      for (const [engine, pick] of Object.entries(Object.hasOwn(picks, r.app) ? picks[r.app]! : {})) this.setAccount(r.id, engine, pick.account, pick.model)
      if (['absent', 'stopped', 'failed', 'retired'].includes(r.state)) out.push({ id: r.id, app: r.app, name: r.name })
    }
    return out
  }

  // the Vault entries named, and whether this Silos holds each
  secretsHeld(names: readonly string[]): Array<{ name: string; held: boolean }> {
    return [...new Set(names)].map((name) => ({ name, held: (this.o.secret(name) ?? '') !== '' }))
  }

  // …and, of a running app, when it counts
  async giveAccount(id: string, engine: string, account: string | null, model?: string): Promise<VerbResult> {
    const on = (): string => {
      const e = this.engineAccounts(id).find((x) => x.engine === engine)
      return JSON.stringify(e?.runsOn.map((x) => [x.account, x.model]))
    }
    const was = on()
    const set = this.setAccount(id, engine, account, model)
    const r = this.recs.get(id)
    if (!set.ok || !r || on() === was || !['starting', 'running', 'unhealthy', 'upgrading'].includes(r.state)) return set
    return { ok: true, value: { says: `${set.value.says} — from the next agent it starts`, outcome: 'account' } }
  }

  // A provider or an account changed in Settings: every app's choice is
  // written again from what holds now — a replaced key reaches the next agent
  // the app starts, and one that is gone is taken away with its choice.
  refreshChoices(): void {
    this.ensure()
    for (const r of this.recs.values()) {
      if (!r.accounts || ['absent', 'retired'].includes(r.state) || !existsSync(this.dataDir(r))) continue
      let kept = r.accounts
      for (const e of this.enginesGiven(r, r.steps)) {
        const chosen = r.accounts[e.id]
        if (chosen === undefined) continue
        const still = e.accounts.some((a) => a.id === chosen)
        try {
          this.choose(r, e, still ? chosen : null, r.models?.[e.id])
        } catch {
          /* its next start writes it */
        }
        if (!still) {
          const { [e.id]: _gone, ...rest } = kept
          kept = rest
        }
      }
      if (kept !== r.accounts) this.set(r, { accounts: kept })
    }
  }

  // The launchers and choices of the apps that run now, laid again: an app
  // started by an earlier kernel gets today's launcher without a restart
  // (what it finds first in its PATH is this file, read at each launch).
  relayEngines(): void {
    this.ensure()
    for (const r of this.recs.values()) {
      if (!['starting', 'running', 'unhealthy'].includes(r.state) || !existsSync(this.dataDir(r))) continue
      try {
        const given = this.enginesGiven(r, r.steps)
        if (given.length === 0) continue
        for (const e of given) this.choose(r, e, r.accounts?.[e.id] ?? null, r.models?.[e.id])
        layEngines(this.dataDir(r), given)
      } catch {
        /* its next start lays them */
      }
    }
  }

  // the operator's project folders as an app is handed them (step `projects`);
  // `there`: false, the folder is not on this machine and no link leads to it
  projects(): Array<{ folder: string; there: boolean }> {
    const all = this.o.projects?.() ?? []
    const there = new Set(linkable(all))
    return all.map((folder) => ({ folder, there: there.has(folder) }))
  }

  // The operator's projects moved (an agent born, a folder given): the links
  // of the apps that run now follow, with nothing started again.
  refreshProjects(): void {
    this.ensure()
    for (const r of this.recs.values())
      if (['starting', 'running', 'unhealthy'].includes(r.state) && !this.jobs.has(r.id) && existsSync(this.homeDir(r))) this.linkProjects(r, r.steps)
  }

  // Only when what there is to link changed since: a link the app or the user
  // took away stays away until then, or until the next start (`always`).
  // They are a convenience: a folder that cannot take them holds no start up,
  // and the record says so.
  private linkProjects(r: InstanceRecord, steps: ApprovedSteps, always = false): void {
    const into = projectsPlace(steps.steps)
    const projects = into === null ? [] : linkable(this.o.projects?.() ?? [])
    const now = JSON.stringify([into, projects])
    if (!always && this.linked.get(r.id) === now) return
    this.linked.set(r.id, now)
    let left: string | undefined
    try {
      layProjects({ data: this.dataDir(r), into, projects })
    } catch (e) {
      left = `your projects could not be linked in ${into ?? 'its data'}: ${e instanceof Error ? e.message : String(e)}`
    }
    if (left !== r.projectsLeft) this.set(r, { projectsLeft: left })
  }

  private choose(r: InstanceRecord, e: AppEngine, account: string | null, model?: string): void {
    writeChoice(this.dataDir(r), e, account, model)
    const key = e.accounts.find((a) => a.id === account)?.key
    if (key) this.handed.set(r.id, (this.handed.get(r.id) ?? new Set()).add(key))
  }

  // who reaches the app's door from outside this machine (the owner's choice)
  reachOf(id: string): 'owner' | 'app' | null {
    this.ensure()
    const r = this.recs.get(id)
    return r && r.declared && doorOf(r.steps.steps) ? (r.reach === 'app' ? 'app' : 'owner') : null
  }

  setReach(id: string, reach: string): VerbResult {
    const r = this.recs.get(id)
    if (!r || this.reachOf(id) === null) return { ok: false, code: 404, reason: `no instance ${id} that opens inside Silos` }
    if (reach !== 'owner' && reach !== 'app') return { ok: false, code: 400, reason: 'reach is owner or app' }
    this.set(r, { reach: reach === 'app' ? 'app' : undefined })
    return {
      ok: true,
      value: {
        says:
          reach === 'app'
            ? `${r.name} is reached by anyone who has its address — its own sign-in is all that stands in front`
            : `${r.name} is reached from outside this machine only by who signed in to Silos`,
        outcome: 'reach',
      },
    }
  }

  // what runs here and what each app was given — names and labels, never a value
  given(): Array<{
    id: string
    silo: string
    app: string
    name: string
    where: string
    state: string
    version?: string
    availableVersion?: string
    startable: boolean
    upgrades: UpgradeSwitch
    dataKept?: true
    stage?: InstanceStage
    stageDone?: number
    stageTotal?: number
    since?: string
    why?: string
    door: boolean
    reach: 'owner' | 'app' | null
    engines: Array<Omit<EngineAccounts, 'options'> & { canGive: boolean }>
    providers: string[] | null
    secrets: Array<{ name: string; held: boolean; optional?: true }>
    takesProjects?: true
    saysMachines?: true
    machines?: AppMachine[]
  }> {
    this.ensure()
    return [...this.recs.values()]
      .filter((r) => r.declared)
      .map((r) => ({
        id: r.id,
        silo: r.silo,
        app: r.app,
        name: r.name,
        where: r.where,
        state: r.state,
        ...(r.version !== undefined ? { version: r.version } : {}),
        ...(r.availableVersion !== undefined ? { availableVersion: r.availableVersion } : {}),
        startable: this.guards(r).guards.startable!,
        upgrades: this.switchOf(r),
        // while it starts or upgrades: where it is, so the wait is seen from anywhere
        ...(r.stage !== undefined ? { stage: r.stage } : {}),
        ...(r.stageDone !== undefined && r.stageTotal !== undefined ? { stageDone: r.stageDone, stageTotal: r.stageTotal } : {}),
        ...(r.why !== undefined && r.why !== '' ? { why: r.why } : {}),
        // when it came to the state it is in: how long a start has been
        ...(r.state === 'starting' || r.state === 'upgrading' ? { since: r.changedAt } : {}),
        door: doorOf(r.steps.steps) !== null,
        reach: this.reachOf(r.id),
        // retired with its data still there: adding it again uses it
        ...(r.state === 'retired' && r.data !== undefined && existsSync(r.data) ? { dataKept: true as const } : {}),
        // canGive: the operator holds something this engine can run on (none: it signs in inside the app)
        engines: this.engineAccounts(r.id).map(({ options, ...e }) => ({ ...e, canGive: options.length > 0 })),
        providers: r.target === 'this-machine' && isObj(r.steps.steps.providers) ? keyedProviders(this.o.providers?.() ?? []).map((p) => p.label) : null,
        secrets: r.steps.secrets.map((s) => ({ name: s.name, held: this.o.secret(s.name) !== null, ...(s.optional ? { optional: true as const } : {}) })),
        ...(projectsPlace(r.steps.steps) !== null ? { takesProjects: true as const } : {}),
        ...(r.steps.steps.machines !== undefined ? { saysMachines: true as const } : {}),
        ...this.machinesOf(r),
      }))
  }

  // the machines it last said it has, but the one it runs on. How each stands
  // is said only while the app runs: stopped, nobody is looking at them.
  private machinesOf(r: InstanceRecord): { machines?: AppMachine[] } {
    const said = this.machines.get(r.id)
    if (!said || r.state === 'absent' || r.state === 'retired' || said.step !== JSON.stringify(r.steps.steps.machines)) return {}
    return { machines: said.list.map(({ state, ...m }) => (r.state === 'running' && state !== undefined ? { ...m, state } : m)) }
  }

  // Asks each running app that declares it which machines it has, waiting for
  // none: the answer is in given() from when it comes (onSaid tells). One
  // asked less than MACHINES_EVERY_MS ago is asked by the tick once it may be.
  readMachines(): void {
    this.ensure()
    for (const r of this.recs.values())
      if (r.declared && r.steps.steps.machines !== undefined) {
        this.machinesWanted.add(r.id)
        this.askMachines(r)
      }
  }

  private askMachines(r: InstanceRecord): void {
    const step = r.steps.steps.machines
    if (!isObj(step) || r.state !== 'running' || this.jobs.has(r.id) || this.halting.has(r.id) || this.machineReads.has(r.id)) return
    const asked = this.machinesAt.get(r.id)
    if (asked !== undefined && (!this.machinesWanted.has(r.id) || this.now() - asked < MACHINES_EVERY_MS)) return
    const hands = this.hands(r.target)
    const steps = this.approvedNow(r)
    if (!hands?.machines || !steps) return
    this.machinesAt.set(r.id, this.now())
    this.machinesWanted.delete(r.id)
    const abort = new AbortController()
    const work = (async (): Promise<void> => {
      // as `signin.mint`: a command beside an app that is gone could start one of its own
      if (!(await hands.live(r)) || !(await hands.healthy(r)) || abort.signal.aborted) return
      const out = await hands.machines!(r, steps, abort.signal)
      const list = out === null || abort.signal.aborted ? null : machinesIn(step, maskSecrets(out, this.masks(r)))
      if (list === null) return // what it said before stands
      const said = { step: JSON.stringify(step), list }
      if (JSON.stringify(said) === JSON.stringify(this.machines.get(r.id))) return
      this.machines.set(r.id, said)
      this.o.onSaid?.()
    })()
      .catch(() => {
        /* what it said before stands */
      })
      .finally(() => {
        this.machineReads.delete(r.id)
      })
    this.machineReads.set(r.id, { abort, done: work })
  }

  // what an uninstall of the silo would retire, for its dialog: each live
  // instance by name and target, where its data stays, and what its target
  // keeps billing for (silo-standard-v0 «uninstalling a silo with apps»)
  retiresAt(silo: string): Array<{ id: string; name: string; where: string; data?: string; keepsBilling?: string }> {
    this.ensure()
    return [...this.recs.values()]
      .filter((r) => r.silo === silo && r.state !== 'absent' && r.state !== 'retired')
      .map((r) => {
        const billing = targetEntry(r.target)?.keepsBilling
        const data = r.data ?? (existsSync(this.dataDir(r)) ? this.dataDir(r) : undefined)
        return { id: r.id, name: r.name, where: r.where, ...(data ? { data } : {}), ...(billing ? { keepsBilling: billing } : {}) }
      })
  }

  // ── what the silo reader takes ──

  // the records of ONE silo (the kind is scoped to its silo)
  forSilo(silo: string): KernelRecordSource {
    return {
      records: (now?: number) => this.records(silo, now),
      lastWrite: () => {
        this.ensure()
        return this.written
      },
    }
  }

  records(silo: string, _now?: number): KernelRecord[] {
    this.ensure()
    return [...this.recs.values()]
      .filter((r) => r.silo === silo)
      .map((r) => ({ id: r.id, value: this.served(r), writtenAt: Math.max(r.touchedAt ?? 0, Date.parse(r.changedAt) || 0) }))
  }

  private served(r: InstanceRecord): Json {
    const value: Json = Object.fromEntries(Object.entries(r).filter(([k, v]) => !INTERNAL.has(k) && v !== undefined))
    value.upgrades = this.switchOf(r)
    const g = this.guards(r)
    Object.assign(value, g.guards)
    if (g.why !== null) value.why = g.why
    else if (r.state === 'running' && r.why === undefined && (r.providersLeft ?? r.projectsLeft) !== undefined)
      value.why = [r.providersLeft, r.projectsLeft].filter((x) => x !== undefined).join(' — ')
    const taken = this.doorTaken(r)
    if (taken.length > 0) value.why = `Silos now uses ${taken.join(', ')} itself: ${r.name} no longer answers there${g.why !== null ? ` — ${g.why}` : ''}`
    return value
  }

  private platform(): string {
    return this.o.platform ?? platformHere()
  }
  // a release put in place whole (installRelease renames it there once complete)
  private installed(r: InstanceRecord, steps: ApprovedSteps, version: string): boolean {
    const release = this.releaseDir(r, version)
    return releaseInstallOf(steps.steps) ? existsSync(release) : existsSync(join(release, 'node_modules', upstreamName(steps.upstream), 'package.json'))
  }
  // the script behind a declared command, in the installed release and nowhere else
  private scriptOf(r: InstanceRecord, host: MachineHost, steps: ApprovedSteps, version: string, command: string): string | null {
    const rel = releaseInstallOf(steps.steps)
    if (!rel) return host.binOf(this.releaseDir(r, version), upstreamName(steps.upstream), command)
    const path = Object.prototype.hasOwnProperty.call(rel.bins, command) ? rel.bins[command] : undefined
    return typeof path === 'string' ? scriptIn(this.releaseDir(r, version), path) : null
  }
  private releaseDir(r: InstanceRecord, version: string): string {
    return join(this.instanceDir(r), 'releases', version)
  }
  private instanceDir(r: InstanceRecord): string {
    return join(this.o.appsDir, r.silo, r.app, r.target)
  }
  private dataDir(r: InstanceRecord): string {
    return join(this.instanceDir(r), 'data')
  }
  private homeDir(r: InstanceRecord, steps: ApprovedSteps = r.steps): string {
    return join(this.dataDir(r), homeOf(steps.steps))
  }
  private providersNote(r: InstanceRecord): string {
    return join(this.instanceDir(r), 'providers.json')
  }
  private logFile(r: InstanceRecord): string {
    return join(this.instanceDir(r), 'log', 'output.log')
  }
  // short (a Unix socket's path is capped at 108 bytes) and unique per
  // instance AND per install: named from a hash of the instance's folder
  private runtimeDir(r: InstanceRecord): string {
    return join(this.o.runtimeRoot ?? tmpdir(), `silos-app-${createHash('sha256').update(this.instanceDir(r)).digest('hex').slice(0, 12)}`)
  }

  // the runtime directory, made (or taken back) private: a directory —
  // never a link —, the kernel's user's, 0700. One that is not (another
  // user squatting the name in a shared folder) is refused, never used.
  private ensureRuntimeDir(r: InstanceRecord): string | { refused: string } {
    const dir = this.runtimeDir(r)
    try {
      mkdirSync(dirname(dir), { recursive: true })
    } catch {
      /* said by the mkdir below */
    }
    try {
      mkdirSync(dir, { mode: 0o700 })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return { refused: `its runtime directory ${dir} could not be made (${(e as Error).message})` }
    }
    const st = lstatSync(dir)
    const uid = typeof process.getuid === 'function' ? process.getuid() : st.uid
    if (!st.isDirectory() || st.uid !== uid) return { refused: `its runtime directory ${dir} is not Silos' own — nothing was started there` }
    if ((st.mode & 0o777) !== 0o700) chmodSync(dir, 0o700)
    return dir
  }

  // at retire: into the trash when it holds anything, removed when empty
  private retireRuntimeDir(r: InstanceRecord, trashed: () => string): void {
    const dir = this.runtimeDir(r)
    let st
    try {
      st = lstatSync(dir)
    } catch {
      return
    }
    const uid = typeof process.getuid === 'function' ? process.getuid() : st.uid
    if (!st.isDirectory() || st.uid !== uid) return
    if (readdirSync(dir).length === 0) {
      rmdirSync(dir)
      return
    }
    const dest = join(trashed(), 'runtime')
    try {
      renameSync(dir, dest)
    } catch {
      // another file system (a tmpfs): copied — sockets are not files, they
      // stay behind — then the folder goes
      cpSync(dir, dest, {
        recursive: true,
        filter: (src) => {
          try {
            const x = lstatSync(src)
            return x.isDirectory() || x.isFile() || x.isSymbolicLink()
          } catch {
            return false
          }
        },
      })
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // the required secrets the Vault does not hold — this target's credential
  // included, another target's never (it is used against that target alone)
  private missingSecrets(r: InstanceRecord): string[] {
    const own = targetEntry(r.target)?.credential ?? null
    return r.steps.secrets
      .filter((s) => !s.optional && (s.name === own || !Object.values(TARGETS).some((t) => t.credential === s.name)))
      .filter((s) => (this.o.secret(s.name) ?? '') === '')
      .map((s) => s.name)
  }

  // whether the silo still approves exactly the steps on record
  private approvedNow(r: InstanceRecord): ApprovedSteps | null {
    const apps = this.o.appsOf(r.silo)
    const app = apps?.find((a) => a.id === r.app)
    const s = app ? approvedStepsOf(app, r.target) : null
    return s && stepsHash(s) === r.stepsHash ? s : null
  }

  // the instance's steps declare a command that makes a sign-in link, and
  // its target can run it
  private mintable(r: InstanceRecord): boolean {
    const signin = r.steps.steps.signin
    return isObj(signin) && isObj(signin.mint) && this.hands(r.target)?.mint !== undefined && this.approvedNow(r) !== null
  }

  private guards(r: InstanceRecord): { guards: Record<string, boolean>; why: string | null } {
    const st = r.state
    const hands = this.hands(r.target)
    const missing = this.missingSecrets(r)
    const canStart = ['absent', 'stopped', 'failed', 'retired'].includes(st) && r.retiring === undefined
    const startable = canStart && r.declared && hands !== null && missing.length === 0 && this.approvedNow(r) !== null
    const sign = this.signins.get(r.id)
    // the link's 10 minutes run on the engine's own clock (it stamped the capture)
    const signable =
      (sign !== undefined && this.now() - sign.at < SIGNIN_TTL_MS && ['starting', 'running', 'unhealthy'].includes(st)) ||
      ((st === 'running' || st === 'unhealthy') && this.mintable(r))
    const guards = {
      openable: (st === 'running' || st === 'unhealthy') && (isStr(r.url) || r.door === true),
      startable,
      stoppable: STARTED.includes(st) && r.retiring === undefined,
      upgradable: (st === 'running' || st === 'unhealthy') && isStr(r.availableVersion),
      revertible:
        (st === 'running' || st === 'unhealthy' || st === 'failed') && isStr(r.previousVersion) && hands !== null && hands.hasRelease(r, r.previousVersion),
      retirable: st !== 'absent' && st !== 'retired' && r.retiring === undefined,
      signable,
    }
    // what keeps a start from being offered, in words (the state's own words otherwise)
    let why: string | null = null
    if (canStart && !startable) {
      if (!r.declared) why = `the silo no longer declares ${r.name} on ${r.where}`
      else if (!hands) why = `this Silos cannot run apps on ${r.where} yet`
      else if (missing.length > 0) why = `add ${missing.join(' and ')} to the Vault to start it`
      else if (this.approvedNow(r) === null) why = 'the silo is not active, or its steps changed — approve it to start this'
    } else if (st === 'absent' && startable && targetEntry(r.target)?.bills) {
      // what Start will make it bill, before the owner's yes (catalogs.md `start-instance`)
      why = `not installed — ${targetEntry(r.target)!.bills}`
    }
    return { guards, why }
  }

  // ── approval, update, uninstall (the installer's hooks) ──

  // The silo's approved manifest: one record per app × declared target —
  // `absent` when new; the steps snapshot refreshed on the ones that exist;
  // a record whose app or target the manifest dropped is retired (its data
  // stays). Approving starts nothing. Running instances whose steps changed
  // are started again under the new steps (an update takes effect at once).
  approved(silo: string, manifest: Json): void {
    this.ensure()
    const spec = isObj(manifest.spec) ? manifest.spec : {}
    const apps = (Array.isArray(spec.apps) ? spec.apps : []).filter(isObj)
    if (apps.length === 0 && ![...this.recs.values()].some((r) => r.silo === silo)) return
    const keep = new Set<string>()
    const restart: string[] = []
    for (const app of apps) {
      const targets = Object.keys(isObj(app.targets) ? app.targets : {})
      const home = homeTarget(targets)
      for (const target of targets) {
        const steps = approvedStepsOf(app, target)
        if (!steps) continue
        const id = `${silo}~${String(app.id)}~${target}`
        const cur = this.recs.get(id)
        // one instance, where the kernel runs: a further target is an offer,
        // with a record only once the owner placed the app there (or one a
        // kernel before this rule had already brought to life)
        if (target !== home && !(cur && (cur.placed === true || cur.state !== 'absent'))) {
          if (cur) this.recs.delete(id)
          continue
        }
        keep.add(id)
        const hash = stepsHash(steps)
        const door = doorOf(steps.steps) !== null ? true : undefined
        if (!cur) {
          const at = iso(this.now())
          this.recs.set(id, {
            id,
            silo,
            app: String(app.id),
            name: String(app.name),
            target,
            where: targetEntry(target)?.where ?? target,
            state: 'absent',
            changedAt: at,
            updatedBy: 'kernel',
            upgrades: this.bornWith({ silo, id }, 'auto'),
            health: 'unknown',
            steps,
            stepsHash: hash,
            declared: true,
            ...(door ? { door } : {}),
          })
          continue
        }
        const changed = cur.stepsHash !== hash
        Object.assign(cur, { steps, stepsHash: hash, declared: true, name: String(app.name), ...(target !== home ? { placed: true } : {}) })
        if (door) cur.door = true
        else delete cur.door
        // said, and kept, before anything moves: a restart of the kernel from
        // here on starts it under the new steps
        if (changed && STARTED.includes(cur.state) && cur.retiring === undefined) restart.push(id)
      }
    }
    const drop: string[] = []
    for (const r of this.recs.values())
      if (r.silo === silo && !keep.has(r.id)) {
        r.declared = false
        drop.push(r.id)
      }
    for (const id of restart) this.restart(this.recs.get(id)!, 'starting again — its steps changed')
    this.persist(silo)
    for (const id of drop) void this.retire(id, 'silos', { why: 'retired by an update of its silo that no longer declares it' })
  }

  // The offers on an instance's page: every further target its app declares
  // (catalogs.md `instance`, «One instance by default») — taken or not.
  offers(id: string): Array<{ target: string; where: string; placed: boolean; state?: string; bills?: string }> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r || !r.declared) return []
    const app = this.o.appsOf(r.silo)?.find((a) => a.id === r.app)
    const targets = Object.keys(app && isObj(app.targets) ? app.targets : {})
    if (homeTarget(targets) !== r.target) return []
    return targets
      .filter((t) => t !== r.target)
      .map((t) => {
        const there = this.recs.get(`${r.silo}~${r.app}~${t}`)
        const bills = targetEntry(t)?.bills
        return {
          target: t,
          where: targetEntry(t)?.where ?? t,
          placed: there !== undefined,
          ...(there ? { state: there.state } : {}),
          ...(bills ? { bills } : {}),
        }
      })
  }

  // The owner takes an offer: one more record, `absent`, on that target —
  // it starts like any other. `place: false` takes it back while absent.
  place(id: string, target: string, place: boolean): VerbResult {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const offer = this.offers(id).find((o) => o.target === target)
    if (!offer) return { ok: false, code: 409, reason: `${r.name} offers no further target ${target}` }
    const there = `${r.silo}~${r.app}~${target}`
    const cur = this.recs.get(there)
    if (!place) {
      if (!cur) return { ok: true, value: { says: `${r.name} is not placed on ${offer.where}`, outcome: 'unplaced' } }
      if (cur.state !== 'absent')
        return { ok: false, code: 409, reason: `${r.name} on ${offer.where} is ${cur.state} — retire it first; only a placement never started is taken back` }
      this.recs.delete(there)
      this.persist(r.silo)
      return { ok: true, value: { says: `${r.name} is no longer offered on ${offer.where}`, outcome: 'unplaced' } }
    }
    if (cur) return { ok: true, value: { says: `${r.name} is already placed on ${offer.where}`, outcome: 'placed' } }
    const app = this.o.appsOf(r.silo)?.find((a) => a.id === r.app)
    const steps = app ? approvedStepsOf(app, target) : null
    if (!steps) return { ok: false, code: 409, reason: `the silo no longer approves ${r.name} on ${offer.where}` }
    this.recs.set(there, {
      id: there,
      silo: r.silo,
      app: r.app,
      name: r.name,
      target,
      where: offer.where,
      state: 'absent',
      changedAt: iso(this.now()),
      updatedBy: 'kernel',
      upgrades: this.bornWith({ silo: r.silo, id: there }, this.switchOf(r)),
      health: 'unknown',
      steps,
      stepsHash: stepsHash(steps),
      declared: true,
      placed: true,
    })
    this.persist(r.silo)
    return { ok: true, value: { says: `${r.name} can now also run on ${offer.where} — start it from its own page`, outcome: 'placed' } }
  }

  // The silo was uninstalled: every instance is retired — they stop, their
  // data stays. All are claimed before the first await.
  async uninstalled(silo: string): Promise<void> {
    this.ensure()
    const mine = [...this.recs.values()].filter((x) => x.silo === silo)
    for (const r of mine) r.declared = false
    this.persist(silo)
    await Promise.all(
      mine
        .filter((r) => this.jobs.has(r.id) || (r.state !== 'absent' && r.state !== 'retired'))
        .map((r) => this.retire(r.id, 'silos', { why: 'retired when its silo was uninstalled' })),
    )
  }

  // What can be started only while its silo is active is stopped once it is
  // not (turned off, its manifest no longer read): its process and its door.
  // Never started again by itself.
  async standing(silo: string): Promise<void> {
    this.ensure()
    if (this.o.appsOf(silo) !== null) return
    await Promise.all(
      [...this.recs.values()]
        .filter((r) => r.silo === silo && r.retiring === undefined && (STARTED.includes(r.state) || this.jobs.has(r.id)))
        .map((r) => this.stop(r.id, 'silos')),
    )
  }

  // Once, before the first look (see AFTER A RESTART OF THE KERNEL).
  recover(): void {
    if (this.recovered) return
    this.recovered = true
    this.ensure()
    for (const r of this.recs.values()) if (!this.jobs.has(r.id)) this.sweepUnfinished(r)
    for (const silo of new Set([...this.recs.values()].map((r) => r.silo))) {
      if (this.o.uninstalled?.(silo)) {
        void this.uninstalled(silo)
        continue
      }
      const apps = this.o.appsOf(silo)
      if (apps) this.approved(silo, { spec: { apps } })
      else void this.standing(silo)
    }
    for (const r of [...this.recs.values()]) {
      if (this.jobs.has(r.id)) continue
      if (r.retiring !== undefined) void this.retire(r.id, 'silos', { why: r.retiring })
      else if (this.o.appsOf(r.silo) === null) continue
      else if (r.pending) this.resume(r, r.pending)
      else if (r.state === 'starting' || r.state === 'upgrading') this.restart(r, 'starting again — Silos restarted while it was starting')
    }
  }

  private sweepUnfinished(r: InstanceRecord): void {
    for (const sub of ['releases', 'added']) {
      const dir = join(this.instanceDir(r), sub)
      let names: string[] = []
      try {
        names = readdirSync(dir)
      } catch {
        continue
      }
      // our own downloads, never finished: nobody's data
      for (const n of names) if (UNFINISHED.test(n)) rmSync(join(dir, n), { recursive: true, force: true })
    }
  }

  // once a new release runs, those that are neither it nor the one Rollback
  // returns go to the trash
  private pruneReleases(r: InstanceRecord): void {
    const dir = join(this.instanceDir(r), 'releases')
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    const old = names.filter((n) => n !== r.version && n !== r.previousVersion && !UNFINISHED.test(n))
    if (old.length === 0 || r.version === undefined) return
    try {
      const to = join(this.o.trashDir, 'apps', `${iso(this.now()).replace(/[:.]/g, '-')}-${r.id}-releases`)
      mkdirSync(to, { recursive: true, mode: 0o700 })
      for (const n of old) renameSync(join(dir, n), join(to, n))
    } catch {
      /* left where they are */
    }
  }

  // ── holders ──

  private claim(id: string, supervised = false): Job {
    const before = this.jobs.get(id)
    before?.cancel()
    const watch = this.watching.get(id)
    if (watch) watch.cancelled = true
    const abort = new AbortController()
    let end = (): void => {}
    const done = new Promise<void>((res) => {
      end = res
    })
    const job: Job = {
      cancelled: false,
      supervised,
      signal: abort.signal,
      done,
      prior: before?.done ?? Promise.resolve(),
      cancel: () => {
        job.cancelled = true
        abort.abort()
      },
      release: () => {
        void job.prior.then(() => {
          if (this.jobs.get(id) === job) this.jobs.delete(id)
          end()
        })
      },
    }
    this.jobs.set(id, job)
    return job
  }

  private runJob(job: Job, id: string, fn: () => Promise<void>): void {
    void (async () => {
      await job.prior
      if (!job.cancelled) await fn()
    })()
      .catch((e: unknown) => {
        const r = this.recs.get(id)
        if (r && !job.cancelled) this.fail(r, 'run', `the kernel could not carry it out (${e instanceof Error ? e.message : String(e)})`, job)
      })
      .finally(() => job.release())
  }

  // started again from wherever it is: what ran is stopped, then brought up
  // under the steps approved now
  private restart(r: InstanceRecord, why: string): void {
    const job = this.claim(r.id)
    this.set(r, { state: 'starting', health: 'unknown', why, stage: undefined, pending: undefined })
    this.runJob(job, r.id, async () => {
      await this.halt(r.id)
      if (job.cancelled) return
      await this.bringUp(r, job, (words) => this.fail(r, 'update', `it could not start: ${words}`))
    })
  }

  // an upgrade or a rollback the kernel's restart cut short, carried out again
  private resume(r: InstanceRecord, p: NonNullable<InstanceRecord['pending']>): void {
    const job = this.claim(r.id)
    this.set(r, {
      state: 'upgrading',
      why: `${p.kind === 'upgrade' ? 'updating' : 'rolling back'} from ${p.from} to ${p.to} — taken up again after Silos restarted`,
    })
    this.runJob(job, r.id, async () => {
      await this.halt(r.id)
      if (job.cancelled) return
      const ok = await this.ready(r, job)
      if (job.cancelled) return
      // it cannot be carried out now: supervision starts the release it came from
      if (typeof ok === 'string')
        return this.set(r, { state: 'unhealthy', health: 'failing', pending: undefined, why: `the ${p.kind} to ${p.to} was cut short and cannot go on: ${ok}` })
      if (p.kind === 'upgrade') await this.upgradeJob(r, ok.hands, ok.steps, ok.ctx, job, p.by, p.to)
      else await this.rollbackJob(r, ok.hands, ok.steps, ok.ctx, job, p.to)
    })
  }

  // ── the verbs ──

  // the work in flight on an instance, awaited (tests; a stop)
  async settled(id: string): Promise<void> {
    await this.jobs.get(id)?.done
  }

  async start(id: string, by = 'owner'): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (r.retiring !== undefined) return { ok: false, code: 409, reason: `${name} is being retired` }
    if (!['absent', 'stopped', 'failed', 'retired'].includes(r.state))
      return { ok: false, code: 409, reason: `${name} is ${r.state} — there is nothing to start` }
    if (this.jobs.has(id)) return { ok: false, code: 409, reason: `${name} is busy — try again in a moment` }
    if (!r.declared) return { ok: false, code: 409, reason: `the silo no longer declares ${name} — nothing was started` }
    const hands = this.hands(r.target)
    if (!hands) return { ok: false, code: 409, reason: `this Silos cannot run apps on ${r.where} yet — nothing was started` }
    const steps = this.approvedNow(r)
    if (!steps)
      return {
        ok: false,
        code: 409,
        reason: `the steps on record for ${name} are not the ones its silo approves now (the silo is off, uninstalled or changed) — nothing was started`,
      }
    const missing = this.missingSecrets(r)
    if (missing.length > 0) return { ok: false, code: 409, reason: `add ${missing.join(' and ')} to the Vault to start ${name} — nothing was started` }
    // claimed and said before the first await: a stop can reach it from here
    const job = this.claim(id)
    const back = this.begin(r, { state: 'starting', health: 'unknown', why: by === 'owner' ? 'starting — started by you' : 'starting again' })
    const prep = await hands.prepare(r, steps, job).catch((e: unknown) => ({ ok: false as const, refused: e instanceof Error ? e.message : String(e) }))
    if (job.cancelled) {
      job.release()
      return { ok: false, code: 409, reason: `${name} was stopped before it started` }
    }
    if (!prep.ok) {
      back()
      job.release()
      return { ok: false, code: 409, reason: `${name}: ${prep.refused} — nothing was started` }
    }
    this.signins.delete(id)
    this.tails.delete(id)
    this.runJob(job, id, () => this.startJob(r, hands, steps, prep.ctx, job))
    return { ok: true, value: { says: `starting ${name}${r.version ? ` (${r.version})` : ''} — its page follows it`, outcome: 'starting' } }
  }

  // the record says what is beginning; the answer puts it back as it was
  // (a refusal touches nothing)
  private begin(r: InstanceRecord, patch: Partial<InstanceRecord>): () => void {
    const { state, health, why, changedAt } = r
    this.set(r, patch)
    return () => {
      this.set(r, { state, health, why })
      r.changedAt = changedAt
      this.persist(r.silo)
    }
  }

  // Silos starting an instance again by itself (its process ended): the same
  // path as start. A failure is retried after a growing wait, until the kernel
  // gives up.
  private relaunch(r: InstanceRecord): void {
    const job = this.claim(r.id, true)
    this.signins.delete(r.id)
    this.tails.delete(r.id)
    this.set(r, { state: 'starting', health: 'unknown', why: 'starting again — Silos started it' })
    this.runJob(job, r.id, () => this.bringUp(r, job, (words) => this.fail(r, 'run', `its process ended and it could not be started again: ${words}`)))
  }

  // what a start needs, asked, then the start itself
  private async bringUp(r: InstanceRecord, job: Job, refused: (words: string) => void): Promise<void> {
    const ok = await this.ready(r, job)
    if (job.cancelled) return
    if (typeof ok === 'string') return refused(ok)
    await this.startJob(r, ok.hands, ok.steps, ok.ctx, job)
  }

  private masks(r: InstanceRecord): Array<{ name: string; value: string }> {
    const given = isObj(r.steps.steps.providers) ? keyedProviders(this.o.providers?.() ?? []).map((p) => ({ name: 'provider key', value: p.apiKey })) : []
    // …and the key of a keyed provider an engine of the app runs on, or ran on: an agent started before the change still does
    const picked = this.enginesGiven(r, r.steps).flatMap((e) => e.accounts.find((a) => a.id === r.accounts?.[e.id])?.key ?? [])
    const engineKeys = [...new Set([...picked, ...(this.handed.get(r.id) ?? [])])].map((value) => ({ name: 'provider key', value }))
    return [
      ...r.steps.secrets.flatMap((s) => {
        const v = this.o.secret(s.name)
        return v ? [{ name: s.name, value: v }] : []
      }),
      ...given,
      ...engineKeys,
    ]
  }

  private tail(r: InstanceRecord): string {
    const lines = this.tails.get(r.id) ?? []
    return lines.length > 0 ? ` — its output ended with: ${lines.slice(-8).join(' ⏎ ')}` : ''
  }

  // a step that did not come up: the record says which, with the tail; the
  // keepers hear it once
  private fail(r: InstanceRecord, step: string, words: string, job?: Job): void {
    const why = maskSecrets(`${step}: ${words}${this.tail(r)}`, this.masks(r)).slice(0, 1500)
    this.signins.delete(r.id)
    // a supervised start again that did not come up: tried once more after a
    // growing wait, until the kernel gives up (then the keepers hear it once)
    const restarts = r.restarts ?? 0
    if (job?.supervised === true && restarts < RESTART_GIVE_UP) {
      this.set(r, {
        pending: undefined,
        state: 'unhealthy',
        health: 'failing',
        why: `started again ${restarts} time${restarts === 1 ? '' : 's'}, not up yet — ${why}`,
        pid: undefined,
        startTicks: undefined,
        nextRestartAt: this.now() + Math.min(RESTART_BASE_MS * 2 ** restarts, RESTART_MAX_MS),
      })
      return
    }
    this.set(r, {
      pending: undefined,
      state: 'failed',
      health: 'unknown',
      why,
      pid: undefined,
      startTicks: undefined,
      restarts: undefined,
      nextRestartAt: undefined,
      unanswered: undefined,
    })
    this.tellKeepers(
      r,
      `${r.name} on ${r.where} did not come up. The steps as they ran: ${this.hands(r.target)?.ran(r, job?.version ?? r.version ?? '?') ?? '?'}. What failed — ${why}`,
    )
  }

  private tellKeepers(r: InstanceRecord, text: string): void {
    const to = this.o.keepers?.(r.silo) ?? []
    for (const k of to) {
      try {
        this.o.tell?.(k, maskSecrets(text, this.masks(r)))
      } catch {
        /* its inbox can't take it */
      }
    }
  }

  // the release `version` installed in its own folder — beside any other,
  // put in place whole only once npm succeeded (a half install is never
  // taken for the release). null: in place.
  private async installRelease(
    r: InstanceRecord,
    host: MachineHost,
    steps: ApprovedSteps,
    runtime: Runtime,
    version: string,
    job: Job,
  ): Promise<StepFailure | null> {
    const pkg = upstreamName(steps.upstream)
    const release = this.releaseDir(r, version)
    if (this.installed(r, steps, version)) return null
    const partial = `${release}.partial-${this.now()}`
    const rel = releaseInstallOf(steps.steps)
    this.stage(r, rel ? 'download' : 'install', job)
    try {
      const res = rel
        ? await host.layRelease!({
            repo: steps.upstream.github!,
            version,
            assets: releaseAssets(rel, this.platform(), version) ?? [],
            dir: partial,
            signal: job.signal,
            onProgress: (done, total) => this.progress(r, done, total, job),
          })
        : await host.install({
            runtime,
            spec: resolveInstall(String((steps.steps.install as Json).npm), { upstream: pkg, version }),
            dir: partial,
            home: this.instanceDir(r),
            signal: job.signal,
          })
      if (job.cancelled) return null
      if (!res.ok) {
        this.tails.set(
          r.id,
          res.output
            .split('\n')
            .map(plainLine)
            .filter((l) => l.trim() !== '')
            .slice(-TAIL_LINES),
        )
        return { step: 'install', words: `${pkg}@${version} could not be installed` }
      }
      // whatever holds the name is not a release: it was not installed()
      if (existsSync(release)) rmSync(release, { recursive: true, force: true })
      renameSync(partial, release)
      return null
    } finally {
      rmSync(partial, { recursive: true, force: true }) // our own download, gone once moved
    }
  }

  // the engines of the step laid in the data, each with the owner's choice
  // beside it — nothing of the choice in the app's own environment
  private engineEnv(r: InstanceRecord, steps: ApprovedSteps, data: string): { bin?: string; env: Record<string, string> } {
    const given = this.enginesGiven(r, steps)
    takeChoicesAway(
      data,
      given.map((e) => e.id),
    )
    if (given.length === 0) return { env: {} }
    for (const e of given) this.choose(r, e, r.accounts?.[e.id] ?? null, r.models?.[e.id])
    const git = this.o.gitConfig?.() ?? null
    return { bin: layEngines(data, given), env: git ? { GIT_CONFIG_GLOBAL: git } : {} }
  }

  private envOf(
    r: InstanceRecord,
    steps: ApprovedSteps,
    runtime: Runtime,
    data: string,
    runtimeDir: string,
    at: { version: string; port: number },
    withEngines = true,
  ): ReturnType<typeof appEnv> {
    const engines: { bin?: string; env: Record<string, string> } = withEngines ? this.engineEnv(r, steps, data) : { env: {} }
    return appEnv({
      vars: { ...runEnv(steps.steps, { ...at, data, host: '127.0.0.1' }), ...engines.env },
      ...(engines.bin ? { engineBin: engines.bin } : {}),
      runtimeBin: runtime.binDir,
      home: this.homeDir(r, steps),
      runtimeDir,
      secrets: steps.secrets,
      valueOf: (n) => this.o.secret(n),
      ...(this.o.baseEnv ? { base: this.o.baseEnv } : {}),
    })
  }

  private async mintOn(
    r: InstanceRecord,
    host: MachineHost,
    steps: ApprovedSteps,
    signal: AbortSignal,
    origin?: string,
  ): Promise<{ output: string } | { failed: string }> {
    const ran = await this.commandOn(r, host, steps, (steps.steps.signin as Json).mint as Json, {
      timeoutMs: MINT_MS,
      signal,
      engines: true,
      ...(origin !== undefined ? { origin } : {}),
    })
    return ran.ok ? { output: ran.output } : { failed: ran.why }
  }

  // a declared command beside the running app (`signin.mint`, `machines`): the
  // bin of the release that runs, resolved and confined as `run` is. `engines`:
  // whether it may start one — laying them writes the owner's picks again
  private async commandOn(
    r: InstanceRecord,
    host: MachineHost,
    steps: ApprovedSteps,
    c: Json,
    o: { timeoutMs: number; signal: AbortSignal; engines: boolean; origin?: string },
  ): Promise<OnceResult> {
    const failed = (why: string): OnceResult => ({ ok: false, why })
    const command = String(c.command)
    if (r.version === undefined || r.port === undefined || r.url === undefined) return failed('its address is not known')
    const script = this.scriptOf(r, host, steps, r.version, command)
    if (script === null) return failed(`${upstreamName(steps.upstream)}@${r.version} provides no bin ${command}`)
    const runtime = await host.runtime(String((steps.steps.install as Json).node))
    if ('missing' in runtime) return failed(`it needs ${runtime.missing}`)
    const data = this.dataDir(r)
    const runDir = this.ensureRuntimeDir(r)
    if (typeof runDir !== 'string') return failed(runDir.refused)
    const env = this.envOf(r, steps, runtime, data, runDir, { version: r.version, port: r.port }, o.engines)
    if (env.missing.length > 0) return failed(`${env.missing.join(' and ')} left the Vault`)
    const args = resolveArgs(Array.isArray(c.args) ? c.args.map(String) : [], {
      version: r.version,
      port: r.port,
      data,
      url: r.url,
      host: '127.0.0.1',
      upstream: upstreamName(steps.upstream),
      release: this.releaseDir(r, r.version),
      origin: o.origin ?? r.url,
    })
    const ran = await host.once!({ node: runtime.node, script, args, cwd: data, env: env.env, timeoutMs: o.timeoutMs, signal: o.signal })
    return ran.ok ? ran : failed(`${command} ${ran.why}`)
  }

  // ONE process of the release `version` over the instance's data, asked
  // `health` within its window, verified on loopback. null: it answers (the
  // record holds its pid, port, url and version; the caller says running).
  // A failure leaves no process behind.
  private async runRelease(
    r: InstanceRecord,
    host: MachineHost,
    steps: ApprovedSteps,
    runtime: Runtime,
    version: string,
    job: Job,
  ): Promise<StepFailure | null> {
    const s = steps.steps
    const pkg = upstreamName(steps.upstream)
    const run = s.run as Json
    const command = String(run.command)
    const script = this.scriptOf(r, host, steps, version, command)
    if (script === null) return { step: 'install', words: `${pkg}@${version} provides no bin ${command}` }
    const data = this.dataDir(r)
    const clash = (this.o.forbidden?.() ?? []).find((p) => {
      const rel = relative(resolve(p), resolve(data))
      return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep))
    })
    if (clash) return { step: 'data', words: `its data directory ${data} would be inside ${clash}` }
    this.stage(r, 'start', job)
    mkdirSync(data, { recursive: true, mode: 0o700 })
    try {
      chmodSync(insideDir(data, homeOf(steps.steps)), 0o700)
    } catch (e) {
      return { step: 'home', words: e instanceof Error ? e.message : String(e) }
    }
    const port = await host.freePort(r.port)
    if (job.cancelled) return null
    const url = `http://127.0.0.1:${port}`
    const args = resolveArgs(Array.isArray(run.args) ? run.args.map(String) : [], {
      version,
      port,
      data,
      url,
      host: '127.0.0.1',
      upstream: pkg,
      release: this.releaseDir(r, version),
    })
    const added = await this.layAdded(r, steps, host, runtime, data, job)
    if (added) return added
    if (job.cancelled) return null
    const step = isObj(s.providers) ? { format: String(s.providers.format), into: String(s.providers.into) } : null
    try {
      const left = layProviders({ data, noteFile: this.providersNote(r), step, providers: this.o.providers?.() ?? [] })
      this.set(r, { providersLeft: left ?? undefined })
    } catch (e) {
      return { step: 'providers', words: e instanceof Error ? e.message : String(e) }
    }
    this.linkProjects(r, steps, true)
    if (job.cancelled) return null
    const runDir = this.ensureRuntimeDir(r)
    if (typeof runDir !== 'string') return { step: 'run', words: runDir.refused }
    const env = this.envOf(r, steps, runtime, data, runDir, { version, port })
    if (env.missing.length > 0) return { step: 'secrets', words: `${env.missing.join(' and ')} left the Vault` }
    if (job.cancelled) return null
    const signin = isObj(s.signin) && isStr(s.signin.match) ? s.signin.match : null
    // nothing of an earlier run is left to answer for this one (a daemon the app left behind keeps the environment it was born with)
    await this.stopStrays(r, host)
    if (job.cancelled) return null
    const spawned = await host.launch({
      node: runtime.node,
      script,
      args,
      cwd: data,
      env: env.env,
      log: this.logFile(r),
      masks: this.masks(r),
      ...(enginesOf(s).length > 0 ? { choices: choicesDir(data) } : {}),
      ...(signin ? { signinMatch: signin } : {}),
    })
    this.exited.delete(r.id)
    this.set(r, { pid: spawned.pid, startTicks: spawned.startTicks, port, url, data })
    spawned.onLine(this.outputSink(r, signin, url))
    spawned.onExit(() => {
      const cur = this.recs.get(r.id)
      if (cur && cur.pid === spawned.pid) {
        this.exited.add(r.id)
        this.signins.delete(r.id)
      }
    })
    if (job.cancelled) return null
    this.stage(r, 'health', job)
    // health within the window
    const health = isObj(s.health) ? s.health : {}
    const path = isStr(health.http) ? health.http : '/'
    const deadline = this.now() + withinMs(health.within)
    let ok = false
    while (!job.cancelled && this.now() < deadline) {
      if (this.exited.has(r.id)) break
      if (await host.healthy(`${url}${path}`, this.healthHeaders(r))) {
        ok = true
        break
      }
      await host.sleep(HEALTH_POLL_MS)
    }
    if (job.cancelled) return null
    if (!ok) {
      const ended = this.exited.has(r.id)
      await this.stopProcess(r.id, host)
      return ended
        ? { step: 'run', words: `${command} ended before it answered ${path}` }
        : { step: 'health', words: `${r.name} did not answer ${path} within ${String(health.within ?? '60s')}` }
    }
    // loopback only, verified
    const addrs = await host.listens(spawned.pid)
    if (job.cancelled) return null
    const beyond = (addrs ?? []).filter((a) => !isLoopbackAddress(a))
    if (beyond.length > 0) {
      await this.stopProcess(r.id, host)
      return { step: 'port', words: `it listened beyond loopback, on ${beyond.join(', ')} — a this-machine app listens on 127.0.0.1 alone` }
    }
    return null
  }

  // `add` (catalogs.md «Steps», «Targets» this-machine): each package's files
  // laid in its folder of {data} before run — a package the kernel ships
  // read from the kernel's own install, a registry package fetched once, alone.
  // The kernel keeps a note of what it laid (outside {data}): a folder that
  // changed is laid again; one it did not lay is never written over (that
  // start fails); a folder laid for an entry the steps no longer carry goes
  // to the trash.
  private async layAdded(r: InstanceRecord, steps: ApprovedSteps, host: MachineHost, runtime: Runtime, data: string, job: Job): Promise<StepFailure | null> {
    const add = (Array.isArray(steps.steps.add) ? steps.steps.add : []).filter(isObj)
    const noteFile = join(this.instanceDir(r), 'added.json')
    let note: Record<string, { source: string; hash: string }> = {}
    try {
      const raw = JSON.parse(readFileSync(noteFile, 'utf8')) as unknown
      if (isObj(raw)) note = raw as typeof note
    } catch {
      /* none yet */
    }
    if (add.length === 0 && Object.keys(note).length === 0) return null
    let trashed: string | null = null
    const toTrash = (path: string, what: string): void => {
      if (trashed === null) {
        trashed = join(this.o.trashDir, 'apps', `${iso(this.now()).replace(/[:.]/g, '-')}-${r.id}-added`)
        mkdirSync(trashed, { recursive: true, mode: 0o700 })
      }
      renameSync(path, join(trashed, what.replace(/\//g, '__')))
    }
    const save = (): void => {
      mkdirSync(dirname(noteFile), { recursive: true, mode: 0o700 })
      writeFileSync(noteFile, JSON.stringify(note), { mode: 0o600 })
    }
    const intos = new Set(add.map((a) => String(a.into)))
    for (const into of Object.keys(note)) {
      if (intos.has(into)) continue
      const dest = join(data, into)
      if (existsSync(dest)) toTrash(dest, into)
      delete note[into]
    }
    for (const a of add) {
      const into = String(a.into)
      const dest = join(data, into)
      if (relative(data, dest).startsWith('..')) return { step: 'add', words: `${into} is not inside its data` }
      let src: string | null
      let source: string
      if (isStr(a.bundled)) {
        source = `bundled:${a.bundled}`
        src = bundledDir(a.bundled, this.o.bundledRoot)
        if (src === null) {
          save()
          return { step: 'add', words: `this Silos ships no package ${a.bundled}` }
        }
      } else {
        source = `npm:${String(a.npm)}`
        src = join(this.instanceDir(r), 'added', String(a.npm).replace(/[@/]/g, '_'))
        if (!existsSync(src)) {
          if (!host.fetchAlone) {
            save()
            return { step: 'add', words: `this Silos cannot fetch ${String(a.npm)} on ${r.where}` }
          }
          const partial = `${src}.partial-${this.now()}`
          try {
            const got = await host.fetchAlone({ runtime, spec: String(a.npm), dir: partial, home: this.instanceDir(r), signal: job.signal })
            if (!got.ok || job.cancelled) {
              if (!got.ok)
                this.tails.set(
                  r.id,
                  got.output
                    .split('\n')
                    .map(plainLine)
                    .filter((l) => l.trim() !== '')
                    .slice(-TAIL_LINES),
                )
              save()
              return { step: 'add', words: `${String(a.npm)} could not be fetched` }
            }
            renameSync(partial, src)
          } finally {
            for (const p of [partial, `${partial}.pack`]) rmSync(p, { recursive: true, force: true }) // our own download
          }
        }
      }
      const want = treeHash(src)
      if (existsSync(dest)) {
        const mine = note[into]
        if (!mine) {
          save()
          return { step: 'add', words: `{data}/${into} holds files Silos did not lay — nothing was replaced there` }
        }
        if (mine.source === source && mine.hash === want && treeHash(dest) === want) continue
        toTrash(dest, into)
      }
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 })
      cpSync(src, dest, { recursive: true })
      noWriteForOthers(dest)
      note[into] = { source, hash: want }
    }
    save()
    return null
  }

  private async startJob(r: InstanceRecord, hands: TargetHands, steps: ApprovedSteps, ctx: unknown, job: Job): Promise<void> {
    const pkg = upstreamName(steps.upstream)
    // the release: the one it last CAME UP on when it can be had again, else
    // the newest of the line — one that never came up is looked for anew
    let version = r.version && hands.hasRelease(r, r.version) ? r.version : null
    if (version === null) {
      version = r.version ?? (await hands.newest(pkg, steps.upstream.line))
      if (job.cancelled) return
      if (version === null)
        return this.fail(r, 'install', `its upstream ${pkg} answered no stable release${steps.upstream.line ? ` in line ${steps.upstream.line}` : ''}`, job)
    }
    job.version = version
    const first = r.version === undefined || r.version !== version
    const installed = await hands.put(r, steps, ctx, version, job)
    if (job.cancelled) return
    if (installed) return this.fail(r, installed.step, installed.words, job)
    const ran = await hands.run(r, steps, ctx, version, job)
    if (job.cancelled) return
    if (ran) return this.fail(r, ran.step, ran.words, job)
    this.set(r, {
      state: 'running',
      version,
      health: 'ok',
      healthAt: iso(this.now()),
      upSince: iso(this.now()),
      why: undefined,
      ...(job.supervised ? {} : { restarts: undefined }),
      nextRestartAt: undefined,
      unanswered: undefined,
      ...(first ? { upgradedAt: iso(this.now()) } : {}),
    })
    if (first) this.pruneReleases(r)
  }

  // ── versions: upgrade, rollback (catalogs.md «Kernel-verbs») ──

  // what a start, an upgrade or a rollback needs before anything moves —
  // refused in words, nothing touched
  private async ready(r: InstanceRecord, job: Job): Promise<{ hands: TargetHands; steps: ApprovedSteps; ctx: unknown } | string> {
    const hands = this.hands(r.target)
    if (!hands || !r.declared) return `this Silos cannot run it on ${r.where}`
    const steps = this.approvedNow(r)
    if (!steps) return 'the steps on record are not the ones its silo approves now'
    const missing = this.missingSecrets(r)
    if (missing.length > 0) return `add ${missing.join(' and ')} to the Vault first`
    const prep = await hands.prepare(r, steps, job).catch((e: unknown) => ({ ok: false as const, refused: e instanceof Error ? e.message : String(e) }))
    if (!prep.ok) return prep.refused
    return { hands, steps, ctx: prep.ctx }
  }

  // upgrade-instance: to the newest release of the line, put in place
  // BESIDE the running one, the old stopped, the new brought up over the
  // same data and asked health. Not up: the previous release put back —
  // failedVersion, a row, one message to the keepers. `by` 'silos': the auto
  // switch, which never tries a failed release again.
  async upgrade(id: string, by = 'owner'): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (!(r.state === 'running' || r.state === 'unhealthy') || !r.version)
      return { ok: false, code: 409, reason: `${name} is ${r.state} — only a running instance is updated` }
    if (!r.availableVersion) return { ok: false, code: 409, reason: `${name} knows no newer release than ${r.version}` }
    if (by !== 'owner' && r.availableVersion === r.failedVersion)
      return { ok: false, code: 409, reason: `${r.availableVersion} did not come up here before — the switch does not try it again` }
    if (this.jobs.has(id)) return { ok: false, code: 409, reason: `${name}: it is busy — try again in a moment — nothing was updated` }
    const from = r.version
    const to = r.availableVersion
    const job = this.claim(id)
    const back = this.begin(r, { state: 'upgrading', why: `updating from ${from} to ${to} — ${by === 'owner' ? 'asked by you' : 'its switch is auto'}` })
    const ok = await this.ready(r, job)
    if (job.cancelled) {
      job.release()
      return { ok: false, code: 409, reason: `${name} was stopped before it was updated` }
    }
    if (typeof ok === 'string') {
      back()
      job.release()
      return { ok: false, code: 409, reason: `${name}: ${ok} — nothing was updated` }
    }
    this.set(r, { pending: { kind: 'upgrade', from, to, by } })
    this.runJob(job, id, () => this.upgradeJob(r, ok.hands, ok.steps, ok.ctx, job, by))
    return { ok: true, value: { says: `updating ${name} from ${from} to ${to} — its page follows it`, outcome: 'upgrading' } }
  }

  // `resumed`: the release a restart of the kernel cut it on the way to
  private async upgradeJob(r: InstanceRecord, hands: TargetHands, steps: ApprovedSteps, ctx: unknown, job: Job, by: string, resumed?: string): Promise<void> {
    const from = r.version!
    const pkg = upstreamName(steps.upstream)
    // upstream re-read: the release must still be there, inside the line
    const to = resumed ?? (await hands.newest(pkg, steps.upstream.line))
    if (job.cancelled) return
    const back = (patch: Partial<InstanceRecord>): void => this.set(r, { state: 'running', pending: undefined, ...patch })
    // nothing moved yet: what runs keeps running (a resumed one has nothing running: supervision starts it)
    if (to === null || compareVersions(to, from) <= 0)
      return back({ availableVersion: undefined, why: `its upstream offers nothing newer than ${from} now — nothing changed` })
    if (by !== 'owner' && to === r.failedVersion)
      return back({ availableVersion: to, why: `${to} did not come up here before — the switch does not try it again` })
    job.version = to
    this.set(r, { pending: { kind: 'upgrade', from, to, by } })
    const installed = await hands.put(r, steps, ctx, to, job)
    if (job.cancelled) return
    if (installed) {
      // nothing was stopped: the old release still runs
      back({ lastUpgrade: 'rolled-back', failedVersion: to, availableVersion: to, why: `the update to ${to} could not be installed — still on ${from}` })
      return this.tellKeepers(
        r,
        `${r.name} on ${r.where}: the update from ${from} to ${to} did not come up — ${installed.step}: ${installed.words}${this.tail(r)}. It is still on ${from}.`,
      )
    }
    await hands.switchOver(r)
    if (job.cancelled) return
    const ran = await hands.run(r, steps, ctx, to, job)
    if (job.cancelled) return
    if (!ran) {
      back({
        health: 'ok',
        healthAt: iso(this.now()),
        upSince: iso(this.now()),
        version: to,
        previousVersion: from,
        availableVersion: undefined,
        upgradedAt: iso(this.now()),
        lastUpgrade: 'ok',
        why: undefined,
        restarts: undefined,
        nextRestartAt: undefined,
        unanswered: undefined,
      })
      return this.pruneReleases(r)
    }
    const said = `${ran.step}: ${ran.words}${this.tail(r)}`
    // the previous release put back over the same data
    const again = await hands.run(r, steps, ctx, from, job)
    if (job.cancelled) return
    if (!again) {
      back({
        health: 'ok',
        healthAt: iso(this.now()),
        upSince: iso(this.now()),
        version: from,
        availableVersion: to,
        lastUpgrade: 'rolled-back',
        failedVersion: to,
        why: maskSecrets(`${to}: ${ran.words} — back on ${from}`, this.masks(r)),
        restarts: undefined,
        nextRestartAt: undefined,
        unanswered: undefined,
      })
      return this.tellKeepers(
        r,
        `${r.name} on ${r.where}: the update from ${from} to ${to} did not come up and Silos put ${from} back. The steps as they ran: ${hands.ran(r, to)} — ${said}`,
      )
    }
    this.set(r, {
      pending: undefined,
      state: 'failed',
      health: 'unknown',
      lastUpgrade: 'failed',
      failedVersion: to,
      availableVersion: to,
      why: maskSecrets(`${to}: ${ran.words} — and ${from} did not come back either: ${again.words}`, this.masks(r)).slice(0, 1500),
      pid: undefined,
      startTicks: undefined,
      restarts: undefined,
      nextRestartAt: undefined,
      unanswered: undefined,
    })
    this.tellKeepers(
      r,
      `${r.name} on ${r.where}: the update from ${from} to ${to} did not come up, and ${from} did not come back either — it waits for you. ${said}; then ${again.step}: ${again.words}`,
    )
  }

  // rollback-instance: the previous release over the same data (the data
  // stays as the newer release left it), health-checked like any start;
  // then PINNED there — the switch would undo it otherwise.
  async rollback(id: string, by = 'owner'): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (!['running', 'unhealthy', 'failed'].includes(r.state) || r.retiring !== undefined)
      return { ok: false, code: 409, reason: `${name} is ${r.state} — there is nothing to roll back` }
    const to = r.previousVersion
    const hands = this.hands(r.target)
    if (!to || !hands || !hands.hasRelease(r, to)) return { ok: false, code: 409, reason: `${name} has no previous release installed to go back to` }
    if (this.jobs.has(id)) return { ok: false, code: 409, reason: `${name}: it is busy — try again in a moment — nothing was rolled back` }
    const from = r.version ?? to
    const job = this.claim(id)
    const back = this.begin(r, { state: 'upgrading', why: `rolling back from ${from} to ${to} — ${by === 'owner' ? 'asked by you' : 'Silos'}` })
    const ok = await this.ready(r, job)
    if (job.cancelled) {
      job.release()
      return { ok: false, code: 409, reason: `${name} was stopped before it was rolled back` }
    }
    if (typeof ok === 'string') {
      back()
      job.release()
      return { ok: false, code: 409, reason: `${name}: ${ok} — nothing was rolled back` }
    }
    this.set(r, { pending: { kind: 'rollback', from, to, by } })
    this.runJob(job, id, () => this.rollbackJob(r, ok.hands, ok.steps, ok.ctx, job, to))
    return { ok: true, value: { says: `rolling back ${name} to ${to} — it stays pinned there`, outcome: 'upgrading' } }
  }

  private async rollbackJob(r: InstanceRecord, hands: TargetHands, steps: ApprovedSteps, ctx: unknown, job: Job, to: string): Promise<void> {
    const from = r.version
    job.version = to
    await hands.switchOver(r)
    if (job.cancelled) return
    const ran = await hands.run(r, steps, ctx, to, job)
    if (job.cancelled) return
    if (ran) return this.fail(r, ran.step, `rolling back to ${to}: ${ran.words}`, job)
    this.writeSwitch(r, 'pinned')
    this.set(r, {
      pending: undefined,
      state: 'running',
      upgrades: 'pinned',
      health: 'ok',
      healthAt: iso(this.now()),
      upSince: iso(this.now()),
      version: to,
      previousVersion: undefined,
      upgradedAt: iso(this.now()),
      availableVersion: from && compareVersions(from, to) > 0 ? from : r.availableVersion,
      why: `rolled back from ${from ?? '?'} by you — pinned on ${to}`,
      restarts: undefined,
      nextRestartAt: undefined,
      unanswered: undefined,
    })
  }

  // ── upstream: asked at most once a day per upstream, anonymously; silent
  // on failure (checkedAt says when it last answered) ──
  async checkUpstreams(): Promise<void> {
    if (this.o.upstreamCheck === false) return
    const groups = new Map<string, InstanceRecord[]>()
    for (const r of this.recs.values()) {
      if (r.state === 'absent' || r.state === 'retired' || !r.version || !this.hands(r.target)) continue
      const key = `${upstreamName(r.steps.upstream)}\0${r.steps.upstream.line ?? ''}`
      groups.set(key, [...(groups.get(key) ?? []), r])
    }
    const now = this.now()
    for (const [key, rs] of groups) {
      const last = this.asked.get(key) ?? Math.max(...rs.map((r) => (r.checkedAt ? Date.parse(r.checkedAt) : -Infinity)))
      if (Number.isFinite(last) && now - last < UPSTREAM_CHECK_MS) continue
      this.asked.set(key, now)
      const first = rs[0]!
      let newest: string | null = null
      try {
        newest = await this.hands(first.target)!.newest(upstreamName(first.steps.upstream), first.steps.upstream.line)
      } catch {
        newest = null
      }
      if (newest === null) continue
      for (const r of rs) {
        if (!r.version) continue
        this.set(r, { checkedAt: iso(this.now()), availableVersion: compareVersions(newest, r.version) > 0 ? newest : undefined })
      }
    }
  }

  // a sign-in match as the link the owner opens, on the instance's own
  // address (null: it would leave it — dropped)
  private linkOf(r: InstanceRecord, m: string, url: string): string | null {
    if (!m.startsWith('/') || /\s/.test(m)) return null
    try {
      const link = new URL(`${url}${m}`)
      const door = doorOf(r.steps.steps)
      // with a door the link is opened at the kernel's own address, in its
      // frame: kept as a path, and only when it is one of the app's addresses
      if (door === null) return link.origin === new URL(url).origin ? link.href : null
      return door.prefixes.some((p) => link.pathname.startsWith(p)) || door.paths.includes(link.pathname) ? `${link.pathname}${link.search}${link.hash}` : null
    } catch {
      return null
    }
  }

  // the app's output (a process's lines, a deployment's log), line by line:
  // the first sign-in match of its own origin into memory alone, a masked tail
  private outputSink(r: InstanceRecord, signin: string | null, url: string): (raw: string) => void {
    const id = r.id
    let captured = false
    return (raw) => {
      const line = plainLine(raw)
      let kept = line
      if (signin) {
        const m = boundedMatch(signin, line)
        if (m !== null) {
          kept = line.split(m).join('[sign-in link]')
          const link = captured ? null : this.linkOf(r, m, url)
          if (link !== null) {
            captured = true
            this.signins.set(id, { link, at: this.now() })
            try {
              this.o.onChange?.(r.silo)
            } catch {
              /* next pass */
            }
          }
        }
      }
      const t = this.tails.get(id) ?? []
      t.push(maskSecrets(kept, this.masks(r)))
      if (t.length > TAIL_LINES) t.shift()
      this.tails.set(id, t)
    }
  }

  // what runs stopped, the way its target stops things; the sign-in link goes with it
  private async halt(id: string): Promise<'stopped' | 'gone' | 'stuck'> {
    const r = this.recs.get(id)
    const hands = r ? this.hands(r.target) : null
    if (!r || !hands) return 'gone'
    this.signins.delete(id)
    return hands.halt(r)
  }

  // SIGTERM to the instance's process group (verified by pid AND start), a
  // short grace, SIGKILL to what is left. Never a stranger's pid.
  private async stopProcess(id: string, host: MachineHost): Promise<'stopped' | 'gone' | 'stuck'> {
    this.halting.add(id)
    try {
      return await this.endProcess(id, host)
    } finally {
      this.halting.delete(id)
    }
  }

  private async endProcess(id: string, host: MachineHost): Promise<'stopped' | 'gone' | 'stuck'> {
    // a command running beside it (a sign-in link being made, its machines
    // being read) is cut first: with its app gone, it could start one of its own
    for (const beside of [this.mints.get(id), this.machineReads.get(id)])
      if (beside) {
        beside.abort.abort()
        await beside.done
      }
    const r = this.recs.get(id)
    if (!r) return 'gone'
    if (r.pid === undefined || r.startTicks === undefined) return (await this.stopStrays(r, host)) ? 'gone' : 'stuck'
    this.signins.delete(id)
    if (!(await host.alive(r.pid, r.startTicks))) {
      this.set(r, { pid: undefined, startTicks: undefined })
      return (await this.stopStrays(r, host)) ? 'gone' : 'stuck'
    }
    host.signal(r.pid, 'SIGTERM')
    const until = this.now() + STOP_GRACE_MS
    while (this.now() < until) {
      if (!(await host.groupAlive(r.pid))) break
      await host.sleep(100)
    }
    let result: 'stopped' | 'stuck' = 'stopped'
    if (await host.groupAlive(r.pid)) {
      host.signal(r.pid, 'SIGKILL')
      await host.sleep(100)
      if (await host.groupAlive(r.pid)) result = 'stuck'
    }
    if (!(await this.stopStrays(r, host))) result = 'stuck'
    this.set(r, { pid: undefined, startTicks: undefined })
    return result
  }

  // What the app started and moved out of its group — a daemon of its own
  // that outlives it, and whatever that daemon runs: found by the HOME the
  // kernel gave the instance (its data directory or the home inside it,
  // nobody else's), stopped the same way. Both are looked for, whatever the
  // steps say now: an update that sets the home apart, or takes it back, stops
  // what was started before it. «What it can start, you can always stop» holds for them too,
  // and a start after this one hands them nothing of the old environment.
  private async stopStrays(r: InstanceRecord, host: MachineHost): Promise<boolean> {
    if (!host.strays || !host.signalStray) return true
    const data = this.dataDir(r)
    const find = async (): Promise<Array<{ pid: number; home: string }>> => {
      const out: Array<{ pid: number; home: string }> = []
      for (const home of [data, join(data, HOME_APART)]) for (const pid of await host.strays!(home)) out.push({ pid, home })
      return out
    }
    let left = await find()
    if (left.length === 0) return true
    for (const { pid, home } of left) await host.signalStray(pid, home, 'SIGTERM')
    const until = this.now() + STOP_GRACE_MS
    while (this.now() < until && (left = await find()).length > 0) await host.sleep(100)
    for (const { pid, home } of left) await host.signalStray(pid, home, 'SIGKILL')
    if (left.length > 0) await host.sleep(100)
    return (await find()).length === 0
  }

  // accepted whatever is under way: it takes the instance from its holder
  async stop(id: string, by = 'owner'): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (r.retiring !== undefined) return { ok: false, code: 409, reason: `${name} is being retired — it stops with that` }
    if (!STARTED.includes(r.state) && !this.jobs.has(id)) return { ok: false, code: 409, reason: `${name} is ${r.state} — there is nothing to stop` }
    const cut = this.jobs.has(id) // a start or upgrade it cancels: nothing had ended by itself
    const job = this.claim(id)
    // said before anything is awaited: a restart of the kernel keeps it stopped
    this.set(r, {
      state: 'stopped',
      health: 'unknown',
      why: by === 'owner' ? 'stopped by you' : 'stopped by Silos',
      pending: undefined,
      restarts: undefined,
      nextRestartAt: undefined,
      unanswered: undefined,
    })
    let how: 'stopped' | 'gone' | 'stuck'
    try {
      how = await this.halt(id)
      await job.prior
      // a start that spawned while it was being cancelled
      const late = await this.halt(id)
      if (how === 'gone') how = late
    } finally {
      job.release()
    }
    return how === 'stuck'
      ? {
          ok: true,
          value: { says: `${name} did not stop all the way on ${r.where} — its record says stopped; some of it may still run there`, outcome: 'partial' },
        }
      : {
          ok: true,
          value: {
            says:
              how === 'gone' && !cut
                ? `${name} had already ended — it stays stopped until you start it`
                : `stopped ${name} — its install, data and address stay`,
            outcome: 'stopped',
          },
        }
  }

  // never superseded: it runs to its end, after a restart of the kernel too
  async retire(id: string, by = 'owner', o: { why?: string } = {}): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (r.retiring !== undefined && this.jobs.has(id)) {
      await this.jobs.get(id)!.done
      return { ok: true, value: { says: `retired ${name}`, outcome: 'retired' } }
    }
    if (r.retiring === undefined && !this.jobs.has(id) && (r.state === 'absent' || r.state === 'retired'))
      return { ok: false, code: 409, reason: `${name} is ${r.state === 'absent' ? 'not installed' : 'already retired'}` }
    const job = this.claim(id)
    this.set(r, { retiring: o.why ?? (by === 'owner' ? 'retired by you' : 'retired by Silos'), pending: undefined })
    try {
      await this.halt(id)
      await job.prior
      await this.halt(id)
      return await this.takeDown(r, name)
    } finally {
      job.release()
    }
  }

  private async takeDown(r: InstanceRecord, name: string): Promise<VerbResult> {
    const id = r.id
    let trashed: string | null = null
    const trashFolder = (): string => {
      if (trashed === null) {
        const stem = join(this.o.trashDir, 'apps', `${iso(this.now()).replace(/[:.]/g, '-')}-${id}`)
        let n = 0
        while (existsSync(n === 0 ? stem : `${stem}-${n}`)) n++
        trashed = n === 0 ? stem : `${stem}-${n}`
        mkdirSync(trashed, { recursive: true, mode: 0o700 })
      }
      return trashed
    }
    const hands = this.hands(r.target)
    let data: string | undefined = r.data
    let lent: string | null = null
    if (hands) {
      try {
        data = (await hands.takeDown(r, trashFolder)).data
      } catch (e) {
        lent = maskSecrets(e instanceof Error ? e.message : String(e), this.masks(r))
      }
    }
    const billing = targetEntry(r.target)?.keepsBilling
    this.set(r, {
      state: 'retired',
      health: 'unknown',
      port: undefined,
      url: undefined,
      previousVersion: undefined,
      retiring: undefined,
      pid: undefined,
      startTicks: undefined,
      // added again, it starts behind the owner's sign-in: who reaches it is asked anew
      reach: undefined,
      why: `${r.retiring}${data ? ` — its data stays in ${data}` : ''}${billing ? `; ${billing}` : ''}${lent ? `; ${lent}` : ''}`,
      data,
      restarts: undefined,
      nextRestartAt: undefined,
      unanswered: undefined,
    })
    return {
      ok: true,
      value: { says: `retired ${name}${trashed ? ` — its releases went to ${trashed}` : ''}${data ? `; its data stays in ${data}` : ''}`, outcome: 'retired' },
    }
  }

  // open-instance: a door, not a mutation — asked of the kernel because only
  // it knows whether the instance answers NOW. A this-machine instance opens
  // from this machine only.
  async open(id: string, o: { local: boolean }): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    if (!(r.state === 'running' || r.state === 'unhealthy') || !r.url)
      return { ok: false, code: 409, reason: `${name} is ${r.state} — there is nothing to open` }
    const hands = this.hands(r.target)
    // through the kernel's own door: a page of the kernel's, from wherever it is reached
    if (r.door === true) {
      if (!hands || !(await hands.healthy(r))) return { ok: false, code: 409, reason: `${name} is not answering right now — nothing to open` }
      return { ok: true, value: { says: `opening ${name} inside Silos`, outcome: 'open', url: framePage(r.silo, r.app) } }
    }
    if (hands?.localOnly && !o.local)
      return {
        ok: false,
        code: 409,
        reason: `${name} opens from this machine only — its address is ${r.url}, loopback; open Silos on this machine to reach it`,
      }
    if (!hands || !(await hands.healthy(r))) return { ok: false, code: 409, reason: `${name} is not answering right now — nothing to open` }
    return { ok: true, value: { says: `opening ${name}`, outcome: 'open', url: r.url } }
  }

  // signin-instance: the link, ONCE, then forgotten — the one that waits, or
  // one the app's own command makes now (`signin.mint`). The answer carries it
  // to the owner's page; the words (which are what an event keeps) never do.
  // `origin`: the address the owner asked from — what `{origin}` says to the
  // command, for an app that must be told where its page is reached
  async signin(id: string, o: { local: boolean; origin?: string }): Promise<VerbResult> {
    this.ensure()
    const r = this.recs.get(id)
    if (!r) return { ok: false, code: 404, reason: `no instance ${id}` }
    const name = `${r.name} on ${r.where}`
    const s = this.signins.get(id)
    const waiting = s !== undefined && this.now() - s.at < SIGNIN_TTL_MS && ['starting', 'running', 'unhealthy'].includes(r.state)
    if (!waiting) this.signins.delete(id)
    if (!waiting && !this.mintable(r))
      return {
        ok: false,
        code: 409,
        reason: `${name} has no sign-in link waiting — a link lasts 10 minutes and is handed once; start the instance again to get another`,
      }
    if (r.door !== true && this.hands(r.target)?.localOnly && !o.local)
      return { ok: false, code: 409, reason: `${name} opens from this machine only — sign in from Silos on this machine` }
    let link: string
    if (waiting) {
      this.signins.delete(id)
      link = s.link
    } else {
      const made = await this.mint(r, o.origin)
      if ('refused' in made) return { ok: false, code: 409, reason: `${name}: no sign-in link — ${made.refused}` }
      link = made.link
    }
    try {
      this.o.onChange?.(r.silo)
    } catch {
      /* next pass */
    }
    return { ok: true, value: { says: `you signed in to ${name} — the link was handed once and forgotten`, outcome: 'signed-in', url: link } }
  }

  // a fresh link from the app's own command, for the answer alone: kept
  // nowhere, and neither it nor the command's output is ever in the words
  private async mint(r: InstanceRecord, origin?: string): Promise<{ link: string } | { refused: string }> {
    const busy = 'one is being made, or it is changing state — try again in a moment'
    if (this.mints.has(r.id) || this.jobs.has(r.id)) return { refused: busy }
    if (r.state !== 'running' && r.state !== 'unhealthy') return { refused: `it is ${r.state}` }
    const abort = new AbortController()
    const work = (async (): Promise<{ link: string } | { refused: string }> => {
      const hands = this.hands(r.target)
      const steps = this.approvedNow(r)
      if (!hands?.mint || !steps) return { refused: 'the steps on record are not the ones its silo approves now' }
      if (!(await hands.live(r)) || !(await hands.healthy(r))) return { refused: 'it is not answering right now' }
      const url = r.url
      const match = String((steps.steps.signin as Json).match)
      const ran = await hands.mint(r, steps, abort.signal, origin)
      if (abort.signal.aborted || r.url !== url) return { refused: 'it stopped meanwhile' }
      if ('failed' in ran) return { refused: ran.failed }
      for (const raw of ran.output.split('\n')) {
        const m = boundedMatch(match, plainLine(raw))
        const link = m === null ? null : this.linkOf(r, m, url!)
        if (link !== null) return { link }
      }
      return { refused: 'its command printed none' }
    })().catch(() => ({ refused: 'its command could not be run' }))
    this.mints.set(r.id, { abort, done: work })
    try {
      return await work
    } finally {
      this.mints.delete(r.id)
    }
  }

  // ── supervision ──

  startSupervision(o: { poll: boolean; everyMs?: number }): void {
    this.ensure()
    this.relayEngines()
    if (o.poll) {
      void this.tick()
      this.ticker = setInterval(() => {
        void this.tick()
      }, o.everyMs ?? SUPERVISE_MS)
      this.ticker.unref()
    }
  }

  stopSupervision(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      this.recover()
      this.refreshProjects() // a folder made, or mounted, after its agent was
      try {
        await this.checkUpstreams()
      } catch {
        /* silence: a network Silos does not have */
      }
      // side by side: one that is slow to answer holds up no other
      await Promise.all(
        [...this.recs.values()].map(async (r) => {
          if (this.jobs.has(r.id)) return
          try {
            await this.supervise(r)
          } catch {
            /* one instance never stops the rest */
          }
          this.askMachines(r)
          // the auto switch: upgrade-instance's path, from running only, never a release that failed here
          if (!this.jobs.has(r.id) && r.state === 'running' && this.switchOf(r) === 'auto' && r.availableVersion && r.availableVersion !== r.failedVersion) {
            void this.upgrade(r.id, 'silos').catch(() => {
              /* said on its record */
            })
          }
        }),
      )
    } finally {
      this.ticking = false
    }
  }

  private async supervise(r: InstanceRecord): Promise<void> {
    // a retired record whose data is gone says nothing any more: absent
    if (r.state === 'retired' && this.hands(r.target)?.dataGone(r) === true) {
      this.set(r, { state: 'absent', data: undefined, why: undefined })
      return
    }
    if (!STARTED.includes(r.state)) return
    if (this.o.appsOf(r.silo) === null) {
      await this.stop(r.id, 'silos')
      return
    }
    const hands = this.hands(r.target)
    if (!hands) return
    // a look, not a claim: whoever claims the instance ends it
    const watch = { cancelled: false }
    this.watching.set(r.id, watch)
    const stale = (): boolean => watch.cancelled || this.recs.get(r.id) !== r
    try {
      const live = await hands.live(r)
      if (stale()) return
      if (!live) {
        // its process ended: started again — same release, same data — after a growing wait
        const restarts = r.restarts ?? 0
        if (restarts >= RESTART_GIVE_UP) {
          this.set(r, { pid: undefined, startTicks: undefined })
          return this.fail(r, 'run', `its process kept ending — Silos started it ${restarts} times and gave up`)
        }
        const now = this.now()
        if (r.nextRestartAt === undefined) {
          this.set(r, {
            state: 'unhealthy',
            health: 'failing',
            why: 'its process ended — Silos starts it again',
            nextRestartAt: now + Math.min(RESTART_BASE_MS * 2 ** restarts, RESTART_MAX_MS),
            pid: undefined,
            startTicks: undefined,
          })
          return
        }
        if (now < r.nextRestartAt) return
        this.set(r, { restarts: restarts + 1, nextRestartAt: undefined })
        return this.relaunch(r)
      }
      const path = this.healthPath(r)
      const answers = r.url !== undefined && (await hands.healthy(r))
      if (stale()) return
      if (answers) {
        // restarts are forgotten only once it stayed up: one that answers and ends again is given up on
        const settled = r.restarts !== undefined && this.now() - (r.upSince ? Date.parse(r.upSince) : 0) >= RESTART_STABLE_MS
        if (r.state !== 'running' || r.health !== 'ok' || r.unanswered !== undefined || settled)
          this.set(r, {
            state: 'running',
            health: 'ok',
            healthAt: iso(this.now()),
            why: undefined,
            unanswered: undefined,
            ...(settled ? { restarts: undefined } : {}),
          })
        else r.healthAt = iso(this.now()) // a gauge, not a fact: kept with the next write
        return
      }
      const unanswered = (r.unanswered ?? 0) + 1
      if (unanswered >= UNHEALTHY_GIVE_UP) {
        await this.halt(r.id)
        if (stale()) return
        return this.fail(r, 'health', `${r.name} stopped answering ${path} — Silos asked ${unanswered} times, gave up and stopped it`)
      }
      this.set(r, { state: 'unhealthy', health: 'failing', why: `not answering ${path} — Silos keeps asking`, unanswered })
    } finally {
      if (this.watching.get(r.id) === watch) this.watching.delete(r.id)
    }
  }
}

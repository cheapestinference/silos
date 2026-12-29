// apps/steps.ts — the closed vocabulary of `spec.apps` (Silo Standard v0,
// catalogs.md «Steps» and «Targets», conformance.md §14): the targets this
// kernel knows, the placeholders it resolves, the checks the schema alone
// cannot word (or cannot make at all), the update lines an apps diff carries,
// and the pure pieces a target runs with — argv resolution and the app's
// environment. No I/O here: the validator and the runtime both read it.
//
// Nothing under spec.apps is additive (manifest.ts RESTRICTIVE_SUBTREES): a
// step, a key, a target or a placeholder this kernel does not know refuses
// the silo — this file is what «knows» means.
import { PART_KEYS, PART_PATH } from './part.js'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { KERNEL_DATA_DIR, PROVIDER_FORMATS } from './providers.js'
import { isDotted, MACHINES_EVERY_MS, MACHINES_KEYS, MACHINES_MS } from './machines.js'
import { doorOf, firstSegment, kernelSegments, overlaps, type DoorSpec } from './door.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

// ── the targets catalog ──────────────────────────────────────────────────────

export type StepForm = 'package' | 'image'

export interface TargetEntry {
  form: StepForm
  // the Vault name the catalog FIXES for the target: used against the target
  // alone, never handed to an app (null: the target needs none)
  credential: string | null
  // the target in plain words — the record's `where`
  where: string
  // what the owner reads before the first start (catalogs.md «Targets»)
  says: string[]
  // what the target keeps billing for once the instance is retired — said
  // before the owner's yes to a retire or an uninstall (catalogs.md
  // `retire-instance`); absent: nothing stays billed
  keepsBilling?: string
  // what a first Start makes the target bill — the absent record's words
  // before the owner's yes (catalogs.md `start-instance`); absent: nothing
  bills?: string
}

export const TARGETS: Readonly<Record<string, TargetEntry>> = {
  'this-machine': {
    form: 'package',
    credential: null,
    where: 'this machine',
    says: ['it runs where Silos runs, as the user Silos runs as: it can reach what Silos can reach'],
  },
  railway: {
    form: 'image',
    credential: 'RAILWAY_TOKEN',
    where: 'Railway',
    says: [
      'Railway bills the owner of RAILWAY_TOKEN for this service and its volume',
      "its address is public: the app's own sign-in is all that stands in front of it",
      'it runs an image its publisher wrote: Silos starts it and has not read it',
    ],
    keepsBilling: 'its volume stays on Railway, which keeps billing its storage until you delete it there',
    bills: 'Start creates one service and one volume on Railway, which bills the owner of RAILWAY_TOKEN for both',
  },
}

export function targetEntry(name: string): TargetEntry | null {
  return Object.prototype.hasOwnProperty.call(TARGETS, name) ? TARGETS[name]! : null
}

const FORM_STEPS: Record<StepForm, { required: string[]; optional: string[] }> = {
  package: {
    required: ['install', 'run', 'port', 'health', 'data'],
    optional: ['signin', 'add', 'door', 'providers', 'engines', 'home', 'projects', 'machines'],
  },
  image: { required: ['image', 'env', 'port', 'health', 'data'], optional: ['signin'] },
}

// every step kind there is (the consent rule weighs each: consent.ts)
export const STEP_KINDS: readonly string[] = [...new Set(Object.values(FORM_STEPS).flatMap((f) => [...f.required, ...f.optional]))]

// ── packages the kernel ships with itself (`add`, source `bundled`) ─────────

// <repo or npm package>/apps — server/src/apps here, server/dist/apps once built
export const BUNDLED_DIR = join(import.meta.dirname, '..', '..', '..', 'apps')
const BUNDLED_NAME = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/

// the folder of a package this kernel ships (null: it ships none of that name)
export function bundledDir(name: string, root = BUNDLED_DIR): string | null {
  if (!BUNDLED_NAME.test(name)) return null
  const dir = join(root, ...name.split('/'))
  try {
    return existsSync(dir) && statSync(dir).isDirectory() ? dir : null
  } catch {
    return null
  }
}

// ── the door's context (what is installed, what the kernel uses) ────────────

export interface HeldDoor {
  silo: string
  app: string
  name: string
  door: DoorSpec
}
export interface AppsContext {
  // the first segments the kernel uses for itself (default: read now)
  segments?: ReadonlySet<string>
  // the doors of the apps of every OTHER installed silo
  held?: readonly HeldDoor[]
  // where bundled packages are looked up (default BUNDLED_DIR)
  bundledRoot?: string
}

// The doors every installed silo but `except` holds (the registry's entries:
// a silo holds its addresses while it is installed, whatever its state).
export function heldDoors(entries: ReadonlyArray<{ id: string; manifest: unknown }>, except: string | null): HeldDoor[] {
  const out: HeldDoor[] = []
  for (const e of entries) {
    if (e.id === except || !isObj(e.manifest) || !isObj(e.manifest.spec)) continue
    const apps = (e.manifest.spec as Json).apps
    for (const app of Array.isArray(apps) ? apps.filter(isObj) : []) {
      for (const steps of Object.values(isObj(app.targets) ? app.targets : {})) {
        const door = doorOf(steps)
        if (door) out.push({ silo: e.id, app: String(app.id), name: isStr(app.name) ? app.name : String(app.id), door })
      }
    }
  }
  return out
}

// names an app never receives: the kernel's and the targets' own
export const RESERVED_ENV = /^(PORT$|SILOS_|RAILWAY_)/
const VAULT_NAME = /^[A-Z][A-Z0-9_]{0,63}$/

// names a `run.env` never sets: what the kernel hands the process itself, and
// what changes how the runtime or the loader starts a program
const KERNEL_ENV = /^(PATH|HOME|XDG_RUNTIME_DIR|LANG|LC_ALL|TZ|NODE_.*|LD_.*|DYLD_.*)$/

// ── the upstream: where an app's releases come from ─────────────────────────

export interface Upstream {
  npm?: string
  github?: string
  line?: string
}

// the upstream as one name: the npm package, or `github:owner/repo`
export function upstreamName(u: Upstream): string {
  return u.npm ?? `github:${u.github ?? ''}`
}

// ── a published release's files (`install.release`) ─────────────────────────

export interface ReleaseAsset {
  asset: string
  take?: string
  into: string
}
export interface ReleaseInstall {
  release: Record<string, ReleaseAsset[]>
  bins: Record<string, string>
}

// the engines a target's steps ask for (empty: none, or not a list of ids)
export function enginesOf(steps: Json): string[] {
  const e = steps.engines
  return Array.isArray(e) && e.length > 0 && e.length <= 8 && new Set(e).size === e.length && e.every((x) => isStr(x) && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x))
    ? (e as string[])
    : []
}

// the folder of its data that is an app's HOME (`home`; '': the data itself)
export const homeOf = (steps: Json): string => (steps.home === 'apart' ? HOME_APART : '')
export const HOME_APART = 'home'

// where the operator's projects are linked (`projects`), from the data's root (null: nowhere)
export function projectsPlace(steps: Json): string | null {
  const p = steps.projects
  return steps.home === 'apart' && isObj(p) && isStr(p.into) ? `${HOME_APART}/${p.into}` : null
}

// the platforms a release's files may be named for
export const PLATFORMS: readonly string[] = ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64']
export const platformHere = (): string => `${process.platform}-${process.arch}`

// the `install` step that lays a release's own files (null: it installs an npm package)
export function releaseInstallOf(steps: Json): ReleaseInstall | null {
  const i = steps.install
  return isObj(i) && isObj(i.release) && isObj(i.bins) ? { release: i.release as Record<string, ReleaseAsset[]>, bins: i.bins as Record<string, string> } : null
}

// the files of `version` for one platform, `{version}` resolved
export function releaseAssets(i: ReleaseInstall, platform: string, version: string): ReleaseAsset[] | null {
  const list = Object.prototype.hasOwnProperty.call(i.release, platform) ? i.release[platform] : undefined
  if (!Array.isArray(list)) return null
  const put = (t: string): string => t.split('{version}').join(version)
  return list.map((a) => ({ asset: put(a.asset), into: a.into, ...(a.take !== undefined ? { take: put(a.take) } : {}) }))
}

// ── placeholders (single braces, resolved from the instance) ────────────────

export const PLACEHOLDERS_IN: Readonly<Record<string, readonly string[]>> = {
  'install.npm': ['upstream', 'version'],
  'run.args': ['version', 'port', 'data', 'url', 'host', 'release'],
  'mint.args': ['version', 'port', 'data', 'url', 'host', 'release', 'origin'],
  env: ['version', 'host', 'port', 'data'],
}

// every brace of a text, as written ({{x}} counts: it is not a placeholder)
function bracesOf(text: string): string[] {
  const out: string[] = []
  const re = /\{\{[^}]*\}\}|\{[^{}]*\}|[{}]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[0])
  return out
}

function badBrace(text: string, allowed: readonly string[]): string | null {
  for (const b of bracesOf(text)) {
    const name = /^\{([a-z]+)\}$/.exec(b)?.[1]
    if (name === undefined || !allowed.includes(name)) return b
  }
  return null
}

// a path of the manifest's on a machine: begins at /, ~, \ or a drive letter
// (at its start or after =, : or ,), or holds a .. segment
function namesPlace(arg: string): boolean {
  if (/(^|[=:,])(\/|~|\\|[A-Za-z]:[\\/])/.test(arg)) return true
  return /(^|[/\\=:,])\.\.($|[/\\])/.test(arg)
}

// ── the checks (conformance.md §14) ─────────────────────────────────────────

export interface AppsIssue {
  where: string
  message: string
}

// The secrets an app declares, normalized: name + optional (null: not a list).
export function secretsOf(app: Json): Array<{ name: string; optional: boolean }> {
  const out: Array<{ name: string; optional: boolean }> = []
  for (const s of Array.isArray(app.secrets) ? app.secrets : []) {
    if (isStr(s)) out.push({ name: s, optional: false })
    else if (isObj(s) && isStr(s.name)) out.push({ name: s.name, optional: s.optional === true })
  }
  return out
}

// An app that is part of Silos: a path of Silos' own and nothing to run —
// alone in its silo, which holds no power of any kind. WHO may declare one is
// not decided here (validator.ts: only what Silos ships).
function partIssues(spec: Json, apps: unknown[], app: Json, at: string, err: (where: string, message: string) => void): void {
  for (const k of Object.keys(app))
    if (!(PART_KEYS as readonly string[]).includes(k))
      err(`${at}.${k}`, `an app that is part of Silos has no key ${k} — it installs, runs and reads nothing (${PART_KEYS.join(', ')})`)
  if (!isStr(app.id) || !/^[a-z0-9][a-z0-9-]*$/.test(app.id)) err(`${at}.id`, "an app's id is lowercase letters, digits and -")
  const part = isObj(app.part) ? app.part : null
  if (!part || !isStr(part.path) || !PART_PATH.test(part.path) || Object.keys(part).some((k) => k !== 'path' && k !== 'holds'))
    err(`${at}.part`, 'part is {path, holds?}: the page of Silos\' own that is its door, like {"path": "/console"}')
  if (apps.length !== 1 || Object.keys(spec).some((k) => k !== 'apps')) err('spec', 'a silo whose app is part of Silos declares that one app and nothing else')
}

// Check 14 over a manifest's spec — run on the RAW manifest (before or
// after the schema): every issue names its place and what is wrong in the
// owner's words. The schema enforces the same shapes; these words replace
// its generic ones, and these checks add what a schema cannot say (a secret
// listed twice under two forms, an env name that is a secret's, a signin
// step with no door).
export function appsIssues(spec: Json, ctx: AppsContext = {}): AppsIssue[] {
  const out: AppsIssue[] = []
  const own: Array<{ at: string; addr: string }> = [] // every door address of this manifest
  const apps = spec.apps
  if (apps === undefined) return out
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (!Array.isArray(apps) || apps.length === 0) {
    err('spec.apps', 'spec.apps lists at least one app')
    return out
  }
  const actions = (Array.isArray(spec.actions) ? spec.actions : []).filter(isObj)
  const verbNamed = (n: string): boolean => actions.some((a) => a.verb === 'kernel-verb' && a.name === n)
  const ids = new Set<string>()
  let anySignin = false
  for (const [i, app] of apps.entries()) {
    const at = `spec.apps[${i}]`
    if (!isObj(app)) {
      err(at, 'an app is an object {id, name, upstream, targets, secrets?}')
      continue
    }
    if (app.part !== undefined) {
      partIssues(spec, apps, app, at, err)
      continue
    }
    for (const k of Object.keys(app))
      if (!['id', 'name', 'upstream', 'targets', 'secrets'].includes(k))
        err(`${at}.${k}`, `an app has no key ${k} — this Silos does not know it and runs nothing it only half understands`)
    if (!isStr(app.id) || !/^[a-z0-9][a-z0-9-]*$/.test(app.id)) err(`${at}.id`, "an app's id is lowercase letters, digits and -")
    else if (ids.has(app.id)) err(`${at}.id`, `the app ${app.id} is declared twice — app ids are unique in the silo`)
    else ids.add(app.id)
    const up = isObj(app.upstream) ? app.upstream : null
    if (!up || (!isStr(up.npm) && !isStr(up.github)))
      err(
        `${at}.upstream`,
        'an app names its upstream: upstream.npm (a package of the public registry) or upstream.github (owner/repo, its published releases)',
      )
    else {
      for (const k of Object.keys(up)) if (!['npm', 'github', 'line'].includes(k)) err(`${at}.upstream.${k}`, `upstream has no key ${k} (npm or github, line)`)
      if (up.npm !== undefined && up.github !== undefined) err(`${at}.upstream`, 'an app has ONE upstream: npm or github')
      if (up.github !== undefined && (!isStr(up.github) || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(up.github)))
        err(`${at}.upstream.github`, `${JSON.stringify(up.github)} is not a GitHub repository (owner/repo)`)
      if (isStr(up.npm) && (!/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(up.npm) || up.npm.length > 214))
        err(`${at}.upstream.npm`, `${JSON.stringify(up.npm)} is not a package name of the public npm registry`)
      if (up.line !== undefined && (!isStr(up.line) || !/^\d+(\.\d+)?$/.test(up.line)))
        err(`${at}.upstream.line`, `the line is a major («1») or a major.minor («1.11») — not ${JSON.stringify(up.line)}`)
    }
    const secrets = secretsOf(app)
    // secrets: names only, each once, the complete list
    const seen = new Set<string>()
    for (const [j, s] of (Array.isArray(app.secrets) ? app.secrets : app.secrets === undefined ? [] : [null]).entries()) {
      const sat = `${at}.secrets[${j}]`
      const name = isStr(s) ? s : isObj(s) && isStr(s.name) ? s.name : null
      if (name === null) {
        err(
          app.secrets !== undefined && !Array.isArray(app.secrets) ? `${at}.secrets` : sat,
          'a secret is a Vault name, bare (required) or {name, optional: true} — never a value',
        )
        continue
      }
      if (isObj(s) && (s.optional !== true || Object.keys(s).some((k) => k !== 'name' && k !== 'optional')))
        err(sat, `${name}: the object form is exactly {name, optional: true} — a required secret is written bare`)
      if (!VAULT_NAME.test(name)) err(sat, `${JSON.stringify(name)} is not a Vault name (A–Z, digits and _, starting with a letter)`)
      if (seen.has(name)) err(sat, `${name} is listed twice — each secret once`)
      seen.add(name)
      const credOf = Object.entries(TARGETS).find(([, t]) => t.credential === name)
      if (credOf) {
        const [tName] = credOf
        if (!isObj(app.targets) || !(tName in app.targets))
          err(sat, `${name} is the credential of the target ${tName}, which this app does not declare — it would reach the app as an environment variable`)
        else if (isObj(s)) err(sat, `${name} is ${tName}'s credential: it is required, written bare`)
      } else if (RESERVED_ENV.test(name)) err(sat, `${name} is a name the kernel or a target owns (PORT, SILOS_…, RAILWAY_…) — an app never receives it`)
    }
    const targets = isObj(app.targets) ? app.targets : null
    if (!targets || Object.keys(targets).length === 0) {
      err(`${at}.targets`, 'an app declares at least one target (this-machine, railway)')
      continue
    }
    for (const [tName, steps] of Object.entries(targets)) {
      const tat = `${at}.targets.${tName}`
      const entry = targetEntry(tName)
      if (!entry) {
        err(tat, `${tName} is not a target this Silos implements (${Object.keys(TARGETS).join(', ')})`)
        continue
      }
      if (entry.credential && !secrets.some((s) => s.name === entry.credential && !s.optional))
        err(`${at}.secrets`, `${tName} needs ${entry.credential} in secrets`)
      if (!isObj(steps)) {
        err(tat, `${tName} takes its steps as an object`)
        continue
      }
      const form = FORM_STEPS[entry.form]
      for (const k of Object.keys(steps)) {
        if (form.required.includes(k) || form.optional.includes(k)) continue
        const other = entry.form === 'package' ? FORM_STEPS.image : FORM_STEPS.package
        err(
          `${tat}.${k}`,
          other.required.includes(k)
            ? `${tName} takes ${entry.form === 'package' ? 'a package' : 'an image'}: there is no step ${k} there`
            : `${k} is not a step this Silos knows (${[...form.required, ...form.optional].join(', ')})`,
        )
      }
      for (const k of form.required) if (steps[k] === undefined) err(tat, `${tName} needs the step ${k}`)
      if (entry.form === 'package') {
        packageIssues(steps, tat, isObj(up) && isStr(up.github), secrets, out)
        if (steps.add !== undefined) addIssues(steps.add, `${tat}.add`, ctx, out)
        if (steps.providers !== undefined) providersIssues(steps.providers, steps.add, `${tat}.providers`, out)
        if (steps.engines !== undefined && enginesOf(steps).length === 0)
          err(
            `${tat}.engines`,
            `engines lists the coding engines the app may start, by id, like ["claude-code"] (found ${JSON.stringify(steps.engines)}) — which account each runs on is never the manifest's to say`,
          )
        if (steps.home !== undefined && steps.home !== 'apart')
          err(
            `${tat}.home`,
            `home is "apart" — the app's home is a folder of its own inside its data — or is not declared: its home is its data (found ${JSON.stringify(steps.home)})`,
          )
        if (steps.projects !== undefined) projectsIssues(steps.projects, steps, `${tat}.projects`, out)
        if (steps.home === 'apart') homeIssues(steps, tat, out)
        if (steps.machines !== undefined) machinesIssues(steps.machines, `${tat}.machines`, out)
        if (steps.door !== undefined) doorIssues(steps.door, `${tat}.door`, ctx, own, out)
      } else imageIssues(steps, tat, secrets, out)
      if (steps.health !== undefined) healthIssues(steps.health, `${tat}.health`, out)
      if (steps.signin !== undefined) {
        anySignin = true
        signinIssues(steps.signin, `${tat}.signin`, tName, entry.form, out)
      }
    }
  }
  // the door: one root page among the manifest's own apps too
  const roots = apps
    .filter(isObj)
    .flatMap((a) => Object.values(isObj(a.targets) ? a.targets : {}))
    .filter((t) => doorOf(t)?.page === '/')
  if (roots.length > 1) err('spec.apps', "two doors have their page at the root of Silos' frame: only one app can")
  // a capture with no door, or a door with nothing to hand
  if (anySignin && !verbNamed('signin-instance'))
    err('spec.actions', 'a target prints a sign-in link — declare the kernel-verb signin-instance to hand it to you')
  if (!anySignin && verbNamed('signin-instance'))
    err('spec.actions', 'signin-instance hands a sign-in link no target captures — declare a signin step, or drop the verb')
  // what is started can be stopped (an app that is part of Silos starts nothing)
  if (apps.filter(isObj).some((a) => a.part === undefined))
    for (const v of ['stop-instance', 'retire-instance'])
      if (!verbNamed(v))
        err(
          'spec.actions',
          `a silo with apps declares the kernel-verb ${v} — what it can start, you can always ${v === 'stop-instance' ? 'stop' : 'take down'}`,
        )
  return out
}

// one command of the installed package and its arguments (`run`, `signin.mint`, `machines`):
// a bare bin name, each argument one argv element, no place but {data}
function commandIssues(c: unknown, at: string, word: string, allowed: readonly string[], out: AppsIssue[], more: readonly string[] = []): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  const keys = ['command', 'args', ...more]
  if (!isObj(c)) {
    err(at, `${word} is {${keys.join(', ')}}`)
    return
  }
  for (const k of Object.keys(c)) if (!keys.includes(k)) err(`${at}.${k}`, `${word} has no key ${k} (${keys.join(', ')})`)
  if (!isStr(c.command) || !/^[a-z0-9][a-z0-9._-]*$/.test(c.command) || c.command.length > 64)
    err(`${at}.command`, `${word}.command is the bare name of a bin the package provides — no path, no space, no shell (found ${JSON.stringify(c.command)})`)
  if (c.args === undefined) return
  if (!Array.isArray(c.args)) {
    err(`${at}.args`, `${word}.args is a list, each item one argument`)
    return
  }
  if (c.args.length > 32) err(`${at}.args`, `${word} takes at most 32 arguments`)
  for (const [j, a] of c.args.entries()) {
    const aat = `${at}.args[${j}]`
    if (!isStr(a) || a === '' || a.length > 200 || /[\r\n]/.test(a)) {
      err(aat, 'an argument is one line of text, 1 to 200 characters')
      continue
    }
    const b = badBrace(a, allowed)
    if (b !== null) {
      err(
        aat,
        `the argument ${JSON.stringify(a)} holds ${b}, which is not a placeholder there (${allowed.map((x) => `{${x}}`).join(', ') || 'none: they are literal'})`,
      )
      continue
    }
    if (namesPlace(a))
      err(
        aat,
        `the argument ${JSON.stringify(a)} names a place of its own — on this machine {data} is the only place an app is given (no /, ~, \\ or drive letter at a path's start, no .., no literal URL)`,
      )
  }
}

// `install` from a repository's published releases (conformance.md §14, «A
// release's own files, named whole»)
// (no segment begins with a dash: a path is handed to tools as an argument)
const PLAIN_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/
function releaseIssues(install: Json, at: string, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  const places = new Set<string>()
  if (!isObj(install.release) || Object.keys(install.release).length === 0)
    err(`${at}.release`, 'install.release names, per platform, the files of a release: {"linux-x64": [{asset, take?, into}]}')
  else
    for (const [platform, list] of Object.entries(install.release)) {
      const pat = `${at}.release.${platform}`
      if (!PLATFORMS.includes(platform)) {
        err(pat, `${platform} is not a platform (${PLATFORMS.join(', ')})`)
        continue
      }
      if (!Array.isArray(list) || list.length === 0 || list.length > 4) {
        err(pat, 'a platform lists 1 to 4 files')
        continue
      }
      const mine: string[] = []
      for (const [i, a] of list.entries()) {
        const aat = `${pat}[${i}]`
        if (!isObj(a)) {
          err(aat, 'a file is {asset, take?, into}')
          continue
        }
        for (const k of Object.keys(a)) if (!['asset', 'take', 'into'].includes(k)) err(`${aat}.${k}`, `a file has no key ${k} (asset, take, into)`)
        for (const k of ['asset', 'take'] as const)
          if (isStr(a[k])) {
            const b = badBrace(a[k] as string, ['version'])
            if (b !== null) err(`${aat}.${k}`, `${k} holds ${b}, which is not a placeholder there ({version})`)
          }
        const bare = (v: unknown): string | null => (isStr(v) ? v.split('{version}').join('1.0.0') : null)
        const asset = bare(a.asset)
        if (asset === null || asset.length > 200 || !/^[A-Za-z0-9_][A-Za-z0-9._-]*\.(tar\.gz|tgz|deb)$/.test(asset))
          err(`${aat}.asset`, `asset is the name of one file of the release — an archive .tar.gz, .tgz or .deb (found ${JSON.stringify(a.asset)})`)
        const take = bare(a.take)
        if (a.take !== undefined && (take === null || take.length > 300 || !PLAIN_PATH.test(take)))
          err(`${aat}.take`, `take is a folder inside the archive: a relative path of plain segments (found ${JSON.stringify(a.take)})`)
        if (!isStr(a.into) || a.into.length > 100 || !/^[a-z0-9][a-z0-9-]*$/.test(a.into)) {
          err(`${aat}.into`, `into is the folder of the release its files go in: one plain name (found ${JSON.stringify(a.into)})`)
          continue
        }
        if (mine.includes(a.into)) err(`${aat}.into`, `two files share the folder ${a.into} — each gets its own`)
        mine.push(a.into)
        places.add(a.into)
      }
    }
  if (!isObj(install.bins) || Object.keys(install.bins).length === 0 || Object.keys(install.bins).length > 8)
    err(`${at}.bins`, 'install.bins names the scripts of the release Silos may run: {name: "folder/script.js"}')
  else
    for (const [name, path] of Object.entries(install.bins)) {
      if (!/^[a-z0-9][a-z0-9._-]*$/.test(name) || name.length > 64) err(`${at}.bins.${name}`, `${JSON.stringify(name)} is not a bare command name`)
      if (!isStr(path) || path.length > 300 || !PLAIN_PATH.test(path) || !/\.(js|cjs|mjs)$/.test(path) || !places.has(path.split('/')[0]!))
        err(`${at}.bins.${name}`, `a bin is a script (.js, .cjs, .mjs) inside one of the folders of the release (found ${JSON.stringify(path)})`)
    }
  for (const c of ['npm'] as const) if (install[c] !== undefined) err(`${at}.${c}`, 'install takes npm or release, never both')
}

// one variable's value (`env`, `run.env`): exactly one placeholder or a short literal
function envValueIssue(name: string, v: unknown): string | null {
  if (!isStr(v)) return 'a value is text: one placeholder or a short literal'
  if (['{version}', '{host}', '{port}', '{data}'].includes(v)) return null
  if (badBrace(v, []) !== null)
    return `${name} = ${JSON.stringify(v)}: a value is EXACTLY one placeholder ({version}, {host}, {port}, {data}) or a literal — never a mix`
  if (!/^[A-Za-z0-9._:/-]{1,64}$/.test(v))
    return `${name} = ${JSON.stringify(v)}: a literal is at most 64 characters of A–Z, a–z, 0–9 and . _ : / - (no space, quote or $)`
  return null
}

function runEnvIssues(env: unknown, at: string, secrets: ReadonlyArray<{ name: string }>, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (!isObj(env) || Object.keys(env).length === 0 || Object.keys(env).length > 32) {
    err(at, 'run.env names 1 to 32 variables')
    return
  }
  for (const [name, v] of Object.entries(env)) {
    const eat = `${at}.${name}`
    if (!VAULT_NAME.test(name)) err(eat, `${JSON.stringify(name)} is not a variable name (A–Z, digits and _, starting with a letter)`)
    else if (RESERVED_ENV.test(name) || KERNEL_ENV.test(name))
      err(eat, `${name} is the kernel's to set, or changes how a program is started — an app's steps never do`)
    else if (secrets.some((s) => s.name === name))
      err(eat, `${name} is a declared secret's name — the secret reaches the app under it; a variable cannot take it too`)
    const bad = envValueIssue(name, v)
    if (bad !== null) err(eat, bad)
    else if (isStr(v) && v !== '{data}' && namesPlace(v))
      err(eat, `${name} = ${JSON.stringify(v)} names a place of its own — on this machine {data} is the only place an app is given`)
  }
}

function packageIssues(steps: Json, tat: string, github: boolean, secrets: ReadonlyArray<{ name: string }>, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  const install = steps.install
  if (install !== undefined) {
    if (!isObj(install)) err(`${tat}.install`, 'install is {npm: "{upstream}@{version}", node}')
    else {
      const keys = github ? ['release', 'bins', 'node'] : ['npm', 'node']
      for (const k of Object.keys(install))
        if (!keys.includes(k)) err(`${tat}.install.${k}`, `install has no key ${k} (${keys.join(', ')}) for an upstream on ${github ? 'GitHub' : 'npm'}`)
      if (github) releaseIssues(install, `${tat}.install`, out)
      else if (isStr(install.npm)) {
        const b = badBrace(install.npm, PLACEHOLDERS_IN['install.npm']!)
        if (b !== null) err(`${tat}.install.npm`, `install.npm holds ${b}, which is not a placeholder there ({upstream}, {version})`)
        else if (install.npm !== '{upstream}@{version}')
          err(
            `${tat}.install.npm`,
            `install.npm is exactly "{upstream}@{version}" — the app's own package at the release Silos resolves (found ${JSON.stringify(install.npm)})`,
          )
      } else err(`${tat}.install.npm`, 'install.npm is exactly "{upstream}@{version}"')
      if (!isStr(install.node) || !/^\d+(\.\d+){0,2}$/.test(install.node))
        err(`${tat}.install.node`, 'install.node is the lowest Node release the app runs on (26, 26.15 or 26.15.1)')
    }
  }
  if (steps.run !== undefined) commandIssues(steps.run, `${tat}.run`, 'run', PLACEHOLDERS_IN['run.args']!, out, ['env'])
  if (isObj(steps.run) && steps.run.env !== undefined) runEnvIssues(steps.run.env, `${tat}.run.env`, secrets, out)
  if (github && isObj(install) && isObj(install.bins)) {
    const bins = install.bins
    const mint = isObj(steps.signin) ? steps.signin.mint : undefined
    for (const [c, where] of [
      [steps.run, 'run'],
      [mint, 'signin.mint'],
      [steps.machines, 'machines'],
    ] as const)
      if (isObj(c) && isStr(c.command) && !(c.command in bins)) err(`${tat}.${where}.command`, `${c.command} is not one of install.bins`)
  }
  if (steps.port !== undefined && steps.port !== 'http')
    err(`${tat}.port`, `on a machine the port is "http" — Silos picks the port and hands it as {port} (found ${JSON.stringify(steps.port)})`)
  if (steps.data !== undefined && steps.data !== 'keep')
    err(`${tat}.data`, `on a machine data is "keep" — Silos places the instance's one data directory, {data} (found ${JSON.stringify(steps.data)})`)
}

// a place inside an app's own: a relative path of plain segments, none hidden
const isPlace = (v: unknown): v is string => isStr(v) && v.length <= 200 && /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(v)
const sharePlace = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)

// `projects` (conformance.md §14, «A home apart, and the operator's projects»)
function projectsIssues(p: unknown, steps: Json, at: string, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (steps.home !== 'apart') err(at, 'projects are linked in a home apart from the app\'s own files: declare home: "apart" too')
  if (!isObj(p)) {
    err(at, 'projects is {into}')
    return
  }
  for (const k of Object.keys(p)) if (k !== 'into') err(`${at}.${k}`, `projects has no key ${k} (into) — which projects is never the manifest's to say`)
  const into = p.into
  if (!isPlace(into)) {
    err(
      `${at}.into`,
      `into is a relative path of plain segments inside the app's home — nothing absolute, no .., nothing hidden (found ${JSON.stringify(into)})`,
    )
    return
  }
  const place = `${HOME_APART}/${into}`
  const others: Array<[unknown, string]> = [
    ...(Array.isArray(steps.add) ? steps.add.filter(isObj).map((a): [unknown, string] => [a.into, 'add']) : []),
    [isObj(steps.providers) ? steps.providers.into : undefined, 'providers'],
  ]
  for (const [other, step] of others)
    if (isStr(other) && other !== HOME_APART && sharePlace(place, other)) err(`${at}.into`, `${place} in {data} and ${other} (${step}) share a place`)
}

// a home apart is the app's to fill: nothing else the kernel lays IS it
function homeIssues(steps: Json, tat: string, out: AppsIssue[]): void {
  for (const [i, a] of (Array.isArray(steps.add) ? steps.add : []).entries())
    if (isObj(a) && a.into === HOME_APART)
      out.push({ where: `${tat}.add[${i}].into`, message: `{data}/${HOME_APART} is the app's home (home: "apart"): a package gets a folder of its own` })
  if (isObj(steps.providers) && steps.providers.into === HOME_APART)
    out.push({ where: `${tat}.providers.into`, message: `{data}/${HOME_APART} is the app's home (home: "apart")` })
}

// `machines` (conformance.md §14, «The machines an app says it has»)
function machinesIssues(m: unknown, at: string, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  commandIssues(
    m,
    at,
    'machines',
    [],
    out,
    MACHINES_KEYS.filter((k) => k !== 'command' && k !== 'args'),
  )
  if (!isObj(m)) return
  const dotted = (k: string, v: unknown): void => {
    if (!isDotted(v))
      err(
        `${at}.${k}`,
        `${k} is where the app's JSON says it: names of members joined by dots, like result.hosts — no index, no pattern (found ${JSON.stringify(v)})`,
      )
  }
  dotted('name', m.name)
  for (const k of ['list', 'kind', 'state']) if (m[k] !== undefined) dotted(k, m[k])
  if (m.here === undefined) return
  const here = m.here
  if (!isObj(here) || Object.keys(here).some((k) => k !== 'at' && k !== 'is')) {
    err(`${at}.here`, 'here is {at, is}: the entry that is the machine the app itself runs on, by the text one of its members holds')
    return
  }
  dotted('here.at', here.at)
  if (!isStr(here.is) || !/^[^\p{C}]{1,64}$/u.test(here.is))
    err(`${at}.here.is`, `is is the text that member holds, 1 to 64 characters (found ${JSON.stringify(here.is)})`)
}

// `add` (conformance.md §14, «Added packages, named whole»)
function addIssues(add: unknown, at: string, ctx: AppsContext, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (!Array.isArray(add) || add.length === 0) {
    err(at, 'add lists at least one package: [{bundled | npm, into}]')
    return
  }
  if (add.length > 8) err(at, 'add takes at most 8 packages')
  const places: Array<{ into: string; i: number }> = []
  for (const [i, a] of add.entries()) {
    const aat = `${at}[${i}]`
    if (!isObj(a)) {
      err(aat, 'an added package is {bundled, into} or {npm, into}')
      continue
    }
    for (const k of Object.keys(a)) if (!['bundled', 'npm', 'into'].includes(k)) err(`${aat}.${k}`, `an added package has no key ${k} (bundled or npm, into)`)
    const sources = ['bundled', 'npm'].filter((k) => a[k] !== undefined)
    if (sources.length !== 1) err(aat, 'an added package comes from ONE source: bundled (a package Silos ships) or npm (one of the public registry)')
    if (a.bundled !== undefined) {
      if (!isStr(a.bundled) || !BUNDLED_NAME.test(a.bundled))
        err(`${aat}.bundled`, `${JSON.stringify(a.bundled)} is not the name of a package Silos ships (lowercase segments, like roam/door)`)
      else if (bundledDir(a.bundled, ctx.bundledRoot) === null)
        err(`${aat}.bundled`, `this Silos ships no package ${a.bundled} — a bundled package is read from Silos' own install, never fetched`)
    }
    if (a.npm !== undefined && (!isStr(a.npm) || a.npm.length > 240 || !/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*@\d+\.\d+\.\d+$/.test(a.npm)))
      err(
        `${aat}.npm`,
        `the package is named at an exact stable release of the public registry, like example-plugin@1.2.0 — no range, no tag (found ${JSON.stringify(a.npm)})`,
      )
    if (!isPlace(a.into)) {
      err(`${aat}.into`, `into is a relative path of plain segments inside {data} — nothing absolute, no .., nothing hidden (found ${JSON.stringify(a.into)})`)
      continue
    }
    for (const p of places) {
      if (sharePlace(a.into, p.into)) err(`${aat}.into`, `${a.into} and ${p.into} (add[${p.i}]) share a place — each package gets a folder of its own`)
    }
    places.push({ into: a.into, i })
  }
}

// `providers` (conformance.md §14, «The operator's providers»)
function providersIssues(p: unknown, add: unknown, at: string, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (!isObj(p)) {
    err(at, 'providers is {format, into}')
    return
  }
  for (const k of Object.keys(p))
    if (k !== 'format' && k !== 'into')
      err(`${at}.${k}`, `providers has no key ${k} (format, into) — which providers, and their keys, are never the manifest's to say`)
  if (!isStr(p.format) || !PROVIDER_FORMATS.includes(p.format))
    err(`${at}.format`, `${JSON.stringify(p.format)} is not a format this Silos writes (${PROVIDER_FORMATS.join(', ')})`)
  const into = p.into
  if (!isStr(into) || into.length > 200 || !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(into) || into.split('/').some((s) => s === '.' || s === '..')) {
    err(`${at}.into`, `into is a file named by a relative path of plain segments inside {data} — nothing absolute, no . or .. (found ${JSON.stringify(into)})`)
    return
  }
  if (into.split('/')[0] === KERNEL_DATA_DIR) err(`${at}.into`, `${KERNEL_DATA_DIR} in {data} is Silos' own: the keys are kept there`)
  const clash = (Array.isArray(add) ? add : [])
    .filter(isObj)
    .find((a) => isStr(a.into) && (a.into === into || into.startsWith(`${a.into}/`) || a.into.startsWith(`${into}/`)))
  if (clash) err(`${at}.into`, `${into} and ${String(clash.into)} (add) share a place`)
}

// `door` (conformance.md §14, «The door's addresses, closed»)
const DOOR_PREFIX = /^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+\/$/
const DOOR_PATH = /^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+$/
function doorIssues(door: unknown, at: string, ctx: AppsContext, own: Array<{ at: string; addr: string }>, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (!isObj(door)) {
    err(at, 'door is {prefixes?, paths?, mount?, page}')
    return
  }
  for (const k of Object.keys(door))
    if (!['prefixes', 'paths', 'mount', 'page'].includes(k))
      err(`${at}.${k}`, `door has no key ${k} (prefixes, paths, mount, page) — no host name, port or certificate: the app answers at Silos' own address`)
  if (door.prefixes === undefined && door.paths === undefined && door.mount === undefined)
    err(at, 'door holds at least one address: prefixes, paths or a mount')
  if (door.mount !== undefined && (door.prefixes !== undefined || door.paths !== undefined))
    err(`${at}.mount`, 'a mounted app has its mount alone: every address it answers at is under it (no prefixes, no paths)')
  const segments = ctx.segments ?? kernelSegments()
  const mine: string[] = []
  for (const key of ['prefixes', 'paths', 'mount'] as const) {
    const list = key === 'mount' ? (door.mount === undefined ? undefined : [door.mount]) : door[key]
    if (list === undefined) continue
    if (!Array.isArray(list) || list.length === 0 || list.length > 16) {
      err(`${at}.${key}`, `${key} lists 1 to 16 addresses`)
      continue
    }
    for (const [i, raw] of list.entries()) {
      const aat = key === 'mount' ? `${at}.mount` : `${at}.${key}[${i}]`
      if (!isStr(raw)) {
        err(aat, 'an address is text')
        continue
      }
      const said = JSON.stringify(raw)
      if (raw === '/' || raw === '') {
        err(aat, 'the root is Silos\' own: a door never holds it (an app whose page is the root says page: "/")')
        continue
      }
      if (/[?#%*{}]/.test(raw)) {
        err(aat, `${said}: an address is written whole — no pattern, no query, no encoded character`)
        continue
      }
      const shape = key === 'paths' ? DOOR_PATH : DOOR_PREFIX
      if (raw.length > 200 || !shape.test(raw)) {
        err(
          aat,
          key !== 'paths'
            ? `${said}: a prefix begins and ends with a slash, its segments plain (letters, digits, . _ ~ -, none beginning with a dot)`
            : `${said}: a path begins with a slash and does not end with one, its segments plain (letters, digits, . _ ~ -, none beginning with a dot)`,
        )
        continue
      }
      if (segments.has(firstSegment(raw))) {
        err(aat, `/${firstSegment(raw)}/ is Silos' own: an app cannot answer at ${raw}`)
        continue
      }
      const inside = mine.find((m) => overlaps(m, raw))
      if (inside !== undefined) {
        err(aat, `${raw} overlaps ${inside}, already held by this door`)
        continue
      }
      const other = own.find((m) => overlaps(m.addr, raw))
      if (other !== undefined) {
        err(aat, `${raw} overlaps ${other.addr}, already held at ${other.at}`)
        continue
      }
      const held = (ctx.held ?? []).find((h) => [...h.door.prefixes, ...h.door.paths].some((x) => overlaps(x, raw)))
      if (held)
        err(
          aat,
          `${raw} already belongs to ${held.name} (silo ${held.silo}): two apps cannot answer at one address of this Silos — uninstall that silo, or run this app on a target of its own`,
        )
      mine.push(raw)
    }
  }
  for (const m of mine) own.push({ at, addr: m })
  const page = door.page
  if (!isStr(page) || !/^\/$|^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+\/?$/.test(page)) {
    err(`${at}.page`, `page is where the app's page is: the root "/" or one of its own addresses (found ${JSON.stringify(page)})`)
    return
  }
  if (page === '/') {
    const root = (ctx.held ?? []).find((h) => h.door.page === '/')
    if (root) err(`${at}.page`, `${root.name} (silo ${root.silo}) already has its page at the root of Silos' frame: only one installed app can`)
  } else {
    const prefixes = [...(Array.isArray(door.prefixes) ? door.prefixes.filter(isStr) : []), ...(isStr(door.mount) ? [door.mount] : [])]
    const paths = Array.isArray(door.paths) ? door.paths.filter(isStr) : []
    if (!paths.includes(page) && !prefixes.some((p) => page.startsWith(p)))
      err(`${at}.page`, `the page ${page} is not one of this door's addresses — under one of its prefixes, one of its paths, or the root`)
  }
}

function imageIssues(steps: Json, tat: string, secrets: Array<{ name: string }>, out: AppsIssue[]): void {
  const err = (where: string, message: string): void => {
    out.push({ where, message })
  }
  if (steps.image !== undefined) {
    const im = steps.image
    if (
      !isStr(im) ||
      im.length > 255 ||
      !/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+(:[0-9]{1,5})?(\/[a-z0-9]+([._-]+[a-z0-9]+)*)+:[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(im)
    )
      err(`${tat}.image`, `the image is named whole — registry host, path and tag, like ghcr.io/example/app:1.2.0 (found ${JSON.stringify(im)})`)
    else if (/:latest$/.test(im)) err(`${tat}.image`, 'the tag latest moves by design — name a tag that a new version of the silo changes')
  }
  const env = steps.env
  if (env !== undefined) {
    if (!isObj(env) || Object.keys(env).length === 0) err(`${tat}.env`, 'env names at least one variable — one of them carries {version}')
    else {
      if (Object.keys(env).length > 32) err(`${tat}.env`, 'env takes at most 32 variables')
      let carriesVersion = false
      for (const [name, v] of Object.entries(env)) {
        const eat = `${tat}.env.${name}`
        if (!VAULT_NAME.test(name)) err(eat, `${JSON.stringify(name)} is not a variable name (A–Z, digits and _, starting with a letter)`)
        else if (RESERVED_ENV.test(name)) err(eat, `${name} is a name the kernel or a target owns (PORT, SILOS_…, RAILWAY_…)`)
        else if (secrets.some((s) => s.name === name))
          err(eat, `${name} is a declared secret's name — the secret reaches the app under it; a variable cannot take it too`)
        if (v === '{version}') carriesVersion = true
        const bad = envValueIssue(name, v)
        if (bad !== null) err(eat, bad)
      }
      if (!carriesVersion) err(`${tat}.env`, 'no variable carries {version}: the image could not be told which release to run')
    }
  }
  if (steps.port !== undefined && (typeof steps.port !== 'number' || !Number.isInteger(steps.port) || steps.port < 1 || steps.port > 65535))
    err(`${tat}.port`, `in a container the port is the image's own, a number 1–65535 (found ${JSON.stringify(steps.port)})`)
  if (steps.data !== undefined) {
    const d = steps.data
    if (!isObj(d) || !isStr(d.mount) || Object.keys(d).length !== 1) err(`${tat}.data`, 'in a container data is {mount: "/path"} — one volume')
    else if (!/^\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(d.mount) || /(^|\/)\.\.?(\/|$)/.test(d.mount) || d.mount.length > 200)
      err(`${tat}.data.mount`, `the mount is one absolute path of the container, with no .. (found ${JSON.stringify(d.mount)})`)
  }
}

function healthIssues(h: unknown, at: string, out: AppsIssue[]): void {
  if (!isObj(h) || !isStr(h.http)) {
    out.push({ where: at, message: 'health is {http: "/path", within?}' })
    return
  }
  for (const k of Object.keys(h)) if (k !== 'http' && k !== 'within') out.push({ where: `${at}.${k}`, message: `health has no key ${k} (http, within)` })
  if (!/^\/[A-Za-z0-9._~/-]*$/.test(h.http) || h.http.includes('..') || h.http.length > 200)
    out.push({
      where: `${at}.http`,
      message: `health.http is a path on the instance's own address — no scheme, no host, no query, no .. (found ${JSON.stringify(h.http)})`,
    })
  if (h.within !== undefined && (!isStr(h.within) || !/^[1-9]\d{0,3}(s|m)$/.test(h.within)))
    out.push({ where: `${at}.within`, message: `within is seconds or minutes, like 90s or 2m (found ${JSON.stringify(h.within)})` })
}

function signinIssues(s: unknown, at: string, target: string, form: StepForm, out: AppsIssue[]): void {
  const keys = form === 'package' ? ['from', 'match', 'mint'] : ['from', 'match']
  if (!isObj(s)) {
    out.push({ where: at, message: `signin is {from: "output", match${form === 'package' ? ', mint?' : ''}}` })
    return
  }
  for (const k of Object.keys(s)) {
    if (keys.includes(k)) continue
    out.push({
      where: `${at}.${k}`,
      message:
        k === 'mint'
          ? `signin.mint is a command of the installed package: ${target} takes an image, there is none to run there`
          : `signin has no key ${k} (${keys.join(', ')})`,
    })
  }
  if (form === 'package' && s.mint !== undefined) commandIssues(s.mint, `${at}.mint`, 'signin.mint', PLACEHOLDERS_IN['mint.args']!, out)
  if (s.from !== 'output') out.push({ where: `${at}.from`, message: `signin reads the app's output: from is "output" (found ${JSON.stringify(s.from)})` })
  const m = s.match
  if (!isStr(m) || m.length < 2 || m.length > 200) {
    out.push({ where: `${at}.match`, message: "signin.match is a regular expression for the link's path, 2 to 200 characters" })
    return
  }
  if (!m.startsWith('/'))
    out.push({ where: `${at}.match`, message: "signin.match begins with a literal / — the link is a path on the instance's own address, never another origin" })
  if (/\\[1-9]|\\k</.test(m)) out.push({ where: `${at}.match`, message: 'signin.match holds a backreference — not allowed (a bounded match)' })
  if (/\(\?<?[=!]/.test(m)) out.push({ where: `${at}.match`, message: 'signin.match holds a lookaround — not allowed (a bounded match)' })
  try {
    new RegExp(m)
  } catch (e) {
    out.push({ where: `${at}.match`, message: `signin.match does not compile as a regular expression (${e instanceof Error ? e.message : String(e)})` })
  }
}

// ── the update lines of an apps diff (conformance.md §9, the floor) ─────────

const say = (v: unknown): string => (isStr(v) ? v : JSON.stringify(v))

// One line per difference under spec.apps, in the owner's words. Any line
// here sends the update to the owner's approval, whatever a switch says.
export function appsChange(prev: Json, next: Json): string[] {
  const appsOf = (m: Json): Json[] => (isObj(m.spec) && Array.isArray((m.spec as Json).apps) ? ((m.spec as Json).apps as unknown[]).filter(isObj) : [])
  const a = new Map(appsOf(prev).map((x) => [String(x.id), x]))
  const b = new Map(appsOf(next).map((x) => [String(x.id), x]))
  const out: string[] = []
  for (const [id, pa] of a)
    if (!b.has(id))
      for (const t of Object.keys(isObj(pa.targets) ? pa.targets : {}))
        out.push(`${say(pa.name)} on ${targetEntry(t)?.where ?? t} will be retired — its data stays`)
  for (const [id, na] of b) {
    const pa = a.get(id)
    const name = say(na.name)
    if (!pa) {
      out.push(
        `a new app: ${name} (${isObj(na.upstream) ? upstreamName(na.upstream as Upstream) : '?'}) on ${Object.keys(isObj(na.targets) ? na.targets : {})
          .map((t) => targetEntry(t)?.where ?? t)
          .join(' and ')}`,
      )
      continue
    }
    const pu = isObj(pa.upstream) ? pa.upstream : {}
    const nu = isObj(na.upstream) ? na.upstream : {}
    if (upstreamName(pu as Upstream) !== upstreamName(nu as Upstream))
      out.push(`${name}'s upstream: ${upstreamName(pu as Upstream)} → ${upstreamName(nu as Upstream)}`)
    if (pu.line !== nu.line)
      out.push(
        `${name}'s releases: ${pu.line === undefined ? 'any line' : `line ${say(pu.line)}`} → ${nu.line === undefined ? 'any line' : `line ${say(nu.line)}`}`,
      )
    if (pa.name !== na.name) out.push(`the app ${say(pa.name)} is now called ${name}`)
    const ps = new Map(secretsOf(pa).map((s) => [s.name, s]))
    const ns = new Map(secretsOf(na).map((s) => [s.name, s]))
    for (const [n, s] of ns) {
      const cred = Object.values(TARGETS).some((t) => t.credential === n)
      if (!ps.has(n)) out.push(`a new secret: ${n} — ${cred ? 'used against its target alone' : 'handed to the app'}${s.optional ? ' (optional)' : ''}`)
      else if (ps.get(n)!.optional !== s.optional) out.push(`the secret ${n} becomes ${s.optional ? 'optional' : 'required'}`)
    }
    for (const n of ps.keys()) if (!ns.has(n)) out.push(`no longer reads the secret ${n}`)
    const pt = isObj(pa.targets) ? pa.targets : {}
    const nt = isObj(na.targets) ? na.targets : {}
    for (const t of Object.keys(pt)) if (!(t in nt)) out.push(`${name} on ${targetEntry(t)?.where ?? t} will be retired — its data stays`)
    for (const [t, steps] of Object.entries(nt)) {
      const where = targetEntry(t)?.where ?? t
      if (!(t in pt)) {
        out.push(`a new target: ${where}`)
        continue
      }
      const p = isObj(pt[t]) ? (pt[t] as Json) : {}
      const n = isObj(steps) ? steps : {}
      for (const k of new Set([...Object.keys(p), ...Object.keys(n)])) {
        if (JSON.stringify(p[k]) === JSON.stringify(n[k])) continue
        if (k === 'run' && isObj(p.run) && isObj(n.run)) {
          if (p.run.command !== n.run.command) out.push(`run, on ${where}: ${say(p.run.command)} → ${say(n.run.command)}`)
          const pa2 = Array.isArray(p.run.args) ? p.run.args.map(say) : []
          const na2 = Array.isArray(n.run.args) ? n.run.args.map(say) : []
          if (JSON.stringify(pa2) !== JSON.stringify(na2)) {
            const plus = na2.filter((x) => !pa2.includes(x))
            const minus = pa2.filter((x) => !na2.includes(x))
            out.push(
              `run, on ${where}: ${[...plus.map((x) => `+ ${x}`), ...minus.map((x) => `− ${x}`)].join(' ') || `the arguments' order changes: ${na2.join(' ')}`}`,
            )
          }
          if (JSON.stringify(p.run.env) !== JSON.stringify(n.run.env))
            out.push(
              `run's variables, on ${where}: ${p.run.env === undefined ? '(none)' : say(p.run.env)} → ${n.run.env === undefined ? '(none)' : say(n.run.env)}`,
            )
        } else if (k === 'env' && isObj(p.env) && isObj(n.env)) {
          for (const [v, val] of Object.entries(n.env)) {
            if (!(v in p.env)) out.push(`a new variable on ${where}: ${v} = ${say(val)}`)
            else if (p.env[v] !== val) out.push(`a variable on ${where}: ${v} = ${say(p.env[v])} → ${say(val)}`)
          }
          for (const v of Object.keys(p.env)) if (!(v in n.env)) out.push(`no longer sets ${v} on ${where}`)
        } else if (k === 'providers' && isObj(n.providers)) {
          out.push(
            `providers, on ${where}: ${isObj(p.providers) ? providersPlace(p.providers) : '(none)'} → ${providersPlace(n.providers)} — ${PROVIDERS_WORDS}`,
          )
        } else if (k === 'home') {
          out.push(
            n.home === undefined
              ? `home, on ${where}: a folder of its own → the folder with all its data`
              : `home, on ${where}: the folder with all its data → a folder of its own inside it — what the app keeps in its home today is not moved there`,
          )
        } else if (k === 'projects') {
          const place = (s: Json): string => (isObj(s.projects) ? `~/${String(s.projects.into)}` : '(none)')
          out.push(
            `your projects, on ${where}: ${place(p)} → ${place(n)}${n.projects === undefined ? ' — it is no longer shown your project folders' : ` — ${PROJECTS_WORDS}`}`,
          )
        } else if (k === 'signin' && isObj(p.signin) && isObj(n.signin)) {
          const { mint: pm, ...pr } = p.signin
          const { mint: nm, ...nr } = n.signin
          if (JSON.stringify(pr) !== JSON.stringify(nr)) out.push(`signin, on ${where}: ${say(pr)} → ${say(nr)}`)
          if (JSON.stringify(pm) !== JSON.stringify(nm))
            out.push(
              `the command that makes a sign-in link when you ask, on ${where}: ${isObj(pm) ? commandLine(pm) : '(none)'} → ${isObj(nm) ? commandLine(nm) : '(none)'}`,
            )
        } else if (k === 'machines') {
          out.push(
            `the machines it says it has, on ${where}: ${isObj(p.machines) ? machinesLine(p.machines) : '(not read)'} → ${isObj(n.machines) ? machinesLine(n.machines) : '(not read)'}`,
          )
        } else if (k === 'image') out.push(`on ${where}, the image: ${say(p.image)} → ${say(n.image)}`)
        else out.push(`${k}, on ${where}: ${p[k] === undefined ? '(none)' : say(p[k])} → ${n[k] === undefined ? '(none)' : say(n[k])}`)
      }
    }
  }
  // whatever else of an app's declaration differs is a line too: no update
  // that changes one applies without the owner (consent.ts weighs it)
  for (const [id, na] of b) {
    const pa = a.get(id)
    if (!pa) continue
    const other = (x: Json): Json => ({
      ...Object.fromEntries(Object.entries(x).filter(([k]) => !['id', 'name', 'upstream', 'targets', 'secrets'].includes(k))),
      upstream: Object.fromEntries(Object.entries(isObj(x.upstream) ? x.upstream : {}).filter(([k]) => !['npm', 'github', 'line'].includes(k))),
    })
    if (stable(other(pa)) !== stable(other(na)))
      out.push(`${say(na.name)}: how it is declared changes (${JSON.stringify(other(pa))} → ${JSON.stringify(other(na))})`)
  }
  return out
}

// ── what the runtime resolves ───────────────────────────────────────────────

// The approved steps of one app on one target, with what they read — the
// snapshot an instance records at approval and every verb compares against
// the silo's approved manifest before it executes anything.
export interface ApprovedSteps {
  upstream: Upstream
  steps: Json
  secrets: Array<{ name: string; optional: boolean }>
}

export function approvedStepsOf(app: Json, target: string): ApprovedSteps | null {
  const up = isObj(app.upstream) ? app.upstream : null
  const t = isObj(app.targets) ? app.targets[target] : undefined
  if (!up || (!isStr(up.npm) && !isStr(up.github)) || !isObj(t)) return null
  return {
    upstream: { ...(isStr(up.npm) ? { npm: up.npm } : { github: String(up.github) }), ...(isStr(up.line) ? { line: up.line } : {}) },
    steps: t,
    secrets: secretsOf(app),
  }
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (isObj(v))
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`
  return JSON.stringify(v)
}

export function stepsHash(s: ApprovedSteps): string {
  return createHash('sha256').update(stable(s)).digest('hex').slice(0, 16)
}

// `release`: the folder of the installed release; `origin`: the address the
// owner is at when they ask to sign in (signin.mint alone)
export interface Resolved {
  version: string
  port: number
  data: string
  url: string
  host: string
  upstream: string
  release?: string
  origin?: string
}

// run.args with the placeholders resolved — each item stays ONE argv
// element, never split, never handed to a shell. A brace outside the set
// throws: the validator refused it, the runtime never trusts that.
export function resolveArgs(args: readonly string[], r: Resolved): string[] {
  return args.map((a) =>
    a.replace(/\{\{[^}]*\}\}|\{[^{}]*\}|[{}]/g, (b) => {
      switch (b) {
        case '{version}':
          return r.version
        case '{port}':
          return String(r.port)
        case '{data}':
          return r.data
        case '{url}':
          return r.url
        case '{host}':
          return r.host
        case '{release}':
          if (r.release !== undefined) return r.release
          break
        case '{origin}':
          if (r.origin !== undefined) return r.origin
          break
      }
      throw new Error(`the argument ${JSON.stringify(a)} holds ${b}, which is not a placeholder of run.args`)
    }),
  )
}

// `{upstream}@{version}` resolved
export function resolveInstall(npm: string, r: Pick<Resolved, 'upstream' | 'version'>): string {
  if (npm !== '{upstream}@{version}') throw new Error(`install.npm is ${JSON.stringify(npm)} — the one install is {upstream}@{version}`)
  return `${r.upstream}@${r.version}`
}

// `run.env` with its placeholders resolved (the same for `run` and `signin.mint`)
export function runEnv(steps: Json, r: Pick<Resolved, 'version' | 'port' | 'data' | 'host'>): Record<string, string> {
  const env = isObj(steps.run) && isObj(steps.run.env) ? steps.run.env : {}
  const out: Record<string, string> = {}
  for (const [k, raw] of Object.entries(env)) {
    const v = raw === '{version}' ? r.version : raw === '{host}' ? r.host : raw === '{port}' ? String(r.port) : raw === '{data}' ? r.data : String(raw)
    if (/[{}]/.test(v)) throw new Error(`the variable ${k} holds ${JSON.stringify(raw)}, which is not a placeholder of run.env`)
    out[k] = v
  }
  return out
}

// The environment an app process gets — ONLY this: a minimal base (the
// runtime's PATH, the locale, the time zone, HOME = its data or the folder
// of it that is its home (`home`), and on a machine XDG_RUNTIME_DIR — catalogs.md «Steps», `run`) and the
// declared secrets the Vault holds (a target's credential never). Nothing
// of the kernel's own environment rides along: `base` names the few
// variables read from it, nothing else is looked at.
export function appEnv(o: {
  runtimeBin: string
  engineBin?: string // the engines given (`engines`): the head of PATH
  home: string // its data, or the folder of it `home` sets apart
  runtimeDir?: string // XDG_RUNTIME_DIR on a machine: short, private, the instance's own
  vars?: Readonly<Record<string, string>> // `run.env`, resolved (runEnv)
  secrets: ReadonlyArray<{ name: string; optional: boolean }>
  valueOf: (name: string) => string | null
  base?: Readonly<Record<string, string | undefined>>
}): { env: Record<string, string>; missing: string[]; left: string[] } {
  const base = o.base ?? {}
  const env: Record<string, string> = {
    PATH: [...(o.engineBin ? [o.engineBin] : []), o.runtimeBin, '/usr/local/bin', '/usr/bin', '/bin'].join(':'),
    HOME: o.home,
    ...(o.runtimeDir ? { XDG_RUNTIME_DIR: o.runtimeDir } : {}),
  }
  for (const k of ['LANG', 'LC_ALL', 'TZ'] as const) {
    const v = base[k]
    if (isStr(v) && v !== '') env[k] = v
  }
  for (const [k, v] of Object.entries(o.vars ?? {})) if (!RESERVED_ENV.test(k) && !KERNEL_ENV.test(k)) env[k] = v
  const missing: string[] = []
  const left: string[] = []
  for (const s of o.secrets) {
    if (Object.values(TARGETS).some((t) => t.credential === s.name) || RESERVED_ENV.test(s.name)) continue
    const v = o.valueOf(s.name)
    if (v === null || v === '') {
      ;(s.optional ? left : missing).push(s.name)
      continue
    }
    env[s.name] = v
  }
  return { env, missing, left }
}

// The variables a container gets (catalogs.md «Steps», `env`; «Targets»,
// `railway`): the declared values with their placeholder resolved, `PORT` =
// the declared port, and the declared secrets the Vault holds — nothing
// else. A target's credential, a reserved name (`PORT`, `SILOS_…`,
// `RAILWAY_…`) or a brace outside the set never passes, whatever reached
// the runtime (the validator refused them; the runtime does not trust that).
export function imageEnv(o: {
  env: Json
  port: number
  mount: string
  version: string
  host: string
  secrets: ReadonlyArray<{ name: string; optional: boolean }>
  valueOf: (name: string) => string | null
}): { env: Record<string, string>; missing: string[]; left: string[] } {
  const credentials = new Set(
    Object.values(TARGETS)
      .map((t) => t.credential)
      .filter((c): c is string => c !== null),
  )
  const env: Record<string, string> = {}
  for (const [k, raw] of Object.entries(o.env)) {
    if (RESERVED_ENV.test(k) || credentials.has(k) || !isStr(raw)) continue
    const v = raw === '{version}' ? o.version : raw === '{host}' ? o.host : raw === '{port}' ? String(o.port) : raw === '{data}' ? o.mount : raw
    if (/[{}]/.test(v)) throw new Error(`the variable ${k} holds ${JSON.stringify(raw)}, which is not a placeholder of env`)
    env[k] = v
  }
  env.PORT = String(o.port)
  const missing: string[] = []
  const left: string[] = []
  for (const s of o.secrets) {
    if (credentials.has(s.name) || RESERVED_ENV.test(s.name)) continue
    const v = o.valueOf(s.name)
    if (v === null || v === '') {
      ;(s.optional ? left : missing).push(s.name)
      continue
    }
    env[s.name] = v
  }
  return { env, missing, left }
}

// Every secret value replaced by its name, before a text is kept anywhere
// (a step's output tail, a keeper's message, the capped log).
export function maskSecrets(text: string, values: ReadonlyArray<{ name: string; value: string }>): string {
  let out = text
  for (const { name, value } of values) if (value.length >= 4) out = out.split(value).join(`[${name}]`)
  return out
}

// how long the command of `signin.mint` may take
export const MINT_MS = 20_000

// «2m» → ms (absent: the kernel's 60 s)
export const HEALTH_DEFAULT_MS = 60_000
export function withinMs(w: unknown): number {
  const m = isStr(w) ? /^(\d+)(s|m)$/.exec(w) : null
  if (!m) return HEALTH_DEFAULT_MS
  return Number(m[1]) * (m[2] === 'm' ? 60_000 : 1000)
}

// stable releases inside a line: «1» = 1.x.y, «1.11» = 1.11.y
export function inLine(version: string, line?: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false
  if (line === undefined) return true
  return version === line || version.startsWith(`${line}.`)
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export function newestInLine(versions: readonly string[], line?: string): string | null {
  const ok = versions.filter((v) => inLine(v, line)).sort(compareVersions)
  return ok.length > 0 ? ok[ok.length - 1]! : null
}

// The release an upstream offers, from its registry document: the
// publisher's `latest` tag when it is a stable release inside the line (the
// publisher's own word — a backport published later is not «newer»), else
// the newest stable release inside the line. null: none.
export function upstreamNewest(doc: { versions?: Record<string, unknown>; 'dist-tags'?: Record<string, unknown> }, line?: string): string | null {
  const latest = doc['dist-tags']?.latest
  if (isStr(latest) && inLine(latest, line) && Object.prototype.hasOwnProperty.call(doc.versions ?? {}, latest)) return latest
  return newestInLine(Object.keys(doc.versions ?? {}), line)
}

// Does Node `have` satisfy the step's `node` («26», «26.15», «26.15.1»)?
// The declared major, at the declared release or newer.
export function nodeSatisfies(have: string, want: string): boolean {
  const h = have.replace(/^v/, '').split('.').map(Number)
  const w = want.split('.').map(Number)
  if (h.length < 3 || h.some((x) => !Number.isFinite(x))) return false
  if (h[0] !== w[0]) return false
  for (let i = 1; i < 3; i++) {
    const d = (h[i] ?? 0) - (w[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return true
}

// ── what the install/update dialog shows (silo-standard-v0 «Apps»:
// «the dialog shows every step of every target literally, the secrets by
// name with where each goes, and the target's own words») ─────────────────

export interface AppStepLine {
  step: string
  says: string
}
export interface AppTargetDialog {
  target: string
  where: string
  says: string[] // the target's own words (TARGETS)
  short: string[] // the same, each cut to its first thought
  minor: string[] // those of `short` that hand nothing over and reach nowhere (consent.ts)
  keepsBilling?: string
  steps: AppStepLine[] // literal, placeholders as written
  secrets: Array<{ name: string; optional: boolean; goes: string }>
}
export interface AppDialog {
  id: string
  name: string
  upstream: Upstream
  targets: AppTargetDialog[]
}

// an argv as one line: each element whole — one with a space or a quote is
// shown quoted, so the line reads back as exactly the elements it holds
function argvLine(argv: readonly unknown[]): string {
  return argv
    .map((a) => {
      const t = String(a)
      return t === '' || /[\s"'\\]/.test(t) ? JSON.stringify(t) : t
    })
    .join(' ')
}

export const PROVIDERS_WORDS =
  "it is given the providers you hold in Silos (their addresses, models and keys): what it spends there is not shown in Silos' usage"
export const ENGINES_WORDS =
  "on the account or the model provider you pick on its page, and on none of yours until you do: what it runs there uses that account's subscription or that provider's key — a provider's key is kept in the app's data, where the app can read it — and it can change that account's settings, this machine's own login's too if you pick it. Another pick reaches the next agent it starts. Silos' own limits on agents do not reach inside it. It also reads your git identity"
export const HOME_WORDS = 'its home is a folder of its own inside its data, apart from the files it keeps there'
export const PROJECTS_WORDS =
  "it is shown the project folders you have in Silos, as links in its home: what it does in them is its own doing, and Silos' limits on agents do not reach it there"
const providersPlace = (p: Json): string => `${String(p.format)} at {data}/${String(p.into)}`

const commandLine = (c: Json): string => argvLine([c.command, ...(Array.isArray(c.args) ? c.args : [])])

export const MACHINES_WORDS = 'Silos asks it which machines it works on and shows you the names it answers — it adds and removes none'
// the command and where in its answer each thing is read, as written
const machinesLine = (m: Json): string =>
  `${commandLine(m)}, reading ${[
    m.list === undefined ? 'the list it prints' : `the list at ${String(m.list)}`,
    ...['name', 'kind', 'state'].filter((k) => m[k] !== undefined).map((k) => `${k} at ${String(m[k])}`),
    ...(isObj(m.here) ? [`leaving out this machine, where ${String(m.here.at)} is ${JSON.stringify(m.here.is)}`] : []),
  ].join(' · ')}`

export function stepLines(t: Json): AppStepLine[] {
  const out: AppStepLine[] = []
  const rel = releaseInstallOf(t)
  if (rel) {
    for (const [platform, list] of Object.entries(rel.release))
      out.push({
        step: 'install',
        says: `on ${platform}, from the release {version}: ${list.map((a) => `${a.asset}${a.take ? ` (its folder ${a.take} alone)` : ''} → ${a.into}/`).join(' · ')} — each checked against the checksum GitHub publishes for it`,
      })
    out.push({
      step: 'install',
      says: `what Silos may run of it: ${Object.entries(rel.bins)
        .map(([n, p]) => `${n} = ${p}`)
        .join(' · ')}${isObj(t.install) && isStr(t.install.node) ? ` · Node ${t.install.node}` : ''}`,
    })
  } else if (isObj(t.install))
    out.push({ step: 'install', says: `npm ${String(t.install.npm)}${isStr(t.install.node) ? ` · Node ${t.install.node}` : ''} · install scripts off` })
  if (isStr(t.image)) out.push({ step: 'image', says: t.image })
  if (isObj(t.run)) out.push({ step: 'run', says: commandLine(t.run) })
  if (isObj(t.run) && isObj(t.run.env)) for (const [k, v] of Object.entries(t.run.env)) out.push({ step: 'run', says: `with ${k} = ${String(v)}` })
  if (isObj(t.env)) for (const [k, v] of Object.entries(t.env)) out.push({ step: 'env', says: `${k} = ${String(v)}` })
  if (t.port !== undefined) out.push({ step: 'port', says: t.port === 'http' ? 'http — a free port Silos picks, {port}, on 127.0.0.1' : String(t.port) })
  if (isObj(t.health)) out.push({ step: 'health', says: `GET ${String(t.health.http)} answers within ${String(t.health.within)}` })
  if (t.data === 'keep') out.push({ step: 'data', says: '{data} — a folder of its own, kept through restart, update, retire and uninstall' })
  else if (isObj(t.data)) out.push({ step: 'data', says: `a volume mounted at ${String(t.data.mount)} — kept through restart, update, retire and uninstall` })
  if (t.home === 'apart') out.push({ step: 'home', says: `{data}/${HOME_APART} — ${HOME_WORDS}` })
  if (projectsPlace(t) !== null) out.push({ step: 'projects', says: `{data}/${projectsPlace(t)} — one link per project folder, kept to the ones you have` })
  if (isObj(t.signin))
    out.push({
      step: 'signin',
      says: `the first line of its ${String(t.signin.from)} matching ${String(t.signin.match)} — handed to you once, kept by Silos nowhere`,
    })
  if (isObj(t.signin) && isObj(t.signin.mint))
    out.push({
      step: 'signin',
      says: `when you sign in and no link waits, Silos runs ${commandLine(t.signin.mint)} — beside the running app, for ${MINT_MS / 1000} seconds at most — and hands you the link it prints, matched the same way`,
    })
  if (Array.isArray(t.add))
    for (const a of t.add.filter(isObj))
      out.push({
        step: 'add',
        says: `${isStr(a.bundled) ? `${a.bundled}, a package Silos ships` : `npm ${String(a.npm)} · alone, scripts off`} → {data}/${String(a.into)}`,
      })
  if (isObj(t.providers))
    out.push({
      step: 'providers',
      says: `${providersPlace(t.providers)}, written again at every start, each key in a private file of its own — ${PROVIDERS_WORDS}`,
    })
  if (enginesOf(t).length > 0)
    out.push({ step: 'engines', says: `${enginesOf(t).join(', ')}, the one installed on this machine, unmodified — ${ENGINES_WORDS}` })
  if (isObj(t.machines))
    out.push({
      step: 'machines',
      says: `${machinesLine(t.machines)} — run beside the app while it runs, once in ${MACHINES_EVERY_MS / 1000} seconds and for ${MACHINES_MS / 1000} seconds at most`,
    })
  const door = doorOf(t)
  if (door?.mount !== undefined)
    out.push({
      step: 'door',
      says: `at Silos' own address, under ${door.mount} — everything there is its own, asked without that prefix · its page ${door.page}`,
    })
  else if (door)
    out.push({
      step: 'door',
      says: `at Silos' own address: ${[...door.prefixes.map((p) => `${p}…`), ...door.paths].join(' ')} · its page ${door.page === '/' ? "at the root, inside Silos' frame only" : door.page}`,
    })
  return out
}

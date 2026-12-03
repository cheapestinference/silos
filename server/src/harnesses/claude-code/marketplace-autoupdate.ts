// harnesses/claude-code/marketplace-autoupdate.ts — who moves a marketplace
// plugin: Claude Code's EFFECTIVE autoUpdate per marketplace, emulated from
// its files (the seal's R8, spec t64 §3b/§3c). Verified against Claude Code
// 2.1.332 (`tWe`, `iHt`, `Kt`, `hge`, `VF`/`ZR`, `_go`, `dy`, `RJr` in the
// binary; plugins/loading.md «Which marketplaces and plugins auto-update»).
// The next engine bump re-checks the name lists below
// (claude-code-binary.test.ts pins the version Silos was verified against).
//
// The rule, per context (one account × one agent folder — where an
// interactive console can run the engine's update pass):
//   1. the merged extraKnownMarketplaces entry's `autoUpdate` — every enabled
//      settings source in order (user < project < local < managed), a
//      higher source's entry for a name REPLACING the lower one whole;
//      project and local count only in a folder the account trusts;
//   2. else the known_marketplaces.json entry's `autoUpdate`;
//   3. a claude.ai or plugin-directory source: null (a gate Silos can't read
//      decides whether the pass even runs for it) unless 1–2 say false;
//   4. else the name, case-insensitively: on for UPDATES_BY_DEFAULT.
// Gates around it: the update env switches (in the consoles' env or a
// settings env block), the account's own `.claude.json` auto-updater
// switch, the host pin; undeterminable (null) under server-managed settings,
// an MDM source, a managed marketplace allowlist, a seed dir, an unknown
// marketplace, a file that does not parse, or contexts that disagree.
// Read-only: never writes a file.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { MarketplaceJudge, MarketplaceJudgeCtx, MarketplaceJudgeSource } from '../contract.js'
import { gitRootAnswer, gitRootAnswerAsync, type GitRootAnswer } from '../../claude-project-key.js'
import { pluginRootAliasesOf } from './accounts.js'

/** The official names (`iHt` minus `Kt`, 2.1.332): on by default. */
export const UPDATES_BY_DEFAULT: ReadonlySet<string> = new Set([
  'claude-code-marketplace',
  'claude-code-plugins',
  'claude-plugins-official',
  'anthropic-marketplace',
  'anthropic-plugins',
  'agent-skills',
  'anthropic-agent-skills',
  'life-sciences',
  'claude-for-legal',
  'claude-for-financial-services',
  'financial-services-plugins',
  'claude-tag-plugins',
])
/** Official names that stay off by default (`Kt`, 2.1.332). */
export const OFF_BY_DEFAULT: ReadonlySet<string> = new Set(['knowledge-work-plugins', 'first-party-plugins'])

/** The plugin directory (`rr`): its autoUpdate comes from user and managed
 *  settings only, and its plugins join the pass with no known entry. */
export const PLUGIN_DIRECTORY = 'anthropic-plugin-directory'

/** The env names that gate the pass — what a console's env says about them
 *  is all the seal keeps of it (TerminalService.consoleEnv). */
export const MARKETPLACE_GATE_ENV = [
  'DISABLE_UPDATES',
  'DISABLE_AUTOUPDATER',
  'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
  'FORCE_AUTOUPDATE_PLUGINS',
  'CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST',
  'CLAUDE_CODE_PLUGIN_SEED_DIR',
] as const

type Json = Record<string, unknown>
type Entry = { autoUpdate?: unknown; source?: unknown }
const asObject = (v: unknown): Json | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : null)
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

// ---------------------------------------------------------------------------
// the snapshot: every read is a request the sync or the async runner answers
// ---------------------------------------------------------------------------

// read: text, null = missing, false = there but unreadable
type Req =
  | { op: 'read'; path: string }
  | { op: 'readdir'; path: string }
  | { op: 'exists'; path: string }
  | { op: 'gitRoot'; folder: string }
  | { op: 'realpath'; path: string }
  | { op: 'uid'; path: string }

type Parsed = { kind: 'missing' } | { kind: 'broken' } | { kind: 'ok'; json: Json }

function parse(text: string | null | false): Parsed {
  if (text === null) return { kind: 'missing' }
  if (text === false) return { kind: 'broken' }
  try {
    const o = asObject(JSON.parse(text))
    return o ? { kind: 'ok', json: o } : { kind: 'broken' }
  } catch {
    return { kind: 'broken' }
  }
}

function syncAnswer(r: Req): unknown {
  switch (r.op) {
    case 'read':
      try {
        return readFileSync(r.path, 'utf8')
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR' ? null : false
      }
    case 'readdir':
      try {
        return readdirSync(r.path)
      } catch {
        return null
      }
    case 'exists':
      return existsSync(r.path)
    case 'gitRoot':
      return gitRootAnswer(r.folder)
    case 'realpath':
      try {
        return realpathSync(r.path)
      } catch {
        return resolve(r.path)
      }
    case 'uid':
      try {
        return lstatSync(r.path).uid
      } catch {
        return null
      }
  }
}

async function asyncAnswer(r: Req): Promise<unknown> {
  switch (r.op) {
    case 'read':
      try {
        return await readFile(r.path, 'utf8')
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR' ? null : false
      }
    case 'readdir':
      try {
        return await readdir(r.path)
      } catch {
        return null
      }
    case 'exists':
      try {
        await lstat(r.path)
        return true
      } catch {
        return false
      }
    case 'gitRoot':
      return gitRootAnswerAsync(r.folder)
    case 'realpath':
      try {
        return await realpath(r.path)
      } catch {
        return resolve(r.path)
      }
    case 'uid':
      try {
        return (await lstat(r.path)).uid
      } catch {
        return null
      }
  }
}

// one tier of settings as the rule reads it
interface Tier {
  ekm: Record<string, Entry>
  env: Record<string, string>
}
const tierOf = (json: Json): Tier => {
  const ekm: Record<string, Entry> = {}
  const raw = asObject(json.extraKnownMarketplaces)
  if (raw) for (const [k, v] of Object.entries(raw)) ekm[k] = asObject(v) ?? {}
  const env: Record<string, string> = {}
  const e = asObject(json.env)
  if (e) for (const [k, v] of Object.entries(e)) if (typeof v === 'string') env[k] = v
  return { ekm, env }
}
const mergeTiers = (tiers: Tier[]): Tier => ({
  ekm: Object.assign({}, ...tiers.map((t) => t.ekm)) as Record<string, Entry>,
  env: Object.assign({}, ...tiers.map((t) => t.env)) as Record<string, string>,
})

interface Context {
  // a file of this context exists but does not parse (a settings file, the
  // account's .claude.json), or git could not say where its repository is:
  // null for every name
  broken: boolean
  managed: Tier
  user: Tier
  // project + local, when the account trusts the folder
  folder: Tier | null
  // the account's own auto-updater switch (.claude.json) is off
  configGate: boolean
  // the consoles' env (null = not known)
  consoleEnv: Record<string, string> | null
}

export interface MarketplaceSnapshot {
  complete: boolean
  // every verdict undeterminable: server-managed settings, MDM, a managed
  // allowlist, a known file or a managed file that does not parse
  allNull: boolean
  known: Map<string, { entry: Entry; claudeai: boolean }>
  flagged: Set<string> | null
  contexts: Context[]
  pluginsRoot: string
}

function* gather(ctx: MarketplaceJudgeCtx, platform: NodeJS.Platform): Generator<Req, MarketplaceSnapshot, unknown> {
  const pluginsRoot = join(ctx.home, '.claude', 'plugins')
  let allNull = false
  // known marketplaces (the /plugin toggle) and claude.ai's
  const known = new Map<string, { entry: Entry; claudeai: boolean }>()
  for (const [file, claudeai] of [
    ['known_marketplaces.json', false],
    ['known_marketplaces_claudeai.json', true],
  ] as const) {
    const p = parse((yield { op: 'read', path: join(pluginsRoot, file) }) as string | null | false)
    if (p.kind === 'broken') allNull = true
    if (p.kind === 'ok') for (const [k, v] of Object.entries(p.json)) if (!known.has(k)) known.set(k, { entry: asObject(v) ?? {}, claudeai })
  }
  const flaggedP = parse((yield { op: 'read', path: join(pluginsRoot, 'flagged-plugins.json') }) as string | null | false)
  const flaggedRaw = flaggedP.kind === 'ok' ? asObject(flaggedP.json.plugins) : null
  const flagged = flaggedRaw ? new Set(Object.keys(flaggedRaw)) : null
  // managed: the file, then managed-settings.d/*.json in name order, each
  // entry replacing the earlier one whole
  const managedTiers: Tier[] = []
  const dropDir = join(ctx.managedDir, 'managed-settings.d')
  const drops = (((yield { op: 'readdir', path: dropDir }) as string[] | null) ?? []).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort()
  for (const file of [join(ctx.managedDir, 'managed-settings.json'), ...drops.map((f) => join(dropDir, f))]) {
    const p = parse((yield { op: 'read', path: file }) as string | null | false)
    if (p.kind === 'broken') allNull = true
    if (p.kind !== 'ok') continue
    // a managed marketplace allowlist can stop a pass: Silos does not match sources
    if (own(p.json, 'strictKnownMarketplaces') || own(p.json, 'blockedMarketplaces')) allNull = true
    managedTiers.push(tierOf(p.json))
  }
  const managed = mergeTiers(managedTiers)
  // MDM: a managed-preferences domain (macOS) or the policy registry key
  // (Windows, which Silos can't read without a process — undeterminable)
  if (platform === 'darwin') {
    if ((yield { op: 'exists', path: '/Library/Managed Preferences/com.anthropic.claudecode.plist' }) as boolean) allNull = true
  } else if (platform === 'win32') allNull = true
  // accounts: the machine's config dir, then each extra account's
  const accounts = [
    { configDir: join(ctx.home, '.claude'), claudeJson: join(ctx.home, '.claude.json') },
    ...pluginRootAliasesOf(ctx.dataDir).map((p) => ({ configDir: dirname(p), claudeJson: join(dirname(p), '.claude.json') })),
  ]
  const folders = ctx.folders()
  const consoleEnv = ctx.consoleEnv()
  const uid = typeof process.getuid === 'function' ? process.getuid() : null
  // each folder: its project file, its local files (repository root's,
  // then the pre-2.1.211 copy beside the project file) and its trust key
  // `failed`: git could not say whether the folder is in a repository — its
  // trust key and local file are unknown, so the context can't be told
  type FolderRead = { project: Parsed; locals: Parsed[]; key: string; failed: boolean }
  const folderReads = new Map<string, FolderRead>()
  for (const f of new Set((folders ?? []).flatMap((x) => (x.folder ? [x.folder] : [])))) {
    const project = parse((yield { op: 'read', path: join(f, '.claude', 'settings.json') }) as string | null | false)
    const beside = join(f, '.claude', 'settings.local.json')
    const answer = (yield { op: 'gitRoot', folder: f }) as GitRootAnswer
    if (answer === null) {
      folderReads.set(f, { project, locals: [], key: f, failed: true })
      continue
    }
    const root = answer.root
    let rootLocal: string | null = null
    if (root !== null && root !== resolve(ctx.home)) {
      let owned = true
      for (const p of [root, join(root, '.git'), join(root, '.claude')]) {
        const u = (yield { op: 'uid', path: p }) as number | null
        if (u !== null && uid !== null && u !== uid) owned = false
      }
      if (owned) rootLocal = join(root, '.claude', 'settings.local.json')
    }
    const locals: Parsed[] = [parse((yield { op: 'read', path: beside }) as string | null | false)]
    if (rootLocal !== null && rootLocal !== beside) locals.push(parse((yield { op: 'read', path: rootLocal }) as string | null | false))
    const key = root ?? ((yield { op: 'realpath', path: f }) as string)
    folderReads.set(f, { project, locals, key, failed: false })
  }
  const contexts: Context[] = []
  for (const a of accounts) {
    if ((yield { op: 'exists', path: join(a.configDir, 'remote-settings.json') }) as boolean) allNull = true
    const user = parse((yield { op: 'read', path: join(a.configDir, 'settings.json') }) as string | null | false)
    const cj = parse((yield { op: 'read', path: a.claudeJson }) as string | null | false)
    const cjson = cj.kind === 'ok' ? cj.json : null
    // dy(): autoUpdates false turns the updater off unless a native install
    // protects it
    const configGate = cjson !== null && cjson.autoUpdates === false && (cjson.installMethod !== 'native' || cjson.autoUpdatesProtectedForNative !== true)
    const projects = cjson ? asObject(cjson.projects) : null
    const base = { managed, user: user.kind === 'ok' ? tierOf(user.json) : { ekm: {}, env: {} }, configGate, consoleEnv }
    const ctxFolders = folders === null || folders.length === 0 ? [null] : [...new Set(folders.map((x) => x.folder))]
    for (const f of ctxFolders) {
      const fr = f ? (folderReads.get(f) ?? null) : null
      // a user file or the account's .claude.json that does not parse: null
      // for every marketplace in the account's contexts (§3c)
      let broken = user.kind === 'broken' || cj.kind === 'broken'
      let folderTier: Tier | null = null
      if (fr) {
        const files = [fr.project, ...fr.locals]
        if (fr.failed || files.some((p) => p.kind === 'broken')) broken = true
        // the pre-2.1.211 copy first, the repository root's on top
        const tiers = files.flatMap((p) => (p.kind === 'ok' ? [tierOf(p.json)] : []))
        const entry = projects && own(projects, fr.key) ? asObject(projects[fr.key]) : null
        if (entry?.hasTrustDialogAccepted === true) folderTier = mergeTiers(tiers)
      }
      contexts.push({ ...base, broken, folder: folderTier })
    }
  }
  return { complete: folders !== null && consoleEnv !== null, allNull, known, flagged, contexts, pluginsRoot }
}

function runSync<T>(g: Generator<Req, T, unknown>): T {
  let r = g.next()
  while (!r.done) r = g.next(syncAnswer(r.value))
  return r.value
}

async function runAsync<T>(g: Generator<Req, T, unknown>): Promise<T> {
  let r = g.next()
  while (!r.done) r = g.next(await asyncAnswer(r.value))
  return r.value
}

// ---------------------------------------------------------------------------
// the pure judge over a snapshot
// ---------------------------------------------------------------------------

const DISABLING = ['DISABLE_UPDATES', 'DISABLE_AUTOUPDATER', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] as const
const set = (v: string | undefined): boolean => v !== undefined && v !== ''

/** One context's verdict for one marketplace (§3b, `tWe` with its gates). */
function contextVerdict(c: Context, name: string, snap: MarketplaceSnapshot): boolean | null {
  if (c.broken || c.consoleEnv === null) return null
  // the gates read the console's env with the settings env blocks on top
  const env: Record<string, string | undefined> = { ...c.consoleEnv, ...c.user.env, ...(c.folder?.env ?? {}), ...c.managed.env }
  if (set(env.CLAUDE_CODE_PLUGIN_SEED_DIR)) return null
  // the host pin: only an unset (or empty) value or 'false' is no pin. The
  // binary (gSe) pins only on 1/true/yes/on or 'managed' — reading any other
  // value as a pin is the safe side: it asks, never silences
  const pin = env.CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST
  const pinned = set(pin) && pin !== 'false'
  if (pinned && pin !== 'managed') return null
  if (DISABLING.some((n) => set(env[n])) && env.FORCE_AUTOUPDATE_PLUGINS !== '1') return false
  if (c.configGate) return false
  const lower = name.toLowerCase()
  const directory = lower === PLUGIN_DIRECTORY
  const k = snap.known.get(name)
  const sourceKind = asObject(k?.entry.source)?.source
  const gated = k?.claudeai === true || sourceKind === 'claudeai' || sourceKind === 'pluginDirectory' || directory
  let v: boolean | undefined
  if (pinned) {
    // host pin «managed»: only a managed `autoUpdate: true` counts
    v = c.managed.ekm[name]?.autoUpdate === true
  } else {
    // the plugin directory reads user and managed settings only
    const merged = directory ? { ...c.user.ekm, ...c.managed.ekm } : { ...c.user.ekm, ...(c.folder?.ekm ?? {}), ...c.managed.ekm }
    const s = merged[name]?.autoUpdate
    if (typeof s === 'boolean') v = s
    else if (typeof k?.entry.autoUpdate === 'boolean') v = k.entry.autoUpdate
  }
  // a claude.ai or plugin-directory source joins the pass only behind a
  // gate Silos can't evaluate: on is never certain there
  if (gated) return v === false ? false : null
  if (v !== undefined) return v
  return UPDATES_BY_DEFAULT.has(lower)
}

function judgeOver(snap: MarketplaceSnapshot): MarketplaceJudge {
  const declared = (name: string): boolean =>
    snap.known.has(name) ||
    name.toLowerCase() === PLUGIN_DIRECTORY ||
    snap.contexts.some((c) => own(c.managed.ekm, name) || own(c.user.ekm, name) || (c.folder !== null && own(c.folder.ekm, name)))
  const verdicts = new Map<string, boolean | null>()
  const autoUpdates = (name: string): boolean | null => {
    const memo = verdicts.get(name)
    if (memo !== undefined) return memo
    let v: boolean | null
    if (!snap.complete || snap.allNull || !declared(name)) v = null
    else {
      const all = snap.contexts.map((c) => contextVerdict(c, name, snap))
      v = all.length > 0 && all.every((x) => x === true) ? true : all.length > 0 && all.every((x) => x === false) ? false : null
    }
    verdicts.set(name, v)
    return v
  }
  // the dependencies a plugin declares: its own manifest's, else its
  // marketplace entry's — from the catalog where the known file says it is
  const depsMemo = new Map<string, string[]>()
  const depsOf = (key: string, installPath: string | null): string[] => {
    const memo = depsMemo.get(key)
    if (memo) return memo
    const at = key.lastIndexOf('@')
    const name = at < 0 ? key : key.slice(0, at)
    const mkt = at < 0 ? null : key.slice(at + 1)
    let list: unknown = undefined
    if (installPath) {
      const m = parse(syncAnswer({ op: 'read', path: join(installPath, '.claude-plugin', 'plugin.json') }) as string | null | false)
      if (m.kind === 'ok' && Array.isArray(m.json.dependencies)) list = m.json.dependencies
    }
    if (list === undefined && mkt !== null) {
      const loc = snap.known.get(mkt)?.entry as { installLocation?: unknown } | undefined
      if (typeof loc?.installLocation === 'string') {
        const cat = parse(syncAnswer({ op: 'read', path: join(loc.installLocation, '.claude-plugin', 'marketplace.json') }) as string | null | false)
        const plugins = cat.kind === 'ok' && Array.isArray(cat.json.plugins) ? cat.json.plugins : []
        const entry = plugins.map(asObject).find((p) => p?.name === name)
        if (entry && Array.isArray(entry.dependencies)) list = entry.dependencies
      }
    }
    const out: string[] = []
    for (const d of Array.isArray(list) ? list : []) {
      if (typeof d === 'string') {
        if (d.includes('@')) out.push(d)
        else if (mkt !== null) out.push(`${d}@${mkt}`)
      } else {
        const o = asObject(d)
        if (o && typeof o.name === 'string') {
          const m = typeof o.marketplace === 'string' ? o.marketplace : mkt
          if (m !== null) out.push(`${o.name}@${m}`)
        }
      }
    }
    depsMemo.set(key, out)
    return out
  }
  return {
    complete: snap.complete,
    autoUpdates,
    delisted: (key) => snap.flagged?.has(key) === true,
    dependencyOf: (key, added, record) => {
      const candidates = new Set(added)
      if (!candidates.has(key)) return false
      const reached = new Set<string>()
      const queue = Object.keys(record).filter((k) => !candidates.has(k))
      while (queue.length > 0) {
        const p = queue.shift()!
        for (const d of depsOf(p, record[p]?.installPath ?? null)) {
          if (candidates.has(d) && !reached.has(d)) {
            reached.add(d)
            queue.push(d)
          }
        }
      }
      return reached.has(key)
    },
  }
}

/** Harness.marketplaceJudge for Claude Code. */
export function claudeMarketplaceJudge(ctx: MarketplaceJudgeCtx, platform: NodeJS.Platform = process.platform): MarketplaceJudgeSource {
  return {
    now: () => judgeOver(runSync(gather(ctx, platform))),
    nowAsync: async () => judgeOver(await runAsync(gather(ctx, platform))),
  }
}

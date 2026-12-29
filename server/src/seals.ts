// seals.ts — integrity of the control files, and of what an engine LOADS.
// The regime of each data-dir entry is declared ONCE in
// seal-regimes.ts by its legitimate writer; this module enforces it.
//
// RESTORE (the server is the only legitimate writer). The server keeps, IN
// MEMORY, the hash of its last WRITE and a literal copy. While it lives its
// memory is the truth: on a delta (the reconcile tick, or a read that
// checks), the outside bytes are MOVED to held/<ts>/<path>, the copy is put
// back and a due row says «<file> changed outside Silos — review the
// set-aside copy · Keep the edit · Discard». Keep validates against the
// file's rules, rewrites and re-seals; opening the sheet never adopts;
// Discard sends the held bytes to the trash. A file Silos never wrote that
// APPEARS is held the same. Until Keep nothing of the delta operates: the
// stores keep serving what Silos wrote.
//
// The write ORDER is contract (S9-r5), each piece atomic (tmp + rename):
// (1) the copy (seals/copies/<path>), (2) the file, (3) the cache
// (seals.json). The boot re-hashes every sealed file against cache + copy:
//   disk == cache, newer orphan copy  ⇒ own write that never reached the
//                                       file: the orphan is dropped, no row
//   disk == copy, cache old           ⇒ own write interrupted after the
//                                       file: adopted, re-sealed, no row
//   disk ≠ copy == cache              ⇒ changed from outside: restored from
//                                       the copy (held + row)
//   all three differ                  ⇒ the ONLY double mismatch: row
//                                       «<file> changed while Silos was off —
//                                       unverified across restart · Review ›»;
//                                       the disk is loaded only DEGRADED to
//                                       safe (the file's `degrade` rule) and
//                                       its original is kept in held/
// The anchor is the process memory (S2-r4): seals.json and the copies are a
// BOOT cache only — nothing on disk can silence a delta while the server
// lives. Residue (said once, as in the spec): a consistent rewrite of file +
// copy + cache with the server OFF is undetectable — the interpreter class,
// whose frontier is the boxes (parked).
//
// CREDENTIALS (rotate). The same order and boot recognition — the copy of a
// credential is its HASH, never a second copy of the secret — but a delta is
// never adopted: ~/.silos/token is ROTATED + row; sessions.json is rewritten
// from memory (at boot: all sessions revoked + row); agents/<id>/token is
// rotated with NO row and one server log line (G8-r6).
//
// PLUGIN TREE (agent-state/<id>/plugin/**, writers Silos and the owner's
// hand): a path that APPEARED outside Silos is moved to
// agent-state/<id>/plugin-held/<ts>/ (outside --plugin-dir: it does not
// load) with «Something appeared in X's plugin outside Silos: <n> file<s> set
// aside — Review ›» (per file Put back · Delete); a path EDITED or deleted ⇒
// «X's plugin changed outside Silos — X's engine loads it on its next
// conversation · Hold», whose door takes the edited paths out of load in one
// touch: they move to plugin-held/ like an appearance, and the row becomes
// its set-aside twin (Put back · Delete).
//
// READ HASH (configFiles, <folder>/.claude/settings*.json — settings.local.json
// INCLUDED: Claude Code itself writes there — and ~/.claude/{commands,agents,
// plugins,output-styles}/**): hash of last READ + a row (Seen) «<file>
// changed — X's engine loads it on its next conversation · Review ›», NEVER
// restore nor held. One row per file per day, folded per folder; a diff that
// only touches engine keys (permissions.allow) is a page line, never Needs you.
// Under ~/.claude/plugins/ only what the engine's plugin record
// (installed_plugins.json) names loads (spec t64). Every entry's path of
// every key is read, and each is SPELLED (R0–R1): `//`, `.` and a trailing
// `/` collapsed, nothing resolved; a relative path or one with `..` is
// unwatchable; a verified alias of the root (a link the engine harness
// names — an extra account's plugins/ — whose dev+ino is the root's) is
// replaced by the root; and only the engine's version-folder layout
// root/cache/<m>/<p>/<v> is watchable. KEPT = the current watchable paths
// plus the RETIRED ones (named before, not now) of keys still recorded,
// while they exist (R4: live sessions run them until a reload). Rows: the
// record gains or loses a plugin; a file edited, added or deleted inside a
// kept folder (a deletion inside a retired one is the engine's prune —
// nothing); a path that turns unwatchable (R2); a link on a kept path, once
// per component (R5); a kept path the walk never reaches although it holds
// files, once (R6); the record turning unreadable (or readable again). A
// move to another folder (R3: a new raw path whose spelling is new) is
// judged by WHO moved it (R8): the engine harness says whether that
// marketplace updates by itself (MarketplaceJudge) — if so, a page line
// «— from its marketplace X», one per marketplace per pass (R7); if not, or
// if it can't tell, a question row «Was it you?» with one door, Keep. The
// same holds for a dependency the pass installed and a plugin its
// marketplace delisted. Every walked tree lists links as entries (hashed
// `link:<target>`). A pass without the aliases, or with an incomplete
// judge and a marketplace event to judge, writes nothing of the record (the
// next full pass diffs against the last judged one); deferral is bounded.
// The catalog, caches, store, synced state and a version folder fetched
// before the record names it are the engine's storage — nothing. The
// judged record is persisted (seals.json) so a boot diffs against it.
import { createHash, randomBytes } from 'node:crypto'
import { replaceOwnFile } from './replace-file.js'
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { lstat, readdir, readFile, readlink, stat } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { declarationOf, DATA_DIR_REGIMES, type RegimeDecl } from './seal-regimes.js'
import { setSealHooks } from './seal-hooks.js'
import type { MarketplaceJudge, MarketplaceJudgeSource } from './harnesses/contract.js'

export const SEALS_FILE = 'seals.json'
export const SEALS_DIR = 'seals'
export const HELD_DIR = 'held'
export const PLUGIN_HELD_DIR = 'plugin-held'

/** Engine keys of a Claude Code settings file: a diff that touches only these
 *  is the engine's routine («Always allow») — a page line, never Needs you
 *  (m10-r7). */
export const ENGINE_KEYS: readonly string[] = ['permissions.allow']

/** The home layer of Claude Code that loads in every session (G2-r7). */
export const CLAUDE_HOME_LAYER = ['commands', 'agents', 'plugins', 'output-styles'] as const

/** Claude Code's own bookkeeping inside that layer: markers its processes
 *  write while they run — one file per live session under a plugin's
 *  `.in_use/<pid>`, the sweep's stamp, an orphan's mark. Not content the
 *  engine loads, and it changes every time a session starts or ends: never
 *  read-hashed, never a row (a «changed» row a day that
 *  nobody could review). Tight on purpose: a pid-named file, two exact names. */
export const ENGINE_BOOKKEEPING = /(^|\/)(\.in_use\/\d+(\.tmp\.[0-9a-f]+)?|\.last_inuse_sweep|\.orphaned_at)$/
export const isEngineBookkeeping = (file: string): boolean => ENGINE_BOOKKEEPING.test(file)

/** Claude Code's record of the plugins it has installed, inside the home
 *  layer's `plugins/` tree: plugin key → the version directory it loads.
 *  Everything else under `plugins/` (the marketplace catalog, caches, the
 *  store, account-synced state, a version directory fetched before the
 *  record names it) is the engine's own storage, not what it loads. */
export const ENGINE_PLUGIN_RECORD = 'plugins/installed_plugins.json'

/** One path of the record as the seal judged it (R1): the raw path, its
 *  spelled form, and whether that form is a watchable version folder. */
export type SpelledPath = { raw: string; spelled: string; watchable: boolean }

/** One key of the record: the first entry's version and installPath (the
 *  words), every entry's raw path (`paths`), `auto` = the engine installed
 *  it as a dependency, and — once judged — the spelled set (`spelled`). */
export type PluginRecordEntry = { version: string | null; installPath: string | null; paths?: string[]; auto?: true; spelled?: SpelledPath[] }
/** The record as Silos last JUDGED it; `readable: false` = it did not parse
 *  (then `plugins` is the last record that did). The rest is the judgement:
 *  `retired` (R4: spelled folders a key named before and not now), `kept`
 *  (what a file change inside is a row of), `linkedComponents` (R5) and
 *  `unwalked` (R6), machine-wide and spelled; `autoUpdate` (R8: each
 *  recorded marketplace's verdict at the last judged pass, those in
 *  `autoUpdateIncomplete` stored by a bounded settle and read as absent);
 *  `deferred` (passes deferred by an incomplete judge, and since when). */
export type PluginRecordRead = {
  readable: boolean
  plugins: Record<string, PluginRecordEntry>
  retired?: Record<string, string[]>
  kept?: string[]
  linkedComponents?: string[]
  unwalked?: string[]
  autoUpdate?: Record<string, boolean | null>
  autoUpdateIncomplete?: string[]
  deferred?: { passes: number; since: string }
}

/** installed_plugins.json → plugin key → {version, installPath} of its first
 *  entry (the words), every entry's raw path, and whether the engine
 *  installed it as a dependency. A missing file is an empty record; bytes
 *  that are not that shape are unreadable (null). */
export function parsePluginRecord(bytes: Buffer | null): Record<string, PluginRecordEntry> | null {
  if (bytes === null) return {}
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    return null
  }
  const plugins = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as { plugins?: unknown }).plugins : undefined
  if (typeof plugins !== 'object' || plugins === null || Array.isArray(plugins)) return null
  const out: Record<string, PluginRecordEntry> = {}
  for (const key of Object.keys(plugins).sort()) {
    const recs = (plugins as Record<string, unknown>)[key]
    const all = (Array.isArray(recs) ? recs : []) as Array<{ version?: unknown; installPath?: unknown; auto?: unknown } | null>
    const first = all[0] ?? undefined
    const ip = typeof first?.installPath === 'string' && first.installPath !== '' ? first.installPath.replace(/\/+$/, '') : null
    const paths = [...new Set(all.flatMap((e) => (typeof e?.installPath === 'string' && e.installPath !== '' ? [e.installPath] : [])))]
    out[key] = {
      version: typeof first?.version === 'string' ? first.version : null,
      installPath: ip,
      paths,
      ...(all.some((e) => e?.auto === true) ? { auto: true as const } : {}),
    }
  }
  return out
}

/** R0 + R1: a record path's spelled form and whether it is watchable.
 *  `//`, `.` segments and a trailing `/` collapse — nothing else; a
 *  relative path or one with a `..` segment is unwatchable (the kernel
 *  resolves a link before `..`). Under `root`, or under one of the VERIFIED
 *  `aliases` on a segment boundary (the alias replaced by the root, the rest
 *  verbatim — nothing is resolved), the path is watchable only in the
 *  engine's version-folder layout root/cache/<m>/<p>/<v> (deeper is that
 *  folder's own content). */
export function respell(raw: string, root: string, aliases: readonly string[]): { spelled: string; watchable: boolean } {
  if (!raw.startsWith('/')) return { spelled: raw, watchable: false }
  const segs = raw.split('/').filter((s) => s !== '' && s !== '.')
  const flat = '/' + segs.join('/')
  if (segs.includes('..')) return { spelled: flat, watchable: false }
  const restOf = (p: string): string | null => (flat === p ? '' : flat.startsWith(`${p}/`) ? flat.slice(p.length) : null)
  let rest = restOf(root)
  for (const a of aliases) {
    if (rest !== null) break
    rest = restOf(a)
  }
  if (rest === null) return { spelled: flat, watchable: false }
  const parts = rest.split('/').filter(Boolean)
  return { spelled: root + rest, watchable: parts.length >= 4 && parts[0] === 'cache' }
}

/** agents.json bytes → the folder of each agent in play that runs on the
 *  engine `runsHere` accepts (by its `framework`, null = none set): a pure
 *  parse of `folder`, `archived` and `framework` (the seal's boot pass runs
 *  before the registry exists). null bytes (no file) = no agent; bytes that
 *  do not parse = null. */
export function agentFoldersOf(bytes: Buffer | null, runsHere: (framework: string | null) => boolean = () => true): Array<{ folder: string | null }> | null {
  if (bytes === null) return []
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    return null
  }
  const agents = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as { agents?: unknown }).agents : undefined
  if (!Array.isArray(agents)) return null
  return (agents as Array<Record<string, unknown> | null>).flatMap((a) => {
    if (typeof a !== 'object' || a === null || a.archived === true) return []
    if (!runsHere(typeof a.framework === 'string' && a.framework !== '' ? a.framework : null)) return []
    return [{ folder: typeof a.folder === 'string' && a.folder !== '' ? a.folder : null }]
  })
}

const installPathsOf = (plugins: Record<string, PluginRecordEntry> | undefined): Set<string> =>
  new Set(Object.values(plugins ?? {}).flatMap((e) => (e.installPath ? [e.installPath] : [])))
const marketplaceOf = (key: string): string | null => {
  const i = key.lastIndexOf('@')
  return i < 0 ? null : key.slice(i + 1)
}
const nameOfKey = (key: string): string => {
  const i = key.lastIndexOf('@')
  return i < 0 ? key : key.slice(0, i)
}
const underAny = (file: string, paths: ReadonlySet<string>): boolean => {
  for (const p of paths) if (file.startsWith(`${p}/`)) return true
  return false
}

/** «a, b and c» / «a, b, c and N more» */
function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

/** A line on the page, never Needs you: an engine-keys-only settings diff,
 *  or a plugin the engine moved to another version of itself. */
export type PageLine =
  | { kind: 'engineKeys'; at: string; file: string; folder: string; agentIds: string[]; keys: string[] }
  // `plugins`: every key of the line (R7 folds a marketplace's moves of one
  // pass); `event`: a dependency installed, a delisted plugin removed, or a
  // marketplace that now updates by itself (from/to empty for those)
  | {
      kind: 'pluginVersion'
      at: string
      plugin: string
      from: string
      to: string
      text: string
      plugins?: string[]
      marketplace?: string
      event?: 'dependency' | 'delisted' | 'selfUpdating'
    }

/** A bound on how many files one read-hash walk visits (the ~/.claude/plugins
 *  cache can be large); past it the walk stops and logs once. */
export const READ_WALK_MAX = 20_000

/** Files stat'ed/read per batch of the async read-hash pass; the event loop
 *  is released between batches. */
export const READ_BATCH = 64

/** The in-life reconcile tick (index.ts). */
export const SEAL_TICK_MS = 10_000
/** The read-hash walk runs every this many ticks (once a minute). */
export const READS_EVERY_TICKS = 6

const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[:.]/g, '-')
const dayOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function atomicWrite(file: string, data: Buffer | string, mode?: number): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  replaceOwnFile(file, data, mode)
}

// files that carry secrets under the restore regime: 0600 when no mode is
// known, never wider than their owner
const SECRET_FILES: ReadonlySet<string> = new Set(['providers.json', 'vault.json', 'territory.json'])

function statMode(file: string): number | null {
  try {
    const st = lstatSync(file)
    return st.isFile() ? st.mode & 0o777 : null
  } catch {
    return null
  }
}

function lstatOrNull(file: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(file)
  } catch {
    return null
  }
}

function readOrNull(file: string): Buffer | null {
  try {
    const st = lstatSync(file)
    if (st.isSymbolicLink()) return Buffer.from(`link:${readlinkSync(file)}`)
    if (!st.isFile()) return Buffer.from('not-a-file')
    return readFileSync(file)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

export type SealRow = { id: string; at: string } &
  // a restore file changed (or appeared) outside Silos; `held` is the
  // set-aside copy (data-dir relative), null when nothing was set aside (a
  // deletion put back)
  (
    | { kind: 'changedOutside'; file: string; held: string | null }
    // the double mismatch at boot: the file was loaded DEGRADED; `held` keeps
    // its original for review
    | { kind: 'unverified'; file: string; held: string | null }
    | { kind: 'ownerTokenRotated' }
    | { kind: 'sessionsReset' }
    // `byHold`: set aside by the owner's «Hold» on an edited plugin, not
    // because it appeared
    | { kind: 'pluginAppeared'; agentId: string; files: Array<{ path: string; held: string }>; byHold?: true }
    // `edited`: the changed paths still on disk — what «Hold» can set aside
    | { kind: 'pluginChanged'; agentId: string; paths: string[]; version: string; edited?: string[] }
    // `folder` null = the ~/.claude home layer (every agent on Claude Code)
    // `record`: the engine's plugin record became unreadable (or readable
    // again) — a row of its own on that one file, never folded with others
    // `retired`: files of a previous version folder only conversations
    // already running still use (R4) — folded apart from current ones
    | { kind: 'configChanged'; folder: string | null; agentIds: string[]; files: string[]; day: string; record?: true; retired?: true }
    // the engine's plugin record gained (installed) or lost (removed) plugins
    // versus Silos' last judged read of it — one row per change per day,
    // folded. With a `cause` it is a QUESTION (R8): a move, a dependency or a
    // delisting in a marketplace that does not update by itself
    // (`selfUpdating` false) or may not (null) — its one door is Keep.
    // `unwatchable`: a new key at a path the seal cannot watch (Q3)
    | {
        kind: 'enginePlugins'
        change: 'installed' | 'removed' | 'moved'
        plugins: string[]
        day: string
        cause?: 'dependency' | 'delisted' | 'version'
        marketplace?: string
        selfUpdating?: false | null
        moves?: Array<{ plugin: string; from: string; to: string }>
        unwatchable?: true
      }
  )

export type SealRowKind = SealRow['kind']
type NewRow = SealRow extends infer R ? (R extends SealRow ? Omit<R, 'id' | 'at'> : never) : never

/** The row's words (the spec's, verbatim) and its doors. */
export function sealRowWords(row: SealRow, nameOf: (agentId: string) => string): { text: string; doors: string[] } {
  switch (row.kind) {
    case 'changedOutside':
      return { text: `${row.file} changed outside Silos — review the set-aside copy`, doors: row.held === null ? ['Discard'] : ['Keep the edit', 'Discard'] }
    case 'unverified':
      return { text: `${row.file} changed while Silos was off — unverified across restart`, doors: ['Review ›'] }
    case 'ownerTokenRotated':
      return {
        text: 'your owner token changed outside Silos — Silos rotated it; pair your browsers again: paste the token from ~/.silos/token (or restart the server and open the new link it prints)',
        doors: [],
      }
    case 'sessionsReset':
      return { text: 'your login sessions were reset — sign in again', doors: [] }
    case 'pluginAppeared': {
      const n = row.files.length
      if (row.byHold) {
        const x = nameOf(row.agentId)
        return {
          text: `${n} edited file${n === 1 ? '' : 's'} of ${x}'s plugin set aside — ${x}'s engine won't load ${n === 1 ? 'it' : 'them'} until you put ${n === 1 ? 'it' : 'them'} back`,
          doors: ['Review ›'],
        }
      }
      return { text: `Something appeared in ${nameOf(row.agentId)}'s plugin outside Silos: ${n} file${n === 1 ? '' : 's'} set aside`, doors: ['Review ›'] }
    }
    case 'pluginChanged': {
      const x = nameOf(row.agentId)
      return {
        text: `${x}'s plugin changed outside Silos — ${x}'s engine loads it on its next conversation`,
        doors: (row.edited?.length ?? 0) > 0 ? ['Hold'] : [],
      }
    }
    case 'configChanged': {
      const who =
        row.folder === null || row.agentIds.length === 0
          ? "every agent's"
          : row.agentIds.length === 1
            ? `${nameOf(row.agentIds[0]!)}'s`
            : `${row.agentIds.map(nameOf).join(', ')}'s`
      const what = row.files.length === 1 ? row.files[0]! : `${row.files[0]!} and ${row.files.length - 1} more`
      // a new conversation loads the CURRENT version: only running ones use a retired folder
      if (row.retired) return { text: `${what} changed — conversations already running still use it`, doors: ['Review ›'] }
      return { text: `${what} changed — ${who} engine loads it on its next conversation`, doors: ['Review ›'] }
    }
    case 'enginePlugins': {
      if (row.cause) return { text: questionWords(row), doors: ['Keep'] }
      const one = row.plugins.length === 1
      const from = row.unwatchable ? ' — from a path Silos cannot watch' : ''
      const text =
        row.change === 'installed'
          ? `${namesList(row.plugins)} ${one ? 'was' : 'were'} installed in the engine outside Silos${from} — every agent's engine loads ${one ? 'it' : 'them'} on its next conversation`
          : `${namesList(row.plugins)} ${one ? 'was' : 'were'} removed from the engine outside Silos — every agent's engine stops loading ${one ? 'it' : 'them'} on its next conversation`
      return { text, doors: ['Review ›'] }
    }
  }
}

// where «no» is acted on: Keep only accepts (spec t64 §5)
const IF_NOT = ' If not, roll it back or uninstall it with /plugin in a console; Settings › Engines lists what changed.'

// «1.2 → 1.3», or «1.0.0 now loads from another folder» (same version)
const moveWords = (from: string, to: string): string =>
  from !== '' && to !== '' && from !== to ? `${from} → ${to}` : `${to || from}${to || from ? ' ' : ''}now loads from another folder`

/** The question a marketplace event asks when its marketplace does not
 *  update by itself, or Silos can't tell (R8). */
function questionWords(row: Extract<SealRow, { kind: 'enginePlugins' }>): string {
  const m = row.marketplace
  const names = row.plugins.map(nameOfKey)
  const one = names.length === 1
  const doesNot = (who: string): string =>
    row.selfUpdating === false ? `${who} does not update by itself` : `Silos can't tell whether ${who} updates by itself`
  const tail = m === undefined ? 'it names no marketplace' : doesNot(`its marketplace ${m}`)
  let head: string
  if (row.cause === 'version') {
    const moves = row.moves ?? []
    head =
      moves.length === 1
        ? `${nameOfKey(moves[0]!.plugin)} ${moveWords(moves[0]!.from, moves[0]!.to)}`
        : `${namesList(moves.map((x) => nameOfKey(x.plugin)))} moved to new versions`
  } else if (row.cause === 'dependency') {
    head = `${namesList(names)} ${one ? 'was installed as a dependency' : 'were installed as dependencies'}`
  } else {
    const what = `${namesList(names)} ${one ? 'was' : 'were'} removed because its marketplace ${m ?? ''} delisted ${one ? 'it' : 'them'}`
    return `${what} — ${m === undefined ? 'it names no marketplace' : doesNot(m)}. Was it you?${IF_NOT}`
  }
  return `${head} — ${tail}. Was it you?${IF_NOT}`
}

// ---------------------------------------------------------------------------
// per-file rules (a store opts in with registerFile)
// ---------------------------------------------------------------------------

export interface FileRules {
  /** «Keep the edit» validation: null = acceptable, else the refusal words. */
  validate?: (bytes: Buffer, rel: string) => string | null
  /** The boot double mismatch: the SAFE form of the unverified bytes. */
  degrade?: (bytes: Buffer) => Buffer
  /** After Keep (or a degraded load in life): the store reloads from disk.
   *  `rel` names the file (a directory's rules serve many). */
  onAdopt?: (bytes: Buffer, rel: string) => void
}

/** The minimum any JSON file of the data dir must be to be kept. */
export function validateJsonObject(bytes: Buffer): string | null {
  try {
    const v = JSON.parse(bytes.toString('utf8')) as unknown
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? null : 'it is not a JSON object'
  } catch {
    return 'it is not valid JSON'
  }
}

// agents.json — the reconcile's rules, applied to the raw file (the
// typed fields Agent.control/ownExemptDay arrive with t3 — the day knobs
// live in limits.json now, sealed on their own; the rules read the raw JSON so they hold
// whatever the type says today).
const inRange = (v: unknown, lo: number, hi: number): boolean => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/** Keep the edit on agents.json: an agent On its own without a mission does
 *  not enter, not even through Keep. */
export function validateAgentsJson(bytes: Buffer): string | null {
  const bad = validateJsonObject(bytes)
  if (bad) return bad
  const raw = JSON.parse(bytes.toString('utf8')) as { agents?: unknown }
  if (!Array.isArray(raw.agents)) return 'it has no agents list'
  for (const a of raw.agents as Array<Record<string, unknown>>) {
    if (typeof a !== 'object' || a === null || typeof a.id !== 'string') return 'an agent without an id'
    const mission = a.mission as { text?: unknown } | undefined
    const hasMission = typeof mission === 'object' && mission !== null && typeof mission.text === 'string' && mission.text.trim() !== ''
    if (a.control === 'own' && !hasMission)
      return `${typeof a.name === 'string' ? a.name : a.id} is On its own and needs its mission — set it Only when told first, or write its mission`
  }
  return null
}

/** The safe form of an unverified agents.json (boot double mismatch): own →
 *  told, out-of-range knobs → default (deleted), no exempt day. */
export function degradeAgentsJson(bytes: Buffer): Buffer {
  let raw: { agents?: unknown }
  try {
    raw = JSON.parse(bytes.toString('utf8')) as { agents?: unknown }
  } catch {
    return bytes
  }
  if (!Array.isArray(raw.agents)) return bytes
  for (const a of raw.agents as Array<Record<string, unknown>>) {
    if (typeof a !== 'object' || a === null) continue
    if (a.control === 'own') a.control = 'told'
    if ('taskWakesPerDay' in a && !(a.taskWakesPerDay === null || inRange(a.taskWakesPerDay, 1, 500))) delete a.taskWakesPerDay
    delete a.ownExemptDay
  }
  return Buffer.from(JSON.stringify(raw, null, 2) + '\n')
}

// ---------------------------------------------------------------------------
// the seal
// ---------------------------------------------------------------------------

export interface SealAgent {
  id: string
  name: string
  folder: string | null
  folders?: string[]
  archived?: boolean
  framework?: string
}

export interface SealsOpts {
  dataDir: string
  /** the machine home (~/.claude lives here) */
  home: string
  now?: () => number
  log?: (line: string) => void
  /** the read-hash walk's bound (tests; READ_WALK_MAX otherwise) */
  readWalkMax?: number
  /** the agents in play (folders for configFiles, ids for plugins) */
  agents?: () => SealAgent[]
  /** the union of every registered engine's configFiles(folder, home) */
  configFilesOf?: (folder: string, home: string) => string[]
  /** the union of every registered engine's pluginRootAliases (R1). Absent
   *  = the hook is not wired: a pass writes NOTHING of the plugin record
   *  (the boot guard) — given at construction, so the boot pass has it */
  pluginRootAliases?: () => string[]
  /** the engine's verdict on its marketplaces (R8). Absent = every verdict
   *  null: a marketplace event is always a question, never quiet */
  marketplaceJudge?: MarketplaceJudgeSource
}

/** Deferral of an incomplete judge is bounded (R8): after this many
 *  consecutive deferred passes, or DEFER_MAX_MS since the first, the record
 *  is settled with null verdicts. */
export const DEFER_MAX_PASSES = 3
export const DEFER_MAX_MS = 24 * 3600 * 1000

// no harness judge: every verdict undeterminable, nothing delisted, no
// dependency proven — every marketplace event asks
const NO_JUDGE: MarketplaceJudge = { complete: true, autoUpdates: () => null, delisted: () => false, dependencyOf: () => false }

interface Cache {
  v: 1
  files: Record<string, string>
  reads: Record<string, string>
  plugins: Record<string, Record<string, string>>
  rows: SealRow[]
  // what the owner marked Seen: configChanged per `<file>|<day>`, pluginChanged per `<agent>|<version>`
  seen: string[]
  degraded: string[]
  // directories watched by read hash whose files were walked before: a file
  // first seen inside one APPEARED (a planted user subagent, G2-r7)
  dirs: string[]
  // those trees walked since links became entries (R5): a link first seen
  // in a tree NOT in it is sealed silently (it predates the deploy) — a
  // cache written before reads as none
  linksWalkedDirs?: string[]
  // the engine's plugin record as Silos last read it (ENGINE_PLUGIN_RECORD);
  // absent = never read: the first read is the seal
  pluginRecord?: PluginRecordRead
  // what the engine changed in its own configuration (PageLine), oldest
  // first, the last PAGE_LINES_MAX — they survive a restart; a cache written
  // before them reads as none
  pageLines: PageLine[]
}

/** How many page lines the cache keeps (the newest). */
export const PAGE_LINES_MAX = 50

const emptyCache = (): Cache => ({ v: 1, files: {}, reads: {}, plugins: {}, rows: [], seen: [], degraded: [], dirs: [], pageLines: [] })

// the plugin record during one read-hash pass: `prev` = the last judged
// record, `cur` = the disk now, `kept` = the spelled folders a file change
// inside is a row of THIS pass (kept at the last judgement and still kept
// now), `retired` = those of them no key names now (R4). `aliases` = the
// verified aliases (null: the hook is not wired — the boot guard); the
// diff (`added`, `removed`, `moves`, R2's `unwatchable` rows) is computed
// before the walk so the async pass can read the judge before settling.
type RecordPass = {
  prev: PluginRecordRead | undefined
  cur: PluginRecordRead
  kept: ReadonlySet<string>
  retired: ReadonlySet<string>
  // the current watchable folders: a file under one is never «retired»,
  // even inside a retired folder (R4)
  current: ReadonlySet<string>
  aliases: string[] | null
  spelledOf: Map<string, SpelledPath[]>
  prevSpelledOf: (key: string) => SpelledPath[]
  added: string[]
  removed: string[]
  moves: string[]
  r2: string[]
  counts: { n: number; w: number; k: number }
  judge?: MarketplaceJudge
}

type ReadHash = { hash: string | null; bytes: Buffer | null; fp: string; link?: true }
export type WatchedRead = { file: string; folder: string | null; agentIds: string[]; dir?: string }
// one step of the read-hash plan: a named file, or a tree walked (`bookkeeping`
// false = the engine's bookkeeping files under it are skipped — the home layer)
type ReadStep =
  | { kind: 'file'; file: string; folder: string | null; agentIds: string[] }
  | { kind: 'tree'; dir: string; folder: string | null; agentIds: string[]; bookkeeping: boolean }

type BootClass = 'none' | 'ok' | 'firstSeal' | 'appeared' | 'orphanCopy' | 'interrupted' | 'outside' | 'double'

export type DoorResult = { ok: true } | { ok: false; status: number; error: string }

export class Seals {
  readonly dataDir: string
  private readonly home: string
  private readonly now: () => number
  private readonly log: (line: string) => void
  private agentsOf: () => SealAgent[]
  private configFilesOf: (folder: string, home: string) => string[]

  // THE truth while the server lives: rel → hash of the last write, and the
  // literal copy (null for a credential: its copy is its hash)
  private mem = new Map<string, { hash: string; copy: Buffer | null }>()
  private rules = new Map<string, FileRules>()
  private cache: Cache = emptyCache()
  private cacheLoaded = false
  // seals.json did not exist: the FIRST boot under the seal — what is on disk
  // is sealed as found (nothing to verify against). Only during the boot
  // phase (until endBoot()).
  private fresh = false
  private bootPhase = true
  private readHashes = new Map<string, ReadHash>()
  private recordPass: RecordPass | null = null
  private walkTruncated = false
  private warnedWalk = false
  private walkedNow = new Set<string>()
  private readsRunning: Promise<void> | null = null
  // the async pass writes seals.json only when it changed something of it
  // (a steady ~/.claude is ~2 MB of cache re-serialized for nothing)
  private readsDirty = false
  private touchedDuringPass: Set<string> | null = null

  // credentials the server holds in memory
  private ownerTokenValue: string | null = null
  private sessionsRewrite: (() => void) | null = null
  private agentTokenRotate: ((agentId: string) => void) | null = null

  constructor(opts: SealsOpts) {
    this.dataDir = opts.dataDir
    this.home = opts.home
    this.now = opts.now ?? Date.now
    this.log = opts.log ?? ((l) => console.log(l))
    this.readWalkMax = opts.readWalkMax ?? READ_WALK_MAX
    this.agentsOf = opts.agents ?? (() => [])
    this.configFilesOf = opts.configFilesOf ?? (() => [])
    this.aliasesOf = opts.pluginRootAliases ?? null
    this.judgeSource = opts.marketplaceJudge ?? null
  }

  private readonly readWalkMax: number
  private readonly aliasesOf: (() => string[]) | null
  private readonly judgeSource: MarketplaceJudgeSource | null
  // the record pass's counts, logged once per boot pass; the marketplaces
  // line, once per process after the first pass that stores verdicts
  private lastCounts: { n: number; w: number; k: number } | null = null
  private loggedMarketplaces = false

  setAgents(fn: () => SealAgent[]): void {
    this.agentsOf = fn
  }
  setConfigFiles(fn: (folder: string, home: string) => string[]): void {
    this.configFilesOf = fn
  }

  /** The stores' writes go through the seal from now on (seal-hooks.ts). */
  install(): this {
    setSealHooks({
      write: (file, text, mode) => this.writeIfSealed(file, text, mode),
      remove: (file) => this.removeIfSealed(file),
      stage: (file, text) => {
        this.stage(file, text)
      },
      commit: (file) => {
        this.commit(file)
      },
      abort: (file) => {
        this.abort(file)
      },
      beforeOwnEdit: (file) => {
        this.checkRead(file)
      },
      afterOwnEdit: (file) => {
        this.resealRead(file)
      },
      pluginWritten: (dir) => {
        this.resealPluginDir(dir)
      },
    })
    return this
  }

  uninstall(): void {
    setSealHooks(null)
  }

  /** A store opts its file into the seal's rules (validate/degrade/adopt). */
  registerFile(rel: string, rules: FileRules): void {
    this.rules.set(rel, rules)
  }

  /** A store of MANY files under one directory (messages/**) opts every file
   *  below `dir` into the same rules. */
  registerDir(dir: string, rules: FileRules): void {
    this.dirRules.set(dir.replace(/\/+$/, ''), rules)
  }

  private dirRules = new Map<string, FileRules>()
  private rulesOf(rel: string): FileRules | undefined {
    const own = this.rules.get(rel)
    if (own) return own
    for (const [dir, r] of this.dirRules) if (rel.startsWith(`${dir}/`)) return r
    return undefined
  }

  // ---- paths ----

  private abs(rel: string): string {
    return join(this.dataDir, rel)
  }
  private relOf(file: string): string | null {
    const r = relative(this.dataDir, file)
    if (r === '' || r.startsWith('..') || r.startsWith(sep) || r.includes('\0')) return null
    return r.split(sep).join('/')
  }
  private copyPath(rel: string, credential: boolean): string {
    return join(this.dataDir, SEALS_DIR, 'copies', credential ? `${rel}.sha256` : rel)
  }
  private regime(rel: string): RegimeDecl['regime'] | null {
    return declarationOf(rel)?.regime ?? null
  }
  private isCredential(rel: string): boolean {
    return this.regime(rel) === 'rotate'
  }

  // ---- file modes: a restore or a kept edit never widens who can read ----
  // The mode of each sealed file as Silos last wrote or adopted it (memory,
  // like the copy). A write that names no mode keeps it: the remembered one,
  // else the file's own on disk (stat BEFORE it is set aside or written),
  // else 0600 for a secret-bearing file and the default for the rest. A
  // secret-bearing file never gets bits beyond its owner's.
  private modes = new Map<string, number>()
  private isSecretFile(rel: string): boolean {
    return this.isCredential(rel) || SECRET_FILES.has(rel)
  }
  private modeFor(rel: string, explicit?: number): number | undefined {
    const m = explicit ?? this.modes.get(rel) ?? statMode(this.abs(rel)) ?? undefined
    if (!this.isSecretFile(rel)) return m
    return m === undefined ? 0o600 : m & 0o700 || 0o600
  }
  private rememberMode(rel: string): void {
    const m = statMode(this.abs(rel))
    if (m !== null) this.modes.set(rel, m)
  }

  // ---- the cache (boot only) ----

  private loadCache(): void {
    this.cacheLoaded = true
    const file = this.abs(SEALS_FILE)
    if (!existsSync(file)) {
      this.fresh = true
      this.cache = emptyCache()
      return
    }
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Cache>
      this.cache = { ...emptyCache(), ...raw, v: 1, pageLines: Array.isArray(raw.pageLines) ? raw.pageLines.slice(-PAGE_LINES_MAX) : [] }
    } catch {
      // a broken cache is a missing anchor: everything is checked as if the
      // seal were new, but NOT adopted silently — see classify()
      this.cache = emptyCache()
      this.fresh = false
      this.log('seals: seals.json unreadable — every sealed file is checked against its copy')
    }
  }

  private saveCache(): void {
    this.rowsUnsaved = false
    atomicWrite(this.abs(SEALS_FILE), JSON.stringify(this.cache, null, 2) + '\n', 0o600)
  }

  // A row raised (or folded into its open row) inside a reads pass is saved
  // by the pass, once, at its end — outside a pass, now. The whole cache is
  // one file: a sweep that raised a row per gone plugin file wrote it once
  // per file (1 400 files × a 2 MB cache held the loop 6 s at every start —
  // silos#t76).
  private rowsUnsaved = false
  private saveRaised(): void {
    if (this.recordPass !== null) {
      this.rowsUnsaved = true
      return
    }
    this.saveCache()
  }
  // a pass that threw still leaves on disk the rows it raised
  private passFailed(): void {
    this.recordPass = null
    if (this.rowsUnsaved) this.saveCache()
  }

  private readCopy(rel: string): { hash: string; bytes: Buffer | null } | null {
    const cred = this.isCredential(rel)
    const b = readOrNull(this.copyPath(rel, cred))
    if (b === null) return null
    return cred ? { hash: b.toString('utf8').trim(), bytes: null } : { hash: sha(b), bytes: b }
  }

  // ---- the sealed write: (1) copy, (2) file, (3) cache ----

  private sealedWrite(rel: string, bytes: Buffer, mode?: number, opts: { skipFile?: boolean } = {}): void {
    const cred = this.isCredential(rel)
    const hash = sha(bytes)
    this.mem.set(rel, { hash, copy: cred ? null : bytes })
    atomicWrite(this.copyPath(rel, cred), cred ? hash : bytes, 0o600)
    if (!opts.skipFile) atomicWrite(this.abs(rel), bytes, this.modeFor(rel, mode))
    this.rememberMode(rel)
    this.cache.files[rel] = hash
    this.saveCache()
  }

  private forget(rel: string): void {
    this.mem.delete(rel)
    rmSync(this.copyPath(rel, this.isCredential(rel)), { force: true })
    delete this.cache.files[rel]
  }

  /** seal-hooks write: true when the seal wrote the file. */
  writeIfSealed(file: string, text: string, mode?: number): boolean {
    const rel = this.relOf(file)
    if (rel === null || this.regime(rel) !== 'restore') return false
    this.sealedWrite(rel, Buffer.from(text), mode)
    return true
  }

  private staged = new Map<string, Buffer>()

  /** Step (1) of a write its store performs itself (seal-hooks stage). */
  stage(file: string, text: string): void {
    const rel = this.relOf(file)
    if (rel === null || this.regime(rel) !== 'restore') return
    const b = Buffer.from(text)
    this.staged.set(rel, b)
    atomicWrite(this.copyPath(rel, false), b, 0o600)
  }

  /** Step (3): the store wrote the file; memory and cache follow. */
  commit(file: string): void {
    const rel = this.relOf(file)
    const b = rel === null ? undefined : this.staged.get(rel)
    if (rel === null || b === undefined) return
    this.staged.delete(rel)
    this.mem.set(rel, { hash: sha(b), copy: b })
    this.cache.files[rel] = sha(b)
    this.saveCache()
  }

  /** The store's write did not happen: the staged copy goes. */
  abort(file: string): void {
    const rel = this.relOf(file)
    if (rel === null || !this.staged.has(rel)) return
    this.staged.delete(rel)
    const m = this.mem.get(rel)
    if (m?.copy) atomicWrite(this.copyPath(rel, false), m.copy, 0o600)
    else rmSync(this.copyPath(rel, false), { force: true })
  }

  /** A restore-regime file Silos writes on its own (not via atomicWriteJson). */
  write(rel: string, bytes: Buffer | string, mode?: number): void {
    this.sealedWrite(rel, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), mode)
  }

  /** Append to a restore-regime file (a ledger, a .jsonl): a full sealed
   *  rewrite of what Silos wrote + the text — never an append to whatever
   *  the disk holds now. */
  append(rel: string, text: string, mode?: number): void {
    if (!this.checkRestore(rel)) {
      /* the delta is set aside; Silos' copy is back */
    }
    const base = this.mem.get(rel)?.copy ?? Buffer.alloc(0)
    this.sealedWrite(rel, Buffer.concat([base, Buffer.from(text)]), mode)
  }

  /** seal-hooks remove: true when the file is under a restore seal and the
   *  seal removed it (copy, file, cache). */
  removeIfSealed(file: string): boolean {
    const rel = this.relOf(file)
    if (rel === null || this.regime(rel) !== 'restore') return false
    this.remove(rel)
    return true
  }

  /** Silos deletes a sealed file of its own (copy, file, cache). */
  remove(rel: string): void {
    rmSync(this.copyPath(rel, this.isCredential(rel)), { force: true })
    rmSync(this.abs(rel), { force: true })
    this.mem.delete(rel)
    delete this.cache.files[rel]
    this.saveCache()
  }

  /** A credential written by its store (token, sessions.json, agents/<id>/token). */
  writeCredential(rel: string, value: string, mode = 0o600): void {
    this.sealedWrite(rel, Buffer.from(value), mode)
  }

  /** What the server wrote last — the copy it serves (restore). */
  served(rel: string): Buffer | null {
    return this.mem.get(rel)?.copy ?? null
  }

  /** The folders of the agents in play on one engine, from the seal's
   *  VERIFIED agents.json (agentFoldersOf); [] when there is no such file,
   *  null when it does not parse — or when it is on disk but the seal holds
   *  no verified copy of it (set aside, not yet booted): unknown, never «no
   *  agents». */
  agentFolders(runsHere: (framework: string | null) => boolean): Array<{ folder: string | null }> | null {
    const bytes = this.served('agents.json')
    if (bytes === null && readOrNull(this.abs('agents.json')) !== null) return null
    return agentFoldersOf(bytes, runsHere)
  }

  /** The file was loaded DEGRADED at boot (double mismatch) and the owner has
   *  not reviewed it yet. The registry reads this to keep own → told. */
  degraded(rel: string): boolean {
    return this.cache.degraded.includes(rel)
  }

  // ---- classification (boot) ----

  private classify(rel: string): { cls: BootClass; disk: Buffer | null; copy: { hash: string; bytes: Buffer | null } | null } {
    const disk = readOrNull(this.abs(rel))
    const dh = disk === null ? null : sha(disk)
    const c = this.cache.files[rel]
    const copy = this.readCopy(rel)
    const ph = copy?.hash
    let cls: BootClass
    const first = this.fresh && this.bootPhase
    if (c === undefined && ph === undefined) cls = disk === null ? 'none' : first ? 'firstSeal' : 'appeared'
    else if (c !== undefined && dh === c) cls = ph === c ? 'ok' : 'orphanCopy'
    else if (ph !== undefined && dh === ph) cls = 'interrupted'
    else if (c === undefined)
      cls = disk === null ? 'orphanCopy' : first ? 'firstSeal' : 'appeared' // a first write that crashed before the cache
    else if (ph === c) cls = 'outside'
    else cls = 'double'
    return { cls, disk, copy }
  }

  private hold(rel: string, opts: { copyOnly?: boolean } = {}): string | null {
    const from = this.abs(rel)
    if (readOrNull(from) === null) return null
    const heldRel = `${HELD_DIR}/${stamp(this.now())}/${rel}`
    const to = this.abs(heldRel)
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
    if (opts.copyOnly) writeFileSync(to, readFileSync(from), { mode: 0o600 })
    else renameSync(from, to)
    return heldRel
  }

  private addRow(row: NewRow): SealRow {
    const r = { ...row, id: randomBytes(6).toString('hex'), at: new Date(this.now()).toISOString() } as SealRow
    this.cache.rows.push(r)
    this.saveRaised()
    return r
  }

  /** Every restore path the seal knows or finds on disk. */
  private restorePaths(): string[] {
    const out = new Set<string>([...Object.keys(this.cache.files), ...this.mem.keys()])
    for (const [name, decl] of Object.entries(DATA_DIR_REGIMES)) {
      if (decl.regime !== 'restore') continue
      const p = this.abs(name)
      let st
      try {
        st = lstatSync(p)
      } catch {
        continue
      }
      if (!st.isDirectory()) {
        out.add(name)
        continue
      }
      for (const f of walkFiles(p, 5_000)) out.add(`${name}/${f}`)
    }
    // copies whose file is gone
    const copies = join(this.dataDir, SEALS_DIR, 'copies')
    if (existsSync(copies)) for (const f of walkFiles(copies, 50_000)) out.add(f.replace(/\.sha256$/, ''))
    return [...out].filter((rel) => this.regime(rel) === 'restore').sort()
  }

  /** Boot: before any store loads. Re-hashes every restore file against
   *  the cache and its copy (credentials boot with their store). */
  boot(): void {
    if (!this.cacheLoaded) this.loadCache()
    for (const rel of this.restorePaths()) this.bootRestore(rel)
    // plugin trees and read hashes: their deltas while off are deltas
    this.reconcilePlugins()
    this.reconcileReads()
    this.saveCache()
    // counts only, never a path: the check that the alias hook is wired
    if (this.lastCounts) this.log(`seals: ${this.lastCounts.n} plugin paths, ${this.lastCounts.w} watchable, ${this.lastCounts.k} aliases`)
  }

  /** Every store has loaded: from now on nothing is «first seen» on disk —
   *  a sealed file Silos never wrote APPEARED. */
  endBoot(): void {
    this.bootPhase = false
    this.fresh = false
    this.saveCache()
  }

  private bootRestore(rel: string): void {
    const { cls, disk, copy } = this.classify(rel)
    const consumed = DATA_DIR_REGIMES[rel.split('/')[0]!]?.deletion === 'consumed'
    switch (cls) {
      case 'none':
        return
      case 'ok':
        this.mem.set(rel, { hash: this.cache.files[rel]!, copy: disk })
        this.rememberMode(rel)
        return
      case 'firstSeal':
        this.sealedWrite(rel, disk!, undefined, { skipFile: true })
        return
      case 'orphanCopy':
        if (disk === null) {
          this.forget(rel)
          return
        }
        this.sealedWrite(rel, disk, undefined, { skipFile: true })
        return
      case 'interrupted':
        this.sealedWrite(rel, disk!, undefined, { skipFile: true })
        return
      case 'appeared': {
        const held = this.hold(rel)
        this.addRow({ kind: 'changedOutside', file: rel, held })
        return
      }
      case 'outside': {
        if (disk === null && consumed) {
          this.forget(rel)
          return
        }
        const mode = this.modeFor(rel)
        const held = this.hold(rel)
        this.sealedWrite(rel, copy!.bytes!, mode)
        this.addRow({ kind: 'changedOutside', file: rel, held })
        this.log(`seals: ${rel} changed outside Silos while it was off — set aside${held ? ` in ${held}` : ''}, Silos' copy put back`)
        return
      }
      case 'double': {
        if (disk === null) {
          this.forget(rel)
          this.addRow({ kind: 'unverified', file: rel, held: null })
          return
        }
        const held = this.hold(rel, { copyOnly: true })
        const safe = this.rulesOf(rel)?.degrade?.(disk) ?? disk
        this.sealedWrite(rel, safe)
        if (!this.cache.degraded.includes(rel)) this.cache.degraded.push(rel)
        this.addRow({ kind: 'unverified', file: rel, held })
        this.log(`seals: ${rel} changed while Silos was off and could not be verified — loaded degraded to safe; its original is in ${held}`)
        return
      }
    }
  }

  // ---- in life: the reconcile ----

  /** One pass over every seal (the server's tick calls it; a test calls it). */
  // `reads: false` skips the read-hash walk (the ~/.claude home layer can be
  // thousands of stats): the server's tick runs it every READS_EVERY_TICKS
  reconcile(opts: { reads?: boolean } = {}): void {
    for (const rel of this.restorePaths()) this.checkRestore(rel)
    this.reconcileCredentials()
    this.reconcilePlugins()
    if (opts.reads !== false) this.reconcileReads()
  }

  /** One restore file, now: a delta is set aside and the copy put back.
   *  Returns true when the file is what Silos wrote (after any restore). */
  checkRestore(rel: string): boolean {
    const disk = readOrNull(this.abs(rel))
    const m = this.mem.get(rel)
    const dh = disk === null ? null : sha(disk)
    if (m && dh === m.hash) return true
    if (!m && disk === null) return true
    const consumed = DATA_DIR_REGIMES[rel.split('/')[0]!]?.deletion === 'consumed'
    if (m && disk === null && consumed) {
      this.forget(rel)
      this.saveCache()
      return true
    }
    const mode = this.modeFor(rel)
    const held = this.hold(rel)
    if (m && m.copy) {
      // put back what Silos wrote, with the mode Silos gave it; the cache
      // already says so
      atomicWrite(this.abs(rel), m.copy, mode)
    }
    this.addRow({ kind: 'changedOutside', file: rel, held })
    this.log(`seals: ${rel} changed outside Silos — set aside${held ? ` in ${held}` : ''}${m ? ", Silos' copy put back" : ''}`)
    return false
  }

  // ---- the doors ----

  /** The open rows. A configChanged row never lists the engine's own
   *  bookkeeping, nor — under the engine's `plugins/` tree — anything but
   *  files inside a version directory the plugin record names now (the
   *  record itself is no file of a row: its changes are their own rows);
   *  one that lists nothing else is no row. */
  rows(): SealRow[] {
    const root = this.pluginsRoot()
    const rec = this.cache.pluginRecord ?? this.readPluginRecord()
    // the STORED kept folders; a path the record names itself (R2) and a
    // component on the way to a kept folder (R5) stay too
    const kept = this.storedKept()
    const named = new Set(Object.values(rec.plugins).flatMap((e) => e.paths ?? []))
    const onTheWay = (f: string): boolean => {
      for (const k of kept) if (k === f || k.startsWith(`${f}/`)) return true
      return false
    }
    const record = this.pluginRecordFile()
    const keep = (f: string): boolean => !isEngineBookkeeping(f) && f !== record && (!f.startsWith(root) || underAny(f, kept) || named.has(f) || onTheWay(f))
    // a row's answer holds while the row lists the same files (a row only
    // ever gains or loses files) and the record keeps and names the same
    // paths: the board asks on every pass, and a row can list a thousand
    const rule = JSON.stringify([[...kept].sort(), [...named].sort()])
    return this.cache.rows.flatMap((r): SealRow[] => {
      if (r.kind !== 'configChanged' || r.record) return [r]
      const memo = this.shownRows.get(r)
      if (memo && memo.rule === rule && memo.files === r.files && memo.count === r.files.length) return memo.out
      const files = r.files.filter(keep)
      const out: SealRow[] = files.length === 0 ? [] : files.length === r.files.length ? [r] : [{ ...r, files }]
      this.shownRows.set(r, { rule, files: r.files, count: r.files.length, out })
      return out
    })
  }
  private readonly shownRows = new WeakMap<SealRow, { rule: string; files: readonly string[]; count: number; out: SealRow[] }>()

  row(id: string): SealRow | null {
    return this.cache.rows.find((r) => r.id === id) ?? null
  }

  private dropRow(id: string): void {
    this.cache.rows = this.cache.rows.filter((r) => r.id !== id)
    this.saveCache()
  }

  /** The set-aside bytes, for the review sheet. Opening never adopts. */
  heldText(id: string, maxBytes = 256 * 1024): { file: string; held: string; text: string; truncated: boolean } | null {
    const r = this.row(id)
    if (!r || (r.kind !== 'changedOutside' && r.kind !== 'unverified')) return null
    if (r.held === null) return null
    const b = readOrNull(this.abs(r.held))
    if (b === null) return null
    return { file: r.file, held: r.held ?? r.file, text: b.subarray(0, maxBytes).toString('utf8'), truncated: b.length > maxBytes }
  }

  /** «Keep the edit»: validate against the file's rules, write, re-seal. */
  keep(id: string): DoorResult {
    const r = this.row(id)
    if (!r) return { ok: false, status: 404, error: 'no such row' }
    if (r.kind !== 'changedOutside' && r.kind !== 'unverified') return { ok: false, status: 409, error: 'this row has nothing to keep' }
    if (r.held === null) return { ok: false, status: 409, error: 'nothing was set aside — the file was deleted outside Silos and Silos put its copy back' }
    const bytes = readOrNull(this.abs(r.held))
    if (bytes === null) return { ok: false, status: 409, error: 'the set-aside copy is gone' }
    const rules = this.rulesOf(r.file)
    const err = rules?.validate ? rules.validate(bytes, r.file) : r.file.endsWith('.json') ? validateJsonObject(bytes) : null
    if (err) return { ok: false, status: 400, error: `Silos can't keep this edit of ${r.file}: ${err}` }
    this.sealedWrite(r.file, bytes)
    rmSync(this.abs(r.held), { force: true })
    this.cache.degraded = this.cache.degraded.filter((f) => f !== r.file)
    this.dropRow(id)
    rules?.onAdopt?.(bytes, r.file)
    return { ok: true }
  }

  /** «Discard»: the set-aside bytes go to the trash; Silos' copy stays. */
  discard(id: string): DoorResult {
    const r = this.row(id)
    if (!r) return { ok: false, status: 404, error: 'no such row' }
    if (r.kind !== 'changedOutside' && r.kind !== 'unverified') return { ok: false, status: 409, error: 'this row has nothing to discard' }
    if (r.held !== null) this.toTrash(r.held, r.held)
    this.dropRow(id)
    return { ok: true }
  }

  /** «Seen» on a row that has no other resolution. An unverified file seen
   *  stays as loaded (degraded) — its original goes to the trash. */
  seen(id: string): DoorResult {
    const r = this.row(id)
    if (!r) return { ok: false, status: 404, error: 'no such row' }
    if (r.kind === 'changedOutside' || r.kind === 'pluginAppeared') return { ok: false, status: 409, error: 'this row is resolved with its own doors' }
    if (r.kind === 'unverified') {
      if (r.held) this.toTrash(r.held, r.held)
      this.cache.degraded = this.cache.degraded.filter((f) => f !== r.file)
    }
    if (r.kind === 'pluginChanged') this.cache.seen.push(`plugin|${r.agentId}|${r.version}`)
    if (r.kind === 'configChanged') for (const f of r.files) this.cache.seen.push(`config|${f}|${r.day}`)
    this.dropRow(id)
    return { ok: true }
  }

  private toTrash(fromRel: string, name: string): void {
    const from = this.abs(fromRel)
    if (readOrNull(from) === null) return
    const to = join(this.dataDir, 'trash', 'set-aside', stamp(this.now()), name)
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
    renameSync(from, to)
  }

  // ---- credentials ----

  /** Boot of a credential its store is about to load: 'ok' = load it,
   *  'delta' = it changed outside Silos (rotate / revoke, never adopt). */
  bootCredential(rel: string): 'ok' | 'delta' | 'none' {
    if (!this.cacheLoaded) this.loadCache()
    const { cls, disk } = this.classify(rel)
    switch (cls) {
      case 'none':
        return 'none'
      case 'ok':
        this.mem.set(rel, { hash: this.cache.files[rel]!, copy: null })
        return 'ok'
      case 'firstSeal':
      case 'interrupted':
        this.sealedWrite(rel, disk!, undefined, { skipFile: true })
        return 'ok'
      case 'orphanCopy':
        if (disk === null) {
          this.forget(rel)
          this.saveCache()
          return 'none'
        }
        this.sealedWrite(rel, disk, undefined, { skipFile: true })
        return 'ok'
      case 'appeared':
      case 'outside':
      case 'double':
        return 'delta'
    }
  }

  /** The owner's token at boot: ensureData read it (or minted it). A delta
   *  (planted while off) is never served: rotated + row. `fromEnv`: the
   *  owner fixed it with SILOS_TOKEN — that IS a legitimate write. */
  bootOwnerToken(read: string, opts: { fromEnv?: boolean } = {}): string {
    if (opts.fromEnv) {
      this.writeCredential('token', read)
      this.ownerTokenValue = read
      return read
    }
    const v = this.bootCredential('token')
    if (v === 'delta') return this.rotateOwnerToken('while Silos was off')
    this.ownerTokenValue = read
    if (v === 'none') this.writeCredential('token', read)
    return read
  }

  /** The owner's token the server authenticates against (memory). */
  ownerToken(): string | null {
    return this.ownerTokenValue
  }

  private rotateOwnerToken(when: string): string {
    const t = randomBytes(16).toString('hex')
    this.writeCredential('token', t)
    this.ownerTokenValue = t
    this.addRow({ kind: 'ownerTokenRotated' })
    this.log(`seals: the owner token changed outside Silos ${when} — rotated; the planted value never authenticates`)
    return t
  }

  /** sessions.json: the store rewrites itself from memory on a delta. */
  bindSessions(rewrite: () => void): void {
    this.sessionsRewrite = rewrite
  }

  /** sessions.json at boot: a delta ⇒ every session revoked + row. */
  bootSessions(): 'ok' | 'reset' {
    const v = this.bootCredential('sessions.json')
    if (v !== 'delta') return 'ok'
    this.addRow({ kind: 'sessionsReset' })
    this.log('seals: sessions.json changed outside Silos while it was off — every login session revoked')
    return 'reset'
  }

  /** agents/<id>/token: the token store rotates on a delta (no row). */
  bindAgentTokens(rotate: (agentId: string) => void): void {
    this.agentTokenRotate = rotate
  }

  private reconcileCredentials(): void {
    for (const rel of [...this.mem.keys()]) {
      if (!this.isCredential(rel)) continue
      const disk = readOrNull(this.abs(rel))
      if (disk !== null && sha(disk) === this.mem.get(rel)!.hash) continue
      if (rel === 'token') {
        this.rotateOwnerToken('while Silos ran')
        continue
      }
      if (rel === 'sessions.json') {
        this.log('seals: sessions.json changed outside Silos — rewritten from memory')
        if (this.sessionsRewrite) this.sessionsRewrite()
        continue
      }
      const m = /^agents\/([^/]+)\/token$/.exec(rel)
      if (m) {
        this.log(`seals: ${m[1]}'s bearer changed outside Silos — rotated`)
        if (this.agentTokenRotate) this.agentTokenRotate(m[1]!)
        else this.forget(rel)
      }
    }
  }

  // ---- plugin trees ----

  private pluginDirOf(agentId: string): string {
    return join(this.dataDir, 'agent-state', agentId, 'plugin')
  }

  private treeOf(dir: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const f of walkFiles(dir, 10_000, { links: true })) {
      const b = readOrNull(join(dir, f))
      if (b !== null) out[f] = sha(b)
    }
    return out
  }

  private pluginIds(): string[] {
    const ids = new Set<string>(Object.keys(this.cache.plugins))
    try {
      for (const id of readdirSync(join(this.dataDir, 'agent-state'))) if (existsSync(this.pluginDirOf(id))) ids.add(id)
    } catch {
      /* no agent-state yet */
    }
    return [...ids].filter((id) => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)).sort()
  }

  /** Silos wrote into a plugin: the tree as it is now is Silos'. */
  resealPlugin(agentId: string): void {
    this.cache.plugins[agentId] = this.treeOf(this.pluginDirOf(agentId))
    this.saveCache()
  }

  private resealPluginDir(pluginDir: string): void {
    const rel = this.relOf(pluginDir)
    const m = rel ? /^agent-state\/([^/]+)\/plugin$/.exec(rel) : null
    if (m) this.resealPlugin(m[1]!)
  }

  reconcilePlugins(): void {
    for (const id of this.pluginIds()) {
      const dir = this.pluginDirOf(id)
      const now = this.treeOf(dir)
      const sealed = this.cache.plugins[id]
      if (sealed === undefined && this.fresh && this.bootPhase) {
        this.cache.plugins[id] = now
        continue
      }
      const before = sealed ?? {}
      const appeared = Object.keys(now).filter((p) => !(p in before))
      if (appeared.length > 0) {
        const ts = stamp(this.now())
        const files: Array<{ path: string; held: string }> = []
        for (const p of appeared) {
          const heldRel = `agent-state/${id}/${PLUGIN_HELD_DIR}/${ts}/${p}`
          mkdirSync(dirname(this.abs(heldRel)), { recursive: true, mode: 0o700 })
          renameSync(join(dir, p), this.abs(heldRel))
          files.push({ path: p, held: heldRel })
          delete now[p]
        }
        pruneEmptyDirs(dir)
        this.addRow({ kind: 'pluginAppeared', agentId: id, files })
        this.log(`seals: ${files.length} file(s) appeared in ${id}'s plugin outside Silos — set aside in plugin-held/`)
      }
      if (sealed === undefined) {
        this.cache.plugins[id] = now
        this.saveCache()
        continue
      }
      const changed = [...Object.keys(before).filter((p) => !(p in now)), ...Object.keys(now).filter((p) => p in before && before[p] !== now[p])].sort()
      if (changed.length === 0) continue
      const version = sha(JSON.stringify(Object.entries(now).sort()))
      const already =
        this.cache.rows.some((r) => r.kind === 'pluginChanged' && r.agentId === id && r.version === version) ||
        this.cache.seen.includes(`plugin|${id}|${version}`)
      if (already) continue
      // one open row per agent: a newer edit replaces the older one
      this.cache.rows = this.cache.rows.filter((r) => !(r.kind === 'pluginChanged' && r.agentId === id))
      const edited = changed.filter((p) => p in now)
      this.addRow({ kind: 'pluginChanged', agentId: id, paths: changed, version, ...(edited.length > 0 ? { edited } : {}) })
    }
  }

  /** «Hold» an edited plugin (M12-r6), one touch: the paths edited outside
   *  Silos move to plugin-held/<ts>/ — outside --plugin-dir, so X's next
   *  conversation does not load them (the one safe hold: nothing in a plugin
   *  is the operator's content) — and the row becomes their set-aside row
   *  (Put back · Delete). A deletion has nothing to hold. */
  holdPlugin(id: string): DoorResult {
    const r = this.row(id)
    if (!r || r.kind !== 'pluginChanged') return { ok: false, status: 404, error: 'no such row' }
    const dir = this.pluginDirOf(r.agentId)
    const ts = stamp(this.now())
    const files: Array<{ path: string; held: string }> = []
    for (const p of r.edited ?? []) {
      const src = join(dir, p)
      try {
        lstatSync(src)
      } catch {
        continue
      }
      const heldRel = `agent-state/${r.agentId}/${PLUGIN_HELD_DIR}/${ts}/${p}`
      mkdirSync(dirname(this.abs(heldRel)), { recursive: true, mode: 0o700 })
      renameSync(src, this.abs(heldRel))
      files.push({ path: p, held: heldRel })
    }
    if (files.length === 0) return { ok: false, status: 409, error: 'nothing to hold — what changed is no longer in the plugin' }
    pruneEmptyDirs(dir)
    this.resealPlugin(r.agentId)
    this.cache.rows = this.cache.rows.filter((x) => x.id !== r.id)
    this.addRow({ kind: 'pluginAppeared', agentId: r.agentId, files, byHold: true })
    this.log(`seals: held ${files.length} edited file(s) of ${r.agentId}'s plugin in plugin-held/`)
    return { ok: true }
  }

  /** «Put back» one set-aside plugin file: it loads again (Silos' write). */
  putBack(id: string, path: string): DoorResult {
    const r = this.row(id)
    if (!r || r.kind !== 'pluginAppeared') return { ok: false, status: 404, error: 'no such row' }
    const f = r.files.find((x) => x.path === path)
    if (!f) return { ok: false, status: 404, error: 'no such file in this row' }
    const dest = join(this.pluginDirOf(r.agentId), f.path)
    if (existsSync(dest)) return { ok: false, status: 409, error: `${f.path} exists again in the plugin — Silos won't overwrite it` }
    mkdirSync(dirname(dest), { recursive: true })
    renameSync(this.abs(f.held), dest)
    this.resealPlugin(r.agentId)
    this.afterPluginDoor(r, f.path)
    return { ok: true }
  }

  /** «Delete» one set-aside plugin file: to the trash. */
  deleteHeld(id: string, path: string): DoorResult {
    const r = this.row(id)
    if (!r || r.kind !== 'pluginAppeared') return { ok: false, status: 404, error: 'no such row' }
    const f = r.files.find((x) => x.path === path)
    if (!f) return { ok: false, status: 404, error: 'no such file in this row' }
    this.toTrash(f.held, `plugin-${r.agentId}/${f.path}`)
    this.afterPluginDoor(r, f.path)
    return { ok: true }
  }

  private afterPluginDoor(r: Extract<SealRow, { kind: 'pluginAppeared' }>, path: string): void {
    r.files = r.files.filter((x) => x.path !== path)
    if (r.files.length === 0) this.dropRow(r.id)
    else this.saveCache()
  }

  // ---- read hash: configFiles, settings*.json, the ~/.claude home layer ----

  /** What read hash watches, in order, before any tree is walked: the named
   *  files and the trees (`<dir>/**`) with the folder (null = home) and the
   *  agents that load them. Cheap (one readdir per agent folder's .claude):
   *  the walk is the costly part, done by watchedReads (sync) or
   *  watchedReadsAsync (yields). */
  private readPlan(): ReadStep[] {
    const byFolder = new Map<string, string[]>()
    for (const a of this.agentsOf()) {
      if (a.archived) continue
      for (const f of [a.folder, ...(a.folders ?? [])]) {
        if (!f) continue
        byFolder.set(f, [...(byFolder.get(f) ?? []), a.id])
      }
    }
    const steps: ReadStep[] = []
    for (const [folder, agentIds] of byFolder) {
      const claudeDir = join(folder, '.claude')
      try {
        for (const n of readdirSync(claudeDir)) if (/^settings.*\.json$/.test(n)) steps.push({ kind: 'file', file: join(claudeDir, n), folder, agentIds })
      } catch {
        /* no .claude */
      }
      steps.push({ kind: 'file', file: join(claudeDir, 'settings.json'), folder, agentIds })
      steps.push({ kind: 'file', file: join(claudeDir, 'settings.local.json'), folder, agentIds })
      for (const p of this.configFilesOf(folder, this.home)) {
        if (!p.startsWith('/')) continue
        // a home-wide config (OpenCode's ~/.config/opencode) loads for everyone
        const home = p.startsWith(this.home + '/') && !p.startsWith(folder + '/')
        const at = home ? null : folder,
          ids = home ? [] : agentIds
        if (p.endsWith('/**')) steps.push({ kind: 'tree', dir: p.slice(0, -3), folder: at, agentIds: ids, bookkeeping: true })
        else steps.push({ kind: 'file', file: p, folder: at, agentIds: ids })
      }
    }
    for (const sub of CLAUDE_HOME_LAYER) steps.push({ kind: 'tree', dir: join(this.home, '.claude', sub), folder: null, agentIds: [], bookkeeping: false })
    return steps
  }

  /** The plan with its trees walked (`walk` = walkFiles or its async twin),
   *  bounded by READ_WALK_MAX across all trees; deduplicated, first wins.
   *  Each tree counts once however many steps name it: walked again per
   *  agent folder, a home-wide tree spent the whole bound by itself, its
   *  last (empty) walk replaced the first, and the pass — reading nothing,
   *  «not cut» — swept every plugin file as gone; the next full walk raised
   *  them all as appeared (the same two rows, every day). */
  // a generator so the async pass can release the loop every SLICE files
  // (drain() runs it straight through for the sync callers)
  private *materialize(steps: ReadStep[], walked: Map<string, string[]>): Generator<void, { watched: WatchedRead[]; truncated: boolean; dirs: Set<string> }> {
    const out: WatchedRead[] = []
    const seen = new Set<string>()
    const add = (file: string, folder: string | null, agentIds: string[], dir?: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      out.push({ file, folder, agentIds, ...(dir ? { dir } : {}) })
    }
    let budget = this.readWalkMax
    const dirs = new Set<string>()
    for (const st of steps) {
      if (st.kind === 'file') {
        add(st.file, st.folder, st.agentIds)
        continue
      }
      // a tree several steps name (a home-wide config, once per agent folder)
      // is one tree: walked once, charged once — its first step's
      if (dirs.has(st.dir)) continue
      const files = (walked.get(st.dir) ?? []).slice(0, Math.max(0, budget))
      budget -= files.length
      dirs.add(st.dir)
      // join(dir, rel) without re-normalizing 20 000 times: rel is clean
      // (readdir names joined with '/'), so the normalized dir + '/' + rel is it
      const prefix = join(st.dir, '_').slice(0, -1)
      let i = 0
      for (const rel of files) {
        if (++i % SLICE === 0) yield
        const f = prefix + rel
        if (!st.bookkeeping && isEngineBookkeeping(f)) continue
        add(f, st.folder, st.agentIds, st.dir)
      }
    }
    return { watched: out, truncated: budget <= 0, dirs }
  }

  private noteWalk(truncated: boolean, dirs: Set<string>): void {
    this.walkTruncated = truncated
    for (const d of dirs) this.walkedNow.add(d)
    if (truncated && !this.warnedWalk) {
      this.warnedWalk = true
      this.log(`seals: more than ${this.readWalkMax} engine config files — the read-hash watch stops there`)
    }
  }

  /** Every file watched by read hash, with the folder (null = home) and the
   *  agents that load it. Synchronous: the boot and tests; the server's
   *  tick walks with watchedReadsAsync. */
  watchedReads(): WatchedRead[] {
    const steps = this.readPlan()
    // each tree walked with what budget is left, in order — as one walk
    const walked = new Map<string, string[]>()
    let budget = this.readWalkMax
    for (const st of steps) {
      if (st.kind !== 'tree' || walked.has(st.dir)) continue
      const files = walkFiles(st.dir, Math.max(0, budget), { links: true })
      walked.set(st.dir, files)
      budget -= files.length
    }
    const m = drain(this.materialize(steps, walked))
    this.noteWalk(m.truncated, m.dirs)
    return m.watched
  }

  /** watchedReads, walking with async readdir: the loop is released
   *  between directories. Same list, same order, same bound. */
  async watchedReadsAsync(): Promise<{ watched: WatchedRead[]; truncated: boolean; dirs: Set<string> }> {
    const steps = this.readPlan()
    const walked = new Map<string, string[]>()
    let budget = this.readWalkMax
    for (const st of steps) {
      if (st.kind !== 'tree' || walked.has(st.dir)) continue
      const files = await walkFilesAsync(st.dir, Math.max(0, budget), { links: true })
      walked.set(st.dir, files)
      budget -= files.length
    }
    return released(this.materialize(steps, walked))
  }

  /** The watch entry of one file, from the plan alone — no tree walked
   *  (checkRead runs on a request: an owner's settings write). */
  private watchedEntryOf(file: string): Omit<WatchedRead, 'file'> | null {
    for (const st of this.readPlan()) {
      if (st.kind === 'file') {
        if (st.file === file) return { folder: st.folder, agentIds: st.agentIds }
        continue
      }
      if (file.startsWith(st.dir + '/') && (st.bookkeeping || !isEngineBookkeeping(file))) return { folder: st.folder, agentIds: st.agentIds, dir: st.dir }
    }
    return null
  }

  private fingerprint(file: string): string {
    try {
      const st = statSync(file, { bigint: true })
      return `${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.ino}`
    } catch {
      return 'absent'
    }
  }

  private readNow(file: string): ReadHash {
    const fp = this.fingerprint(file)
    const b = readOrNull(file)
    const link = lstatOrNull(file)?.isSymbolicLink() === true
    return {
      hash: b === null ? null : sha(b),
      bytes: file.endsWith('.json') && b !== null && b.length < 512 * 1024 && !link ? b : null,
      fp,
      ...(link ? { link: true as const } : {}),
    }
  }

  /** Silos is about to edit a watched file: a foreign change is noticed
   *  first (its row), so re-sealing after the write never swallows it. */
  checkRead(file: string): void {
    this.touchedDuringPass?.add(file)
    const w = this.watchedEntryOf(file)
    this.observeRead(file, w ? w.folder : dirname(dirname(file)), w?.agentIds ?? [], w?.dir)
  }

  /** Silos wrote a watched file (capability states): its bytes are the new
   *  last read. */
  resealRead(file: string): void {
    this.touchedDuringPass?.add(file)
    const n = this.readNow(file)
    this.readHashes.set(file, n)
    if (n.hash === null) delete this.cache.reads[file]
    else this.cache.reads[file] = n.hash
    this.saveCache()
  }

  // ---- the engine's plugins/ tree: only what the record names loads ----

  private pluginsRoot(): string {
    return join(this.home, '.claude', 'plugins') + '/'
  }
  private pluginRecordFile(): string {
    return join(this.home, '.claude', ENGINE_PLUGIN_RECORD)
  }

  private readPluginRecord(): PluginRecordRead {
    const plugins = parsePluginRecord(readOrNull(this.pluginRecordFile()))
    return plugins === null ? { readable: false, plugins: this.cache.pluginRecord?.plugins ?? {} } : { readable: true, plugins }
  }

  private rootPath(): string {
    return join(this.home, '.claude', 'plugins')
  }

  /** The kept folders of the last judgement (a record judged before t64:
   *  the paths it named). */
  private storedKept(): Set<string> {
    const r = this.cache.pluginRecord ?? this.readPluginRecord()
    return new Set(r.kept ?? installPathsOf(r.plugins))
  }

  // R1: the aliases that are, this pass, a link whose dev+ino is the root's
  private verifiedAliases(root: string): string[] {
    let id: string
    try {
      const st = statSync(root)
      id = `${st.dev}:${st.ino}`
    } catch {
      return []
    }
    const out: string[] = []
    for (const a of this.aliasesOf?.() ?? []) {
      const p = a.replace(/\/+$/, '')
      try {
        if (!lstatSync(p).isSymbolicLink()) continue
        const st = statSync(p)
        if (`${st.dev}:${st.ino}` === id) out.push(p)
      } catch {
        /* gone */
      }
    }
    return out
  }

  /** The record now, spelled, against the last judgement: what this pass
   *  keeps (for the walk) and what changed (for settlePluginRecord). */
  private recordPassNow(): RecordPass {
    const prev = this.cache.pluginRecord
    const cur = this.readPluginRecord()
    const root = this.rootPath()
    const aliases = this.aliasesOf ? this.verifiedAliases(root) : null
    const memo = new Map<string, SpelledPath>()
    const spell = (raw: string): SpelledPath => {
      let s = memo.get(raw)
      if (!s) {
        s = { raw, ...respell(raw, root, aliases ?? []) }
        memo.set(raw, s)
      }
      return s
    }
    const pathsOf = (e: PluginRecordEntry): string[] => e.paths ?? (e.installPath ? [e.installPath] : [])
    const spelledOf = new Map(Object.entries(cur.plugins).map(([k, e]) => [k, pathsOf(e).map(spell)] as const))
    // the stored judgement — or, for a record judged before it existed, the
    // same paths spelled now (migration, §7)
    const prevSpelledOf = (k: string): SpelledPath[] => {
      const e = prev?.plugins[k]
      return e ? (e.spelled ?? pathsOf(e).map(spell)) : []
    }
    const all = [...spelledOf.values()].flat()
    const counts = { n: all.length, w: all.filter((s) => s.watchable).length, k: aliases?.length ?? 0 }
    const base = {
      prev,
      cur,
      aliases,
      spelledOf,
      prevSpelledOf,
      counts,
      added: [] as string[],
      removed: [] as string[],
      moves: [] as string[],
      r2: [] as string[],
    }
    // the first read is the seal; the guard and an unreadable record judge
    // nothing: the stored kept stands
    if (prev === undefined) return { ...base, kept: new Set(), retired: new Set(), current: new Set() }
    if (aliases === null || !cur.readable) {
      return {
        ...base,
        kept: new Set(prev.kept ?? installPathsOf(prev.plugins)),
        retired: new Set(Object.values(prev.retired ?? {}).flat()),
        current: this.storedCurrent(),
      }
    }
    const migrating = prev.kept === undefined
    const watchable = (ss: SpelledPath[]): string[] => ss.filter((s) => s.watchable).map((s) => s.spelled)
    const curWatch = new Set(watchable(all))
    // R4: what a key still recorded named before and does not name now
    const retired = new Set<string>()
    if (!migrating) {
      for (const k of Object.keys(cur.plugins)) {
        if (!(k in prev.plugins)) continue
        for (const p of [...(prev.retired?.[k] ?? []), ...watchable(prevSpelledOf(k))]) if (!curWatch.has(p)) retired.add(p)
      }
    }
    const prevKept = migrating ? Object.keys(prev.plugins).flatMap((k) => watchable(prevSpelledOf(k))) : prev.kept!
    const kept = new Set(prevKept.filter((p) => curWatch.has(p) || retired.has(p)))
    const added = Object.keys(cur.plugins).filter((k) => !(k in prev.plugins))
    const removed = Object.keys(prev.plugins).filter((k) => !(k in cur.plugins))
    const moves: string[] = [],
      r2: string[] = []
    for (const [k, now] of spelledOf) {
      if (!(k in prev.plugins)) continue
      const before = prevSpelledOf(k)
      const beforeRaw = new Set(before.map((s) => s.raw)),
        beforeSpelled = new Set(before.map((s) => s.spelled))
      let moved = false
      for (const s of now) {
        if (beforeRaw.has(s.raw)) continue
        // R3: a new raw path whose spelling the key did not name — a move
        if (!beforeSpelled.has(s.spelled)) moved = true
        // R2: a set all watchable until now gains an unwatchable path
        if (!s.watchable && before.every((b) => b.watchable)) r2.push(s.raw)
      }
      if (moved) moves.push(k)
      // R2: watchable at the last judgement, the same raw path, unwatchable
      // now — and still holding something (vanished: an account trashed)
      for (const b of before) {
        if (!b.watchable) continue
        const n = now.find((s) => s.raw === b.raw)
        if (n && !n.watchable && nonEmptyDir(b.raw)) r2.push(b.raw)
      }
    }
    return { ...base, kept, retired, current: curWatch, added, removed, moves, r2: [...new Set(r2)] }
  }

  // the current watchable folders of the last judgement (before t64: the
  // paths the record named)
  private storedCurrent(): Set<string> {
    const r = this.cache.pluginRecord
    if (!r) return new Set()
    return new Set(
      Object.values(r.plugins).flatMap((e) => (e.spelled ? e.spelled.filter((s) => s.watchable).map((s) => s.spelled) : e.installPath ? [e.installPath] : [])),
    )
  }

  /** May a change to `file` (under the engine's plugins/ tree) be a row? Only
   *  inside a folder kept at the last judgement AND still kept now — an
   *  in-place edit of what the engine loads (or of a previous version live
   *  sessions still run). A file under a path the record did not name (a
   *  version fetched before the record is rewritten, the catalog, caches) is
   *  the engine's storage. The record file itself is judged by its own diff
   *  (reconcileReads). */
  private pluginFileMayRow(file: string): boolean {
    if (file === this.pluginRecordFile()) return false
    return underAny(file, this.recordPass?.kept ?? this.storedKept())
  }

  // under a retired folder and under no current one (a current folder
  // nested in a retired one is current: its deletions are rows)
  private inRetired(file: string): boolean {
    const retired = this.recordPass?.retired ?? new Set(Object.values(this.cache.pluginRecord?.retired ?? {}).flat())
    if (!underAny(file, retired)) return false
    return !underAny(file, this.recordPass?.current ?? this.storedCurrent())
  }

  // the marketplaces the record names now (keys without `@` name none)
  private static marketplacesOf(rec: PluginRecordRead): string[] {
    return [
      ...new Set(
        Object.keys(rec.plugins).flatMap((k) => {
          const m = marketplaceOf(k)
          return m === null ? [] : [m]
        }),
      ),
    ].sort()
  }

  /** R8 «when the judge is read»: a pass with a marketplace event, or while
   *  a recorded marketplace has no stored verdict, or the last store was a
   *  bounded (incomplete) one. A quiet pass after that reads nothing. */
  private needsJudge(pass: RecordPass): boolean {
    if (pass.aliases === null || !pass.cur.readable) return false
    if (pass.added.length + pass.removed.length + pass.moves.length > 0) return true
    const prev = pass.prev
    if ((prev?.autoUpdateIncomplete?.length ?? 0) > 0) return true
    const stored = prev?.autoUpdate ?? {}
    return Seals.marketplacesOf(pass.cur).some((m) => !Object.prototype.hasOwnProperty.call(stored, m))
  }

  /** The record now vs the last judgement (R2–R8). A plugin gained or lost
   *  is a row; a plugin moved by a marketplace that updates by itself (at
   *  both ends) is a page line, else a question; R2/R5/R6 are alert rows.
   *  Without the aliases (the guard) nothing of the record is written; an
   *  incomplete judge with an event to judge defers (bounded). The first
   *  read is the seal; the judgement is persisted (it survives a restart). */
  private settlePluginRecord(pass: RecordPass, walk: { files: ReadonlySet<string>; truncated: boolean }): void {
    const { prev, cur } = pass
    this.lastCounts = pass.counts
    if (pass.aliases === null) return
    if (prev !== undefined && prev.readable !== cur.readable) this.raiseConfigRow(this.pluginRecordFile(), null, [], null, null, { record: true })
    if (!cur.readable) {
      this.cache.pluginRecord = prev === undefined ? cur : { ...prev, readable: false }
      return
    }
    const judge = this.needsJudge(pass) ? (pass.judge ?? this.judgeSource?.now() ?? NO_JUDGE) : null
    const event = pass.added.length + pass.removed.length + pass.moves.length > 0
    const at = new Date(this.now()).toISOString()
    let deferred = prev?.deferred
    let bounded = false
    if (judge !== null && !judge.complete && event && prev !== undefined) {
      // nothing of the record is written: the first complete pass judges the
      // change — within DEFER_MAX_PASSES passes or DEFER_MAX_MS. The boot
      // pass is always incomplete (the consoles' env is read after it): it
      // starts the clock but never counts, or restarts would reach the bound
      const d = { passes: (deferred?.passes ?? 0) + (this.bootPhase ? 0 : 1), since: deferred?.since ?? at }
      if (d.passes < DEFER_MAX_PASSES && this.now() - Date.parse(d.since) < DEFER_MAX_MS) {
        this.cache.pluginRecord = { ...prev, deferred: d }
        return
      }
      deferred = d
      bounded = true
    }
    // a pass with nothing left to defer ends a deferral (unless it read an
    // incomplete judge — that keeps the count, §8 12a): no stale `since`
    if (!event && (judge === null || judge.complete)) deferred = undefined
    const j = judge ?? NO_JUDGE
    // R8, the verdict across passes: ON only when the stored verdict and the
    // current one are ON; OFF when either is; else null. A stored verdict a
    // bounded settle wrote counts as absent: the current one alone applies
    const stored = prev?.autoUpdate ?? {}
    const storedIncomplete = new Set(prev?.autoUpdateIncomplete ?? [])
    const storedOf = (m: string): boolean | null | undefined =>
      Object.prototype.hasOwnProperty.call(stored, m) && !storedIncomplete.has(m) ? stored[m] : undefined
    const applied = (key: string): boolean | null => {
      const m = marketplaceOf(key)
      if (m === null) return null
      const c = j.autoUpdates(m)
      const s = storedOf(m)
      if (s === undefined) return c
      return s === true && c === true ? true : s === false || c === false ? false : null
    }
    const mktOf = (key: string): { marketplace?: string } => {
      const m = marketplaceOf(key)
      return m === null ? {} : { marketplace: m }
    }
    const verdictOf = (key: string): false | null => (applied(key) === false ? false : null)
    // the page lines of this pass, one per event × marketplace (R7)
    const lines = new Map<string, { event: 'move' | 'dependency' | 'delisted'; marketplace: string; keys: string[] }>()
    const line = (event: 'move' | 'dependency' | 'delisted', key: string): void => {
      const marketplace = marketplaceOf(key)!
      const id = `${event}|${marketplace}`
      const l = lines.get(id) ?? { event, marketplace, keys: [] }
      l.keys.push(key)
      lines.set(id, l)
    }
    const moveOf = (key: string): { plugin: string; from: string; to: string } => {
      const was = prev?.plugins[key],
        is = cur.plugins[key]
      return { plugin: key, from: was?.version ?? '', to: is?.version ?? '' }
    }
    if (prev !== undefined) {
      // removed: delisted by its marketplace, or the ordinary row
      const removed: string[] = []
      for (const k of pass.removed) {
        if (!j.delisted(k)) {
          removed.push(k)
          continue
        }
        if (applied(k) === true) line('delisted', k)
        else this.raisePluginsRow({ change: 'removed', cause: 'delisted', ...mktOf(k), selfUpdating: verdictOf(k) }, [k])
      }
      if (removed.length > 0) this.raisePluginsRow({ change: 'removed' }, removed)
      // added: a dependency its marketplace's pass installed (a qualified
      // parent lists it, every link ON), a path Silos can't watch, or the
      // ordinary row
      const unwatchableKey = (k: string): boolean => (pass.spelledOf.get(k) ?? []).some((s) => !s.watchable)
      const pathOf = (k: string): { installPath: string | null } => ({ installPath: (cur.plugins[k]?.paths ?? [])[0] ?? cur.plugins[k]?.installPath ?? null })
      const added = new Set(pass.added)
      const parents = Object.keys(cur.plugins).filter((k) => !added.has(k) && applied(k) === true)
      const candidates = pass.added.filter((k) => cur.plugins[k]!.auto && !unwatchableKey(k) && applied(k) === true)
      const qualified = Object.fromEntries([...parents, ...candidates].map((k) => [k, pathOf(k)]))
      const everyone = Object.fromEntries(Object.keys(cur.plugins).map((k) => [k, pathOf(k)]))
      const installed: string[] = [],
        unwatchable: string[] = []
      for (const k of pass.added) {
        if (unwatchableKey(k)) {
          unwatchable.push(k)
          continue
        }
        if (!cur.plugins[k]!.auto) {
          installed.push(k)
          continue
        }
        if (applied(k) === true && j.dependencyOf(k, candidates, qualified)) line('dependency', k)
        else if (applied(k) !== true && j.dependencyOf(k, [k], everyone))
          this.raisePluginsRow({ change: 'installed', cause: 'dependency', ...mktOf(k), selfUpdating: verdictOf(k) }, [k])
        else installed.push(k)
      }
      if (installed.length > 0) this.raisePluginsRow({ change: 'installed' }, installed)
      if (unwatchable.length > 0) this.raisePluginsRow({ change: 'installed', unwatchable: true }, unwatchable)
      // moves (R3): a line from a marketplace that moves by itself, else a
      // question — one row per marketplace × verdict × day
      for (const k of pass.moves) {
        if (applied(k) === true) line('move', k)
        else this.raisePluginsRow({ change: 'moved', cause: 'version', ...mktOf(k), selfUpdating: verdictOf(k) }, [k], [moveOf(k)])
      }
      // R2: a path that turned unwatchable — always an alert
      for (const p of pass.r2) this.raiseConfigRow(p, null, [], null, null)
    }
    for (const l of lines.values())
      this.addPageLine(
        pluginLine(
          at,
          l.event,
          l.marketplace,
          l.keys.map((k) => moveOf(k)),
        ),
      )
    // the verdicts: stored by a pass that read a complete judge (or a
    // bounded settle, marked incomplete); a flip OFF/null → ON is a line
    const markets = Seals.marketplacesOf(cur)
    let autoUpdate = prev?.autoUpdate
    let autoUpdateIncomplete = prev?.autoUpdateIncomplete
    if (judge !== null && (judge.complete || bounded)) {
      if (judge.complete) {
        for (const m of markets) {
          const s = storedOf(m)
          if (s !== undefined && s !== true && judge.autoUpdates(m) === true) {
            this.addPageLine({
              kind: 'pluginVersion',
              at,
              plugin: '',
              from: '',
              to: '',
              marketplace: m,
              event: 'selfUpdating',
              text: `${m} now updates by itself`,
            })
          }
        }
        deferred = undefined
      }
      if (judge.complete) {
        autoUpdate = Object.fromEntries(markets.map((m) => [m, judge.autoUpdates(m)]))
        autoUpdateIncomplete = undefined
      } else {
        // a bounded settle keeps each complete verdict it had; only the
        // marketplaces without one get null, marked incomplete
        const missing = markets.filter((m) => storedOf(m) === undefined)
        autoUpdate = Object.fromEntries(markets.map((m) => [m, storedOf(m) ?? null]))
        autoUpdateIncomplete = missing
      }
    }
    // R4: the folders a key still recorded named before and not now, while
    // they exist; KEPT = the current watchable paths plus those
    const watchable = (ss: SpelledPath[]): string[] => ss.filter((s) => s.watchable).map((s) => s.spelled)
    const curWatch = new Set(watchable([...pass.spelledOf.values()].flat()))
    const retired: Record<string, string[]> = {}
    if (prev !== undefined && prev.kept !== undefined) {
      for (const k of Object.keys(cur.plugins)) {
        if (!(k in prev.plugins)) continue
        const was = [...new Set([...(prev.retired?.[k] ?? []), ...watchable(pass.prevSpelledOf(k))])].filter((p) => !curWatch.has(p) && existsSync(p))
        if (was.length > 0) retired[k] = was.sort()
      }
    }
    const kept = [...new Set([...curWatch, ...Object.values(retired).flat()])].sort()
    // R5: every component of a kept path below the root that is a link —
    // a new one is a row, once (seeded silently the first time)
    const root = this.rootPath()
    const componentsOf = (p: string): string[] => {
      const parts = p.slice(root.length).split('/').filter(Boolean)
      return parts.map((_, i) => `${root}/${parts.slice(0, i + 1).join('/')}`)
    }
    const isLink = new Map<string, boolean>()
    const linked = (c: string): boolean => {
      let v = isLink.get(c)
      if (v === undefined) {
        v = lstatOrNull(c)?.isSymbolicLink() ?? false
        isLink.set(c, v)
      }
      return v
    }
    const linkedNow = new Set(kept.flatMap((p) => componentsOf(p).filter(linked)))
    const seedLinks = prev?.linkedComponents === undefined
    const prevLinked = new Set(prev?.linkedComponents ?? [])
    for (const c of linkedNow) if (!seedLinks && !prevLinked.has(c)) this.raiseConfigRow(c, null, [], null, null)
    // R6: a kept path R5 does not explain, with nothing walked under it but
    // files on disk — a row when it ENTERS the table (skipped on a cut walk)
    const prevUnwalked = prev?.unwalked
    let unwalked: string[]
    if (walk.truncated) unwalked = (prevUnwalked ?? []).filter((p) => kept.includes(p))
    else {
      const walkedDirs = new Set<string>()
      for (const f of walk.files) {
        if (!f.startsWith(`${root}/`)) continue
        for (let d = dirname(f); d.length > root.length && !walkedDirs.has(d); d = dirname(d)) walkedDirs.add(d)
      }
      const rawOf = new Map(
        [...pass.spelledOf.values()]
          .flat()
          .filter((s) => s.watchable)
          .map((s) => [s.spelled, s.raw] as const),
      )
      unwalked = kept.filter((p) => !componentsOf(p).some((c) => linkedNow.has(c)) && !walkedDirs.has(p) && holdsFiles(rawOf.get(p) ?? p))
      const before = new Set(prevUnwalked ?? [])
      if (prevUnwalked !== undefined) for (const p of unwalked) if (!before.has(p)) this.raiseConfigRow(p, null, [], null, null)
    }
    const plugins = Object.fromEntries(Object.entries(cur.plugins).map(([k, e]) => [k, { ...e, spelled: pass.spelledOf.get(k) ?? [] }]))
    this.cache.pluginRecord = {
      readable: true,
      plugins,
      retired,
      kept,
      linkedComponents: [...linkedNow].sort(),
      unwalked,
      ...(autoUpdate ? { autoUpdate } : {}),
      ...(autoUpdateIncomplete && autoUpdateIncomplete.length > 0 ? { autoUpdateIncomplete } : {}),
      ...(deferred ? { deferred } : {}),
    }
    // counts only, from the STORED verdicts (never a judge call): once per
    // process, after the first pass that holds complete ones
    if (!this.loggedMarketplaces && autoUpdate && !(autoUpdateIncomplete && autoUpdateIncomplete.length > 0)) {
      this.loggedMarketplaces = true
      const v = Object.values(autoUpdate)
      this.log(
        `seals: ${v.length} marketplaces (on ${v.filter((x) => x === true).length}, off ${v.filter((x) => x === false).length}, undeterminable ${v.filter((x) => x === null).length})`,
      )
    }
  }

  // a page line kept in the cache (the newest PAGE_LINES_MAX): a read pass
  // saves it with its reads; outside a pass it is saved now
  private addPageLine(l: PageLine): void {
    this.cache.pageLines.push(l)
    if (this.cache.pageLines.length > PAGE_LINES_MAX) this.cache.pageLines.splice(0, this.cache.pageLines.length - PAGE_LINES_MAX)
    this.readsDirty = true
    if (this.recordPass === null) this.saveCache()
  }

  // one open row per change × cause × marketplace × verdict × watchability × day
  private raisePluginsRow(
    shape: {
      change: 'installed' | 'removed' | 'moved'
      cause?: 'dependency' | 'delisted' | 'version'
      marketplace?: string
      selfUpdating?: false | null
      unwatchable?: true
    },
    plugins: string[],
    moves?: Array<{ plugin: string; from: string; to: string }>,
  ): void {
    const day = dayOf(this.now())
    const open = this.cache.rows.find(
      (r): r is Extract<SealRow, { kind: 'enginePlugins' }> =>
        r.kind === 'enginePlugins' &&
        r.change === shape.change &&
        r.day === day &&
        r.cause === shape.cause &&
        r.marketplace === shape.marketplace &&
        r.selfUpdating === shape.selfUpdating &&
        r.unwatchable === shape.unwatchable,
    )
    if (open) {
      for (const p of plugins) if (!open.plugins.includes(p)) open.plugins.push(p)
      for (const m of moves ?? []) {
        open.moves ??= []
        if (!open.moves.some((x) => x.plugin === m.plugin && x.from === m.from && x.to === m.to)) open.moves.push(m)
      }
      open.at = new Date(this.now()).toISOString()
      this.saveRaised()
      return
    }
    this.addRow({ kind: 'enginePlugins', ...shape, plugins: [...plugins], day, ...(moves ? { moves: [...moves] } : {}) })
  }

  private observeRead(file: string, folder: string | null, agentIds: string[], dir?: string): void {
    const prev = this.readHashes.get(file)
    // the stat short-circuit only for the walked trees (~/.claude/plugins can
    // hold thousands of files); a named file (settings*.json, .mcp.json) is
    // always re-hashed — a same-size edit inside one timestamp tick is real
    if (dir !== undefined && prev && prev.fp !== 'absent' && prev.fp === this.fingerprint(file)) return
    this.applyRead(file, folder, agentIds, dir, prev, this.readNow(file))
  }

  // what a read of `file` means (observeRead's rules, the reading given —
  // read synchronously or by the async pass)
  private applyRead(file: string, folder: string | null, agentIds: string[], dir: string | undefined, prev: ReadHash | undefined, n: ReadHash): void {
    // what Silos last read: this run's read, else the boot cache's
    const known: string | null | undefined = prev ? prev.hash : file in this.cache.reads ? this.cache.reads[file]! : undefined
    this.readHashes.set(file, n)
    if ((n.hash ?? undefined) !== this.cache.reads[file]) this.readsDirty = true
    if (n.hash === null) delete this.cache.reads[file]
    else this.cache.reads[file] = n.hash
    // under the engine's plugins/ tree only what the record names loads
    const plugin = file.startsWith(this.pluginsRoot())
    if (plugin && !this.pluginFileMayRow(file)) return
    // a previous version folder: only running conversations use it (R4)
    const opts = plugin && this.inRetired(file) ? { retired: true as const } : {}
    // first sight (a folder newly watched, the first boot): the read is the
    // seal — unless it sits in a directory already walked: it APPEARED. A
    // link in a tree never walked with links predates them (R5): sealed
    if (known === undefined) {
      if (n.hash !== null && dir !== undefined && this.cache.dirs.includes(dir) && !(n.link && !(this.cache.linksWalkedDirs ?? []).includes(dir)))
        this.raiseConfigRow(file, folder, agentIds, null, n.bytes, opts)
      return
    }
    if (known === n.hash) return
    this.raiseConfigRow(file, folder, agentIds, prev?.bytes ?? null, n.bytes, opts)
  }

  private raiseConfigRow(
    file: string,
    folder: string | null,
    agentIds: string[],
    before: Buffer | null,
    after: Buffer | null,
    opts: { record?: true; retired?: true } = {},
  ): void {
    const day = dayOf(this.now())
    const engineOnly = /\/\.claude\/settings[^/]*\.json$/.test(file) && before !== null && after !== null ? onlyEngineKeys(before, after) : null
    if (engineOnly !== null) {
      this.addPageLine({ kind: 'engineKeys', at: new Date(this.now()).toISOString(), file, folder: folder ?? '', agentIds, keys: engineOnly })
      return
    }
    if (isEngineBookkeeping(file) || this.cache.seen.includes(`config|${file}|${day}`)) return
    const open = this.cache.rows.find(
      (r): r is Extract<SealRow, { kind: 'configChanged' }> =>
        r.kind === 'configChanged' && r.folder === folder && r.day === day && r.record === opts.record && r.retired === opts.retired,
    )
    if (open) {
      if (!open.files.includes(file)) open.files.push(file)
      open.at = new Date(this.now()).toISOString()
      this.saveRaised()
      return
    }
    this.addRow({
      kind: 'configChanged',
      folder,
      agentIds,
      files: [file],
      day,
      ...(opts.record ? { record: true as const } : {}),
      ...(opts.retired ? { retired: true as const } : {}),
    })
  }

  reconcileReads(): void {
    this.walkedNow.clear()
    const pass = this.recordPassNow()
    this.recordPass = pass
    try {
      const watched = this.watchedReads()
      for (const w of watched) this.observeRead(w.file, w.folder, w.agentIds, w.dir)
      const files = new Set(watched.map((w) => w.file))
      if (!this.walkTruncated) this.sweepGonePluginFiles(files)
      this.settlePluginRecord(pass, { files, truncated: this.walkTruncated })
    } catch (err) {
      this.passFailed()
      throw err
    } finally {
      this.recordPass = null
    }
    this.noteWalkedDirs()
    this.saveCache()
  }

  // the trees walked this pass: walked before (a file first seen there
  // appeared), and walked with links as entries (R5)
  private noteWalkedDirs(): void {
    const links = (this.cache.linksWalkedDirs ??= [])
    for (const d of this.walkedNow) {
      if (!this.cache.dirs.includes(d)) {
        this.cache.dirs.push(d)
        this.readsDirty = true
      }
      if (!links.includes(d)) {
        links.push(d)
        this.readsDirty = true
      }
    }
  }

  /** The read-hash pass of the server's tick: the same rules and results as
   *  reconcileReads, but it never holds the event loop — the trees are
   *  walked with async readdir, the files stat'ed and read async in batches
   *  of READ_BATCH with the loop released between batches (measured: a
   *  20 000-file ~/.claude/plugins held the loop ~850 ms a minute). Never
   *  overlaps itself: a call while one runs gets the running pass. A file
   *  Silos itself checks or reseals meanwhile (checkRead / resealRead, an
   *  owner's settings write) is left to that newer reading. */
  reconcileReadsAsync(): Promise<void> {
    this.readsRunning ??= this.readsPass().finally(() => {
      this.readsRunning = null
    })
    return this.readsRunning
  }

  private async readsPass(): Promise<void> {
    this.readsDirty = false
    const recordBefore = JSON.stringify(this.cache.pluginRecord ?? null)
    const touched = new Set<string>()
    this.touchedDuringPass = touched
    const pass = this.recordPassNow()
    this.recordPass = pass
    try {
      const { watched, truncated, dirs } = await this.watchedReadsAsync()
      for (let i = 0; i < watched.length; i += READ_BATCH) {
        const batch = watched.slice(i, i + READ_BATCH)
        const reads = await Promise.all(
          batch.map(async (w) => {
            const prev = this.readHashes.get(w.file)
            const fp = await fingerprintAsync(w.file)
            if (w.dir !== undefined && prev && prev.fp !== 'absent' && prev.fp === fp) return null
            return { prev, n: await readHashAsync(w.file, fp) }
          }),
        )
        for (let j = 0; j < batch.length; j++) {
          const w = batch[j]!,
            r = reads[j]
          if (!r || touched.has(w.file)) continue
          this.applyRead(w.file, w.folder, w.agentIds, w.dir, this.readHashes.get(w.file), r.n)
        }
        await new Promise<void>((resolve) => setImmediate(resolve))
      }
      this.walkedNow.clear()
      this.noteWalk(truncated, dirs)
      const files = new Set(watched.map((w) => w.file))
      if (!this.walkTruncated) await released(this.sweepGone(files))
      // the judge's snapshot is read async, before the shared settle — and
      // only when the pass needs it (R8)
      if (this.judgeSource && this.needsJudge(pass)) pass.judge = await this.judgeSource.nowAsync()
      this.settlePluginRecord(pass, { files, truncated: this.walkTruncated })
    } catch (err) {
      this.passFailed()
      throw err
    } finally {
      this.recordPass = null
      this.touchedDuringPass = null
    }
    this.noteWalkedDirs()
    if (JSON.stringify(this.cache.pluginRecord ?? null) !== recordBefore) this.readsDirty = true
    // one save for the pass: its reads, and the rows it raised or folded
    if (this.readsDirty || this.rowsUnsaved) this.saveCache()
  }

  /** A file Silos read under the engine's plugins/ tree that the walk no
   *  longer finds: a deletion inside a version directory the record still
   *  names is a row (rule 2); any other (an old version directory the engine
   *  pruned, its catalog, caches) just leaves the read hash. Only on a walk
   *  that was not cut by READ_WALK_MAX — a cut walk proves nothing gone. */
  private sweepGonePluginFiles(walked: ReadonlySet<string>): void {
    drain(this.sweepGone(walked))
  }

  private *sweepGone(walked: ReadonlySet<string>): Generator<void, void> {
    const root = this.pluginsRoot()
    let i = 0
    for (const file of Object.keys(this.cache.reads)) {
      if (++i % SLICE === 0) yield
      // missing from a complete walk = gone (a file now behind a link too)
      if (!file.startsWith(root) || walked.has(file)) continue
      this.readsDirty = true
      delete this.cache.reads[file]
      this.readHashes.delete(file)
      // a deletion in a previous version folder is the engine's prune (R4)
      if (!isEngineBookkeeping(file) && this.pluginFileMayRow(file) && !this.inRetired(file)) this.raiseConfigRow(file, null, [], null, null)
    }
  }

  /** Engine-routine changes (only engine keys; a plugin's version moved):
   *  the page's lines. A plugin line is the home layer's — every agent's. */
  pageLines(agentId?: string): PageLine[] {
    return this.cache.pageLines.filter((l) => agentId === undefined || l.kind === 'pluginVersion' || l.agentIds.includes(agentId))
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Files under `dir` (relative posix paths), regular files and — with
 *  `links` — symlinks as entries; bounded. */
export function walkFiles(dir: string, max: number, opts: { links?: boolean } = {}): string[] {
  const out: string[] = []
  const go = (d: string, prefix: string): void => {
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= max) return
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) go(join(d, e.name), rel)
      else if (e.isFile() || (opts.links && e.isSymbolicLink())) out.push(rel)
    }
  }
  go(dir, '')
  return out
}

/** A slice of a long synchronous loop of the read pass: the async pass
 *  releases the event loop between slices. */
const SLICE = 2_000
function drain<T>(g: Generator<void, T>): T {
  for (;;) {
    const r = g.next()
    if (r.done) return r.value
  }
}
async function released<T>(g: Generator<void, T>): Promise<T> {
  for (;;) {
    const r = g.next()
    if (r.done) return r.value
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
}

/** walkFiles with async readdir — the same files, the same order, the same
 *  bound; the event loop is free between directories. */
export async function walkFilesAsync(dir: string, max: number, opts: { links?: boolean } = {}): Promise<string[]> {
  const out: string[] = []
  const go = async (d: string, prefix: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= max) return
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) await go(join(d, e.name), rel)
      else if (e.isFile() || (opts.links && e.isSymbolicLink())) out.push(rel)
    }
  }
  await go(dir, '')
  return out
}

// the async twins of Seals.fingerprint / readNow (same shapes, same bytes)
async function fingerprintAsync(file: string): Promise<string> {
  try {
    const st = await stat(file, { bigint: true })
    return `${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.ino}`
  } catch {
    return 'absent'
  }
}

// past this a file is hashed as a stream (chunks between which the loop runs)
const STREAM_HASH_OVER = 1024 * 1024

async function readHashAsync(file: string, fp: string): Promise<ReadHash> {
  try {
    const st = await lstat(file)
    if (st.isSymbolicLink()) return { hash: sha(Buffer.from(`link:${await readlink(file)}`)), bytes: null, fp, link: true }
    if (!st.isFile()) return { hash: sha(Buffer.from('not-a-file')), bytes: null, fp }
    if (st.size > STREAM_HASH_OVER) {
      const h = createHash('sha256')
      for await (const chunk of createReadStream(file)) h.update(chunk as Buffer)
      return { hash: h.digest('hex'), bytes: null, fp }
    }
    const b = await readFile(file)
    return { hash: sha(b), bytes: file.endsWith('.json') && b.length < 512 * 1024 ? b : null, fp }
  } catch {
    return { hash: null, bytes: null, fp }
  }
}

function nonEmptyDir(p: string): boolean {
  try {
    return readdirSync(p).length > 0
  } catch {
    return false
  }
}

/** R6 «non-empty»: the folder holds a non-directory entry (a file, a
 *  link…) anywhere below it, the engine's bookkeeping aside. A cleanup that
 *  stopped halfway, leaving empty subdirectories, holds nothing. */
function holdsFiles(dir: string): boolean {
  const stack = [dir]
  while (stack.length > 0) {
    const d = stack.pop()!
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isDirectory()) stack.push(p)
      else if (!isEngineBookkeeping(p)) return true
    }
  }
  return false
}

/** One page line of a pass for one marketplace (R7): its moves, the
 *  dependencies it installed, or the plugins it delisted (§5 words). */
function pluginLine(
  at: string,
  event: 'move' | 'dependency' | 'delisted',
  marketplace: string,
  moves: Array<{ plugin: string; from: string; to: string }>,
): PageLine {
  const keys = moves.map((x) => x.plugin)
  const names = keys.map(nameOfKey)
  const one = keys.length === 1
  const first = moves[0]!
  let text: string,
    from = '',
    to = ''
  if (event === 'move') {
    const same = moves.every((x) => x.from === first.from && x.to === first.to)
    if (same) {
      from = first.from
      to = first.to
    }
    if (one) text = `${names[0]!} ${moveWords(first.from, first.to)}`
    else if (same && first.from !== '' && first.to !== '' && first.from !== first.to) text = `${namesList(names)} ${first.from} → ${first.to}`
    else if (moves.every((x) => x.from === x.to)) text = `${namesList(names)} now load from another folder`
    else text = `${namesList(names)} updated`
  } else if (event === 'dependency') {
    text = one ? `${names[0]!}${first.to ? ` ${first.to}` : ''} installed as a dependency` : `${namesList(names)} installed as dependencies`
  } else {
    text = one ? `${names[0]!} removed — its marketplace delisted it` : `${namesList(names)} removed — their marketplace delisted them`
  }
  return {
    kind: 'pluginVersion',
    at,
    plugin: keys[0]!,
    from,
    to,
    plugins: keys,
    marketplace,
    text: `${text} — from ${one ? 'its' : 'their'} marketplace ${marketplace}`,
    ...(event === 'move' ? {} : { event }),
  }
}

function pruneEmptyDirs(dir: string): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const p = join(dir, e.name)
    pruneEmptyDirs(p)
    try {
      if (readdirSync(p).length === 0) rmSync(p, { recursive: false, force: true })
    } catch {
      /* not empty */
    }
  }
}

function flatten(v: unknown, prefix: string, out: Map<string, string>): void {
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out)
  } else {
    out.set(prefix, JSON.stringify(v))
  }
}

/** The keys a settings diff touches, when ALL of them are engine keys
 *  (ENGINE_KEYS, or below one); null when anything else changed or a side
 *  does not parse. */
export function onlyEngineKeys(before: Buffer, after: Buffer): string[] | null {
  let a: unknown, b: unknown
  try {
    a = JSON.parse(before.toString('utf8'))
    b = JSON.parse(after.toString('utf8'))
  } catch {
    return null
  }
  const fa = new Map<string, string>(),
    fb = new Map<string, string>()
  flatten(a, '', fa)
  flatten(b, '', fb)
  const changed = new Set<string>()
  for (const [k, v] of fa) if (fb.get(k) !== v) changed.add(k)
  for (const k of fb.keys()) if (!fa.has(k)) changed.add(k)
  if (changed.size === 0) return null
  const engine = (k: string): string | null => ENGINE_KEYS.find((e) => k === e || k.startsWith(`${e}.`)) ?? null
  const keys = new Set<string>()
  for (const k of changed) {
    const e = engine(k)
    if (e === null) return null
    keys.add(e)
  }
  return [...keys]
}

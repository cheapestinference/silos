// trash-door.ts — the trash door (silos#t53): an agent asks, the server moves.
//
// One route, POST /api/trash {path, reason, turn}, bearer only. The server
// judges the path with THE FENCE'S OWN computation (territory.ts fenceRules,
// every rule tagged with its class; read through the adapter's doorView) into
// own · ask · never:
//   own   → moved now into <dataDir>/trash/files/<id>/<name>, one manifest row
//           (trash-files.ts);
//   ask   → a proposal of kind `trash` waits for the owner (Needs you, the
//           column of the conversation it was asked in); on Accept the
//           server judges again from scratch and moves it;
//   never → 403 with the class in words.
// The owner's desk (master) in a chat or console turn is the one asker whose
// `ask` moves at once — except a private path, which always waits for the
// owner's click. Nothing an agent runs ever writes into the trash (R0); the
// trash and the door's two files are closed to every agent with a folder,
// territory on or off (R1). The 30 days always hold: there is no early
// delete. The owner restores from Settings › Maintenance › Trashed files.
//
// The invariants, each with its test (server/test/trash-door.test.ts):
//  - R4: no answer, no delay and no refusal an agent can observe depends on
//    a closed place (another project, a private path, a never place): a
//    closed name is judged as a STRING before anything of it is touched, and
//    a request that ends blind is stored `unresolved` and answered at once.
//    What is there is resolved only on the owner's action.
//  - R6: the path is walked component by component from `/`; its last name
//    is never followed (a link moves as a link).
//  - R7: the move is pinned (no check-then-use); a filesystem that can hang
//    the server is refused BEFORE any synchronous call; a crash at any step
//    leaves a row the boot reconciles without losing a byte.
//  - R12: restore never replaces (rename replaces silently: link/unlink for a
//    non-directory, mkdir-holder + rename for a directory).
//  - R13: EXDEV is never followed by a copy: 403, nothing touched.
//
// Neutral code: no engine is named here; engine places come only from
// territory.ts and the Harness hooks, through the adapter's DoorView.
import {
  closeSync,
  constants,
  linkSync,
  readdirSync,
  lstatSync,
  mkdirSync,
  openSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  type BigIntStats,
} from 'node:fs'
import { lstat as lstatAsync, readFile, readlink as readlinkAsync } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { basename, dirname, join, posix } from 'node:path'
import type { Agent } from './types.js'
import type { LiveTurn } from './live-turns.js'
import { runOfTurn } from './live-turns.js'
import { PROPOSALS_PENDING_MAX } from './limits.js'
import { CHANGED_ERROR, PENDING_MAX_ERROR, TAINTED_RESULT, inputHashOf, proposalReason, type Proposal, type ProposalsStore } from './proposals.js'
import { pin, type Pinned } from './safe-file.js'
import {
  compileRule,
  gitWorktreesOf,
  ofMineTest,
  ruleHits,
  territoriesOf,
  type CompiledRule,
  type DoorView,
  type FenceClass,
  type TaggedRule,
} from './territory.js'
import { sameProject } from './project-scope.js'
import { TRASH_FILES_BUCKET, type TrashFiles, type TrashHow, type TrashRow } from './trash-files.js'
import type { TrashRequest, TrashRequests } from './trash-requests.js'
import { TRASH_KEEP_MS } from './trash-purge.js'
import type { DuRun } from './machine-sampler.js'

// ---- words ----------------------------------------------------------------

export const ONLY_AGENT_ERROR = 'only an agent asks — the owner moves things to the trash by hand'
export const PATH_ERROR = 'path required: one absolute path'
export const ROW_CAP = 500
export const ROW_CAP_ERROR = 'trash the folder, not each file'
export const WALK_BOUND_MS = 2000
export const BUSY_ERROR = 'a check of yours is still running — try again'
export const SLOW_ERROR = 'that folder does not answer — try again'
export const UNREADABLE_ERROR = 'Silos cannot read that folder'
export const MISSING_ERROR = 'nothing is at that path'
export const LOOP_ERROR = 'that path has a link loop or a name too long'
export const CHECKED_ERROR = 'checked — review it again'
export const ALREADY_MOVED_ERROR = 'it was already moved to the trash'
export const NO_C_ERROR = 'the accept must carry the path the row showed (c) — review it again'
export const COULD_NOT_RESOLVE = 'could not be resolved'
export const BUSY_INSIDE = 'a running process works inside it'
export const OWN_SHELL_INSIDE = 'your own shell is inside it — leave the folder first'
export const CANNOT_TELL_INSIDE = 'Silos cannot tell whether something runs inside it'
export const CANNOT_TELL_MOUNTS = 'Silos cannot tell what is mounted there'
export const NETWORK_FS = 'on a network or FUSE filesystem — the owner removes it by hand'
export const OTHER_DISK = 'on another disk — the owner removes it by hand'
export const LIVE_DB = 'a live database — its folder goes whole or not at all'
export const CHANGED_WHILE_MOVING = 'it changed while moving'
export const KEPT_IN_TRASH = 'it is in the trash; Restore puts it back'
export const NOT_APPROVED_FILE = 'what is in the trash is not the file you approved'
export const NOT_WHAT_TRASHED = 'it is not what was trashed'
export const SOMETHING_THERE = 'something is there now — move that away first'
export const FOLDER_GONE = 'its folder is gone — restore that first'
export const PLACE_ON_NETWORK_FS = 'its place is on a network or FUSE filesystem — move it back by hand'
export const PLACE_ON_OTHER_DISK = 'its place is on another disk now — move it back by hand'
export const NOT_BACK = (words: string): string => `Silos does not put it back there (${words}) — move it back by hand`
export const ASKER_GONE = 'the agent that trashed it is gone — move it back by hand'
export const BY_HAND = 'Silos cannot put it back without risking what is there — restore it by hand'
// one and the same 404 for every id that is not the asker's live request
// (another agent's, another kind's, a pruned one): the answer never tells them apart
export const NO_LONGER_KEPT = 'no such request of yours — or no longer kept'

/** What each `never` says (R3). */
const NEVER_WORDS: Record<string, string> = {
  outside: 'outside your home and every project',
  silos: "Silos' own data",
  credentials: "Silos' credentials",
  engine: "an engine's login or settings",
  agents: "another agent's own state",
  conduct: 'what an engine loads for a project (its settings, skills or engine config)',
  above: 'what an engine loads from above a project',
  store: "an engine's own store",
  git: "git's own — use git",
  worktree: 'a git worktree — use `git worktree remove`',
  submodule: 'a git submodule — use `git submodule deinit` and `git rm`',
  checkout: 'Silos itself',
  mount: 'holds a mount point',
}

export type NeverClass =
  'outside' | 'holds' | 'silos' | 'credentials' | 'engine' | 'agents' | 'conduct' | 'above' | 'store' | 'git' | 'worktree' | 'submodule' | 'checkout' | 'mount'

export type Verdict =
  { v: 'never'; cls: NeverClass; words: string } | { v: 'ask'; why: 'projects' | 'notes' | 'private' | 'outside'; private: boolean } | { v: 'own' }

const never = (cls: NeverClass, words?: string): Verdict => ({ v: 'never', cls, words: words ?? NEVER_WORDS[cls] ?? cls })
const rank = (v: Verdict): number => (v.v === 'never' ? 2 : v.v === 'ask' ? 1 : 0)
/** The stricter of two verdicts stands (never > ask > own). */
export function stricter(a: Verdict, b: Verdict): Verdict {
  if (rank(b) > rank(a)) return b
  if (rank(a) > rank(b)) return a
  // two asks: a private one stays private
  if (a.v === 'ask' && b.v === 'ask' && b.private && !a.private) return b
  return a
}

export const neverError = (v: Extract<Verdict, { v: 'never' }>): string => `never trashed: ${v.words}`

// ---- paths ----------------------------------------------------------------

const strip = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, '') || '/' : p)
/** y is x or below it, by component (x = '/' holds everything). */
export const under = (x: string, y: string): boolean => x === '/' || y === x || y.startsWith(`${x}/`)
const strictlyUnder = (x: string, y: string): boolean => y !== x && under(x, y)

/** R3 a: L, lexically normalised — or the 400's words. */
export function normaliseAsked(v: unknown): { path: string } | { error: string } {
  if (typeof v !== 'string' || !v.startsWith('/') || v.includes('\0') || Buffer.byteLength(v) > 4096) return { error: PATH_ERROR }
  const n = strip(posix.normalize(v))
  if (n === '/') return { error: PATH_ERROR }
  return { path: n }
}

// ---- mounts (R8) ------------------------------------------------------------

export interface MountTable {
  mounts: { point: string; type: string }[]
}

/** mountinfo's octal escapes (`\040` space, `\011` tab, `\012` newline, `\134` backslash). */
export function decodeMountPath(s: string): string {
  return s.replace(/\\([0-7]{3})/g, (_m, o: string) => String.fromCharCode(parseInt(o, 8)))
}

/** /proc/self/mountinfo: field 5 is the mount point, the field after ` - ` its type. */
export function parseMountinfo(text: string): MountTable {
  const mounts: { point: string; type: string }[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const [head, tail] = line.split(' - ')
    const f = (head ?? '').split(' ')
    const point = f[4]
    const type = (tail ?? '').split(' ')[0]
    if (point && type) mounts.push({ point: strip(decodeMountPath(point)), type })
  }
  return { mounts }
}

/** `mount`'s output off Linux: `<src> on <point> (<type>, …)` (or Linux's
 *  `… on <point> type <type> (…)`). A line with no ` on ` = cannot be read. */
export function parseMountOutput(text: string): MountTable | null {
  const mounts: { point: string; type: string }[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const at = line.indexOf(' on ')
    if (at < 0) return null
    const rest = line.slice(at + 4)
    let m = /^(.*) type (\S+) \(/.exec(rest)
    if (m) {
      mounts.push({ point: strip(m[1]!), type: m[2]! })
      continue
    }
    m = /^(.*) \(([^,)]+)/.exec(rest)
    if (!m) return null
    mounts.push({ point: strip(m[1]!), type: m[2]!.trim() })
  }
  return { mounts }
}

/** The mount table of this machine, or null when it cannot be read. */
export function readMounts(o: { platform?: NodeJS.Platform; timeoutMs?: number } = {}): Promise<MountTable | null> {
  const platform = o.platform ?? process.platform
  if (platform === 'linux') return readFile('/proc/self/mountinfo', 'utf8').then(parseMountinfo, () => null)
  return new Promise((resolve) => {
    execFile('mount', [], { timeout: o.timeoutMs ?? WALK_BOUND_MS, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err) {
        resolve(null)
        return
      }
      resolve(parseMountOutput(String(stdout)))
    })
  })
}

const HANGING_FS = /^(fuse|fuse\..*|fuseblk|nfs.*|cifs|smb.*|9p|ceph|afs|ncpfs|afpfs|webdav|macfuse|osxfuse)$/

/** The type of the filesystem a path is on: the longest mount point at or above it. */
export function fsTypeOf(path: string, t: MountTable): string | null {
  let best: { point: string; type: string } | null = null
  for (const m of t.mounts) if (under(m.point, path) && (!best || m.point.length > best.point.length)) best = m
  return best?.type ?? null
}
export const hangingFs = (type: string | null): boolean => type !== null && HANGING_FS.test(type)
export const mountAtOrBelow = (path: string, t: MountTable): boolean => t.mounts.some((m) => m.point !== '/' && under(path, m.point))

// ---- the judge (R2, R3, R4) --------------------------------------------------

const E_CLASSES: ReadonlySet<FenceClass> = new Set(['credentials', 'silos', 'engine', 'agents', 'conduct', 'above'])

/** One asker's judge, built from the adapter's DoorView. String-only: it
 *  compares strings and reads only configured places (their canonical
 *  spellings). */
export class Judge {
  private rules: CompiledRule[]
  private stores: CompiledRule[]
  private secrets: CompiledRule[]
  private mine: string[][]
  private mineFlat: string[]
  private others: string[][]
  private ofMine: (f: string) => boolean
  private territories: string[][]
  private home: string[]
  private data: string[]
  private checkout: string[]
  private ownDirs: string[][]
  private named: { at: string[]; what: string }[]

  constructor(
    readonly view: DoorView,
    checkout: string,
    readonly deskAttended: boolean,
    compile: (t: TaggedRule) => CompiledRule | null = (t) => compileRule(t, view.canonical),
  ) {
    const canon = view.canonical
    const sp = (p: string): string[] => {
      const s = strip(p)
      const c = strip(canon(s))
      return c === s ? [s] : [s, c]
    }
    const lit = (cls: FenceClass, p: string): CompiledRule | null => compile({ rule: `Edit(/${p})`, cls })
    this.rules = [...view.rules.map((r) => compile(r)), ...view.extraDenies.map((p) => lit('conduct', p))].filter((r): r is CompiledRule => r !== null)
    this.stores = view.stores.map((p) => lit('engine', p)).filter((r): r is CompiledRule => r !== null)
    this.secrets = view.secretFiles.map((p) => lit('engine', p)).filter((r): r is CompiledRule => r !== null)
    const mine = view.agent.id === 'master' ? [] : territoriesOf(view.agent)
    this.mineFlat = mine
    this.mine = mine.map(sp)
    this.ofMine = ofMineTest(mine, canon)
    const others: string[] = []
    for (const a of view.agents) {
      if (a.id === view.agent.id) continue
      for (const t of territoriesOf(a)) {
        others.push(t)
        for (const w of view.worktreesOf(t)) others.push(strip(w))
      }
    }
    this.others = [...new Set(others)].filter((t) => !this.ofMine(t)).map(sp)
    const all = new Set<string>(mine)
    for (const a of view.agents) for (const t of territoriesOf(a)) all.add(t)
    this.territories = [...all].map(sp)
    this.home = sp(view.home)
    this.data = sp(view.dataDir)
    this.checkout = sp(checkout)
    this.ownDirs = view.ownDirs.map(sp)
    // the agent is named only for one of the asker's own projects: another
    // project's root (and whose it is) is never told to an asker
    const nameOf = (t: string): string => {
      if (!this.ofMine(t)) return 'a project folder'
      const a = view.agents.find((x) => territoriesOf(x).includes(t))
      return a ? `${a.name}'s project folder` : 'a project folder'
    }
    this.named = [
      { at: this.home, what: 'your home folder' },
      ...[...all].map((t) => ({ at: sp(t), what: nameOf(t) })),
      ...(view.projectsFolder ? [{ at: sp(view.projectsFolder), what: 'the Projects folder' }] : []),
      { at: this.checkout, what: 'Silos itself' },
      ...view.mustReachOwn.map((p) => ({
        at: sp(p),
        what: strip(p) === this.data[0] ? "Silos' data dir" : strip(p) === this.checkout[0] ? 'Silos itself' : "an engine's own dir",
      })),
    ]
  }

  private atOwnExact(p: string): boolean {
    return this.mine.some((s) => s.some((t) => under(t, p)))
  }
  private strictlyOwn(p: string): boolean {
    return this.mine.some((s) => s.some((t) => strictlyUnder(t, p)))
  }

  /** A rule of these classes hits p («or anything below» unless below:false);
   *  a `projects` rule on a path exactly the asker's own is read exactly (the
   *  case twin fenceFor itself declines to close). */
  private hit(p: string, classes: (c: FenceClass) => boolean, below = true): CompiledRule | null {
    const ownExact = this.atOwnExact(p)
    for (const r of this.rules) {
      if (!classes(r.cls)) continue
      if (ruleHits(r, p, { below, exact: r.cls === 'projects' && ownExact })) return r
    }
    return null
  }

  /** `projects` by the registry, not by emitted rules: at or below another
   *  agent's territory (archived included) or one of its worktrees, not the
   *  same project as one of the asker's — decided only for a path that is
   *  not exactly the asker's own (R2's case rule). */
  private ofOtherProject(p: string): boolean {
    if (this.atOwnExact(p)) return false
    return this.others.some((s) => s.some((t) => under(t, p)))
  }

  private storeHit(p: string, below = true): boolean {
    return [...this.stores, ...this.secrets].some((r) => ruleHits(r, p, { below })) || this.ownDirs.some((s) => s.some((d) => under(d, p)))
  }

  isPrivate(p: string): boolean {
    return this.hit(p, (c) => c === 'private') !== null
  }

  /** R2: strictly below one of the asker's territories, and no rule of its
   *  full fence hits it or anything below it. */
  ownR2(p: string): boolean {
    if (!this.strictlyOwn(p)) return false
    return this.hit(p, (c) => c !== 'shell') === null && !this.ofOtherProject(p)
  }

  /** R3 on one spelling of a final path — its string-only conditions.
   *  `trashed`: p is where a row's item was, judged for its Restore. That it
   *  was inside home or a project, and in the checkout the asker's own (the
   *  only way there), was judged when it was trashed: a folder setting
   *  changed since does not undo it. `own` false = that asker is gone. */
  final(p: string, trashed?: { own: boolean }): Verdict {
    if (!trashed) {
      const inHome = this.home.some((h) => under(h, p))
      if (!inHome && !this.territories.some((s) => s.some((t) => under(t, p)))) return never('outside')
    }
    for (const n of this.named) if (n.at.some((x) => under(p, x))) return never('holds', `holds ${n.what}`)
    if (this.data.some((d) => under(d, p))) return never('silos')
    const e = this.hit(p, (c) => E_CLASSES.has(c))
    if (e) return never(e.cls as NeverClass)
    if (this.storeHit(p)) return never('store')
    if (p.split('/').includes('.git')) return never('git')
    if (this.checkout.some((c) => under(c, p)) && !(trashed?.own ?? this.ownR2(p))) return never('checkout')
    const priv = this.isPrivate(p)
    if (this.hit(p, (c) => c === 'projects') || this.ofOtherProject(p)) return { v: 'ask', why: 'projects', private: priv }
    if (this.hit(p, (c) => c === 'notes')) return { v: 'ask', why: 'notes', private: priv }
    if (priv) return { v: 'ask', why: 'private', private: true }
    if (this.ownR2(p)) return { v: 'own' }
    return { v: 'ask', why: 'outside', private: false }
  }

  /** R4: is a prefix (or the final path) INSIDE a closed place? Only the
   *  at-or-below conditions: d, e, f, i (projects, private), b and h read for
   *  a prefix. Nothing is closed to the desk in a chat or console turn. */
  closedAt(x: string): null | { blind: true } | { never: Verdict } {
    if (this.deskAttended) return null
    if (this.data.some((d) => under(d, x))) return { never: never('silos') }
    const e = this.hit(x, (c) => E_CLASSES.has(c), false)
    if (e) return { never: never(e.cls as NeverClass) }
    if (this.storeHit(x, false)) return { never: never('store') }
    if (this.hit(x, (c) => c === 'projects' || c === 'private', false) || this.ofOtherProject(x)) return { blind: true }
    const near = (s: string[]): boolean => s.some((h) => under(h, x) || under(x, h))
    if (!near(this.home) && !this.territories.some(near)) return { never: never('outside') }
    if (this.checkout.some((c) => under(c, x)) && !this.mine.some((s) => s.some((t) => under(t, x)))) return { never: never('checkout') }
    return null
  }

  /** The territory words of a path (string-only): whose folder it is in. */
  where(p: string): string {
    if (this.strictlyOwn(p) || this.mine.some((s) => s.includes(p))) return 'in its own project'
    for (const a of this.view.agents) {
      if (a.id === this.view.agent.id) continue
      if (territoriesOf(a).some((t) => under(t, p))) return `in ${a.name}'s folder`
    }
    return 'outside its projects'
  }

  /** The asker's territories (exact), for the worktree check of rule g. */
  territoriesMine(): string[] {
    return this.mineFlat
  }
}

// ---- the walk (R6) ------------------------------------------------------------

export type WalkFail = 'ENOENT' | 'ENOTDIR' | 'ELOOP' | 'ENAMETOOLONG' | 'EACCES' | 'OTHER'
export type WalkOut =
  | { kind: 'closed'; at: string; rest: string[]; closed: { blind: true } | { never: Verdict } }
  | { kind: 'found'; c: string; st: BigIntStats }
  | { kind: 'fail'; code: WalkFail }

/** The async fs the walk reads through (a test records every call). */
export interface WalkFs {
  lstat(p: string): Promise<BigIntStats>
  readlink(p: string): Promise<string>
}
export const realWalkFs: WalkFs = {
  lstat: (p) => lstatAsync(p, { bigint: true }),
  readlink: (p) => readlinkAsync(p),
}

const failOf = (err: unknown): WalkFail => {
  const c = (err as NodeJS.ErrnoException)?.code
  return c === 'ENOENT' || c === 'ENOTDIR' || c === 'ELOOP' || c === 'ENAMETOOLONG' || c === 'EACCES' ? c : c === 'EPERM' ? 'EACCES' : 'OTHER'
}

/** From `/`, each component of L: the string first (closed → stop there,
 *  that name is never lstat'ed), then lstat; a link in the parent is read
 *  and its target walked from the real prefix (`..` pops the REAL prefix);
 *  the last name is lstat'ed and never followed. */
export async function walk(
  L: string,
  closedAt: ((x: string) => null | { blind: true } | { never: Verdict }) | null,
  fs: WalkFs = realWalkFs,
): Promise<WalkOut> {
  const comps = L.split('/').filter((c) => c !== '')
  let queue = comps.map((name, i) => ({ name, last: i === comps.length - 1 }))
  let real = '/'
  let links = 0
  while (queue.length > 0) {
    const { name, last } = queue.shift()!
    if (name === '.') continue
    if (name === '..') {
      real = dirname(real)
      continue
    }
    const cand = real === '/' ? `/${name}` : `${real}/${name}`
    const closed = closedAt?.(cand) ?? null
    if (closed) return { kind: 'closed', at: cand, rest: queue.map((q) => q.name), closed }
    let st: BigIntStats
    try {
      st = await fs.lstat(cand)
    } catch (err) {
      return { kind: 'fail', code: failOf(err) }
    }
    if (last) return { kind: 'found', c: cand, st }
    if (st.isSymbolicLink()) {
      if (++links > 40) return { kind: 'fail', code: 'ELOOP' }
      let target: string
      try {
        target = await fs.readlink(cand)
      } catch (err) {
        return { kind: 'fail', code: failOf(err) }
      }
      if (target.startsWith('/')) real = '/'
      queue = [
        ...target
          .split('/')
          .filter((c) => c !== '')
          .map((n) => ({ name: n, last: false })),
        ...queue,
      ]
      continue
    }
    if (!st.isDirectory()) return { kind: 'fail', code: 'ENOTDIR' }
    real = cand
  }
  return { kind: 'fail', code: 'ENOENT' }
}

// ---- answers ------------------------------------------------------------------

export interface Answer {
  code: number
  body: Record<string, unknown>
}
const answer = (code: number, body: Record<string, unknown>): Answer => ({ code, body })
const err = (code: number, error: string, extra: Record<string, unknown> = {}): Answer => answer(code, { error, ...extra })

const typeOf = (st: { isDirectory(): boolean; isSymbolicLink(): boolean }): 'file' | 'dir' | 'link' =>
  st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : 'file'
const pairOf = (st: BigIntStats): { dev: string; ino: string } => ({ dev: st.dev.toString(), ino: st.ino.toString() })
const samePair = (a: { dev: string; ino: string }, b: { dev: string; ino: string }): boolean => a.dev === b.dev && a.ino === b.ino

function rowId(now: number): string {
  const d = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
  return `${d}-${randomBytes(4).toString('hex')}`
}

// ---- seams (tests only) -------------------------------------------------------

/** The disk operations of a move and a restore — a test injects EXDEV,
 *  EPERM, EACCES or a racing swap here. Never changed in production. */
export const doorOps = {
  rename: renameSync,
  link: linkSync,
  symlink: symlinkSync,
  unlink: unlinkSync,
  mkdir: (p: string): void => {
    mkdirSync(p, { mode: 0o700 })
  },
  rmdir: rmdirSync,
  lstat: (p: string): BigIntStats => lstatSync(p, { bigint: true }),
  readlink: (p: string): string => readlinkSync(p),
}
export const doorHooks: {
  /** after a directory's first scan resolves (R7 step 2's await) — where a racing swap lands */
  afterFirstScan: ((c: string) => void | Promise<void>) | null
  /** right before the rename (inside the synchronous stretch) */
  beforeRename: ((c: string) => void) | null
  /** after the rename, before the arrival is checked */
  afterRename: ((arrival: string) => void) | null
} = { afterFirstScan: null, beforeRename: null, afterRename: null }

const errno = (e: unknown): string | undefined => (e as NodeJS.ErrnoException)?.code

// ---- the door -----------------------------------------------------------------

const JUDGE_TTL_MS = 10_000

/** What a Judge is built from, as one string: a cached Judge is reused only
 *  while this says the same. */
function fingerprint(v: DoorView): string {
  const agents = v.agents.map(
    (a) =>
      `${a.id}|${a.name}|${a.archived ? 1 : 0}|${territoriesOf(a).join(',')}|${territoriesOf(a)
        .flatMap((t) => v.worktreesOf(t))
        .join(',')}`,
  )
  return [
    v.agent.id,
    v.home,
    v.dataDir,
    v.projectsFolder ?? '',
    v.rules.map((r) => `${r.cls}:${r.rule}`).join('\n'),
    v.extraDenies.join('\n'),
    v.stores.join('\n'),
    v.secretFiles.join('\n'),
    v.ownDirs.join('\n'),
    v.mustReachOwn.join('\n'),
    v.privatePaths.join('\n'),
    agents.join('\n'),
  ].join('\0')
}

export type InsideAnswer = Map<string, { count: number; sessions: string[] }> | null | 'unsupported'

export interface TrashDoorDeps {
  dataDir: string
  /** the Silos checkout (territory.ts SILOS_CHECKOUT) */
  checkout: string
  /** the adapter's reading (territory.ts makeTerritory().doorView) */
  view(asker: string | Agent): DoorView | null
  registry: { get(id: string): Agent | null }
  proposals: ProposalsStore
  files: TrashFiles
  requests: TrashRequests
  /** ProcessRecords.inside(dirs, { requireComplete: true }) */
  inside(dirs: string[]): Promise<InsideAnswer>
  mounts?(): Promise<MountTable | null>
  du?: DuRun
  walkFs?: WalkFs
  now?: () => number
  boundMs?: number
  platform?: NodeJS.Platform
  log?: (line: string) => void
  /** every agent, archived included (the row's words) */
  agents(): Agent[]
  /** the private paths, absolute (the row's «a private path») */
  privatePaths(): string[]
  /** the folder key of a conversation Silos knows (its door on the list) */
  sessionFolderOf?: (sessionId: string) => string | null
}

interface MoveMeta {
  by: string
  how: TrashHow
  reason: string
  session?: string
  run?: string
  proposal?: string
  askerSession?: string
}
type MoveResult = { moved: TrashRow } | { kept: TrashRow; answer: Answer } | { answer: Answer }

export class TrashDoor {
  private slots = new Map<string, Promise<unknown>>()
  private notes = new Map<string, 'missing' | 'unresolvable'>()
  private readonly now: () => number
  private readonly bound: number
  private readonly platform: NodeJS.Platform
  private readonly walkFs: WalkFs

  constructor(private d: TrashDoorDeps) {
    this.now = d.now ?? (() => Date.now())
    this.bound = d.boundMs ?? WALK_BOUND_MS
    this.platform = d.platform ?? process.platform
    this.walkFs = d.walkFs ?? realWalkFs
    // an entry goes when its proposal is settled (expiry, tainted audit,
    // withdrawal included)
    d.proposals.onSettled((p) => {
      if (p.kind === 'trash') {
        this.d.requests.drop(p.id)
        this.notes.delete(p.id)
      }
    })
  }

  private mounts(): Promise<MountTable | null> {
    return this.d.mounts ? this.d.mounts() : readMounts({ platform: this.platform })
  }

  // the compiled rules (by class and rule string) and one Judge per asker,
  // kept while what the judge is built from says the same (its fingerprint:
  // the rules, the places, the registry, the private paths, the worktrees)
  // and dropped every JUDGE_TTL_MS so a link that changed on disk is read
  // again
  private compiled = new Map<string, CompiledRule | null>()
  private judges = new Map<string, { key: string; judge: Judge }>()
  private cachedAt = 0
  /** How many Judges were built (a test reads it: one per asker while nothing changes). */
  judgesBuilt = 0

  private judgeFor(asker: Agent, deskAttended: boolean): Judge | null {
    const view = this.d.view(asker)
    if (!view) return null
    const now = Date.now()
    if (now - this.cachedAt > JUDGE_TTL_MS) {
      this.compiled.clear()
      this.judges.clear()
      this.cachedAt = now
    }
    const key = fingerprint(view)
    const slot = `${asker.id}\0${deskAttended ? 1 : 0}`
    const hit = this.judges.get(slot)
    if (hit && hit.key === key) return hit.judge
    const compile = (t: TaggedRule): CompiledRule | null => {
      const k = `${t.cls}\0${t.rule}`
      if (!this.compiled.has(k)) this.compiled.set(k, compileRule(t, view.canonical))
      return this.compiled.get(k)!
    }
    const judge = new Judge(view, this.d.checkout, deskAttended, compile)
    this.judgesBuilt++
    this.judges.set(slot, { key, judge })
    return judge
  }

  /** One walk in flight per key, freed when the call SETTLES (not when the
   *  bound fires); a late result is discarded. */
  private async slotted<T>(key: string, fn: () => Promise<T>): Promise<{ value: T } | { busy: true } | { slow: true }> {
    if (this.slots.has(key)) return { busy: true }
    const run = fn()
    const held = run
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (this.slots.get(key) === held) this.slots.delete(key)
      })
    this.slots.set(key, held)
    let timer: NodeJS.Timeout | undefined
    const slow = new Promise<{ slow: true }>((resolve) => {
      timer = setTimeout(() => resolve({ slow: true }), this.bound)
    })
    try {
      return await Promise.race([run.then((value) => ({ value })), slow])
    } finally {
      clearTimeout(timer)
    }
  }

  // ---- R3 on a resolved C: the disk-reading conditions (own ground only) ----

  private async diskVerdict(judge: Judge, c: string, st: BigIntStats, mounts: MountTable | null): Promise<Verdict | Answer> {
    if (st.isDirectory()) {
      if (mounts === null) return err(409, CANNOT_TELL_MOUNTS)
      if (mountAtOrBelow(c, mounts)) return never('mount')
      // rule g: a directory whose top holds a `.git` FILE
      try {
        const g = await lstatAsync(join(c, '.git'))
        if (g.isFile()) {
          const text = await readFile(join(c, '.git'), 'utf8').catch(() => '')
          const to = /^gitdir:\s*(.*)$/m.exec(text)?.[1] ?? ''
          if (/\/\.git\/modules\//.test(to)) return never('submodule')
          return never('worktree')
        }
      } catch {
        /* no .git: nothing to say */
      }
      // or it is, or holds, a worktree root git lists for the asker's territories
      for (const t of judge.territoriesMine()) for (const w of gitWorktreesOf(t)) if (under(c, strip(w))) return never('worktree')
    }
    return { v: 'own' }
  }

  // ---- POST /api/trash -----------------------------------------------------

  async ask(asker: Agent, turn: LiveTurn | undefined, body: unknown): Promise<Answer> {
    const b = (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as { path?: unknown; reason?: unknown }
    const n = normaliseAsked(b.path)
    if ('error' in n) return err(400, n.error)
    const r = proposalReason(b.reason)
    if ('error' in r) return err(400, r.error)
    const L = n.path
    const deskAttended = asker.id === 'master' && turn !== undefined && !turn.unattended
    const judge = this.judgeFor(asker, deskAttended)
    if (!judge) return err(403, 'unknown agent')
    const meta: MoveMeta = {
      by: asker.id,
      how: 'own',
      reason: r.reason,
      ...(turn?.sessionId ? { session: turn.sessionId, askerSession: turn.sessionId } : {}),
      ...(turn?.unattended ? { run: runOfTurn(turn) } : {}),
    }
    // L is judged on its string alone, before any disk read
    const vL = judge.final(L)
    if (vL.v === 'never') return err(403, neverError(vL), { never: vL.cls })
    // If L's string is closed, the answer is that of the closed place: not walked
    if (!deskAttended) {
      const parts = L.split('/').filter(Boolean)
      for (let i = 1; i <= parts.length; i++) {
        const x = `/${parts.slice(0, i).join('/')}`
        const closed = judge.closedAt(x)
        if (closed) return this.fixed(asker, turn, judge, L, x, parts.slice(i), closed, meta)
      }
    }
    const w = await this.slotted(`asker:${asker.id}`, () => walk(L, deskAttended ? null : (x) => judge.closedAt(x), this.walkFs))
    if ('busy' in w) return err(409, BUSY_ERROR)
    if ('slow' in w) return err(409, SLOW_ERROR)
    const out = w.value
    if (out.kind === 'closed') return this.fixed(asker, turn, judge, L, out.at, out.rest, out.closed, meta)
    if (out.kind === 'fail') return this.walkFail(out.code)
    return this.judgeAndAct(asker, turn, judge, L, vL, out.c, out.st, meta, deskAttended)
  }

  private walkFail(code: WalkFail): Answer {
    if (code === 'ENOENT' || code === 'ENOTDIR') return err(404, MISSING_ERROR)
    if (code === 'ELOOP' || code === 'ENAMETOOLONG') return err(400, LOOP_ERROR)
    if (code === 'EACCES') return err(403, UNREADABLE_ERROR)
    return err(409, SLOW_ERROR)
  }

  /** Once a prefix is closed the answer is fixed: a string-only never on
   *  the path (the real prefix + the lexical rest) → its 403; else blind
   *  pending for projects and private; else the closed class's 403. */
  private fixed(
    asker: Agent,
    turn: LiveTurn | undefined,
    judge: Judge,
    L: string,
    at: string,
    rest: string[],
    closed: { blind: true } | { never: Verdict },
    meta: MoveMeta,
  ): Answer {
    const p = strip(posix.normalize(posix.join(at, ...rest)))
    const v = judge.final(p)
    if (v.v === 'never') return err(403, neverError(v), { never: v.cls })
    if ('blind' in closed) return this.pending(asker, turn, L, { asked: L, state: 'unresolved' }, meta.reason)
    const nv = closed.never as Extract<Verdict, { v: 'never' }>
    return err(403, neverError(nv), { never: nv.cls })
  }

  private async judgeAndAct(
    asker: Agent,
    turn: LiveTurn | undefined,
    judge: Judge,
    L: string,
    vL: Verdict,
    c: string,
    st: BigIntStats,
    meta: MoveMeta,
    deskAttended: boolean,
  ): Promise<Answer> {
    const mounts = await this.mounts()
    let v = stricter(vL, judge.final(c))
    if (v.v === 'never') return err(403, neverError(v), { never: v.cls })
    // R8: a filesystem that can hang the server — refused before anything
    // else touches it (the move's step 0 says it again)
    if (mounts !== null && (hangingFs(fsTypeOf(dirname(c), mounts)) || (st.isDirectory() && hangingFs(fsTypeOf(c, mounts))))) return err(403, NETWORK_FS)
    const dv = await this.diskVerdict(judge, c, st, mounts)
    if ('code' in dv) return dv
    v = stricter(v, dv)
    if (v.v === 'never') return err(403, neverError(v), { never: v.cls })
    const entry: TrashRequest = { asked: L, state: 'resolved', c, type: typeOf(st), ...pairOf(st) }
    if (v.v === 'ask' && !(deskAttended && !v.private)) return this.pending(asker, turn, c, entry, meta.reason)
    // own, or the desk's ask in a chat or console turn
    const how: TrashHow = v.v === 'own' ? 'own' : 'desk'
    if (this.d.files.countOwn(asker.id) >= ROW_CAP) return err(429, ROW_CAP_ERROR)
    const res = await this.move(asker, c, st, { ...meta, how }, mounts, deskAttended)
    if ('moved' in res)
      return answer(200, {
        moved: { id: res.moved.id, path: res.moved.path, type: res.moved.type, keptUntil: new Date(this.now() + TRASH_KEEP_MS).toISOString() },
      })
    return res.answer
  }

  /** A request outside: a proposal of kind `trash`. The cap of 3 pending is
   *  checked BEFORE the twin, for every trash request (R4). */
  private pending(asker: Agent, turn: LiveTurn | undefined, inputPath: string, entry: TrashRequest, reason: string): Answer {
    const P = this.d.proposals
    if (P.pendingCount(asker.id) >= PROPOSALS_PENDING_MAX) return err(429, PENDING_MAX_ERROR(PROPOSALS_PENDING_MAX))
    const input = { path: inputPath }
    const twin = P.pendingTwin(asker.id, 'trash', inputHashOf(input))
    if (twin) return answer(200, { pending: { id: twin.id, expiresAt: twin.expiresAt } })
    const run = turn && turn.unattended ? runOfTurn(turn) : undefined
    const p = P.add({
      by: asker.id,
      kind: 'trash',
      reason,
      input,
      ...(run !== undefined ? { run } : {}),
      ...(turn?.sessionId !== undefined ? { session: turn.sessionId } : {}),
    })
    this.d.requests.set(p.id, entry)
    return answer(201, { pending: { id: p.id, expiresAt: p.expiresAt } })
  }

  // ---- R7: the pinned move ------------------------------------------------

  /** <real dataDir>/trash/files — `trash` is never followed: pinned
   *  O_NOFOLLOW and checked to be the real data dir's own entry (a link
   *  planted there fails the pin), and the bucket is made inside the pin. */
  private filesDir(): string {
    const trash = join(realpathSync(this.d.dataDir), 'trash')
    try {
      mkdirSync(trash, { mode: 0o700 })
    } catch (e) {
      if (errno(e) !== 'EEXIST') throw e
    }
    const p = pin(trash)
    if (p === null) throw new Error('no trash')
    try {
      try {
        doorOps.mkdir(p.at(TRASH_FILES_BUCKET))
      } catch (e) {
        if (errno(e) !== 'EEXIST') throw e
      }
    } finally {
      p.close()
    }
    return join(trash, TRASH_FILES_BUCKET)
  }

  private insideWords(scan: InsideAnswer, dir: string, askerSession?: string): string | null {
    if (scan === 'unsupported') return null
    if (scan === null) return CANNOT_TELL_INSIDE
    const e = scan.get(dir)
    if (!e || e.count === 0) return null
    return askerSession !== undefined && e.sessions.includes(askerSession) ? OWN_SHELL_INSIDE : BUSY_INSIDE
  }

  private async move(asker: Agent, c: string, walkSt: BigIntStats, meta: MoveMeta, mounts: MountTable | null, deskAttended: boolean): Promise<MoveResult> {
    const parent = dirname(c)
    const name = basename(c)
    const isDir = walkSt.isDirectory()
    // 0. the filesystem-type refusal, before any synchronous call — read from
    // the mount table, never by touching the path
    if (mounts !== null && (hangingFs(fsTypeOf(parent, mounts)) || (isDir && hangingFs(fsTypeOf(c, mounts))))) return { answer: err(403, NETWORK_FS) }
    if (mounts === null && isDir) return { answer: err(409, CANNOT_TELL_MOUNTS) }
    // 1. pin the canonical parent
    let src: Pinned | null
    try {
      src = pin(parent)
    } catch {
      return { answer: err(409, CHANGED_WHILE_MOVING) }
    }
    if (src === null) return { answer: err(409, CHANGED_WHILE_MOVING) }
    try {
      // 2. lstat the name through the fd; for a directory, mounts and the first scan
      let st: BigIntStats
      try {
        st = doorOps.lstat(src.at(name))
      } catch {
        return { answer: err(409, CHANGED_WHILE_MOVING) }
      }
      const pair = pairOf(st)
      if (!samePair(pair, pairOf(walkSt))) return { answer: err(409, CHANGED_WHILE_MOVING) }
      const type = typeOf(st)
      // R8: a database split from its journal
      if (type !== 'dir') {
        const has = (n: string): boolean => {
          try {
            doorOps.lstat(src!.at(n))
            return true
          } catch {
            return false
          }
        }
        const base = /^(.*)-(wal|shm|journal)$/.exec(name)?.[1]
        if (['-wal', '-shm', '-journal'].some((s) => has(`${name}${s}`)) || (base !== undefined && base !== '' && has(base)))
          return { answer: err(409, LIVE_DB) }
      }
      if (type === 'dir') {
        const scan = await this.d.inside([c])
        const words = this.insideWords(scan, c, meta.askerSession)
        if (words) return { answer: err(409, words) }
        await doorHooks.afterFirstScan?.(c)
      }
      // 3. after the await: the pin, the name, the synchronous R3 again
      try {
        src.verify()
      } catch {
        return { answer: err(409, CHANGED_WHILE_MOVING) }
      }
      let st2: BigIntStats
      try {
        st2 = doorOps.lstat(src.at(name))
      } catch {
        return { answer: err(409, CHANGED_WHILE_MOVING) }
      }
      if (!samePair(pairOf(st2), pair)) return { answer: err(409, CHANGED_WHILE_MOVING) }
      const again = this.judgeFor(asker, deskAttended)
      if (!again) return { answer: err(409, CHANGED_WHILE_MOVING) }
      const v = again.final(c)
      if (v.v === 'never') return { answer: err(409, neverError(v), { never: v.cls }) }
      if (meta.how === 'own' && v.v !== 'own') return { answer: err(409, CHANGED_WHILE_MOVING) }
      if (meta.how === 'desk' && (v.v !== 'ask' || v.private)) return { answer: err(409, CHANGED_WHILE_MOVING) }
      // 4. the row, `moving`, before anything moves
      const id = rowId(this.now())
      const row: TrashRow = {
        id,
        path: c,
        name,
        type,
        ...pair,
        by: meta.by,
        at: new Date(this.now()).toISOString(),
        ...(meta.session !== undefined ? { session: meta.session } : {}),
        ...(meta.run !== undefined ? { run: meta.run } : {}),
        how: meta.how,
        ...(meta.proposal !== undefined ? { proposal: meta.proposal } : {}),
        reason: meta.reason,
        state: 'moving',
      }
      this.d.files.put(row)
      // 5. the bucket (the purge removes one it emptied), the container, the rename
      let files: Pinned | null = null
      let box: Pinned | null = null
      const container = (): string => join(files!.dir, id)
      const undo = (): void => {
        try {
          if (box) doorOps.rmdir(container())
        } catch {
          /* not empty: nothing moved there, the boot drops it */
        }
        this.d.files.drop(id)
      }
      try {
        try {
          const fdir = this.filesDir()
          files = pin(fdir)
          if (!files) throw new Error('no bucket')
          doorOps.mkdir(files.at(id))
          box = pin(join(fdir, id))
          if (!box) throw new Error('no container')
        } catch (e) {
          undo()
          return { answer: err(409, `Silos could not make its place in the trash (${errno(e) ?? 'error'})`) }
        }
        doorHooks.beforeRename?.(c)
        try {
          doorOps.rename(src.at(name), box.at(name))
        } catch (e) {
          undo()
          const code = errno(e)
          if (code === 'EXDEV') return { answer: err(403, OTHER_DISK) }
          return { answer: err(409, `the disk refused the move (${code ?? 'error'}): ${plainRefusal(code)}`) }
        }
        doorHooks.afterRename?.(join(container(), name))
        // 6. the arrival: another inode → one write, then send it back
        let arr: BigIntStats | null = null
        try {
          arr = doorOps.lstat(box.at(name))
        } catch {
          arr = null
        }
        if (arr === null || !samePair(pairOf(arr), pair)) {
          const changed: TrashRow = { ...row, ...(arr ? pairOf(arr) : {}), changed: true, state: 'restoring' }
          this.d.files.put(changed)
          return this.sendBack(changed, CHANGED_WHILE_MOVING, meta.how === 'approved')
        }
        // 7. a directory: the second scan, on the arrival path
        if (type === 'dir') {
          const arrival = join(container(), name)
          const scan = await this.d.inside([arrival])
          const words = scan === null ? CANNOT_TELL_INSIDE : this.insideWords(scan, arrival, meta.askerSession)
          if (words) return this.sendBack({ ...row, state: 'restoring' }, words, false)
        }
        // 8. moved
        const done: TrashRow = { ...row, state: 'moved' }
        this.d.files.put(done)
        return { moved: done }
      } finally {
        box?.close()
        files?.close()
      }
    } finally {
      src.close()
    }
  }

  /** R12's placement, nothing else: back in place (row and container gone)
   *  or kept in the trash (row `moved`). Ends in 409 either way. */
  private sendBack(row: TrashRow, why: string, onAccept: boolean): MoveResult {
    const placed = this.place({ ...row, state: 'restoring' })
    if (placed.ok) return { answer: err(409, why) }
    const kept = this.d.files.get(row.id) ?? { ...row, state: 'moved' as const }
    const words = row.changed && onAccept ? `${NOT_APPROVED_FILE} — ${KEPT_IN_TRASH}` : `${why} — ${KEPT_IN_TRASH}`
    return { kept, answer: err(409, words, { kept: true }) }
  }

  /** The no-replace placement of a row's item at its original name. On
   *  success the row and the empty container go; on «taken» or a refusal
   *  the row is `moved` again (the item stays in the trash). */
  private place(row: TrashRow): { ok: true } | { ok: false; code: number; error: string } {
    const container = this.d.files.containerOf(row.id)
    const item = join(container, row.name)
    const dst = row.path
    const back = (code: number, error: string): { ok: false; code: number; error: string } => {
      const { holder: _h, ...rest } = row
      this.d.files.put({ ...rest, state: 'moved' })
      return { ok: false, code, error }
    }
    let dpin: Pinned | null
    try {
      dpin = pin(dirname(dst))
    } catch {
      dpin = null
    }
    if (dpin === null) return back(409, FOLDER_GONE)
    try {
      this.d.files.put({ ...row, state: 'restoring' })
      const at = dpin.at(basename(dst))
      if (row.type !== 'dir') {
        try {
          if (row.type === 'link' && this.platform !== 'linux') doorOps.symlink(doorOps.readlink(item), at)
          else doorOps.link(item, at)
        } catch (e) {
          const code = errno(e)
          if (code === 'EEXIST') return back(409, SOMETHING_THERE)
          if (code === 'EXDEV') return back(403, PLACE_ON_OTHER_DISK)
          if (code === 'EPERM') return back(409, BY_HAND)
          return back(409, `the disk refused it (${code ?? 'error'})`)
        }
        try {
          doorOps.unlink(item)
        } catch {
          /* the boot finds it at both names */
        }
      } else {
        try {
          doorOps.mkdir(at)
        } catch (e) {
          const code = errno(e)
          if (code === 'EEXIST') return back(409, SOMETHING_THERE)
          return back(409, `the disk refused it (${code ?? 'error'})`)
        }
        const h = doorOps.lstat(at)
        const withHolder: TrashRow = { ...row, state: 'restoring', holder: pairOf(h) }
        this.d.files.put(withHolder)
        try {
          doorOps.rename(item, at)
        } catch (e) {
          const code = errno(e)
          if (code === 'ENOTEMPTY' || code === 'EEXIST') return back(409, SOMETHING_THERE)
          if (code === 'EXDEV') {
            try {
              doorOps.rmdir(at)
            } catch {
              /* left as it is */
            }
            return back(403, PLACE_ON_OTHER_DISK)
          }
          try {
            doorOps.rmdir(at)
          } catch {
            /* left as it is */
          }
          return back(409, `the disk refused it (${code ?? 'error'})`)
        }
      }
      try {
        doorOps.rmdir(container)
      } catch {
        /* not empty: the purge takes it */
      }
      this.d.files.drop(row.id)
      return { ok: true }
    } finally {
      dpin.close()
    }
  }

  // ---- the owner's resolve (R4, R5.3) ----------------------------------------

  /** Walks L as the owner (nothing closed), under the owner's own bound and
   *  slot. Every failure leaves the entry `unresolved`. */
  async ownerResolve(id: string): Promise<{ entry: TrashRequest | null; note?: 'missing' | 'unresolvable' }> {
    const p = this.d.proposals.get(id)
    if (!p || p.kind !== 'trash') return { entry: null }
    const entry = this.d.requests.get(id) ?? { asked: String(p.input.path), state: 'unresolved' as const }
    if (entry.state === 'resolved') return { entry }
    const w = await this.slotted('owner', () => walk(entry.asked, null, this.walkFs))
    let note: 'missing' | 'unresolvable' = 'unresolvable'
    if ('value' in w && w.value.kind === 'found') {
      const cur = this.d.proposals.get(id)
      if (!cur || cur.state !== 'pending') return { entry: null }
      const resolved: TrashRequest = { asked: entry.asked, state: 'resolved', c: w.value.c, type: typeOf(w.value.st), ...pairOf(w.value.st) }
      this.d.requests.set(id, resolved)
      this.notes.delete(id)
      return { entry: resolved }
    }
    if ('value' in w && w.value.kind === 'fail' && (w.value.code === 'ENOENT' || w.value.code === 'ENOTDIR')) note = 'missing'
    if (this.d.proposals.get(id)?.state === 'pending') this.notes.set(id, note)
    return { entry, note }
  }

  /** The sheet: resolves an unresolved entry and measures the size. */
  async sheet(id: string): Promise<Answer> {
    const p = this.d.proposals.get(id)
    if (!p || p.kind !== 'trash') return err(404, 'request not found')
    const r = await this.ownerResolve(id)
    const words = this.words(p)
    let size: number | null = null
    if (r.entry?.state === 'resolved' && r.entry.c && this.d.du) size = await this.d.du([r.entry.c]).catch(() => null)
    return answer(200, { trash: { ...words, ...(r.entry?.state === 'resolved' ? { size } : {}) } })
  }

  /** What the row and the sheet say of a trash request — string-only, never
   *  a disk read (composing Needs you never resolves a request). */
  words(p: Proposal): TrashWords {
    const entry = this.d.requests.get(p.id) ?? { asked: String(p.input.path), state: 'unresolved' as const }
    const shown = entry.state === 'resolved' && entry.c ? entry.c : entry.asked
    const { isPrivate, where } = this.light(p.by)
    const priv = isPrivate(entry.asked) || (entry.c ? isPrivate(entry.c) : false)
    const note = this.notes.get(p.id)
    return {
      path: shown,
      asked: entry.asked,
      ...(entry.state === 'resolved' && entry.c !== entry.asked ? { askedAs: entry.asked } : {}),
      resolved: entry.state === 'resolved',
      ...(entry.state === 'resolved' ? { c: entry.c!, type: entry.type! } : {}),
      private: priv,
      where: where(shown),
      ...(entry.state === 'unresolved' && note === 'missing'
        ? { note: MISSING_ERROR }
        : entry.state === 'unresolved' && note
          ? { note: COULD_NOT_RESOLVE }
          : {}),
    }
  }

  /** The row's two string facts from the private paths and the registry
   *  alone (the fence's private rule: a private path at, below or above the
   *  path, unless it is the same project as one of the asker's folders;
   *  folded like the engine reads it). */
  private light(by: string): { isPrivate: (x: string) => boolean; where: (x: string) => string } {
    const agents = this.d.agents()
    const asker = agents.find((a) => a.id === by)
    const mine = asker && asker.id !== 'master' ? territoriesOf(asker) : []
    const fold = (x: string): string => x.normalize('NFC').toLowerCase()
    const privs = this.d
      .privatePaths()
      .map(strip)
      .filter((pp) => pp.startsWith('/') && !mine.some((t) => t === pp || sameProject(t, pp)))
    return {
      isPrivate: (x) => privs.some((pp) => under(fold(pp), fold(x)) || under(fold(x), fold(pp))),
      where: (x) => {
        if (mine.some((t) => under(t, x))) return 'in its own project'
        const a = agents.find((o) => o.id !== by && territoriesOf(o).some((t) => under(t, x)))
        return a ? `in ${a.name}'s folder` : 'outside its projects'
      },
    }
  }

  // ---- Accept and Dismiss of a trash proposal (routes/proposals.ts) -----------

  /** R5.8 at runtime: a pending trash proposal a `moved` row already names
   *  (the move happened, the settle did not) is settled now. */
  settleIfMoved(p: Proposal, token?: string): Answer | null {
    const row = this.d.files.byProposal(p.id)
    if (!row || row.state !== 'moved') return null
    this.d.proposals.settle(p.id, 'accepted', 'owner', row.id, token)
    return err(409, ALREADY_MOVED_ERROR)
  }

  async accept(p: Proposal, body: { c?: unknown }): Promise<Answer> {
    const P = this.d.proposals
    const token = P.begin(p.id)
    if (token === null) return err(409, P.held(p.id) ? 'an accept of it is already running' : `already ${P.get(p.id)?.state ?? 'gone'}`)
    try {
      const moved = this.settleIfMoved(p, token)
      if (moved) return moved
      let entry = this.d.requests.get(p.id) ?? { asked: String(p.input.path), state: 'unresolved' as const }
      if (entry.state === 'unresolved') {
        await this.ownerResolve(p.id)
        return err(409, CHECKED_ERROR)
      }
      if (typeof body.c !== 'string') return err(409, NO_C_ERROR)
      if (body.c !== entry.c) return err(409, CHANGED_ERROR)
      const agent = this.d.registry.get(p.by)
      if (!agent || agent.archived) return err(409, `${agent?.name ?? p.by} is ${agent ? 'archived' : 'gone'} — there is no agent to accept this for`)
      // walk L again (as the owner: nothing closed), under the owner's slot
      const w = await this.slotted('owner', () => walk(entry.asked, null, this.walkFs))
      if (!('value' in w)) return err(409, 'busy' in w ? BUSY_ERROR : SLOW_ERROR)
      if (w.value.kind !== 'found') return err(409, CHANGED_ERROR)
      const { c, st } = w.value
      if (c !== entry.c || typeOf(st) !== entry.type || !samePair(pairOf(st), { dev: entry.dev!, ino: entry.ino! })) return err(409, CHANGED_ERROR)
      // judged again from scratch, the asker as it is today
      const judge = this.judgeFor(agent, false)
      if (!judge) return err(409, CHANGED_ERROR)
      const mounts = await this.mounts()
      let v = stricter(judge.final(entry.asked), judge.final(c))
      if (v.v !== 'never' && mounts !== null && (hangingFs(fsTypeOf(dirname(c), mounts)) || (st.isDirectory() && hangingFs(fsTypeOf(c, mounts)))))
        return err(403, NETWORK_FS)
      if (v.v !== 'never') {
        const dv = await this.diskVerdict(judge, c, st, mounts)
        if ('code' in dv) return dv
        v = stricter(v, dv)
      }
      if (v.v === 'never') return err(409, neverError(v), { never: v.cls })
      entry = this.d.requests.get(p.id) ?? entry
      const res = await this.move(
        agent,
        c,
        st,
        {
          by: p.by,
          how: 'approved',
          reason: p.reason,
          ...(p.session !== undefined ? { session: p.session } : {}),
          ...(p.run !== undefined ? { run: p.run } : {}),
          proposal: p.id,
        },
        mounts,
        false,
      )
      if ('moved' in res) {
        const s = P.settle(p.id, 'accepted', 'owner', res.moved.id, token)
        return answer(200, { trashed: res.moved, proposal: s.ok ? s.proposal : P.get(p.id) })
      }
      if ('kept' in res) {
        P.settle(p.id, 'accepted', 'owner', res.kept.id, token)
        return res.answer
      }
      return res.answer
    } finally {
      P.release(p.id, token)
    }
  }

  // ---- GET /api/trash/requests/:id -----------------------------------------

  requestState(id: string, askerId: string | undefined): Answer {
    const p = this.d.proposals.get(id)
    if (p && p.kind === 'trash') {
      if (askerId !== undefined && p.by !== askerId) return err(404, NO_LONGER_KEPT)
      if (p.state === 'dismissed') {
        const result = p.decidedBy === p.by ? 'withdrawn' : p.decidedBy === 'silos' && p.result === TAINTED_RESULT ? 'tainted' : p.result
        return answer(200, { state: 'dismissed', ...(result !== undefined ? { result } : {}) })
      }
      return answer(200, { state: p.state })
    }
    const row = this.d.files.byProposal(id)
    if (row && (askerId === undefined || row.by === askerId)) return answer(200, { state: 'accepted' })
    return err(404, NO_LONGER_KEPT)
  }

  // ---- the owner's list and Restore (R12) ---------------------------------------

  list(): Array<TrashRow & { keptUntil: string; byName: string; sessionFolder?: string }> {
    return this.d.files.live().map((r) => {
      let ctime = Date.parse(r.at)
      try {
        ctime = Number(lstatSync(this.d.files.containerOf(r.id), { bigint: true }).ctimeMs)
      } catch {
        /* gone meanwhile */
      }
      const folder = r.session ? (this.d.sessionFolderOf?.(r.session) ?? null) : null
      return {
        ...r,
        keptUntil: new Date(ctime + TRASH_KEEP_MS).toISOString(),
        byName: this.d.registry.get(r.by)?.name ?? r.by,
        ...(folder ? { sessionFolder: folder } : {}),
      }
    })
  }

  /** The destination's FS type is read (async) BEFORE the synchronous
   *  restore; then the whole restore runs with no await. */
  async restore(id: string): Promise<Answer> {
    const mounts = await this.mounts()
    return this.restoreSync(id, mounts)
  }

  private restoreSync(id: string, mounts: MountTable | null): Answer {
    // live: a row whose purge started has no container, and is gone
    const row = this.d.files.live().find((r) => r.id === id)
    if (!row) return err(404, 'not in the trash')
    const container = this.d.files.containerOf(id)
    const item = join(container, row.name)
    let st: BigIntStats
    try {
      st = doorOps.lstat(item)
    } catch {
      return err(409, NOT_WHAT_TRASHED)
    }
    if (!samePair(pairOf(st), row)) return err(409, NOT_WHAT_TRASHED)
    // it stays in the trash: every answer says why, and where it is
    const stays = (code: number, why: string, extra: Record<string, unknown> = {}): Answer => err(code, `${why} — it is at ${item}`, extra)
    // the destination, judged as what was trashed from there (no «own» when
    // the asker is gone)
    const asker = this.d.registry.get(row.by)
    const judge = this.judgeFor(asker ?? ({ id: row.by, name: row.by, folder: null } as unknown as Agent), false)
    if (!judge) return err(409, NOT_WHAT_TRASHED)
    const v = judge.final(row.path, { own: asker !== null })
    if (v.v === 'never') {
      if (v.cls === 'checkout' && !asker) return stays(409, ASKER_GONE)
      return stays(409, NOT_BACK(v.words), { never: v.cls })
    }
    if (mounts !== null && hangingFs(fsTypeOf(dirname(row.path), mounts))) return stays(403, PLACE_ON_NETWORK_FS)
    let dpin: Pinned | null
    try {
      dpin = pin(dirname(row.path))
    } catch {
      dpin = null
    }
    if (dpin === null) {
      const holderRow = this.d.files.live().find((r) => r.id !== row.id && under(r.path, dirname(row.path)))
      return stays(409, holderRow ? `${FOLDER_GONE} (${holderRow.path}, trashed ${holderRow.at})` : FOLDER_GONE, holderRow ? { holds: holderRow.id } : {})
    }
    try {
      try {
        doorOps.lstat(dpin.at(basename(row.path)))
        return stays(409, SOMETHING_THERE)
      } catch (e) {
        if (errno(e) !== 'ENOENT') return stays(409, SOMETHING_THERE)
      }
    } finally {
      dpin.close()
    }
    const placed = this.place(row)
    if (!placed.ok) return stays(placed.code, placed.error)
    return answer(200, { restored: { id, path: row.path } })
  }

  // ---- boot (R5.8, R5.9, R11, R12) -----------------------------------------------

  /** Runs before the resident starts and before the first purge. */
  async boot(): Promise<void> {
    const log = this.d.log ?? ((l: string) => console.log(l))
    for (const row of this.d.files.all()) {
      const container = this.d.files.containerOf(row.id)
      const item = join(container, row.name)
      const lst = (p: string): BigIntStats | null => {
        try {
          return doorOps.lstat(p)
        } catch {
          return null
        }
      }
      if (row.state === 'moving') {
        const st = lst(item)
        if (!st) {
          try {
            doorOps.rmdir(container)
          } catch {
            /* absent, or not ours to empty */
          }
          this.d.files.drop(row.id)
          continue
        }
        if (samePair(pairOf(st), row)) {
          if (row.type === 'dir') {
            // a cwd reads the canonical path: the scan asks for that one
            let real = item
            try {
              real = join(realpathSync(container), row.name)
            } catch {
              /* gone meanwhile: the place below answers */
            }
            const scan = await this.d.inside([real])
            if (scan === null || (scan !== 'unsupported' && (scan.get(real)?.count ?? 0) > 0)) {
              const r = this.place({ ...row, state: 'restoring' })
              if (!r.ok) log(`trash door: ${row.id} stays in the trash — a process was inside and its place is taken`)
              continue
            }
          }
          this.d.files.put({ ...row, state: 'moved' })
          continue
        }
        const changed: TrashRow = { ...row, ...pairOf(st), changed: true, state: 'restoring' }
        this.d.files.put(changed)
        const r = this.place(changed)
        if (!r.ok) log(`trash door: ${row.id} held another inode than it judged; its place is taken, it stays in the trash`)
        continue
      }
      if (row.state === 'restoring') {
        const it = lst(item)
        const dst = lst(row.path)
        const isItem = (s: BigIntStats | null): boolean => s !== null && samePair(pairOf(s), row)
        if (isItem(it) && isItem(dst)) {
          try {
            doorOps.unlink(item)
          } catch {
            /* gone */
          }
          try {
            doorOps.rmdir(container)
          } catch {
            /* not empty */
          }
          this.d.files.drop(row.id)
          continue
        }
        if (it && row.type === 'link' && dst?.isSymbolicLink() && this.platform !== 'linux') {
          try {
            if (doorOps.readlink(item) === doorOps.readlink(row.path)) {
              doorOps.unlink(item)
              try {
                doorOps.rmdir(container)
              } catch {
                /* */
              }
              this.d.files.drop(row.id)
              continue
            }
          } catch {
            /* fall through */
          }
        }
        const { holder, ...rest } = row
        if (it && dst?.isDirectory() && emptyDir(row.path)) {
          if (holder && samePair(pairOf(dst), holder)) {
            try {
              doorOps.rmdir(row.path)
            } catch {
              /* left */
            }
          }
          this.d.files.put({ ...rest, state: 'moved' })
          continue
        }
        if (!it && isItem(dst)) {
          try {
            doorOps.rmdir(container)
          } catch {
            /* not ours */
          }
          this.d.files.drop(row.id)
          continue
        }
        if (it) this.d.files.put({ ...rest, state: 'moved' })
        else log(`trash door: ${row.id} is neither in the trash nor back in place — nothing touched`)
      }
    }
    // R5.8: a pending trash proposal a row names was moved
    for (const p of this.d.proposals.pending()) {
      if (p.kind !== 'trash') continue
      const row = this.d.files.byProposal(p.id)
      if (row && row.state === 'moved') this.d.proposals.settle(p.id, 'accepted', row.how === 'approved' ? 'owner' : row.by, row.id)
    }
    // R5.9: the requests file follows the pending proposals
    const pendingTrash = new Map(
      this.d.proposals
        .pending()
        .filter((p) => p.kind === 'trash')
        .map((p) => [p.id, p]),
    )
    for (const id of this.d.requests.ids()) if (!pendingTrash.has(id)) this.d.requests.drop(id)
    for (const [id, p] of pendingTrash) if (!this.d.requests.get(id)) this.d.requests.set(id, { asked: String(p.input.path), state: 'unresolved' })
  }
}

export interface TrashWords {
  /** what the row shows: C once resolved, else L */
  path: string
  asked: string
  askedAs?: string
  resolved: boolean
  c?: string
  type?: 'file' | 'dir' | 'link'
  private: boolean
  where: string
  /** «nothing is at that path» / «could not be resolved» after the owner's resolve */
  note?: string
}

/** A real (not linked) directory with no names in it. */
function emptyDir(p: string): boolean {
  try {
    const fd = openSync(p, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    closeSync(fd)
    return readdirSync(p).length === 0
  } catch {
    return false
  }
}

function plainRefusal(code: string | undefined): string {
  if (code === 'EACCES' || code === 'EPERM') return 'Silos may not move it (permissions)'
  if (code === 'EBUSY') return 'it is busy (in use by the system)'
  if (code === 'ENOENT') return 'it is gone'
  return 'nothing was moved'
}

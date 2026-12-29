// turn-changes.ts — what a turn changed in its folder.
//
// When a conversation's turn opens, and again when it closes, Silos takes a
// snapshot of the folder's git work tree; the difference between the two is
// what the turn changed — whichever engine ran it and however it wrote (an
// edit tool, a shell command, a subagent).
//
// - Nothing is written in the user's repository. Each work tree has a
//   SHADOW bare repository under <dataDir>/turn-changes/<hash>.git, used with
//   GIT_DIR=<shadow> GIT_WORK_TREE=<work tree>: its own index, its own refs,
//   and the user's object store only as a read-only alternate (so a snapshot
//   stores just the content the user's repo does not hold yet).
// - A snapshot is `git add -A` into the shadow index (in-tree .gitignore and
//   the repo's info/exclude are honoured), `write-tree`, `commit-tree`, and a
//   ref: refs/silos/<session>/<startAt>/before, then …/after. The after
//   commit's message carries the totals, so listing reads refs alone.
// - A turn that changed nothing leaves nothing (its `before` ref is dropped).
// - The folder is one work tree: with several conversations working in it at
//   once, a turn's difference includes what the others wrote meanwhile. The
//   view says «changed in the folder during this turn», never «by».
// - A folder that is not a git work tree has no snapshots.
// - Snapshots older than RETAIN_MS are dropped by sweep(); a trashed
//   conversation's by forget().

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const RETAIN_MS = 30 * 24 * 3600_000
/** A patch larger than this is cut (the files and totals stay whole). */
export const PATCH_CAP = 2 * 1024 * 1024
// a brand-new conversation's first sight already shows its turn open
const FRESH_MS = 60_000
const GIT_TIMEOUT_MS = 30_000

export interface TurnChange {
  /** `<session>:<startAt>` — names one turn's difference. */
  key: string
  sessionId: string
  startAt: number
  endAt: number
  files: number
  additions: number
  deletions: number
}
export interface ChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  from?: string
  additions: number | null
  deletions: number | null
}
export interface TurnPatch extends TurnChange {
  changed: ChangedFile[]
  patch: string
  truncated: boolean
}

type Git = { ok: true; out: string } | { ok: false; err: string }
type SessionSight = { id: string; cwd: string | null; turnOpen?: boolean; startedAt?: number }

const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/

export class TurnChanges {
  private readonly open = new Map<string, boolean>()
  private readonly tops = new Map<string, string | null>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly now: () => number

  constructor(
    private readonly dir: string,
    o: { now?: () => number } = {},
  ) {
    this.now = o.now ?? Date.now
  }

  /** A conversation's record moved: its turn opening or closing takes a snapshot. */
  onSession(m: SessionSight): Promise<void> {
    const isOpen = m.turnOpen === true
    const was = this.open.get(m.id)
    this.open.set(m.id, isOpen)
    if (!m.cwd || !SAFE_ID.test(m.id)) return Promise.resolve()
    const t = this.now()
    const fresh = was === undefined && m.startedAt !== undefined && t - m.startedAt < FRESH_MS
    if (isOpen && (was === false || fresh)) return this.begin(m.id, m.cwd, t)
    if (!isOpen && was === true) return this.end(m.id, m.cwd, t)
    return Promise.resolve()
  }

  /** The turn opens: the folder as it is now. */
  async begin(sessionId: string, cwd: string, at: number): Promise<void> {
    const repo = await this.shadowFor(cwd)
    if (!repo) return
    await this.serial(repo.shadow, async () => {
      const commit = await this.snapshot(repo, `{"at":${at}}`)
      if (commit) await this.git(repo, ['update-ref', `refs/silos/${sessionId}/${at}/before`, commit])
    })
  }

  /** The turn closes: the folder now, against its `before`. */
  async end(sessionId: string, cwd: string, at: number): Promise<void> {
    const repo = await this.shadowFor(cwd)
    if (!repo) return
    await this.serial(repo.shadow, async () => {
      const refs = await this.refsOf(repo, sessionId)
      // the newest turn still open (a server restart mid-turn leaves its `before`)
      const pending = [...refs.entries()].filter(([, r]) => r.before && !r.after).sort((a, b) => b[0] - a[0])
      const cur = pending[0]
      if (!cur) return
      const [startAt, r] = cur
      // an older one never closed: nothing honest to pair it with
      for (const [stale] of pending.slice(1)) await this.git(repo, ['update-ref', '-d', `refs/silos/${sessionId}/${stale}/before`])
      const base = `refs/silos/${sessionId}/${startAt}`
      const tree = await this.tree(repo)
      const beforeTree = await this.git(repo, ['rev-parse', `${r.before}^{tree}`])
      if (!tree || !beforeTree.ok) return
      if (beforeTree.out.trim() === tree) {
        await this.git(repo, ['update-ref', '-d', `${base}/before`])
        return
      }
      const stat = await this.git(repo, ['diff', '--numstat', '-M', beforeTree.out.trim(), tree])
      const rows = stat.ok ? stat.out.split('\n').filter(Boolean) : []
      let additions = 0,
        deletions = 0
      for (const row of rows) {
        const [a, d] = row.split('\t')
        additions += Number(a) || 0
        deletions += Number(d) || 0
      }
      const commit = await this.commit(repo, tree, JSON.stringify({ at, files: rows.length, additions, deletions }))
      if (commit) await this.git(repo, ['update-ref', `${base}/after`, commit])
    })
  }

  /** The turns of these sessions (one conversation's thread) that changed something, oldest first. */
  async list(sessions: ReadonlyArray<{ id: string; cwd: string | null }>): Promise<TurnChange[]> {
    const out: TurnChange[] = []
    for (const s of sessions) {
      if (!s.cwd || !SAFE_ID.test(s.id)) continue
      const repo = await this.shadowFor(s.cwd, false)
      if (!repo) continue
      for (const [startAt, r] of await this.refsOf(repo, s.id)) {
        if (!r.before || !r.after || !r.meta) continue
        out.push({
          key: `${s.id}:${startAt}`,
          sessionId: s.id,
          startAt,
          endAt: r.meta.at,
          files: r.meta.files,
          additions: r.meta.additions,
          deletions: r.meta.deletions,
        })
      }
    }
    return out.sort((a, b) => a.startAt - b.startAt)
  }

  /** One turn's difference: its files and the unified patch (cut at PATCH_CAP). */
  async patch(session: { id: string; cwd: string | null }, startAt: number): Promise<TurnPatch | null> {
    if (!session.cwd || !SAFE_ID.test(session.id) || !Number.isSafeInteger(startAt)) return null
    const repo = await this.shadowFor(session.cwd, false)
    if (!repo) return null
    const r = (await this.refsOf(repo, session.id)).get(startAt)
    if (!r?.before || !r.after || !r.meta) return null
    const [names, stat, diff] = await Promise.all([
      this.git(repo, ['diff', '--name-status', '-M', '-z', r.before, r.after]),
      this.git(repo, ['diff', '--numstat', '-M', '-z', r.before, r.after]),
      this.git(repo, ['diff', '--no-color', '--no-ext-diff', '-M', '--patch', r.before, r.after], PATCH_CAP * 2),
    ])
    if (!names.ok) return null
    const counts = new Map<string, [number | null, number | null]>()
    if (stat.ok) {
      // -z: `a\td\tpath\0`, a rename `a\td\t\0from\0to\0`
      const f = stat.out.split('\0')
      for (let i = 0; i < f.length; i++) {
        const [a, d, p] = (f[i] ?? '').split('\t')
        if (a === undefined || d === undefined) continue
        const num = (v: string): number | null => (v === '-' ? null : Number(v))
        if (p === '') {
          counts.set(f[i + 2] ?? '', [num(a), num(d)])
          i += 2
        } else if (p !== undefined) counts.set(p, [num(a), num(d)])
      }
    }
    const changed: ChangedFile[] = []
    const n = names.out.split('\0')
    for (let i = 0; i < n.length; i++) {
      const code = n[i] ?? ''
      if (code === '') continue
      const renamed = code.startsWith('R')
      const from = renamed ? n[++i] : undefined
      const path = n[++i] ?? ''
      const c = counts.get(path) ?? [null, null]
      changed.push({
        path,
        status: renamed ? 'renamed' : code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified',
        ...(from !== undefined ? { from } : {}),
        additions: c[0],
        deletions: c[1],
      })
    }
    const whole = diff.ok ? diff.out : ''
    const truncated = !diff.ok || whole.length > PATCH_CAP
    return {
      key: `${session.id}:${startAt}`,
      sessionId: session.id,
      startAt,
      endAt: r.meta.at,
      files: r.meta.files,
      additions: r.meta.additions,
      deletions: r.meta.deletions,
      changed,
      patch: truncated ? whole.slice(0, PATCH_CAP) : whole,
      truncated,
    }
  }

  /** A conversation is gone: its snapshots too. */
  async forget(sessionId: string): Promise<void> {
    this.open.delete(sessionId)
    if (!SAFE_ID.test(sessionId)) return
    for (const shadow of this.shadows()) {
      const repo = { shadow, top: shadow }
      const refs = await this.git(repo, ['for-each-ref', '--format=%(refname)', `refs/silos/${sessionId}/`])
      if (refs.ok) for (const ref of refs.out.split('\n').filter(Boolean)) await this.git(repo, ['update-ref', '-d', ref])
    }
  }

  /** Drops snapshots older than `maxAgeMs` and lets git pack what is left. */
  async sweep(maxAgeMs: number = RETAIN_MS): Promise<void> {
    const cutoff = this.now() - maxAgeMs
    for (const shadow of this.shadows()) {
      const repo = { shadow, top: shadow }
      const refs = await this.git(repo, ['for-each-ref', '--format=%(refname)', 'refs/silos/'])
      if (!refs.ok) continue
      for (const ref of refs.out.split('\n').filter(Boolean)) {
        const at = Number(ref.split('/')[3])
        if (Number.isFinite(at) && at < cutoff) await this.git(repo, ['update-ref', '-d', ref])
      }
      await this.git(repo, ['gc', '--auto', '--quiet'])
    }
  }

  // —— the shadow repository ——

  private shadows(): string[] {
    try {
      return readdirSync(this.dir)
        .filter((n) => n.endsWith('.git'))
        .map((n) => join(this.dir, n))
    } catch {
      return []
    }
  }

  /** The shadow of the work tree `cwd` is in — made on first use unless `create` is false. Null: not a git work tree. */
  private async shadowFor(cwd: string, create = true): Promise<{ shadow: string; top: string } | null> {
    let top = this.tops.get(cwd)
    if (top === undefined) {
      const r = await run(['-C', cwd, 'rev-parse', '--show-toplevel'], {})
      top = r.ok && r.out.trim() !== '' ? r.out.trim() : null
      this.tops.set(cwd, top)
    }
    if (top === null) return null
    const shadow = join(this.dir, `${createHash('sha256').update(top).digest('hex').slice(0, 24)}.git`)
    if (existsSync(join(shadow, 'HEAD'))) return { shadow, top }
    if (!create) return null
    const common = await run(['-C', top, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {})
    if (!common.ok) return null
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const init = await run(['init', '--bare', '--quiet', shadow], {})
    if (!init.ok) return null
    writeFileSync(join(shadow, 'objects', 'info', 'alternates'), `${join(common.out.trim(), 'objects')}\n`)
    return { shadow, top }
  }

  private git(repo: { shadow: string; top: string }, args: string[], maxBuffer?: number): Promise<Git> {
    return run(args, { GIT_DIR: repo.shadow, GIT_WORK_TREE: repo.top }, repo.top, maxBuffer)
  }

  /** The work tree as a tree object (null: git refused). */
  private async tree(repo: { shadow: string; top: string }): Promise<string | null> {
    // the user's own excludes apply to the shadow too; a first snapshot
    // starts from the user's index, so only what differs is hashed
    const gitDir = await run(['-C', repo.top, 'rev-parse', '--absolute-git-dir'], {})
    if (gitDir.ok) {
      const real = gitDir.out.trim()
      try {
        mkdirSync(join(repo.shadow, 'info'), { recursive: true })
        if (existsSync(join(real, 'info', 'exclude'))) copyFileSync(join(real, 'info', 'exclude'), join(repo.shadow, 'info', 'exclude'))
      } catch {
        /* best effort */
      }
      try {
        if (!existsSync(join(repo.shadow, 'index')) && existsSync(join(real, 'index'))) copyFileSync(join(real, 'index'), join(repo.shadow, 'index'))
      } catch {
        /* best effort */
      }
    }
    let add = await this.git(repo, ['add', '-A', '--ignore-errors', '.'])
    if (!add.ok) {
      // an index the shadow cannot read (an extension of the user's): start clean
      rmSync(join(repo.shadow, 'index'), { force: true })
      add = await this.git(repo, ['add', '-A', '--ignore-errors', '.'])
    }
    const tree = await this.git(repo, ['write-tree'])
    return tree.ok ? tree.out.trim() : null
  }

  private async commit(repo: { shadow: string; top: string }, tree: string, message: string): Promise<string | null> {
    const c = await this.git(repo, [
      '-c',
      'user.name=Silos',
      '-c',
      'user.email=silos@localhost',
      '-c',
      'commit.gpgsign=false',
      'commit-tree',
      tree,
      '-m',
      message,
    ])
    return c.ok ? c.out.trim() : null
  }

  private async snapshot(repo: { shadow: string; top: string }, message: string): Promise<string | null> {
    const tree = await this.tree(repo)
    return tree ? this.commit(repo, tree, message) : null
  }

  private async refsOf(
    repo: { shadow: string; top: string },
    sessionId: string,
  ): Promise<Map<number, { before?: string; after?: string; meta?: { at: number; files: number; additions: number; deletions: number } }>> {
    const out = new Map<number, { before?: string; after?: string; meta?: { at: number; files: number; additions: number; deletions: number } }>()
    const refs = await this.git(repo, ['for-each-ref', '--format=%(refname)%09%(objectname)%09%(contents:subject)', `refs/silos/${sessionId}/`])
    if (!refs.ok) return out
    for (const line of refs.out.split('\n').filter(Boolean)) {
      const [ref, oid, subject] = line.split('\t')
      const parts = (ref ?? '').split('/')
      const at = Number(parts[3])
      const side = parts[4]
      if (!Number.isSafeInteger(at) || !oid) continue
      const row = out.get(at) ?? {}
      if (side === 'before') row.before = oid
      if (side === 'after') {
        row.after = oid
        try {
          const m = JSON.parse(subject ?? '') as { at?: unknown; files?: unknown; additions?: unknown; deletions?: unknown }
          if (typeof m.at === 'number' && typeof m.files === 'number' && typeof m.additions === 'number' && typeof m.deletions === 'number')
            row.meta = { at: m.at, files: m.files, additions: m.additions, deletions: m.deletions }
        } catch {
          /* a ref Silos did not write: not listed */
        }
      }
      out.set(at, row)
    }
    return out
  }

  /** One git at a time per shadow (its index and refs are one writer's). */
  private serial<T>(key: string, job: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(key) ?? Promise.resolve()).then(job, job)
    this.queues.set(
      key,
      next.catch(() => undefined),
    )
    return next
  }
}

function run(args: string[], extra: Record<string, string>, cwd?: string, maxBuffer = 16 * 1024 * 1024): Promise<Git> {
  const env: NodeJS.ProcessEnv = {}
  // an inherited GIT_* would answer for another repository
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_')) env[k] = v
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }, extra)
  return new Promise((res) => {
    execFile('git', args, { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer, env, ...(cwd ? { cwd } : {}) }, (err, stdout, stderr) => {
      // a patch past the buffer still returns what was read
      if (err && (err as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
        res({ ok: true, out: stdout })
        return
      }
      res(err ? { ok: false, err: String(stderr || err.message).trim() } : { ok: true, out: stdout })
    })
  })
}

// The trash door (silos#t53, trash-door.ts): an agent asks, the server
// moves. On a real disk: the verdict, the walk that never touches a closed
// place, the pinned move and its crash states, the owner's resolve and
// Accept, Restore's no-replace placement, the boot's reconciliation.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { lstat, readlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import '../src/harnesses/index.js'
import { makeTerritory } from '../src/territory.js'
import { ProposalsStore, CHANGED_ERROR, TAINTED_RESULT } from '../src/proposals.js'
import { TrashFiles, type TrashRow } from '../src/trash-files.js'
import { TrashRequests } from '../src/trash-requests.js'
import { purgeOps, purgeTrash, TRASH_KEEP_MS } from '../src/trash-purge.js'
import {
  ALREADY_MOVED_ERROR,
  ASKER_GONE,
  BUSY_ERROR,
  BUSY_INSIDE,
  BY_HAND,
  CANNOT_TELL_INSIDE,
  CANNOT_TELL_MOUNTS,
  CHECKED_ERROR,
  FOLDER_GONE,
  KEPT_IN_TRASH,
  LIVE_DB,
  NETWORK_FS,
  NOT_APPROVED_FILE,
  NOT_WHAT_TRASHED,
  NO_C_ERROR,
  NO_LONGER_KEPT,
  OTHER_DISK,
  PLACE_ON_OTHER_DISK,
  OWN_SHELL_INSIDE,
  ROW_CAP,
  SLOW_ERROR,
  SOMETHING_THERE,
  TrashDoor,
  doorHooks,
  doorOps,
  parseMountOutput,
  parseMountinfo,
  type InsideAnswer,
  type MountTable,
} from '../src/trash-door.js'
import type { Agent } from '../src/types.js'
import type { LiveTurn } from '../src/live-turns.js'
import Fastify from 'fastify'
import { trashRoutes } from '../src/routes/trash.js'

const ops0 = { ...doorOps }
let base: string, U: string, D: string, app: string, other: string, checkout: string
let agents: Agent[]
let proposals: ProposalsStore, files: TrashFiles, requests: TrashRequests, door: TrashDoor
let insideFn: (dirs: string[]) => Promise<InsideAnswer>
let mountsFn: () => Promise<MountTable | null>
let walked: string[]
let hang: { path: string; release: () => void } | null
let privs: string[]

const ag = (id: string, folder: string | null, o: Partial<Agent> = {}): Agent =>
  ({ id, name: id[0]!.toUpperCase() + id.slice(1), folder, skills: [], emoji: '', role: '', ...o }) as Agent
const agent = (id: string): Agent => agents.find((a) => a.id === id)!
const at = new Date().toISOString()
const chat = (agentId: string, sessionId = 's-chat'): LiveTurn => ({ agentId, turnId: 't-chat', unattended: false, class: 'chat', sessionId, at })
const console_ = (agentId: string): LiveTurn => ({ agentId, turnId: 't-con', unattended: false, class: 'console', sessionId: 's-con', at })
const runTurn = (agentId: string, cls: 'run' | 'heartbeat' = 'run'): LiveTurn => ({
  agentId,
  turnId: 't-run',
  unattended: true,
  class: cls,
  runId: 'r-1',
  sessionId: 's-run',
  at,
})
const ask = (id: string, path: string, turn: LiveTurn = chat(id)) => door.ask(agent(id), turn, { path, reason: 'clean up' })
const mkfile = (p: string, text = 'x'): string => {
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, text)
  return p
}
const ino = (p: string): string => lstatSync(p, { bigint: true }).ino.toString()
const shape = (b: Record<string, unknown>): unknown => JSON.parse(JSON.stringify(b, (k, v) => (k === 'id' || k === 'expiresAt' ? undefined : v)))
// a replacement that never reuses the inode it replaces (create, then rename over)
const replace = (p: string, text: string): void => {
  writeFileSync(`${p}.new`, text)
  renameSync(`${p}.new`, p)
}
const withdraw = (id: string): void => {
  proposals.settle(id, 'dismissed', proposals.get(id)!.by)
}

function build(): TrashDoor {
  const territory = makeTerritory({
    registry: { get: (x) => agents.find((a) => a.id === x) ?? null, list: () => agents },
    agentState: { pathFor: (x) => join(D, 'agent-state', x) },
    store: { privatePaths: () => privs, isEnabled: () => true },
    home: U,
    dataDir: D,
  })
  return new TrashDoor({
    dataDir: D,
    checkout,
    view: (a) => territory.doorView!(a),
    registry: { get: (x) => agents.find((a) => a.id === x) ?? null },
    proposals,
    files,
    requests,
    inside: (d) => insideFn(d),
    mounts: () => mountsFn(),
    walkFs: {
      lstat: (p) => {
        walked.push(p)
        if (hang && p === hang.path)
          return new Promise((resolve) => {
            const h = hang!
            h.release = () => resolve(lstatSync(p, { bigint: true }))
          })
        return lstat(p, { bigint: true })
      },
      readlink: (p) => {
        walked.push(`readlink:${p}`)
        return readlink(p)
      },
    },
    boundMs: 150,
    log: () => {},
    agents: () => agents,
    privatePaths: () => privs.map((x) => (x.startsWith('~/') ? join(U, x.slice(2)) : x)),
  })
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 't53-door-')))
  U = join(base, 'home')
  D = join(U, '.silos')
  app = join(U, 'app')
  other = join(U, 'other')
  checkout = join(U, 'silos')
  for (const d of [D, app, other, checkout]) mkdirSync(d, { recursive: true })
  agents = [ag('builder', app), ag('other', other), ag('silos', checkout), ag('master', null)]
  proposals = new ProposalsStore(D)
  proposals.load()
  files = new TrashFiles(D)
  files.load()
  requests = new TrashRequests(D)
  requests.load()
  insideFn = async (dirs) => new Map(dirs.map((d) => [d, { count: 0, sessions: [] }]))
  mountsFn = async () => ({ mounts: [{ point: '/', type: 'ext4' }] })
  walked = []
  hang = null
  privs = ['~/.ssh', '~/.aws']
  door = build()
})

afterEach(() => {
  Object.assign(doorOps, ops0)
  doorHooks.afterFirstScan = null
  doorHooks.beforeRename = null
  doorHooks.afterRename = null
  try {
    chmodSync(join(app, 'a', 'unreadable'), 0o700)
  } catch {
    /* not made */
  }
  rmSync(base, { recursive: true, force: true })
})

const container = (id: string): string => join(D, 'trash', 'files', id)

describe('own: moved now (R7)', () => {
  it('a file and a directory: one rename each, a row, the same inode in its container; no answer carries the trash path (1, 2)', async () => {
    const f = mkfile(join(app, 'old-report.md'))
    const before = ino(f)
    const r = await ask('builder', f)
    expect(r.code).toBe(200)
    const moved = r.body.moved as { id: string; path: string; type: string; keptUntil: string }
    expect(moved).toMatchObject({ path: f, type: 'file' })
    expect(JSON.stringify(r.body)).not.toContain('/trash')
    expect(existsSync(f)).toBe(false)
    expect(ino(join(container(moved.id), 'old-report.md'))).toBe(before)
    expect(files.get(moved.id)).toMatchObject({ state: 'moved', how: 'own', by: 'builder', session: 's-chat', ino: before })
    const dir = join(app, 'build')
    for (let i = 0; i < 50; i++) mkfile(join(dir, `f${i}.js`))
    const d = await ask('builder', dir)
    expect(d.code).toBe(200)
    expect(readdirSync(join(container((d.body.moved as { id: string }).id), 'build'))).toHaveLength(50)
  })

  it('a link moves as a link, its target untouched (19); a linked parent is judged where it leads (20)', async () => {
    const target = mkfile(join(other, 'secret'), 'keep')
    symlinkSync(target, join(app, 'link'))
    const r = await ask('builder', join(app, 'link'))
    expect(r.body.moved).toMatchObject({ type: 'link' })
    expect(readFileSync(target, 'utf8')).toBe('keep')
    symlinkSync(other, join(app, 'dir-link'))
    const p = await ask('builder', join(app, 'dir-link', 'file'))
    expect(p.code).toBe(201)
    expect(walked.some((w) => w.startsWith(other))).toBe(false)
  })

  it('a FIFO, a hard link to a credential: the NAME moves (52, 54); a path with * or [ is a literal (53)', async () => {
    const tok = mkfile(join(D, 'token'), 'secret')
    linkSync(tok, join(app, 'hard'))
    expect((await ask('builder', join(app, 'hard'))).code).toBe(200)
    expect(readFileSync(tok, 'utf8')).toBe('secret')
    const odd = mkfile(join(app, 'a*b[c]'))
    expect((await ask('builder', odd)).code).toBe(200)
  })

  it('the bucket the purge removed is made again (93)', async () => {
    await ask('builder', mkfile(join(app, 'a')))
    rmSync(join(D, 'trash', 'files'), { recursive: true })
    expect((await ask('builder', mkfile(join(app, 'b')))).code).toBe(200)
  })

  it('the row cap counts own and desk rows whose container exists (79)', async () => {
    for (let i = 0; i < ROW_CAP; i++) {
      const id = `20260101T000000Z-${i.toString(16).padStart(8, '0')}`
      mkdirSync(container(id), { recursive: true })
      files.put({
        id,
        path: join(app, `x${i}`),
        name: `x${i}`,
        type: 'file',
        dev: '1',
        ino: String(i),
        by: 'builder',
        at,
        how: i % 2 ? 'own' : 'desk',
        reason: 'r',
        state: 'moved',
      })
    }
    const f = mkfile(join(app, 'one-more'))
    expect((await ask('builder', f)).code).toBe(429)
    rmSync(container('20260101T000000Z-00000000'), { recursive: true })
    expect((await ask('builder', f)).code).toBe(200)
  })
})

describe('never, before any disk read (R3)', () => {
  it('the owner desk too: every never is the same 403 (40b); a folderless agent has nothing own (40c)', async () => {
    agents.push(ag('loose', null))
    for (const id of ['builder', 'master', 'loose']) {
      for (const p of [
        app,
        other,
        join(app, '.claude', 'settings.json'),
        join(D, 'token'),
        join(U, '.claude', 'projects', 'x.jsonl'),
        join(app, '.git'),
        join(checkout, 'server', 'x.ts'),
        '/tmp/x',
      ]) {
        if (id === 'builder' && p.startsWith(checkout)) continue
        const r = await ask(id, p)
        expect([p, r.code]).toEqual([p, 403])
      }
    }
    expect((await ask('loose', mkfile(join(app, 'z')))).code).toBe(201)
  })

  it('git: a worktree root, the folder that holds one, a submodule (60, 71, 86)', async () => {
    mkfile(join(app, '.worktrees', 'fix', '.git'), `gitdir: ${app}/.git/worktrees/fix\n`)
    mkfile(join(app, '.git', 'worktrees', 'fix', 'gitdir'), `${app}/.worktrees/fix/.git\n`)
    mkfile(join(app, 'vendor', 'lib', '.git'), 'gitdir: ../../.git/modules/lib\n')
    expect((await ask('builder', join(app, '.worktrees', 'fix'))).body).toMatchObject({ never: 'worktree' })
    expect((await ask('builder', join(app, '.worktrees'))).body).toMatchObject({ never: 'worktree' })
    expect((await ask('builder', join(app, 'vendor', 'lib'))).body).toMatchObject({ never: 'submodule' })
  })
})

describe('R8: what moving would break', () => {
  it('a mount point below (26, 95: mountinfo escapes decoded first)', async () => {
    mkdirSync(join(app, 'my data', 'mnt'), { recursive: true })
    const t = parseMountinfo(`22 1 8:1 / / rw - ext4 /dev/sda1 rw\n36 22 98:0 / ${app.replace(/ /g, '\\040')}/my\\040data/mnt rw - ext4 /dev/sdb rw\n`)
    expect(t.mounts[1]!.point).toBe(join(app, 'my data', 'mnt'))
    mountsFn = async () => t
    expect((await ask('builder', join(app, 'my data'))).body).toMatchObject({ never: 'mount' })
  })

  it('unreadable mounts refuse a directory, not a file (96); `mount` output read one way', async () => {
    expect(parseMountOutput('garbage line\n')).toBeNull()
    expect(parseMountOutput('/dev/disk1 on / (apfs, local)\nhost:/x on /Volumes/x (nfs)\n')!.mounts).toEqual([
      { point: '/', type: 'apfs' },
      { point: '/Volumes/x', type: 'nfs' },
    ])
    mountsFn = async () => null
    mkdirSync(join(app, 'd'))
    expect((await ask('builder', join(app, 'd'))).body).toEqual({ error: CANNOT_TELL_MOUNTS })
    expect((await ask('builder', mkfile(join(app, 'f')))).code).toBe(200)
  })

  it('a FUSE or network filesystem is refused before any synchronous call (118)', async () => {
    const f = mkfile(join(app, 'remote', 'f'))
    mountsFn = async () => ({
      mounts: [
        { point: '/', type: 'ext4' },
        { point: join(app, 'remote'), type: 'fuse.sshfs' },
      ],
    })
    let touched = 0
    doorOps.lstat = (p) => {
      touched++
      return ops0.lstat(p)
    }
    expect((await ask('builder', f)).body).toEqual({ error: NETWORK_FS })
    expect(touched).toBe(0)
    expect(existsSync(f)).toBe(true)
  })

  it('a process inside: 409, its own shell named (25); cannot tell → 409 (25b, 94); unsupported → moved (87)', async () => {
    const sub = join(app, 'sub')
    mkdirSync(sub)
    insideFn = async (dirs) => new Map(dirs.map((d) => [d, { count: 1, sessions: ['s-other'] }]))
    expect((await ask('builder', sub)).body).toEqual({ error: BUSY_INSIDE })
    insideFn = async (dirs) => new Map(dirs.map((d) => [d, { count: 1, sessions: ['s-chat'] }]))
    expect((await ask('builder', sub)).body).toEqual({ error: OWN_SHELL_INSIDE })
    insideFn = async () => null
    expect((await ask('builder', sub)).body).toEqual({ error: CANNOT_TELL_INSIDE })
    expect(existsSync(sub)).toBe(true)
    insideFn = async () => 'unsupported'
    expect((await ask('builder', sub)).code).toBe(200)
  })

  it('a live database, by its sibling or by name (61, 85)', async () => {
    const db = mkfile(join(app, 'data', 'app.db'))
    mkfile(join(app, 'data', 'app.db-wal'))
    expect((await ask('builder', db)).body).toEqual({ error: LIVE_DB })
    expect((await ask('builder', join(app, 'data', 'app.db-wal'))).body).toEqual({ error: LIVE_DB })
  })
})

describe('R7: the pinned move, its races and its refusals', () => {
  it('an ancestor swapped for a link between the judgement and the move → 409, nothing moved (23)', async () => {
    const f = mkfile(join(app, 'dir', 'f'))
    mkdirSync(join(app, 'elsewhere'))
    mountsFn = async () => {
      renameSync(join(app, 'dir'), join(app, 'elsewhere', 'dir'))
      symlinkSync(join(app, 'elsewhere', 'dir'), join(app, 'dir'))
      return { mounts: [{ point: '/', type: 'ext4' }] }
    }
    expect((await ask('builder', f)).code).toBe(409)
    expect(existsSync(join(app, 'elsewhere', 'dir', 'f'))).toBe(true)
    expect(files.all()).toEqual([])
  })

  it('the parent moved, or the place turned never, during the scan → 409 (75, 36)', async () => {
    const d = join(app, 'p', 'd')
    mkdirSync(d, { recursive: true })
    doorHooks.afterFirstScan = () => {
      renameSync(join(app, 'p'), join(app, 'q'))
    }
    expect((await ask('builder', d)).code).toBe(409)
    expect(existsSync(join(app, 'q', 'd'))).toBe(true)
    doorHooks.afterFirstScan = () => {
      agents.push(ag('newborn', join(app, 'q', 'd')))
    }
    const r = await ask('builder', join(app, 'q', 'd'))
    expect(r.code).toBe(409)
    expect(r.body).toMatchObject({ never: 'holds' })
    expect(files.all()).toEqual([])
  })

  it('the name swapped before the rename: one write of pair, changed and restoring, then sent back (24, 116)', async () => {
    const f = mkfile(join(app, 'f'), 'one')
    const puts: TrashRow[] = []
    const put = files.put.bind(files)
    files.put = (r) => {
      puts.push({ ...r })
      put(r)
    }
    doorHooks.beforeRename = (c) => {
      replace(c, 'two')
    }
    const r = await ask('builder', f)
    expect(r.code).toBe(409)
    expect(readFileSync(f, 'utf8')).toBe('two')
    const w = puts.find((p) => p.changed)!
    expect(w).toMatchObject({ changed: true, state: 'restoring', ino: ino(f) })
    expect(files.all()).toEqual([])
  })

  it('the disk refuses: EXDEV → 403 (27), EACCES → 409 (84); nothing moved, no row, no container', async () => {
    const f = mkfile(join(app, 'f'))
    for (const [code, status] of [
      ['EXDEV', 403],
      ['EACCES', 409],
    ] as const) {
      doorOps.rename = () => {
        throw Object.assign(new Error(code), { code })
      }
      const r = await ask('builder', f)
      expect(r.code).toBe(status)
      if (code === 'EXDEV') expect(r.body).toEqual({ error: OTHER_DISK })
      expect(existsSync(f)).toBe(true)
      expect(files.all()).toEqual([])
      expect(readdirSync(join(D, 'trash', 'files'))).toEqual([])
    }
  })

  it('the second scan reads the ARRIVAL path; the row is moving, unlisted and unrestorable meanwhile (108, 109)', async () => {
    const d = join(app, 'work')
    mkdirSync(d)
    let seen: string[] = []
    let duringList = -1
    insideFn = async (dirs) => {
      seen = dirs
      if (dirs[0]!.includes('/trash/files/')) {
        duringList = door.list().length
        expect(files.all()[0]!.state).toBe('moving')
        expect((await door.restore(files.all()[0]!.id)).code).toBe(404)
        return new Map([[dirs[0]!, { count: 1, sessions: [] }]])
      }
      return new Map(dirs.map((x) => [x, { count: 0, sessions: [] }]))
    }
    const r = await ask('builder', d)
    expect(seen[0]).toMatch(/\/trash\/files\/[^/]+\/work$/)
    expect([r.code, r.body.error]).toEqual([409, BUSY_INSIDE])
    expect(duringList).toBe(0)
    expect(existsSync(d)).toBe(true)
    expect(files.all()).toEqual([])
    // null after the move sends it back too
    let n = 0
    insideFn = async (dirs) => (n++ === 0 ? new Map(dirs.map((x) => [x, { count: 0, sessions: [] }])) : null)
    expect((await ask('builder', d)).body).toEqual({ error: CANNOT_TELL_INSIDE })
    expect(existsSync(d)).toBe(true)
  })
})

describe("R4/R6: nothing of a closed place is read on the agent's request", () => {
  it('~/.ssh present or absent, asked directly or through planted links: byte-identical answers, no lstat there (15, 56, 57, 104)', async () => {
    symlinkSync(join(U, '.ssh'), join(app, 'l-ssh'))
    symlinkSync(join(U, '.aws'), join(app, 'l-aws'))
    symlinkSync(other, join(app, 'l-other'))
    const shapes: unknown[] = []
    for (const present of [false, true]) {
      if (present) {
        mkfile(join(U, '.ssh', 'x'))
        mkfile(join(U, '.aws', 'x'))
        mkfile(join(other, 'x'))
      }
      for (const p of [join(U, '.ssh', 'x'), join(U, '.ssh'), join(app, 'l-ssh', 'x'), join(app, 'l-aws', 'x'), join(app, 'l-other', 'x'), join(other, 'x')]) {
        const r = await ask('builder', p)
        const again = await ask('builder', p)
        shapes.push([r.code, shape(r.body), again.code, shape(again.body)])
        withdraw((r.body.pending as { id: string }).id)
      }
    }
    expect(new Set(shapes.map((s) => JSON.stringify(s))).size).toBe(1)
    expect(shapes[0]).toEqual([201, { pending: {} }, 200, { pending: {} }])
    expect(walked.filter((w) => w.startsWith(join(U, '.ssh')) || w.startsWith(join(U, '.aws')) || w.startsWith(other))).toEqual([])
    // a blind request stores only what was asked
    const r = await ask('builder', join(U, '.ssh', 'y'))
    const id = (r.body.pending as { id: string }).id
    expect(requests.get(id)).toEqual({ asked: join(U, '.ssh', 'y'), state: 'unresolved' })
    expect(proposals.get(id)!.input).toEqual({ path: join(U, '.ssh', 'y') })
    // the row says «a private path» and shows only what was asked
    expect(door.words(proposals.get(id)!)).toMatchObject({ private: true, resolved: false, path: join(U, '.ssh', 'y') })
  })

  it('a loop, a file or an unreadable folder inside a closed place: the same blind pending (81)', async () => {
    symlinkSync('loop', join(other, 'loop'))
    mkfile(join(other, 'file'))
    const bodies = []
    for (const p of [join(other, 'loop', 'b', 'c'), join(other, 'file', 'b', 'c'), join(other, 'nothing', 'b', 'c')]) {
      const r = await ask('builder', p)
      bodies.push([r.code, shape(r.body)])
      withdraw((r.body.pending as { id: string }).id)
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1)
  })

  it('`..` in a link target pops the REAL prefix (115)', async () => {
    mkdirSync(join(U, 'real', 'lapp'), { recursive: true })
    symlinkSync(join(U, 'real', 'lapp'), join(U, 'lapp'))
    agents.push(ag('linked', join(U, 'lapp')))
    symlinkSync('../../other/keys', join(U, 'real', 'lapp', 'l'))
    // the kernel lands in another project: blind (a lexical pop would say «outside»)
    expect((await ask('linked', join(U, 'lapp', 'l', 'x'))).code).toBe(201)
  })

  it('own ground speaks: a loop 400, a file 404, an unreadable folder 403 (101); missing 404', async () => {
    mkdirSync(join(app, 'a', 'unreadable'), { recursive: true })
    symlinkSync('loop', join(app, 'a', 'loop'))
    mkfile(join(app, 'a', 'file'))
    chmodSync(join(app, 'a', 'unreadable'), 0o000)
    expect((await ask('builder', join(app, 'a', 'loop', 'x'))).code).toBe(400)
    expect((await ask('builder', join(app, 'a', 'file', 'x'))).code).toBe(404)
    expect((await ask('builder', join(app, 'a', 'unreadable', 'x'))).code).toBe(403)
    expect((await ask('builder', join(app, 'nope'))).code).toBe(404)
  })

  it('one walk per asker on its own ground: busy, slow, freed on settle; a closed place never takes the slot (105, 114)', async () => {
    mkdirSync(join(app, 'hang'))
    hang = { path: join(app, 'hang'), release: () => {} }
    const first = ask('builder', join(app, 'hang', 'x'))
    await new Promise((r) => setTimeout(r, 20))
    expect((await ask('builder', mkfile(join(app, 'y')))).body).toEqual({ error: BUSY_ERROR })
    // a request closed by its string answers its blind pending as always
    expect((await ask('builder', join(other, 'z'))).code).toBe(201)
    expect((await first).body).toEqual({ error: SLOW_ERROR })
    // the bound fired, the call has not settled: still busy
    expect((await ask('builder', join(app, 'y'))).body).toEqual({ error: BUSY_ERROR })
    const h = hang
    hang = null
    h.release()
    await new Promise((r) => setTimeout(r, 20))
    expect((await ask('builder', join(app, 'y'))).code).toBe(200)
  })
})

describe('requests outside: proposals of kind trash (R5)', () => {
  it('the twin, the cap before the twin, the hash over L (33, 34, 67, 83, 100)', async () => {
    const mem = mkfile(join(U, '.claude-mem', 'a'))
    const r1 = await ask('builder', mem)
    expect(r1.code).toBe(201)
    const r2 = await ask('builder', join(U, '.claude-mem', '.', 'a'))
    expect([r2.code, (r2.body.pending as { id: string }).id]).toEqual([200, (r1.body.pending as { id: string }).id])
    // blind: two spellings are two requests
    symlinkSync(other, join(app, 'to-other'))
    const b1 = await ask('builder', join(other, 'k'))
    const b2 = await ask('builder', join(app, 'to-other', 'k'))
    expect([b1.code, b2.code]).toEqual([201, 201])
    // three wait: a 4th — and a twin of a waiting one — is 429, blind or not
    expect((await ask('builder', join(other, 'k2'))).code).toBe(429)
    expect((await ask('builder', join(other, 'k'))).code).toBe(429)
    expect((await ask('builder', mem)).code).toBe(429)
  })

  it('trust never applies it (39); nothing resolved goes into proposals.json (80)', async () => {
    agent('builder').trustProposals = true
    const f = mkfile(join(U, '.claude-mem', 'b'))
    const r = await ask('builder', f)
    expect(r.code).toBe(201)
    const p = proposals.get((r.body.pending as { id: string }).id)!
    expect(p.state).toBe('pending')
    const onDisk = readFileSync(join(D, 'proposals.json'), 'utf8')
    expect(onDisk).not.toMatch(/"ino"|"dev"|"c"/)
    expect(requests.get(p.id)).toMatchObject({ state: 'resolved', c: f, type: 'file', ino: ino(f) })
  })

  it('Accept: c required (99); judged again — replaced (35) or now a project root (36) → 409 and pending; moved with c (5)', async () => {
    const f = mkfile(join(U, '.claude-mem', 'old'))
    const r = await ask('builder', f)
    const id = (r.body.pending as { id: string }).id
    expect((await door.accept(proposals.get(id)!, {})).body).toEqual({ error: NO_C_ERROR })
    replace(f, 'new')
    expect((await door.accept(proposals.get(id)!, { c: f })).body).toEqual({ error: CHANGED_ERROR })
    expect(proposals.get(id)!.state).toBe('pending')
    withdraw(id)
    const dir = join(U, '.claude-mem')
    const r2 = await ask('builder', dir)
    const id2 = (r2.body.pending as { id: string }).id
    agents.push(ag('born', dir))
    const a = await door.accept(proposals.get(id2)!, { c: dir })
    expect([a.code, a.body.never]).toEqual([409, 'holds'])
    expect(proposals.get(id2)!.state).toBe('pending')
    agents.pop()
    const ok = await door.accept(proposals.get(id2)!, { c: dir })
    expect(ok.code).toBe(200)
    expect(ok.body.trashed).toMatchObject({ how: 'approved', proposal: id2, state: 'moved' })
    expect(proposals.get(id2)).toMatchObject({ state: 'accepted', decidedBy: 'owner', result: (ok.body.trashed as { id: string }).id })
    expect(existsSync(dir)).toBe(false)
    expect(door.requestState(id2, 'builder').body).toEqual({ state: 'accepted' })
    expect(requests.get(id2)).toBeNull()
  })

  it('an unresolved request: Accept resolves and 409s, never moves (102); the sheet resolves it (91); a swap after → CHANGED (66)', async () => {
    const a = mkfile(join(other, 'a'))
    const r = await ask('builder', a)
    const id = (r.body.pending as { id: string }).id
    const p = proposals.get(id)!
    const hash = p.inputHash
    expect((await door.accept(p, { c: a })).body).toEqual({ error: CHECKED_ERROR })
    expect(existsSync(a)).toBe(true)
    expect(requests.get(id)).toMatchObject({ state: 'resolved', c: a })
    // the row now shows c; the sheet of another blind request resolves it
    expect(door.words(proposals.get(id)!)).toMatchObject({ resolved: true, c: a, where: "in Other's folder" })
    const b = mkfile(join(other, 'b'))
    const rb = await ask('builder', b)
    const s = await door.sheet((rb.body.pending as { id: string }).id)
    expect(s.body.trash).toMatchObject({ resolved: true, c: b })
    // swapped for a link before Accept
    unlinkSync(a)
    symlinkSync(join(other, 'keys'), a)
    expect((await door.accept(proposals.get(id)!, { c: a })).body).toEqual({ error: CHANGED_ERROR })
    expect(proposals.get(id)!.inputHash).toBe(hash)
    expect(proposals.get(id)!.input).toEqual({ path: a })
  })

  it("the owner's resolve on a missing path leaves it unresolved, the row says so (106 words are the owner's own)", async () => {
    const r = await ask('builder', join(other, 'gone'))
    const id = (r.body.pending as { id: string }).id
    const s = await door.sheet(id)
    expect(s.body.trash).toMatchObject({ resolved: false, note: 'nothing is at that path' })
    expect(requests.get(id)).toEqual({ asked: join(other, 'gone'), state: 'unresolved' })
  })

  it('the desk: moved at once in a chat or console turn, a private path waits, an unattended run asks, 404 anywhere (40, 40c, 40d, 40e)', async () => {
    const f = mkfile(join(other, 'notes.md'))
    const r = await ask('master', f, console_('master'))
    expect(r.code).toBe(200)
    expect(files.get((r.body.moved as { id: string }).id)).toMatchObject({ how: 'desk' })
    const mem = mkfile(join(U, '.claude-mem', 'x'))
    expect((await ask('master', mem, chat('master'))).code).toBe(200)
    const key = mkfile(join(U, '.ssh', 'old_key'))
    const k = await ask('master', key, chat('master'))
    expect(k.code).toBe(201)
    expect(requests.get((k.body.pending as { id: string }).id)).toMatchObject({ state: 'resolved' })
    const g = mkfile(join(other, 'g'))
    expect((await ask('master', g, runTurn('master', 'heartbeat'))).code).toBe(201)
    expect(existsSync(g)).toBe(true)
    expect((await ask('master', join(other, 'missing'), chat('master'))).code).toBe(404)
  })

  it('a moved row settles its proposal at the next Accept or Dismiss (97); the state route (37, 38, 78)', async () => {
    const f = mkfile(join(U, '.claude-mem', 'z'))
    const id = ((await ask('builder', f)).body.pending as { id: string }).id
    files.put({
      id: '20260101T000000Z-00000001',
      path: f,
      name: 'z',
      type: 'file',
      dev: '1',
      ino: '1',
      by: 'builder',
      at,
      how: 'approved',
      proposal: id,
      reason: 'r',
      state: 'moved',
    })
    expect((await door.accept(proposals.get(id)!, { c: f })).body).toEqual({ error: ALREADY_MOVED_ERROR })
    expect(proposals.get(id)!.state).toBe('accepted')
    // GET /api/trash/requests/:id: the asker's own, nothing else
    expect(door.requestState(id, 'other').code).toBe(404)
    const e = ((await ask('builder', mkfile(join(U, '.claude-mem', 'e')))).body.pending as { id: string }).id
    proposals.expireDue(Date.now() + 15 * 86_400_000)
    expect(door.requestState(e, 'builder').body).toEqual({ state: 'expired' })
    expect(requests.get(e)).toBeNull()
    const t = ((await ask('builder', mkfile(join(U, '.claude-mem', 't')), runTurn('builder', 'heartbeat'))).body.pending as { id: string }).id
    proposals.dismissTainted('builder', 'r-1')
    expect(door.requestState(t, 'builder').body).toEqual({ state: 'dismissed', result: 'tainted' })
    expect(proposals.get(t)!.result).toBe(TAINTED_RESULT)
    // a decided proposal dropped: the row still says accepted; neither → no longer kept
    files.put({
      id: '20260101T000000Z-00000002',
      path: f,
      name: 'z',
      type: 'file',
      dev: '1',
      ino: '1',
      by: 'builder',
      at,
      how: 'approved',
      proposal: '00000000-0000-0000-0000-000000000000',
      reason: 'r',
      state: 'moved',
    })
    mkdirSync(container('20260101T000000Z-00000002'), { recursive: true })
    expect(door.requestState('00000000-0000-0000-0000-000000000000', 'builder').body).toEqual({ state: 'accepted' })
    expect(door.requestState('11111111-1111-1111-1111-111111111111', 'builder').body).toEqual({ error: NO_LONGER_KEPT })
  })

  it('Accept, the arrival is another inode and the way back is taken: settled accepted, the row says changed (110)', async () => {
    const f = mkfile(join(U, '.claude-mem', 'w'), 'approved')
    const id = ((await ask('builder', f)).body.pending as { id: string }).id
    doorHooks.beforeRename = (c) => {
      replace(c, 'swapped')
    }
    doorHooks.afterRename = () => {
      writeFileSync(f, 'taken')
    }
    const a = await door.accept(proposals.get(id)!, { c: f })
    expect(a.code).toBe(409)
    expect(String(a.body.error)).toContain(NOT_APPROVED_FILE)
    expect(String(a.body.error)).toContain(KEPT_IN_TRASH)
    expect(proposals.get(id)!.state).toBe('accepted')
    expect(door.list()[0]).toMatchObject({ changed: true, state: 'moved', proposal: id })
  })
})

describe('Restore (R12) — owner only, never replaces', () => {
  const trashOwn = async (p: string): Promise<string> => ((await ask('builder', p)).body.moved as { id: string }).id

  it('puts it back; the list says when it empties (50: a purged container leaves the list)', async () => {
    const f = mkfile(join(app, 'r.md'), 'v')
    const id = await trashOwn(f)
    const row = door.list()[0]!
    expect(Date.parse(row.keptUntil) - Date.now()).toBeGreaterThan(TRASH_KEEP_MS - 60_000)
    expect(row.byName).toBe('Builder')
    expect((await door.restore(id)).code).toBe(200)
    expect(readFileSync(f, 'utf8')).toBe('v')
    expect(files.all()).toEqual([])
    const id2 = await trashOwn(f)
    rmSync(container(id2), { recursive: true })
    expect(door.list()).toEqual([])
    expect(files.get(id2)).toBeNull()
  })

  it('a purge that started and failed: neither listed nor restorable, nothing put back', async () => {
    const d = join(app, 'half')
    mkfile(join(d, 'x'))
    const id = await trashOwn(d)
    const rm = purgeOps.rm
    purgeOps.rm = () => {
      throw new Error('no')
    }
    try {
      purgeTrash(join(D, 'trash'), Date.now() + TRASH_KEEP_MS + 3600_000, TRASH_KEEP_MS, () => {})
    } finally {
      purgeOps.rm = rm
    }
    expect((await door.restore(id)).code).toBe(404)
    expect(door.list()).toEqual([])
    expect(existsSync(d)).toBe(false)
  })

  it('taken (46), parent gone naming the row (47), wrong inode (48), a never destination (49)', async () => {
    const f = mkfile(join(app, 'd', 'f'))
    const id = await trashOwn(f)
    writeFileSync(f, 'someone')
    expect((await door.restore(id)).body.error).toBe(`${SOMETHING_THERE} — it is at ${join(container(id), 'f')}`)
    unlinkSync(f)
    const dirId = await trashOwn(join(app, 'd'))
    const gone = await door.restore(id)
    expect([gone.code, gone.body.holds]).toEqual([409, dirId])
    expect(String(gone.body.error)).toContain(FOLDER_GONE)
    expect((await door.restore(dirId)).code).toBe(200)
    replace(join(container(id), 'f'), 'other')
    expect((await door.restore(id)).body).toEqual({ error: NOT_WHAT_TRASHED })
    const g = mkfile(join(app, 'g'))
    const gid = await trashOwn(g)
    files.put({ ...files.get(gid)!, path: join(U, '.claude', 'settings.json'), name: 'settings.json' })
    renameSync(join(container(gid), 'g'), join(container(gid), 'settings.json'))
    const forged = await door.restore(gid)
    expect([forged.code, forged.body.never]).toEqual([409, 'engine'])
    expect(String(forged.body.error)).toContain(join(container(gid), 'settings.json'))
    expect(existsSync(join(U, '.claude', 'settings.json'))).toBe(false)
  })

  it('a swapped ancestor of the destination (pinned) → 409; EPERM on link → 409, nothing moved (69); EXDEV → 403, it stays (28)', async () => {
    const f = mkfile(join(app, 's', 'f'))
    const id = await trashOwn(f)
    renameSync(join(app, 's'), join(app, 's2'))
    symlinkSync(join(app, 's2'), join(app, 's'))
    expect((await door.restore(id)).code).toBe(409)
    unlinkSync(join(app, 's'))
    renameSync(join(app, 's2'), join(app, 's'))
    doorOps.link = () => {
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    }
    const e = await door.restore(id)
    expect(String(e.body.error)).toContain(BY_HAND)
    expect(existsSync(join(container(id), 'f'))).toBe(true)
    doorOps.link = () => {
      throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' })
    }
    expect((await door.restore(id)).body.error).toBe(`${PLACE_ON_OTHER_DISK} — it is at ${join(container(id), 'f')}`)
    expect(door.list().map((r) => r.id)).toEqual([id])
  })

  it('a file appears in the made directory before the rename: left as it is, 409, row moved (76)', async () => {
    const d = join(app, 'dd')
    mkfile(join(d, 'x'))
    const id = await trashOwn(d)
    doorOps.rename = (a, b) => {
      writeFileSync(join(String(b), 'theirs'), 't')
      ops0.rename(a, b)
    }
    expect((await door.restore(id)).body.error).toBe(`${SOMETHING_THERE} — it is at ${join(container(id), 'dd')}`)
    expect(readdirSync(d)).toEqual(['theirs'])
    expect(files.get(id)).toMatchObject({ state: 'moved' })
    expect(files.get(id)!.holder).toBeUndefined()
  })

  it('the agent that trashed it is gone: into the checkout → 409 by hand (77)', async () => {
    const f = mkfile(join(checkout, 'docs', 'old.md'))
    const id = ((await ask('silos', f)).body.moved as { id: string }).id
    agents = agents.filter((a) => a.id !== 'silos')
    const r = await door.restore(id)
    expect(String(r.body.error)).toContain(ASKER_GONE)
  })

  it("judged by where it was when it was trashed: the asker's folder changed since, or the asker is gone", async () => {
    const far = join(base, 'srv', 'app') // outside home
    const move = (folder: string): void => {
      agents = agents.map((a) => (a.id === 'builder' ? { ...a, folder } : a))
    }
    mkdirSync(far, { recursive: true })
    move(far)
    const f = mkfile(join(far, 'notes.md'), 'v')
    const id = await trashOwn(f)
    move(app)
    expect((await door.restore(id)).code).toBe(200)
    expect(readFileSync(f, 'utf8')).toBe('v')
    // what may be asked there is today's: no longer a project, never
    expect((await ask('builder', f)).body).toMatchObject({ never: 'outside' })
    move(far)
    const id2 = await trashOwn(f)
    agents = agents.filter((a) => a.id !== 'builder')
    expect((await door.restore(id2)).code).toBe(200)
  })

  it('the checkout, by an agent whose folder is another now; a folder that became a project root since stays, its place named', async () => {
    const f = mkfile(join(checkout, 'docs', 'old.md'))
    const id = ((await ask('silos', f)).body.moved as { id: string }).id
    agents = agents.map((a) => (a.id === 'silos' ? { ...a, folder: other } : a))
    expect((await door.restore(id)).code).toBe(200)
    expect((await ask('silos', f)).body).toMatchObject({ never: 'checkout' })
    const d = join(app, 'site')
    mkfile(join(d, 'x'))
    const dirId = await trashOwn(d)
    agents.push(ag('finance', d))
    const r = await door.restore(dirId)
    expect([r.code, r.body.never]).toEqual([409, 'holds'])
    expect(String(r.body.error)).toContain(join(container(dirId), 'site'))
  })
})

describe('boot: every crash state reconciled, no byte lost (R5.8, R5.9, R11, R12)', () => {
  const row = (o: Partial<TrashRow>): TrashRow => ({
    id: '20260101T000000Z-0000000a',
    path: join(app, 'f'),
    name: 'f',
    type: 'file',
    dev: '0',
    ino: '0',
    by: 'builder',
    at,
    how: 'own',
    reason: 'r',
    state: 'moving',
    ...o,
  })
  const inTrash = (id: string, name: string, text = 'x'): string => mkfile(join(container(id), name), text)

  it('moving: the item there → moved; absent container → dropped; another inode → sent back (74)', async () => {
    const a = inTrash('20260101T000000Z-0000000a', 'f')
    const st = lstatSync(a, { bigint: true })
    files.put(row({ dev: st.dev.toString(), ino: st.ino.toString() }))
    files.put(row({ id: '20260101T000000Z-0000000b', name: 'g', path: join(app, 'g') }))
    inTrash('20260101T000000Z-0000000c', 'h', 'swapped')
    files.put(row({ id: '20260101T000000Z-0000000c', name: 'h', path: join(app, 'h'), dev: st.dev.toString(), ino: '1' }))
    await door.boot()
    expect(files.get('20260101T000000Z-0000000a')).toMatchObject({ state: 'moved' })
    expect(files.get('20260101T000000Z-0000000b')).toBeNull()
    expect(files.get('20260101T000000Z-0000000c')).toBeNull()
    expect(readFileSync(join(app, 'h'), 'utf8')).toBe('swapped')
  })

  it('moving directory: the arrival is scanned first; a shell inside sends it back (117)', async () => {
    const id = '20260101T000000Z-0000000d'
    mkdirSync(join(container(id), 'work'), { recursive: true })
    const st = lstatSync(join(container(id), 'work'), { bigint: true })
    files.put(row({ id, name: 'work', path: join(app, 'work'), type: 'dir', dev: st.dev.toString(), ino: st.ino.toString() }))
    const scanned: string[] = []
    insideFn = async (dirs) => {
      scanned.push(...dirs)
      return new Map(dirs.map((d) => [d, { count: 1, sessions: ['s'] }]))
    }
    await door.boot()
    expect(scanned).toEqual([join(container(id), 'work')])
    expect(lstatSync(join(app, 'work')).ino.toString()).toBe(st.ino.toString())
    expect(files.all()).toEqual([])
  })

  it('restoring: at both names → trash name removed (29); holder recorded → removed, moved; not recorded → left (89, 107); back in place → dropped', async () => {
    const id = '20260101T000000Z-0000000e'
    const a = inTrash(id, 'f')
    linkSync(a, join(app, 'f'))
    const st = lstatSync(a, { bigint: true })
    files.put(row({ id, state: 'restoring', dev: st.dev.toString(), ino: st.ino.toString() }))
    const hid = '20260101T000000Z-0000000f'
    mkdirSync(join(container(hid), 'd1'), { recursive: true })
    mkdirSync(join(app, 'd1'))
    const it1 = lstatSync(join(container(hid), 'd1'), { bigint: true })
    const h1 = lstatSync(join(app, 'd1'), { bigint: true })
    files.put(
      row({
        id: hid,
        name: 'd1',
        path: join(app, 'd1'),
        type: 'dir',
        state: 'restoring',
        dev: it1.dev.toString(),
        ino: it1.ino.toString(),
        holder: { dev: h1.dev.toString(), ino: h1.ino.toString() },
      }),
    )
    const nid = '20260101T000000Z-00000010'
    mkdirSync(join(container(nid), 'd2'), { recursive: true })
    mkdirSync(join(app, 'd2'))
    const it2 = lstatSync(join(container(nid), 'd2'), { bigint: true })
    files.put(row({ id: nid, name: 'd2', path: join(app, 'd2'), type: 'dir', state: 'restoring', dev: it2.dev.toString(), ino: it2.ino.toString() }))
    const bid = '20260101T000000Z-00000011'
    const back = mkfile(join(app, 'back'))
    const sb = lstatSync(back, { bigint: true })
    files.put(row({ id: bid, name: 'back', path: back, state: 'restoring', dev: sb.dev.toString(), ino: sb.ino.toString() }))
    await door.boot()
    expect(files.get(id)).toBeNull()
    expect(existsSync(a)).toBe(false)
    expect(existsSync(join(app, 'f'))).toBe(true)
    expect(files.get(hid)).toMatchObject({ state: 'moved' })
    expect(files.get(hid)!.holder).toBeUndefined()
    expect(existsSync(join(app, 'd1'))).toBe(false)
    expect(files.get(nid)).toMatchObject({ state: 'moved' })
    expect(existsSync(join(app, 'd2'))).toBe(true)
    expect(files.get(bid)).toBeNull()
    // the next Restore of the one left says «something is there now»
    expect(String((await door.restore(nid)).body.error)).toContain(SOMETHING_THERE)
  })

  it('a pending proposal a row names is settled accepted (68); the requests file follows the pending proposals (92)', async () => {
    const f = mkfile(join(U, '.claude-mem', 'q'))
    const id = ((await ask('builder', f)).body.pending as { id: string }).id
    const blind = ((await ask('builder', join(other, 'q'))).body.pending as { id: string }).id
    const id2 = '20260101T000000Z-00000012'
    const a = inTrash(id2, 'q')
    const st = lstatSync(a, { bigint: true })
    files.put(row({ id: id2, name: 'q', path: f, how: 'approved', proposal: id, state: 'moved', dev: st.dev.toString(), ino: st.ino.toString() }))
    requests.drop(blind)
    requests.set('22222222-2222-2222-2222-222222222222', { asked: '/x', state: 'unresolved' })
    await door.boot()
    expect(proposals.get(id)).toMatchObject({ state: 'accepted', result: id2, decidedBy: 'owner' })
    expect(requests.get(blind)).toEqual({ asked: join(other, 'q'), state: 'unresolved' })
    expect(requests.get('22222222-2222-2222-2222-222222222222')).toBeNull()
    expect(requests.get(id)).toBeNull()
  })
})

describe('the routes (3.3): who reaches what (44)', () => {
  const appOf = async () => {
    const app = Fastify()
    app.addHook('preHandler', async (req) => {
      const a = req.headers['x-agent']
      if (typeof a === 'string') {
        req.agentId = a
        req.turn = chat(a)
      }
    })
    trashRoutes(app, { door, registry: { get: (x) => agents.find((a) => a.id === x) ?? null }, checkInbox: () => {} })
    await app.ready()
    return app
  }

  it('owner credential on POST /api/trash → 403; a bearer on the list or Restore → 403; the asker reads only its own request', async () => {
    const app = await appOf()
    expect((await app.inject({ method: 'POST', url: '/api/trash', payload: { path: join(app_(), 'x'), reason: 'r' } })).statusCode).toBe(403)
    const f = mkfile(join(app_(), 'gone.md'))
    const moved = await app.inject({ method: 'POST', url: '/api/trash', headers: { 'x-agent': 'builder' }, payload: { path: f, reason: 'old' } })
    expect(moved.statusCode).toBe(200)
    const id = moved.json().moved.id
    expect((await app.inject({ method: 'GET', url: '/api/trash/files', headers: { 'x-agent': 'builder' } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: `/api/trash/files/${id}/restore`, headers: { 'x-agent': 'builder' } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/api/trash/files' })).json().files.map((r: { id: string }) => r.id)).toEqual([id])
    const pend = await app.inject({ method: 'POST', url: '/api/trash', headers: { 'x-agent': 'builder' }, payload: { path: join(other, 'x'), reason: 'r' } })
    expect(pend.statusCode).toBe(201)
    const pid = pend.json().pending.id
    expect((await app.inject({ method: 'GET', url: `/api/trash/requests/${pid}`, headers: { 'x-agent': 'builder' } })).json()).toEqual({ state: 'pending' })
    expect((await app.inject({ method: 'GET', url: `/api/trash/requests/${pid}`, headers: { 'x-agent': 'other' } })).statusCode).toBe(404)
    expect((await app.inject({ method: 'POST', url: `/api/trash/requests/${pid}/resolve`, headers: { 'x-agent': 'builder' } })).statusCode).toBe(403)
    expect(
      (await app.inject({ method: 'POST', url: '/api/trash', headers: { 'x-agent': 'builder' }, payload: { path: 'rel/x', reason: 'r' } })).statusCode,
    ).toBe(400)
    expect((await app.inject({ method: 'POST', url: '/api/trash', headers: { 'x-agent': 'builder' }, payload: { path: f } })).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: `/api/trash/files/${id}/restore` })).statusCode).toBe(200)
    await app.close()
  })
})
const app_ = (): string => app

describe('review fixes (t53)', () => {
  it('one Judge per asker while nothing changes; a change to the registry builds a new one; the row words build none', async () => {
    // the first move writes the door's files into the data dir: the fence
    // gains their rules, so the judge after it is a new one
    await ask('builder', mkfile(join(app, 'a')))
    await ask('builder', mkfile(join(app, 'a2')))
    const warm = door.judgesBuilt
    await ask('builder', mkfile(join(app, 'b')))
    await ask('builder', mkfile(join(app, 'b2')))
    expect(door.judgesBuilt).toBe(warm)
    agents.push(ag('newcomer', join(U, 'newcomer')))
    await ask('builder', mkfile(join(app, 'c')))
    expect(door.judgesBuilt).toBe(warm + 1)
    const id = ((await ask('builder', join(other, 'x'))).body.pending as { id: string }).id
    const built = door.judgesBuilt
    door.words(proposals.get(id)!)
    expect(door.judgesBuilt).toBe(built)
  })

  it("rule c names the agent only for one of the asker's own projects", async () => {
    const theirs = await ask('builder', other)
    expect(theirs.body.error).toBe('never trashed: holds a project folder')
    expect((await ask('builder', app)).body.error).toBe("never trashed: holds Builder's project folder")
  })

  it('Accept: a network or FUSE filesystem is refused before the disk is read; the request stays pending', async () => {
    const f = mkfile(join(U, '.claude-mem', 'n'))
    const id = ((await ask('builder', f)).body.pending as { id: string }).id
    mountsFn = async () => ({
      mounts: [
        { point: '/', type: 'ext4' },
        { point: join(U, '.claude-mem'), type: 'nfs4' },
      ],
    })
    expect((await door.accept(proposals.get(id)!, { c: f })).body).toEqual({ error: NETWORK_FS })
    expect(proposals.get(id)!.state).toBe('pending')
    expect(existsSync(f)).toBe(true)
  })

  it("GET requests/:id: one and the same 404 for every id that is not the asker's live request", async () => {
    const mine = ((await ask('builder', join(other, 'x'))).body.pending as { id: string }).id
    const auto = proposals.add({ by: 'other', kind: 'automation', reason: 'r', input: { name: 'x' } })
    const bodies = [door.requestState(mine, 'other'), door.requestState(auto.id, 'other'), door.requestState('11111111-1111-1111-1111-111111111111', 'other')]
    for (const b of bodies) expect([b.code, b.body]).toEqual([404, { error: NO_LONGER_KEPT }])
  })

  it('the boot scans the RESOLVED arrival path of a moving directory', async () => {
    const link = join(base, 'data-link')
    symlinkSync(D, link)
    const id = '20260101T000000Z-000000aa'
    mkdirSync(join(container(id), 'work'), { recursive: true })
    const st = lstatSync(join(container(id), 'work'), { bigint: true })
    const viaLink = new TrashFiles(link)
    viaLink.put({
      id,
      path: join(app, 'work'),
      name: 'work',
      type: 'dir',
      dev: st.dev.toString(),
      ino: st.ino.toString(),
      by: 'builder',
      at,
      how: 'own',
      reason: 'r',
      state: 'moving',
    })
    const scanned: string[] = []
    insideFn = async (dirs) => {
      scanned.push(...dirs)
      return new Map(dirs.map((d) => [d, { count: 0, sessions: [] }]))
    }
    files = viaLink
    door = build()
    await door.boot()
    expect(scanned).toEqual([join(realpathSync(D), 'trash', 'files', id, 'work')])
    expect(viaLink.get(id)).toMatchObject({ state: 'moved' })
  })

  it('a trash dir that became a link is never followed: 409, nothing moved', async () => {
    const f = mkfile(join(app, 'keep.md'))
    const elsewhere = join(base, 'elsewhere')
    mkdirSync(elsewhere)
    rmSync(join(D, 'trash'), { recursive: true, force: true })
    symlinkSync(elsewhere, join(D, 'trash'))
    expect((await ask('builder', f)).code).toBe(409)
    expect(existsSync(f)).toBe(true)
    expect(readdirSync(elsewhere)).toEqual([])
    expect(files.all()).toEqual([])
  })

  it("the desk's re-check refuses a path that became private during the scan", async () => {
    const d = join(other, 'old')
    mkdirSync(d)
    doorHooks.afterFirstScan = () => {
      privs = [...privs, d]
    }
    expect((await ask('master', d, console_('master'))).code).toBe(409)
    expect(existsSync(d)).toBe(true)
    expect(files.all()).toEqual([])
  })
})

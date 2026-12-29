// turn-changes — a turn's difference comes from two snapshots of the folder,
// kept in a shadow repository: the user's repository is never written.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TurnChanges } from '../src/turn-changes.js'

let root: string, repo: string, data: string
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'turn-changes-'))
  repo = join(root, 'project')
  data = join(root, 'data')
  mkdirSync(repo)
  git('init', '-q')
  git('config', 'user.email', 'user@example.com')
  git('config', 'user.name', 'user')
  writeFileSync(join(repo, '.gitignore'), 'ignored/\n')
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n')
  writeFileSync(join(repo, 'gone.txt'), 'bye\n')
  git('add', '-A')
  git('commit', '-qm', 'first')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const userRepoState = (): string => [git('for-each-ref'), git('status', '--porcelain'), String(readdirSync(join(repo, '.git')).sort())].join('|')

describe('TurnChanges', () => {
  it('a turn that edits, adds (untracked too) and deletes is listed with its totals and its patch; ignored files stay out; the user repository is untouched', async () => {
    const tc = new TurnChanges(data)
    const s = { id: 'sess-1', cwd: repo }
    await tc.begin(s.id, repo, 1000)
    writeFileSync(join(repo, 'a.txt'), 'one\nTWO\nthree\n')
    writeFileSync(join(repo, 'new.txt'), 'fresh\n')
    rmSync(join(repo, 'gone.txt'))
    mkdirSync(join(repo, 'ignored'))
    writeFileSync(join(repo, 'ignored', 'x.log'), 'noise\n')
    const before = userRepoState()
    await tc.end(s.id, repo, 2000)
    expect(userRepoState()).toBe(before)

    const list = await tc.list([s])
    expect(list).toEqual([{ key: 'sess-1:1000', sessionId: 'sess-1', startAt: 1000, endAt: 2000, files: 3, additions: 3, deletions: 2 }])
    const p = await tc.patch(s, 1000)
    expect(p?.changed.map((f) => `${f.status} ${f.path} +${f.additions} -${f.deletions}`).sort()).toEqual([
      'added new.txt +1 -0',
      'deleted gone.txt +0 -1',
      'modified a.txt +2 -1',
    ])
    expect(p?.patch).toContain('+TWO')
    expect(p?.patch).not.toContain('noise')
    expect(p?.truncated).toBe(false)
  })

  it('a turn that changed nothing leaves nothing; the next turn sees only its own changes', async () => {
    const tc = new TurnChanges(data)
    const s = { id: 'sess-1', cwd: repo }
    await tc.begin(s.id, repo, 1000)
    await tc.end(s.id, repo, 2000)
    expect(await tc.list([s])).toEqual([])
    writeFileSync(join(repo, 'between.txt'), 'the owner wrote this between turns\n')
    await tc.begin(s.id, repo, 3000)
    writeFileSync(join(repo, 'a.txt'), 'changed\n')
    await tc.end(s.id, repo, 4000)
    const p = await tc.patch(s, 3000)
    expect(p?.changed.map((f) => f.path)).toEqual(['a.txt'])
  })

  it('turn transitions drive the snapshots: opened then closed; a session first seen mid-turn and not new starts none; another instance closes a turn left open', async () => {
    let now = 1_000_000
    const tc = new TurnChanges(data, { now: () => now })
    await tc.onSession({ id: 'old', cwd: repo, turnOpen: true, startedAt: 1 }) // first sight, not fresh
    writeFileSync(join(repo, 'a.txt'), 'x\n')
    await tc.onSession({ id: 'old', cwd: repo, turnOpen: false })
    expect(await tc.list([{ id: 'old', cwd: repo }])).toEqual([])

    await tc.onSession({ id: 'conv', cwd: repo, turnOpen: false })
    await tc.onSession({ id: 'conv', cwd: repo, turnOpen: true })
    writeFileSync(join(repo, 'b.txt'), 'b\n')
    // the server restarts mid-turn: a new instance first sees it open, then closed
    const tc2 = new TurnChanges(data, { now: () => now })
    await tc2.onSession({ id: 'conv', cwd: repo, turnOpen: true, startedAt: 1 })
    now = 2_000_000
    await tc2.onSession({ id: 'conv', cwd: repo, turnOpen: false })
    expect((await tc2.list([{ id: 'conv', cwd: repo }])).map((c) => [c.startAt, c.endAt, c.files])).toEqual([[1_000_000, 2_000_000, 1]])
  })

  it('a folder that is no git work tree has no snapshots; an unsafe session id is refused; forget and sweep drop them', async () => {
    const tc = new TurnChanges(data, { now: () => 100 * 24 * 3600_000 })
    const plain = join(root, 'plain')
    mkdirSync(plain)
    await tc.begin('s', plain, 1)
    await tc.end('s', plain, 2)
    expect(await tc.list([{ id: 's', cwd: plain }])).toEqual([])
    expect(await tc.patch({ id: '../x', cwd: repo }, 1)).toBeNull()

    for (const id of ['keep', 'drop']) {
      await tc.begin(id, repo, 99 * 24 * 3600_000)
      writeFileSync(join(repo, `${id}.txt`), id)
      await tc.end(id, repo, 99 * 24 * 3600_000 + 1)
    }
    await tc.forget('drop')
    expect(await tc.list([{ id: 'drop', cwd: repo }])).toEqual([])
    expect(await tc.list([{ id: 'keep', cwd: repo }])).toHaveLength(1)
    await tc.sweep(12 * 3600_000)
    expect(await tc.list([{ id: 'keep', cwd: repo }])).toEqual([])
  })
})

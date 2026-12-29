import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, chmodSync, mkdirSync, writeFileSync, existsSync, linkSync, lstatSync, readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composeInbox, trashLeftoversRow } from '../src/inbox.js'
import { purgeOps, purgeTrash, trashLeftovers, TRASH_KEEP_MS, TRASH_PURGING } from '../src/trash-purge.js'

// the trash empties itself after 30 days — what sat in the trash
// longer than 30 days (by ctime: trashing is a rename) is removed.
describe('purgeTrash', () => {
  function setup() {
    const base = mkdtempSync(join(tmpdir(), 'trash-'))
    const trash = join(base, 'trash')
    mkdirSync(join(trash, '-home-x', 'a'), { recursive: true })
    writeFileSync(join(trash, '-home-x', 'a.jsonl'), '{}\n')
    writeFileSync(join(trash, '-home-x', 'a', 'sub.jsonl'), '{}\n')
    mkdirSync(join(trash, '-home-y'), { recursive: true })
    writeFileSync(join(trash, '-home-y', 'b.jsonl'), '{}\n')
    const outside = join(base, 'keep.jsonl')
    writeFileSync(outside, '{}\n')
    return { trash, outside, ctime: lstatSync(join(trash, '-home-x', 'a.jsonl')).ctimeMs }
  }

  it('keeps everything trashed within the window', () => {
    const { trash, ctime } = setup()
    expect(purgeTrash(trash, ctime + TRASH_KEEP_MS - 1000)).toEqual({ removed: 0 })
    expect(existsSync(join(trash, '-home-x', 'a.jsonl'))).toBe(true)
  })

  it('removes transcripts and their sidecar dirs past the window, and the folders left empty — nothing outside the trash', () => {
    const { trash, outside, ctime } = setup()
    expect(purgeTrash(trash, ctime + TRASH_KEEP_MS + 60_000)).toEqual({ removed: 3 })
    expect(existsSync(join(trash, '-home-x'))).toBe(false)
    expect(existsSync(join(trash, '-home-y'))).toBe(false)
    expect(existsSync(trash)).toBe(true)
    expect(existsSync(outside)).toBe(true)
  })

  it('a missing trash dir is a no-op', () => {
    expect(purgeTrash(join(tmpdir(), 'no-such-trash-dir-xyz'))).toEqual({ removed: 0 })
  })
})

// t53 R9: the door's containers trash/files/<id> are judged by their own
// stamp — the moment of the move — even when the item inside is written later
describe("purgeTrash and the door's bucket", () => {
  it('a files/<id> container goes by its own ctime, not by the item written inside it later', async () => {
    const trash = join(mkdtempSync(join(tmpdir(), 'trash-files-')), 'trash')
    const box = join(trash, 'files', '20260101T000000Z-00000000')
    mkdirSync(join(box, 'work'), { recursive: true })
    const ctime = lstatSync(box).ctimeMs
    await new Promise((r) => setTimeout(r, 20))
    writeFileSync(join(box, 'work', 'late.log'), 'written after the move')
    expect(lstatSync(join(box, 'work', 'late.log')).ctimeMs).toBeGreaterThan(ctime)
    expect(lstatSync(box).ctimeMs).toBe(ctime)
    expect(purgeTrash(trash, ctime + TRASH_KEEP_MS - 1000)).toEqual({ removed: 0 })
    expect(purgeTrash(trash, ctime + TRASH_KEEP_MS + 1000)).toEqual({ removed: 1 })
    expect(existsSync(box)).toBe(false)
  })
})

describe('an entry goes whole or stays whole', () => {
  const rm0 = purgeOps.rm
  afterEach(() => {
    purgeOps.rm = rm0
  })
  const PAST = Date.now() + TRASH_KEEP_MS + 3600_000
  const bucket = (): { base: string; trash: string; box: string; said: string[]; purge: () => { removed: number } } => {
    const base = mkdtempSync(join(tmpdir(), 'trash-whole-'))
    const trash = join(base, 'trash')
    const box = join(trash, 'files', '20260101T000000Z-00000000')
    mkdirSync(join(box, 'work', 'sub'), { recursive: true })
    writeFileSync(join(box, 'work', 'sub', 'f'), 'x')
    const said: string[] = []
    return { base, trash, box, said, purge: () => purgeTrash(trash, PAST, TRASH_KEEP_MS, (l) => said.push(l)) }
  }

  it('read-only and unreadable directories go, at any depth and at the top; what a link or a hard link leads to is untouched', () => {
    const { base, trash, box, said, purge } = bucket()
    const out = join(base, 'out')
    mkdirSync(out)
    writeFileSync(join(out, 'keep'), 'k')
    linkSync(join(out, 'keep'), join(box, 'work', 'hard'))
    chmodSync(join(out, 'keep'), 0o444)
    chmodSync(out, 0o555)
    symlinkSync(out, join(box, 'work', 'link'))
    mkdirSync(join(box, 'work', 'closed'))
    writeFileSync(join(box, 'work', 'closed', 'g'), 'x')
    chmodSync(join(box, 'work', 'closed'), 0o000)
    chmodSync(join(box, 'work', 'sub'), 0o555)
    chmodSync(join(box, 'work'), 0o555)
    const top = join(trash, 'skills', 'old')
    mkdirSync(top, { recursive: true })
    writeFileSync(join(top, 'h'), 'x')
    chmodSync(top, 0o555)
    expect(purge()).toEqual({ removed: 2 })
    expect(readdirSync(trash)).toEqual([])
    expect(said).toEqual([])
    expect(readdirSync(out)).toEqual(['keep'])
    expect([lstatSync(out).mode & 0o777, lstatSync(join(out, 'keep')).mode & 0o777]).toEqual([0o555, 0o444])
    chmodSync(out, 0o755)
  })

  it('it has left its place before anything of it is removed; a crash there is finished by the next pass', () => {
    const { trash, box, purge } = bucket()
    let there = true
    purgeOps.rm = () => {
      there = existsSync(box)
      throw new Error('crash')
    }
    purge()
    expect(there).toBe(false)
    // the state a crash leaves: out of its place, not marked failed
    purgeOps.rm = rm0
    mkdirSync(join(trash, TRASH_PURGING, '00000000000000aa', 'work'), { recursive: true })
    expect(purgeTrash(trash, Date.now(), TRASH_KEEP_MS, () => {})).toEqual({ removed: 1 })
    expect(existsSync(join(trash, TRASH_PURGING, '00000000000000aa'))).toBe(false)
  })

  it('a removal the disk refuses is reported once, and never tried again', () => {
    const { box, said, purge } = bucket()
    let tries = 0
    purgeOps.rm = () => {
      tries++
      throw Object.assign(new Error('no'), { code: 'EPERM' })
    }
    expect(purge()).toEqual({ removed: 0 })
    const once = tries
    expect(purge()).toEqual({ removed: 0 })
    expect([said.length, tries]).toEqual([1, once])
    expect(existsSync(box)).toBe(false)
  })

  it('one that cannot leave its place stays whole and is reported once; a link at the purging place is never followed', () => {
    const { base, trash, box, said, purge } = bucket()
    const out = join(base, 'out')
    mkdirSync(out)
    symlinkSync(out, join(trash, TRASH_PURGING))
    expect([purge(), purge()]).toEqual([{ removed: 0 }, { removed: 0 }])
    expect(said).toHaveLength(1)
    expect(existsSync(join(box, 'work', 'sub', 'f'))).toBe(true)
    expect(readdirSync(out)).toEqual([])
  })

  it('what the disk refused is one Needs you row with its path until the path is gone — after a restart too, and through no link', () => {
    const { base, trash, box, purge } = bucket()
    const rows = () => {
      const r = trashLeftoversRow(trashLeftovers(trash), 0)
      return composeInbox({ nameOf: (id) => id, asks: [], needsYou: [], pending: [], automations: [], kernel: r ? [r] : [] })
    }
    expect(rows()).toEqual([])
    purgeOps.rm = () => {
      throw Object.assign(new Error('no'), { code: 'EPERM' })
    }
    purge()
    const [name] = readdirSync(join(trash, TRASH_PURGING))
    const left = join(trash, TRASH_PURGING, name!)
    expect(rows()).toMatchObject([{ kind: 'trashLeftovers', paths: [left] }])
    // only what the purge marked: nothing else in there is named
    writeFileSync(join(trash, TRASH_PURGING, 'notes.failed'), 'x')
    expect(trashLeftovers(trash)).toEqual([left])
    // a link at the purging place leads out: nothing there is read
    const out = join(base, 'out')
    renameSync(join(trash, TRASH_PURGING), out)
    symlinkSync(out, join(trash, TRASH_PURGING))
    expect(trashLeftovers(trash)).toEqual([])
    // and the entry that can't leave its place because of it is said instead
    mkdirSync(join(box, 'work'), { recursive: true })
    purge()
    expect(rows()).toMatchObject([{ paths: [box] }])
    rmSync(box, { recursive: true })
    expect(rows()).toEqual([])
  })
})

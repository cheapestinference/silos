import { describe, it, expect, vi, afterEach } from 'vitest'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, existsSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atomicWriteJson, backupCorruptJson } from '../src/json-store.js'
import { replaceFile, replaceOwnFile } from '../src/replace-file.js'

afterEach(() => vi.restoreAllMocks())

describe('atomicWriteJson', () => {
  it('writes pretty JSON + trailing newline and leaves no .tmp behind', () => {
    const dir = mkdtempSync(join(tmpdir(), 'js-'))
    const file = join(dir, 'x.json')
    atomicWriteJson(file, { a: 1 })
    expect(readFileSync(file, 'utf8')).toBe('{\n  "a": 1\n}\n')
    expect(existsSync(file + '.tmp')).toBe(false)
  })

  it('applies the mode on creation (0600 for secret files)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'js-'))
    const file = join(dir, 'secret.json')
    atomicWriteJson(file, { token: 't' }, { mode: 0o600 })
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe("replaceFile — a file that is not only Silos'", () => {
  const modeOf = (p: string): number => statSync(p).mode & 0o777
  const tree = (): string => mkdtempSync(join(tmpdir(), 'rf-'))

  it('keeps the permissions of what it replaces: a script, a private file, a shared one', () => {
    const dir = tree()
    for (const [name, mode] of [
      ['run.sh', 0o755],
      ['secrets.yaml', 0o600],
      ['shared.md', 0o664],
      ['fixed.md', 0o444],
    ] as const) {
      const p = join(dir, name)
      writeFileSync(p, 'old')
      chmodSync(p, mode)
      replaceFile(p, 'new', { newMode: 0o666 })
      expect([name, readFileSync(p, 'utf8'), modeOf(p)]).toEqual([name, 'new', mode])
    }
    expect(readdirSync(dir)).toHaveLength(4) // no temp left
  })

  it("a new file is the owner's alone, unless the caller says otherwise", () => {
    const dir = tree()
    replaceFile(join(dir, 'a'), 'x')
    replaceFile(join(dir, 'b'), 'x', { newMode: 0o666 })
    expect(modeOf(join(dir, 'a'))).toBe(0o600)
    expect(modeOf(join(dir, 'b'))).toBe(0o666 & ~process.umask())
  })

  it('a link is written through: it stays a link, the real file keeps its mode; a dangling one creates its target', () => {
    const dir = tree()
    mkdirSync(join(dir, 'real'))
    writeFileSync(join(dir, 'real', 'run.sh'), 'old')
    chmodSync(join(dir, 'real', 'run.sh'), 0o750)
    symlinkSync(join('real', 'run.sh'), join(dir, 'link'))
    symlinkSync(join('real', 'later'), join(dir, 'dangling'))
    replaceFile(join(dir, 'link'), 'new')
    replaceFile(join(dir, 'dangling'), 'born')
    expect(lstatSync(join(dir, 'link')).isSymbolicLink() && lstatSync(join(dir, 'dangling')).isSymbolicLink()).toBe(true)
    expect([readFileSync(join(dir, 'real', 'run.sh'), 'utf8'), modeOf(join(dir, 'real', 'run.sh'))]).toEqual(['new', 0o750])
    expect(readFileSync(join(dir, 'real', 'later'), 'utf8')).toBe('born')
  })

  it('a refusal right before the rename leaves the file and no temp', () => {
    const dir = tree()
    const p = join(dir, 'a')
    writeFileSync(p, 'old')
    expect(() =>
      replaceFile(p, 'new', {
        beforeRename: () => {
          throw new Error('moved')
        },
      }),
    ).toThrow('moved')
    expect([readdirSync(dir), readFileSync(p, 'utf8')]).toEqual([['a'], 'old'])
  })

  it("replaceOwnFile: Silos' records end private whatever was there, and a link planted at the name is replaced", () => {
    const dir = tree()
    writeFileSync(join(dir, 'wide.json'), 'old')
    chmodSync(join(dir, 'wide.json'), 0o664)
    writeFileSync(join(dir, 'other'), 'untouched')
    symlinkSync(join(dir, 'other'), join(dir, 'planted.json'))
    for (const n of ['wide.json', 'planted.json']) {
      replaceOwnFile(join(dir, n), 'new')
      expect([lstatSync(join(dir, n)).isFile(), modeOf(join(dir, n))]).toEqual([true, 0o600])
    }
    expect(readFileSync(join(dir, 'other'), 'utf8')).toBe('untouched')
  })
})

describe('backupCorruptJson', () => {
  it('saves the raw text to a collision-proof .corrupt- sidecar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'js-'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const file = join(dir, 'store.json')
    backupCorruptJson(file, 'not json', 'my-store')
    backupCorruptJson(file, 'still not json', 'my-store') // same second → must not overwrite
    const backups = readdirSync(dir).filter((n) => n.startsWith('store.json.corrupt-'))
    expect(backups.length).toBe(2) // both preserved, distinct names
    expect(warn).toHaveBeenCalled()
  })

  it('protects a secret backup with 0600', () => {
    const dir = mkdtempSync(join(tmpdir(), 'js-'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const file = join(dir, 's.json')
    backupCorruptJson(file, 'oauth-token-here', 's', { mode: 0o600 })
    const backup = readdirSync(dir).find((n) => n.startsWith('s.json.corrupt-'))!
    expect(statSync(join(dir, backup)).mode & 0o777).toBe(0o600)
  })
})

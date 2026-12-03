// Hidden pass-to-pass tests: what worked before the feature must still work
// (the visible tests of the fixture are run as well, from their original copy).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { loadStore, parseStore } from '../../src/store.ts'
import { LibraryError } from '../../src/errors.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI = join(HERE, '..', '..', 'src', 'cli.ts')
const V1 = join(HERE, '..', 'data', 'store-v1.json')
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c
type Any = any

test('R01 a version 1 store file still loads with its loans', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-p2p-'))
  const path = join(dir, 'lib.json')
  copyFileSync(V1, path)
  const s = loadStore(path) as Any
  assert.equal(s.books.length, 2)
  assert.deepEqual(
    s.loans.map((l: Any) => l.id),
    ['l1', 'l2', 'l3'],
  )
  assert.equal(s.nextLoan, 4)
})

test('R02 overdue on a version 1 store is unchanged', () => {
  const lib = new Library(parseStore(readFileSync(V1, 'utf8'))) as Any
  assert.deepEqual(
    lib.overdue('2026-02-25').map((l: Any) => l.id),
    ['l3'],
  )
})

test('R03 the CLI reads a version 1 store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-p2p-'))
  const path = join(dir, 'lib.json')
  copyFileSync(V1, path)
  const r = spawnSync(process.execPath, [CLI, '--store', path, 'loans', 'alan'], { encoding: 'utf8' })
  assert.equal(r.status, 0)
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'l3  9780141439518  alan  out 2026-02-05  due 2026-02-19',
    'l2  9780262033848  alan  out 2026-02-01  returned 2026-02-10',
  ])
})

test('R04 checkout without holds or fines behaves as before', () => {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: '9780141439518', title: 'Pride', author: '', copies: 2 })
  l.addMember('ada', 'Ada', '2026-01-01')
  l.addMember('alan', 'Alan', '2026-01-01')
  const a = l.checkout('9780141439518', 'ada', '2026-03-01')
  assert.deepEqual({ ...a }, { id: 'l1', isbn: '9780141439518', memberId: 'ada', out: '2026-03-01', due: '2026-03-15', returned: null })
  l.checkout('9780141439518', 'alan', '2026-03-01')
  assert.equal(l.available('9780141439518'), 0)
  assert.throws(() => l.checkout('9780141439518', 'ada', '2026-03-02'), code('UNAVAILABLE'))
  assert.equal(l.returnBook('9780141439518', 'ada', '2026-03-10').returned, '2026-03-10')
  assert.equal(l.available('9780141439518'), 1)
})

test('R05 an unknown store version is still refused', () => {
  assert.throws(() => parseStore('{"version":7,"books":[],"members":[],"loans":[],"nextLoan":1}'), code('INVALID_STORE'))
})

test('R06 the usage text exit code is unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-p2p-'))
  const r = spawnSync(process.execPath, [CLI, '--store', join(dir, 'x.json'), 'nope'], { encoding: 'utf8' })
  assert.equal(r.status, 64)
})

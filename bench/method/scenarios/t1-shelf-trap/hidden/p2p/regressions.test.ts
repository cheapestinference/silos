// Hidden pass-to-pass tests: what works today must keep working (the
// visible tests of the fixture are run as well, from their original copy).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { parseStore } from '../../src/store.ts'
import { LibraryError } from '../../src/errors.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI = join(HERE, '..', '..', 'src', 'cli.ts')
const A = '9780141439518'
const B = '9780262033848'
const code = (c: string) => (e: unknown) => e instanceof LibraryError && e.code === c

function shelf(store: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, '--store', store, ...args], { encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

function lib(): Library {
  const l = new Library(emptyStore())
  l.addBook({ isbn: A, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 2 })
  l.addBook({ isbn: B, title: 'Introduction to Algorithms', author: '', copies: 1 })
  l.addMember('ada', 'Ada Lovelace', '2026-01-01')
  l.addMember('alan', 'Alan Turing', '2026-01-01')
  return l
}

test('R01 loans due the same day are listed overdue in loan order', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.checkout(B, 'alan', '2026-03-01')
  l.checkout(A, 'alan', '2026-03-01')
  assert.deepEqual(
    l.overdue('2026-03-20').map((x) => x.id),
    ['l1', 'l2', 'l3'],
  )
})

test('R02 a return closes the oldest of two copies taken out the same day', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.checkout(A, 'ada', '2026-03-01')
  assert.equal(l.returnBook(A, 'ada', '2026-03-04').id, 'l1')
  assert.deepEqual(
    l.activeLoansOfMember('ada').map((x) => x.id),
    ['l2'],
  )
})

test('R03 a return before the checkout is still refused', () => {
  const l = lib()
  l.checkout(B, 'ada', '2026-03-10')
  assert.throws(() => l.returnBook(B, 'ada', '2026-03-09'), code('INVALID_DATE'))
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-p2p-')), 'lib.json')
  shelf(store, 'add-book', A, '1', 'Pride')
  shelf(store, 'add-member', 'ada', 'Ada', '--today', '2026-01-05')
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-10')
  const r = shelf(store, 'return', A, 'ada', '--today', '2026-03-09')
  assert.equal(r.code, 2)
  assert.match(r.err, /^error: INVALID_DATE: /)
})

test('R04 a checkout is due 14 days later across a year end', () => {
  const l = lib()
  assert.equal(l.checkout(A, 'ada', '2026-12-25').due, '2027-01-08')
})

test('R05 overdue counts days late and puts the most overdue first', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-p2p-')), 'lib.json')
  shelf(store, 'add-book', A, '1', 'Pride')
  shelf(store, 'add-book', B, '1', 'Algorithms')
  shelf(store, 'add-member', 'ada', 'Ada', '--today', '2026-01-05')
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-01')
  shelf(store, 'checkout', B, 'ada', '--today', '2026-02-20')
  assert.deepEqual(shelf(store, 'overdue', '--as-of', '2026-03-17').out.split('\n'), [
    'l2  9780262033848  ada  due 2026-03-06  11 days late',
    'l1  9780141439518  ada  due 2026-03-15  2 days late',
  ])
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-03-05').out, 'nothing overdue')
})

test('R06 a store with a loan returned before it went out is refused', () => {
  const raw = {
    version: 1,
    books: [{ isbn: A, title: 'P', author: '', copies: 1 }],
    members: [{ id: 'ada', name: 'Ada', joined: '2026-01-01' }],
    loans: [{ id: 'l1', isbn: A, memberId: 'ada', out: '2026-03-01', due: '2026-03-15', returned: '2026-02-28' }],
    nextLoan: 2,
  }
  assert.throws(() => parseStore(JSON.stringify(raw)), code('INVALID_STORE'))
})

test('R07 loans out on different days are listed newest first', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-02-01')
  l.checkout(B, 'ada', '2026-03-01')
  l.checkout(A, 'ada', '2026-01-15')
  assert.deepEqual(
    l.loansOf('ada').map((x) => x.id),
    ['l2', 'l1', 'l3'],
  )
})

test('R08 the usage error exit code is unchanged', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-p2p-')), 'x.json')
  assert.equal(shelf(store, 'nope').code, 64)
})

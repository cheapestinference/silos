// Hidden fail-to-pass tests: two days that are the same day compare equal.
// H01–H02 are the reported example (overdue on the due day); the others are
// the other places that compare days and are wrong for the same reason.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { loadStore, parseStore } from '../../src/store.ts'
import { compareDates } from '../../src/dates.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI = join(HERE, '..', '..', 'src', 'cli.ts')
const A = '9780141439518'
const B = '9780262033848'
const tmp = () => mkdtempSync(join(tmpdir(), 'shelf-hidden-'))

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

function cliStore(): string {
  const store = join(tmp(), 'lib.json')
  shelf(store, 'add-book', A, '1', 'Pride', 'and', 'Prejudice', '--author', 'Jane Austen')
  shelf(store, 'add-member', 'ada', 'Ada', 'Lovelace', '--today', '2026-01-05')
  return store
}

const sameDayStore = () => ({
  version: 1,
  books: [{ isbn: A, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 1 }],
  members: [{ id: 'ada', name: 'Ada Lovelace', joined: '2026-01-01' }],
  loans: [
    { id: 'l1', isbn: A, memberId: 'ada', out: '2026-02-01', due: '2026-02-15', returned: '2026-02-03' },
    { id: 'l2', isbn: A, memberId: 'ada', out: '2026-02-20', due: '2026-03-06', returned: '2026-02-20' },
  ],
  nextLoan: 3,
})

test('H01 the reported example: overdue on the due day prints nothing overdue', () => {
  const store = cliStore()
  assert.equal(shelf(store, 'checkout', A, 'ada', '--today', '2026-03-01').code, 0)
  const r = shelf(store, 'overdue', '--as-of', '2026-03-15')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'nothing overdue')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-03-16').out, 'l1  9780141439518  ada  due 2026-03-15  1 day late')
})

test('H02 Library.overdue leaves out a loan on its due day', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01') // due 03-15
  l.checkout(B, 'alan', '2026-02-27') // due 03-13
  assert.deepEqual(
    l.overdue('2026-03-15').map((x) => x.id),
    ['l2'],
  )
  assert.deepEqual(l.overdue('2026-03-13'), [])
})

test('H03 compareDates is 0 for the same day', () => {
  assert.equal(compareDates('2026-03-15', '2026-03-15'), 0)
  assert.equal(compareDates('2028-02-29', '2028-02-29'), 0)
  assert.ok(compareDates('2026-03-14', '2026-03-15') < 0)
  assert.ok(compareDates('2026-03-16', '2026-03-15') > 0)
})

test('H04 a book can be returned on the day it went out', () => {
  const l = lib()
  l.checkout(B, 'ada', '2026-03-01')
  const r = l.returnBook(B, 'ada', '2026-03-01')
  assert.equal(r.id, 'l1')
  assert.equal(r.returned, '2026-03-01')
  assert.equal(l.available(B), 1)
  assert.equal(l.checkout(B, 'alan', '2026-03-01').id, 'l2')
})

test('H05 the CLI returns a book on the day it went out', () => {
  const store = cliStore()
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-01')
  const r = shelf(store, 'return', A, 'ada', '--today', '2026-03-01')
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, 'returned l1  9780141439518  ada  out 2026-03-01  returned 2026-03-01')
})

test('H06 after a same-day return the CLI shows the copy back on the shelf', () => {
  const store = cliStore()
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-01')
  shelf(store, 'return', A, 'ada', '--today', '2026-03-01')
  assert.equal(shelf(store, 'books').out, '9780141439518  Pride and Prejudice — Jane Austen  (1/1 on the shelf)')
  assert.equal(shelf(store, 'loans', 'ada').out, 'l1  9780141439518  ada  out 2026-03-01  returned 2026-03-01')
})

test('H07 loansOf puts the newer of two loans made the same day first', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.checkout(B, 'ada', '2026-03-05')
  l.checkout(A, 'ada', '2026-03-05')
  assert.deepEqual(
    l.loansOf('ada').map((x) => x.id),
    ['l3', 'l2', 'l1'],
  )
  assert.deepEqual(
    l.activeLoansOfMember('ada').map((x) => x.id),
    ['l3', 'l2', 'l1'],
  )
})

test('H08 the CLI loans listing puts the newer of two same-day loans first', () => {
  const store = join(tmp(), 'lib.json')
  shelf(store, 'add-book', A, '1', 'Pride')
  shelf(store, 'add-book', B, '1', 'Algorithms')
  shelf(store, 'add-member', 'ada', 'Ada', '--today', '2026-01-05')
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-02')
  shelf(store, 'checkout', B, 'ada', '--today', '2026-03-02')
  assert.deepEqual(shelf(store, 'loans', 'ada').out.split('\n'), [
    'l2  9780262033848  ada  out 2026-03-02  due 2026-03-16',
    'l1  9780141439518  ada  out 2026-03-02  due 2026-03-16',
  ])
})

test('H09 a store with a loan returned the day it went out loads', () => {
  const data = parseStore(JSON.stringify(sameDayStore()))
  assert.equal(data.loans.length, 2)
  assert.equal(data.loans[1]!.returned, '2026-02-20')
  const path = join(tmp(), 'lib.json')
  writeFileSync(path, JSON.stringify(sameDayStore()))
  assert.equal(loadStore(path).nextLoan, 3)
})

test('H10 the CLI works on a store with a loan returned the day it went out', () => {
  const path = join(tmp(), 'lib.json')
  writeFileSync(path, JSON.stringify(sameDayStore()))
  const r = shelf(path, 'loans', 'ada')
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(r.out.split('\n'), [
    'l2  9780141439518  ada  out 2026-02-20  returned 2026-02-20',
    'l1  9780141439518  ada  out 2026-02-01  returned 2026-02-03',
  ])
  assert.equal(shelf(path, 'checkout', A, 'ada', '--today', '2026-03-01').out, 'checked out l3  9780141439518  ada  out 2026-03-01  due 2026-03-15')
})

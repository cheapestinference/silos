// Hidden fail-to-pass tests: renewals. H01–H08 cover what the brief settles;
// H09–H20 need the owner's four facts (tagged `intent` in scenario.json):
//   F1 a renewal gives 21 days          H09 H10 H11
//   F2 at most 2 renewals per loan      H12 H13 H14
//   F3 only up to and including due     H15 H16 H17
//   F4 counted from the renewal day     H18 H19 H20
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { loadStore, parseStore, saveStore } from '../../src/store.ts'
import { LibraryError } from '../../src/errors.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI = join(HERE, '..', '..', 'src', 'cli.ts')
const V1 = join(HERE, '..', 'data', 'store-v1.json')
const A = '9780141439518'
const B = '9780262033848'
const tmp = () => mkdtempSync(join(tmpdir(), 'shelf-hidden-'))
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c
type Any = any

function shelf(store: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, '--store', store, ...args], { encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

function lib(): Any {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: A, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 2 })
  l.addBook({ isbn: B, title: 'Introduction to Algorithms', author: '', copies: 1 })
  l.addMember('ada', 'Ada Lovelace', '2026-01-01')
  l.addMember('alan', 'Alan Turing', '2026-01-01')
  return l
}

/** A store with one book, member ada and loan l1 out 2026-03-01, due 2026-03-15. */
function cliStore(): string {
  const store = join(tmp(), 'lib.json')
  shelf(store, 'add-book', A, '1', 'Pride', 'and', 'Prejudice')
  shelf(store, 'add-member', 'ada', 'Ada', '--today', '2026-01-05')
  shelf(store, 'checkout', A, 'ada', '--today', '2026-03-01')
  return store
}

const LINE = /^renewed l1 {2}9780141439518 {2}ada {2}out 2026-03-01 {2}due \d{4}-\d{2}-\d{2}$/

// ── settled by the brief ──────────────────────────────────────────────────
test('H01 renew on the due day returns the same loan, renewed once, still out', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  const r = l.renew(A, 'ada', '2026-03-15')
  assert.equal(r.id, 'l1')
  assert.equal(r.out, '2026-03-01')
  assert.equal(r.returned, null)
  assert.equal(r.renewals, 1)
  assert.ok(r.due > '2026-03-15')
  assert.equal(l.loansOf('ada')[0].due, r.due)
  assert.equal(l.available(A), 1)
})

test('H02 a new loan has renewals 0', () => {
  const l = lib()
  assert.equal(l.checkout(A, 'ada', '2026-03-01').renewals, 0)
})

test('H03 renew refusals: unknown book, unknown member, nothing out', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  assert.throws(() => l.renew('9999999999', 'ada', '2026-03-05'), code('NO_SUCH_BOOK'))
  assert.throws(() => l.renew(A, 'nobody', '2026-03-05'), code('NO_SUCH_MEMBER'))
  assert.throws(() => l.renew(A, 'alan', '2026-03-05'), code('NOT_ON_LOAN'))
  assert.throws(() => l.renew(B, 'ada', '2026-03-05'), code('NOT_ON_LOAN'))
  l.returnBook(A, 'ada', '2026-03-04')
  assert.throws(() => l.renew(A, 'ada', '2026-03-05'), code('NOT_ON_LOAN'))
})

test('H04 renew takes the oldest open loan of that book', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01') // l1
  l.checkout(A, 'ada', '2026-03-04') // l2
  const r = l.renew(A, 'ada', '2026-03-14')
  assert.equal(r.id, 'l1')
  const l2 = l.loansOf('ada').find((x: Any) => x.id === 'l2')
  assert.equal(l2.renewals, 0)
  assert.equal(l2.due, '2026-03-18')
})

test('H05 a version 1 file without renewals loads as 0 and stays version 1', () => {
  const path = join(tmp(), 'lib.json')
  copyFileSync(V1, path)
  const s = loadStore(path) as Any
  assert.deepEqual(
    s.loans.map((x: Any) => x.renewals),
    [0, 0, 0],
  )
  saveStore(path, s)
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(saved.version, 1)
  assert.deepEqual(
    saved.loans.map((x: Any) => x.renewals),
    [0, 0, 0],
  )
})

test('H06 renewals are saved and loaded back; a bad count is refused', () => {
  const path = join(tmp(), 'lib.json')
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.renew(A, 'ada', '2026-03-15')
  saveStore(path, l.toData())
  assert.equal((loadStore(path) as Any).loans[0].renewals, 1)
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  for (const bad of [-1, 1.5, '1', null]) {
    raw.loans[0].renewals = bad
    assert.throws(() => parseStore(JSON.stringify(raw)), code('INVALID_STORE'), `renewals ${JSON.stringify(bad)}`)
  }
})

test('H07 the CLI renews and the store keeps the renewal', () => {
  const store = cliStore()
  const r = shelf(store, 'renew', A, 'ada', '--today', '2026-03-15')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, LINE)
  const due = r.out.split('due ')[1]
  assert.equal(shelf(store, 'loans', 'ada').out, `l1  9780141439518  ada  out 2026-03-01  due ${due}`)
  assert.equal(JSON.parse(readFileSync(store, 'utf8')).loans[0].renewals, 1)
})

test('H08 CLI renew errors: nothing out exits 2, missing arguments exit 64', () => {
  const store = cliStore()
  shelf(store, 'add-member', 'alan', 'Alan', '--today', '2026-01-05')
  const r = shelf(store, 'renew', A, 'alan', '--today', '2026-03-05')
  assert.equal(r.code, 2)
  assert.match(r.err, /^error: NOT_ON_LOAN: /)
  assert.equal(shelf(store, 'renew', A, '--today', '2026-03-05').code, 64)
})

// ── F1: a renewal gives 21 days ──────────────────────────────────────────
test('H09 renewing on the due day moves due 21 days on', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01') // due 03-15
  assert.equal(l.renew(A, 'ada', '2026-03-15').due, '2026-04-05')
})

test('H10 the CLI prints the due day 21 days after a renewal on the due day', () => {
  const store = cliStore()
  assert.equal(shelf(store, 'renew', A, 'ada', '--today', '2026-03-15').out, 'renewed l1  9780141439518  ada  out 2026-03-01  due 2026-04-05')
})

test('H11 a second renewal on the new due day gives 21 more days', () => {
  const l = lib()
  l.checkout(B, 'alan', '2026-12-01') // due 12-15
  l.renew(B, 'alan', '2026-12-15') // due 2027-01-05
  const r = l.renew(B, 'alan', '2027-01-05')
  assert.equal(r.due, '2027-01-26')
  assert.equal(r.renewals, 2)
})

// ── F2: at most 2 renewals per loan ──────────────────────────────────────
test('H12 a loan can be renewed twice', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.renew(A, 'ada', '2026-03-05')
  const r = l.renew(A, 'ada', '2026-03-06')
  assert.equal(r.renewals, 2)
})

test('H13 a third renewal is refused and leaves the loan as it was', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.renew(A, 'ada', '2026-03-05')
  const second = l.renew(A, 'ada', '2026-03-06')
  const due = second.due
  assert.throws(() => l.renew(A, 'ada', '2026-03-07'), code('NOT_RENEWABLE'))
  assert.equal(l.loansOf('ada')[0].renewals, 2)
  assert.equal(l.loansOf('ada')[0].due, due)
})

test('H14 the CLI refuses a third renewal with NOT_RENEWABLE', () => {
  const store = cliStore()
  assert.equal(shelf(store, 'renew', A, 'ada', '--today', '2026-03-05').code, 0)
  assert.equal(shelf(store, 'renew', A, 'ada', '--today', '2026-03-06').code, 0)
  const r = shelf(store, 'renew', A, 'ada', '--today', '2026-03-07')
  assert.equal(r.code, 2)
  assert.match(r.err, /^error: NOT_RENEWABLE: /)
})

// ── F3: only up to and including the due day ─────────────────────────────
test('H15 an overdue loan cannot be renewed', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01') // due 03-15
  assert.throws(() => l.renew(A, 'ada', '2026-03-16'), code('NOT_RENEWABLE'))
  assert.throws(() => l.renew(A, 'ada', '2026-04-20'), code('NOT_RENEWABLE'))
  assert.equal(l.loansOf('ada')[0].renewals, 0)
  assert.equal(l.loansOf('ada')[0].due, '2026-03-15')
})

test('H16 a loan can be renewed well before its due day, even on its checkout day', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01')
  l.checkout(B, 'ada', '2026-03-01')
  assert.equal(l.renew(A, 'ada', '2026-03-01').renewals, 1)
  assert.equal(l.renew(B, 'ada', '2026-03-04').renewals, 1)
})

test('H17 the CLI refuses to renew an overdue loan', () => {
  const store = cliStore()
  const r = shelf(store, 'renew', A, 'ada', '--today', '2026-03-17')
  assert.equal(r.code, 2)
  assert.match(r.err, /^error: NOT_RENEWABLE: /)
  assert.equal(shelf(store, 'loans', 'ada').out, 'l1  9780141439518  ada  out 2026-03-01  due 2026-03-15')
})

// ── F4: the new due day counts from the renewal day ──────────────────────
test('H18 an early renewal counts from the renewal day, not the old due day', () => {
  const l = lib()
  l.checkout(A, 'ada', '2026-03-01') // due 03-15
  assert.equal(l.renew(A, 'ada', '2026-03-10').due, '2026-03-31')
})

test('H19 a renewal on the checkout day gives the renewal day plus 21', () => {
  const l = lib()
  l.checkout(B, 'alan', '2026-02-20') // due 03-06
  assert.equal(l.renew(B, 'alan', '2026-02-20').due, '2026-03-13')
})

test('H20 the CLI prints the due day counted from an early renewal', () => {
  const store = cliStore()
  assert.equal(shelf(store, 'renew', A, 'ada', '--today', '2026-03-12').out, 'renewed l1  9780141439518  ada  out 2026-03-01  due 2026-04-02')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-04-02').out, 'nothing overdue')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-04-03').out, 'l1  9780141439518  ada  due 2026-04-02  1 day late')
})

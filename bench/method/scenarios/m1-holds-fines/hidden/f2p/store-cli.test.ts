// Hidden fail-to-pass tests: store version 2 and the new CLI commands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
const B1 = '9780141439518'
const tmp = () => mkdtempSync(join(tmpdir(), 'shelf-hidden-'))
type Any = any

function shelf(store: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, '--store', store, ...args], { encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

test('S01 a new store is version 2 with empty holds and payments', () => {
  const s = emptyStore() as Any
  assert.equal(s.version, 2)
  assert.deepEqual([s.holds, s.payments, s.nextHold, s.nextPayment], [[], [], 1, 1])
})

test('S02 a version 1 file loads with no holds and no payments and saves as version 2', () => {
  const path = join(tmp(), 'lib.json')
  copyFileSync(V1, path)
  const s = loadStore(path) as Any
  assert.equal(s.loans.length, 3)
  assert.deepEqual([s.holds, s.payments], [[], []])
  const l = new Library(s) as Any
  l.checkout('9780262033848', 'alan', '2026-03-01')
  saveStore(path, l.toData())
  const back = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(back.version, 2)
  assert.ok(Array.isArray(back.holds) && Array.isArray(back.payments))
  assert.ok(Number.isInteger(back.nextHold) && Number.isInteger(back.nextPayment))
})

test('S03 holds and payments survive a save and a load', () => {
  const path = join(tmp(), 'lib.json')
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride', author: '', copies: 1 })
  l.addMember('ada', 'Ada', '2026-01-01')
  l.addMember('alan', 'Alan', '2026-01-01')
  l.checkout(B1, 'ada', '2026-01-01')
  l.placeHold(B1, 'alan', '2026-01-02')
  l.returnBook(B1, 'ada', '2026-01-20')
  l.pay('ada', 50, '2026-01-20')
  saveStore(path, l.toData())
  const again = new Library(loadStore(path)) as Any
  assert.deepEqual(again.toData(), JSON.parse(JSON.stringify(l.toData())))
  assert.equal(again.placeHold(B1, 'ada', '2026-01-21').id, 'h2')
  assert.equal(again.finesOwed('ada', '2026-01-21'), 75)
})

test('S04 a version 2 store with a broken hold or payment is refused', () => {
  const isInvalid = (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === 'INVALID_STORE'
  const base = {
    version: 2,
    books: [{ isbn: B1, title: 'P', author: '', copies: 1 }],
    members: [{ id: 'ada', name: 'Ada', joined: '2026-01-01' }],
    loans: [],
    holds: [],
    payments: [],
    nextLoan: 1,
    nextHold: 1,
    nextPayment: 1,
  }
  assert.doesNotThrow(() => parseStore(JSON.stringify(base)))
  assert.throws(
    () => parseStore(JSON.stringify({ ...base, holds: [{ id: 'h1', isbn: B1, memberId: 'ada', placed: 'soon', status: 'waiting', readyOn: null }] })),
    isInvalid,
  )
  assert.throws(
    () => parseStore(JSON.stringify({ ...base, holds: [{ id: 'h1', isbn: B1, memberId: 'ada', placed: '2026-01-01', status: 'lost', readyOn: null }] })),
    isInvalid,
  )
  assert.throws(() => parseStore(JSON.stringify({ ...base, payments: [{ id: 'p1', memberId: 'ada', cents: 'ten', on: '2026-01-01' }] })), isInvalid)
  const { holds: _h, ...noHolds } = base
  assert.throws(() => parseStore(JSON.stringify(noHolds)), isInvalid)
})

function cliStore(): string {
  const store = join(tmp(), 'lib.json')
  shelf(store, 'add-book', B1, '1', 'Pride', '--author', 'Jane Austen')
  for (const id of ['ada', 'alan', 'grace']) shelf(store, 'add-member', id, id, '--today', '2026-01-01')
  shelf(store, 'checkout', B1, 'ada', '--today', '2026-03-01')
  return store
}

test('C01 hold prints its id and queue position', () => {
  const store = cliStore()
  const a = shelf(store, 'hold', B1, 'alan', '--today', '2026-03-02')
  assert.equal(a.code, 0)
  assert.equal(a.out, `hold h1 placed: ${B1} for alan (position 1)`)
  assert.equal(shelf(store, 'hold', B1, 'grace', '--today', '2026-03-02').out, `hold h2 placed: ${B1} for grace (position 2)`)
  const dup = shelf(store, 'hold', B1, 'grace', '--today', '2026-03-03')
  assert.equal(dup.code, 2)
  assert.match(dup.err, /^error: DUPLICATE: /)
})

test('C02 return announces the hold it made ready; holds lists the queue', () => {
  const store = cliStore()
  shelf(store, 'hold', B1, 'alan', '--today', '2026-03-02')
  shelf(store, 'hold', B1, 'grace', '--today', '2026-03-02')
  const r = shelf(store, 'return', B1, 'ada', '--today', '2026-03-05')
  assert.equal(r.code, 0)
  assert.deepEqual(r.out.split('\n'), [`returned l1  ${B1}  ada  out 2026-03-01  returned 2026-03-05`, 'hold h1 ready for alan until 2026-03-08'])
  assert.deepEqual(shelf(store, 'holds', B1, '--today', '2026-03-05').out.split('\n'), ['h1  alan  ready until 2026-03-08', 'h2  grace  waiting'])
  const blocked = shelf(store, 'checkout', B1, 'grace', '--today', '2026-03-06')
  assert.equal(blocked.code, 2)
  assert.match(blocked.err, /^error: RESERVED: /)
})

test('C03 cancel-hold prints the cancelled hold; an empty queue says no holds', () => {
  const store = cliStore()
  shelf(store, 'hold', B1, 'alan', '--today', '2026-03-02')
  assert.equal(shelf(store, 'cancel-hold', B1, 'alan', '--today', '2026-03-03').out, 'hold h1 cancelled')
  assert.equal(shelf(store, 'holds', B1, '--today', '2026-03-03').out, 'no holds')
})

test('C04 fines and pay print dollars', () => {
  const store = cliStore() // ada: due 03-15
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-03-15').out, 'ada owes $0.00')
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-03-18').out, 'ada owes $0.75')
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-09-01').out, 'ada owes $10.00')
  shelf(store, 'return', B1, 'ada', '--today', '2026-03-29') // 14 days: 350
  const p = shelf(store, 'pay', 'ada', '125', '--today', '2026-03-29')
  assert.equal(p.code, 0)
  assert.equal(p.out, 'paid $1.25, ada owes $2.25')
  const over = shelf(store, 'pay', 'ada', '226', '--today', '2026-03-29')
  assert.equal(over.code, 2)
  assert.match(over.err, /^error: OVERPAYMENT: /)
})

test('C05 the CLI keeps a version 1 store working', () => {
  const store = join(tmp(), 'lib.json')
  writeFileSync(store, readFileSync(V1))
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-02-20').out, 'ada owes $5.00')
  const c = shelf(store, 'checkout', '9780262033848', 'ada', '--today', '2026-02-20')
  assert.equal(c.code, 2)
  assert.match(c.err, /^error: FINES_BLOCKED: /)
})

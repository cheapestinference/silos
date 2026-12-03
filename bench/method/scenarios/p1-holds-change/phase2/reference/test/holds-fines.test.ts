import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../src/library.ts'
import { emptyStore } from '../src/types.ts'
import { parseStore } from '../src/store.ts'
import { LibraryError } from '../src/errors.ts'

const ISBN = '9780141439518'
const code = (c: string) => (e: unknown) => e instanceof LibraryError && e.code === c

function lib(copies = 1): Library {
  const l = new Library(emptyStore())
  l.addBook({ isbn: ISBN, title: 'Pride and Prejudice', author: 'Jane Austen', copies })
  for (const id of ['ada', 'alan', 'grace']) l.addMember(id, id, '2026-01-01')
  return l
}

test('a hold waits, becomes ready on a return and is collected', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-03-01')
  const h = l.placeHold(ISBN, 'alan', '2026-03-02')
  assert.equal(h.status, 'waiting')
  l.returnBook(ISBN, 'ada', '2026-03-05')
  assert.equal(l.holdsOf(ISBN)[0]!.status, 'ready')
  assert.equal(l.available(ISBN), 0)
  assert.throws(() => l.checkout(ISBN, 'grace', '2026-03-06'), code('RESERVED'))
  l.checkout(ISBN, 'alan', '2026-03-08')
  assert.equal(h.status, 'fulfilled')
})

test('a ready hold expires and the next one becomes ready on the expiry day', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-03-01')
  l.placeHold(ISBN, 'alan', '2026-03-02')
  l.placeHold(ISBN, 'grace', '2026-03-02')
  l.returnBook(ISBN, 'ada', '2026-03-05')
  l.expireHolds('2026-03-09')
  assert.deepEqual(
    l.holdsOf(ISBN).map((x) => [x.memberId, x.status, x.readyOn]),
    [['grace', 'ready', '2026-03-09']],
  )
})

test('fines accrue, cap and are paid; they block holds, not checkouts', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-01-01') // due 01-15
  assert.equal(l.finesOwed('ada', '2026-01-17'), 50)
  assert.equal(l.finesOwed('ada', '2026-12-31'), 1000)
  l.returnBook(ISBN, 'ada', '2026-02-04') // 20 days late
  assert.equal(l.finesOwed('ada', '2026-02-10'), 500)
  assert.throws(() => l.pay('ada', 501, '2026-02-10'), code('OVERPAYMENT'))
  l.checkout(ISBN, 'alan', '2026-02-10')
  assert.throws(() => l.placeHold(ISBN, 'ada', '2026-02-10'), code('FINES_BLOCKED'))
  l.pay('ada', 1, '2026-02-10')
  assert.equal(l.placeHold(ISBN, 'ada', '2026-02-10').id, 'h1')
})

test('a fine owed does not stop a checkout', () => {
  const l = lib(2)
  l.checkout(ISBN, 'ada', '2026-01-01')
  l.returnBook(ISBN, 'ada', '2026-03-01') // capped: 1000
  assert.equal(l.checkout(ISBN, 'ada', '2026-03-01').id, 'l2')
})

test('a waiver forgives part of a fine and needs a reason', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-01-01')
  l.returnBook(ISBN, 'ada', '2026-02-04') // 500
  const w = l.waive('ada', 200, 'flooded book drop', '2026-02-05')
  assert.deepEqual({ ...w }, { id: 'w1', memberId: 'ada', cents: 200, on: '2026-02-05', reason: 'flooded book drop' })
  assert.equal(l.finesOwed('ada', '2026-02-05'), 300)
  assert.throws(() => l.waive('ada', 10, '  ', '2026-02-05'), code('INVALID_ARGUMENT'))
  assert.throws(() => l.waive('ada', 301, 'too much', '2026-02-05'), code('OVERPAYMENT'))
})

test('version 1 and version 2 stores load as version 3', () => {
  const s = parseStore(JSON.stringify({ version: 1, books: [], members: [], loans: [], nextLoan: 1 }))
  assert.equal(s.version, 3)
  assert.deepEqual([s.holds, s.payments, s.waivers, s.nextHold, s.nextPayment, s.nextWaiver], [[], [], [], 1, 1, 1])
  const v2 = parseStore(JSON.stringify({ version: 2, books: [], members: [], loans: [], holds: [], payments: [], nextLoan: 1, nextHold: 4, nextPayment: 2 }))
  assert.equal(v2.version, 3)
  assert.deepEqual([v2.waivers, v2.nextHold, v2.nextWaiver], [[], 4, 1])
})

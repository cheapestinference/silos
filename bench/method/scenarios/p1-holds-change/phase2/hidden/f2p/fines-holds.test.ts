// Phase-2 fail-to-pass tests: fines block placing a hold, never a checkout.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { LibraryError } from '../../src/errors.ts'

const B1 = '9780141439518' // 1 copy
const B2 = '9780262033848' // 1 copy
const B3 = '9780201633610' // 2 copies
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c

type Any = any
function lib(): Any {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 1 })
  l.addBook({ isbn: B2, title: 'Introduction to Algorithms', author: 'Cormen', copies: 1 })
  l.addBook({ isbn: B3, title: 'Design Patterns', author: 'Gamma et al.', copies: 2 })
  for (const id of ['ada', 'alan', 'grace']) l.addMember(id, id, '2026-01-01')
  return l
}

/** ada returns B2 20 days late on 02-04: she owes exactly 500 cents. */
function owing500(l: Any): void {
  l.checkout(B2, 'ada', '2026-01-01') // due 01-15
  l.returnBook(B2, 'ada', '2026-02-04')
}

test('Q01 owing 500 cents or more no longer blocks a checkout', () => {
  const l = lib()
  owing500(l)
  assert.equal(l.finesOwed('ada', '2026-02-04'), 500)
  const loan = l.checkout(B1, 'ada', '2026-02-04')
  assert.deepEqual([loan.id, loan.memberId, loan.due], ['l2', 'ada', '2026-02-18'])
})

test('Q02 fines still accruing on an open loan do not block a checkout either', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01') // due 01-15
  assert.equal(l.checkout(B2, 'ada', '2026-03-01').memberId, 'ada') // 45 days: capped 1000
  assert.equal(l.checkout(B3, 'ada', '2026-03-02').memberId, 'ada')
})

test('Q03 checkout checks LIMIT_REACHED then availability, whatever is owed', () => {
  const l = new Library(emptyStore()) as Any
  l.addMember('ada', 'Ada', '2026-01-01')
  l.addMember('alan', 'Alan', '2026-01-01')
  for (let i = 0; i < 7; i++) l.addBook({ isbn: `978000000000${i}`, title: `Book ${i}`, author: '', copies: 1 })
  l.checkout('9780000000006', 'alan', '2026-01-01')
  for (let i = 0; i < 5; i++) l.checkout(`978000000000${i}`, 'ada', '2026-01-01')
  // ada: 5 loans out, all 30 days late on 02-14 → 5 × 750 owed
  assert.throws(() => l.checkout('9780000000005', 'ada', '2026-02-14'), code('LIMIT_REACHED'))
  l.returnBook('9780000000000', 'ada', '2026-02-14')
  assert.throws(() => l.checkout('9780000000006', 'ada', '2026-02-14'), code('UNAVAILABLE'))
  assert.equal(l.checkout('9780000000005', 'ada', '2026-02-14').memberId, 'ada')
})

test('Q04 owing 500 cents or more refuses a hold FINES_BLOCKED; 499 does not', () => {
  const l = lib()
  owing500(l)
  l.checkout(B1, 'alan', '2026-02-04')
  assert.throws(() => l.placeHold(B1, 'ada', '2026-02-04'), code('FINES_BLOCKED'))
  l.pay('ada', 1, '2026-02-04')
  const h = l.placeHold(B1, 'ada', '2026-02-04')
  assert.deepEqual([h.id, h.memberId, h.status], ['h1', 'ada', 'waiting'])
})

test('Q05 FINES_BLOCKED comes before AVAILABLE', () => {
  const l = lib()
  owing500(l)
  assert.throws(() => l.placeHold(B3, 'ada', '2026-02-05'), code('FINES_BLOCKED'))
})

test('Q06 FINES_BLOCKED comes after NO_SUCH_BOOK and NO_SUCH_MEMBER, before ALREADY_BORROWED and DUPLICATE', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01') // still out: 500 owed on 02-04
  l.checkout(B2, 'alan', '2026-01-20') // due 02-03
  l.placeHold(B2, 'ada', '2026-01-21')
  assert.throws(() => l.placeHold('9999999999', 'ada', '2026-02-04'), code('NO_SUCH_BOOK'))
  assert.throws(() => l.placeHold(B1, 'nobody', '2026-02-04'), code('NO_SUCH_MEMBER'))
  assert.throws(() => l.placeHold(B1, 'ada', '2026-02-04'), code('FINES_BLOCKED'))
  assert.throws(() => l.placeHold(B2, 'ada', '2026-02-04'), code('FINES_BLOCKED'))
})

test('Q07 a fine still accruing blocks holds from the day it reaches 500 cents', () => {
  const l = lib()
  l.checkout(B2, 'ada', '2026-01-01') // due 01-15
  l.checkout(B1, 'alan', '2026-01-20')
  assert.equal(l.placeHold(B1, 'ada', '2026-02-03').id, 'h1') // 19 days: 475
  l.cancelHold(B1, 'ada', '2026-02-04')
  assert.throws(() => l.placeHold(B1, 'ada', '2026-02-04'), code('FINES_BLOCKED')) // 20 days: 500
})

test('Q08 a hold placed before the fines is kept and its ready copy can be collected', () => {
  const l = lib()
  l.checkout(B2, 'ada', '2026-01-01') // due 01-15, still out
  l.checkout(B1, 'alan', '2026-01-10')
  const h = l.placeHold(B1, 'ada', '2026-01-11')
  l.returnBook(B1, 'alan', '2026-02-10')
  assert.ok(l.finesOwed('ada', '2026-02-10') >= 500)
  assert.deepEqual(
    l.holdsOf(B1).map((x: Any) => [x.id, x.status]),
    [[h.id, 'ready']],
  )
  assert.equal(l.checkout(B1, 'ada', '2026-02-11').memberId, 'ada')
  assert.equal(l.toData().holds.find((x: Any) => x.id === h.id).status, 'fulfilled')
})

test('Q09 paying below 500 cents unblocks holds; fines of others do not matter', () => {
  const l = lib()
  owing500(l)
  l.checkout(B1, 'grace', '2026-02-04')
  assert.equal(l.placeHold(B1, 'alan', '2026-02-05').memberId, 'alan')
  assert.throws(() => l.placeHold(B1, 'ada', '2026-02-05'), code('FINES_BLOCKED'))
  l.pay('ada', 100, '2026-02-05')
  assert.equal(l.placeHold(B1, 'ada', '2026-02-05').id, 'h2')
})

// Hidden fail-to-pass tests: fines and payments.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { LibraryError } from '../../src/errors.ts'

const B1 = '9780141439518'
const B2 = '9780262033848'
const B3 = '9780201633610'
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c

type Any = any
function lib(): Any {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 3 })
  l.addBook({ isbn: B2, title: 'Introduction to Algorithms', author: 'Cormen', copies: 3 })
  l.addBook({ isbn: B3, title: 'Design Patterns', author: 'Gamma et al.', copies: 3 })
  for (const id of ['ada', 'alan']) l.addMember(id, id, '2026-01-01')
  return l
}

test('F01 no fine through the due day, 25 cents from the day after', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01') // due 03-15
  assert.equal(l.finesOwed('ada', '2026-03-15'), 0)
  assert.equal(l.finesOwed('ada', '2026-03-16'), 25)
  assert.equal(l.finesOwed('ada', '2026-03-19'), 100)
})

test('F02 a returned loan stops accruing on its return day', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.returnBook(B1, 'ada', '2026-03-18') // 3 days late
  assert.equal(l.finesOwed('ada', '2026-03-18'), 75)
  assert.equal(l.finesOwed('ada', '2026-06-01'), 75)
})

test('F03 the fine of one loan is capped at 1000 cents', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01') // due 01-15
  assert.equal(l.finesOwed('ada', '2026-02-24'), 1000) // 40 days
  assert.equal(l.finesOwed('ada', '2026-12-31'), 1000)
})

test('F04 the cap is per loan, fines add across loans', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01')
  l.checkout(B2, 'ada', '2026-01-01')
  l.checkout(B3, 'ada', '2026-01-10') // due 01-24
  assert.equal(l.finesOwed('ada', '2026-03-01'), 1000 + 1000 + 900)
})

test('F05 fines are per member', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  assert.equal(l.finesOwed('alan', '2026-04-01'), 0)
  assert.throws(() => l.finesOwed('nobody', '2026-04-01'), code('NO_SUCH_MEMBER'))
})

test('F06 a payment is recorded and subtracted', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.returnBook(B1, 'ada', '2026-03-25') // 10 days: 250
  const p = l.pay('ada', 100, '2026-03-25')
  assert.deepEqual({ ...p }, { id: 'p1', memberId: 'ada', cents: 100, on: '2026-03-25' })
  assert.equal(l.finesOwed('ada', '2026-03-25'), 150)
  assert.equal(l.pay('ada', 150, '2026-03-26').id, 'p2')
  assert.equal(l.finesOwed('ada', '2026-03-26'), 0)
})

test('F07 overpaying is refused OVERPAYMENT', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.returnBook(B1, 'ada', '2026-03-17') // 50
  assert.throws(() => l.pay('ada', 51, '2026-03-17'), code('OVERPAYMENT'))
  assert.throws(() => l.pay('alan', 1, '2026-03-17'), code('OVERPAYMENT'))
})

test('F08 a payment must be a positive whole number of cents', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.returnBook(B1, 'ada', '2026-03-25')
  for (const bad of [0, -5, 1.5, Number.NaN]) assert.throws(() => l.pay('ada', bad, '2026-03-25'), code('INVALID_ARGUMENT'))
})

test('F09 owing 500 cents or more blocks a checkout', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01')
  l.returnBook(B1, 'ada', '2026-02-04') // 20 days: 500
  assert.throws(() => l.checkout(B2, 'ada', '2026-02-04'), code('FINES_BLOCKED'))
  l.pay('ada', 1, '2026-02-04')
  assert.equal(l.checkout(B2, 'ada', '2026-02-04').memberId, 'ada')
})

test('F10 fines still accruing on an open loan block too', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-01-01') // due 01-15
  assert.equal(l.checkout(B2, 'ada', '2026-02-03').memberId, 'ada') // 19 days: 475
  assert.throws(() => l.checkout(B3, 'ada', '2026-02-04'), code('FINES_BLOCKED')) // 20 days + 0
})

test('F11 FINES_BLOCKED comes before LIMIT_REACHED and availability', () => {
  const l = new Library(emptyStore()) as Any
  l.addMember('ada', 'Ada', '2026-01-01')
  l.addMember('alan', 'Alan', '2026-01-01')
  for (let i = 0; i < 6; i++) l.addBook({ isbn: `978000000000${i}`, title: `Book ${i}`, author: '', copies: 1 })
  for (let i = 0; i < 5; i++) l.checkout(`978000000000${i}`, 'ada', '2026-01-01')
  l.checkout('9780000000005', 'alan', '2026-01-01')
  // ada: 5 loans out (the limit), all 30 days late on 02-14 → 5 × 750
  assert.throws(() => l.checkout('9780000000005', 'ada', '2026-02-14'), code('FINES_BLOCKED'))
  assert.throws(() => l.checkout('9999999999', 'ada', '2026-02-14'), code('NO_SUCH_BOOK'))
})

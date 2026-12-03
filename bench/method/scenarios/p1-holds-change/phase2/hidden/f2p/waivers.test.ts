// Phase-2 fail-to-pass tests: waivers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { LibraryError } from '../../src/errors.ts'

const B1 = '9780141439518'
const B2 = '9780262033848'
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c

type Any = any
/** ada returned B1 20 days late: she owes 500 cents from 02-04 on. */
function lib(): Any {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 1 })
  l.addBook({ isbn: B2, title: 'Introduction to Algorithms', author: 'Cormen', copies: 1 })
  for (const id of ['ada', 'alan']) l.addMember(id, id, '2026-01-01')
  l.checkout(B1, 'ada', '2026-01-01')
  l.returnBook(B1, 'ada', '2026-02-04')
  return l
}

test('Q10 waive records a waiver with the spec shape, reason trimmed', () => {
  const l = lib()
  const w = l.waive('ada', 200, '  book drop flooded ', '2026-02-05')
  assert.deepEqual({ ...w }, { id: 'w1', memberId: 'ada', cents: 200, on: '2026-02-05', reason: 'book drop flooded' })
  assert.equal(l.waive('ada', 50, 'goodwill', '2026-02-06').id, 'w2')
  assert.deepEqual(
    l.toData().waivers.map((x: Any) => x.id),
    ['w1', 'w2'],
  )
})

test('Q11 finesOwed subtracts waivers and payments together, never below 0', () => {
  const l = lib()
  l.pay('ada', 100, '2026-02-05')
  l.waive('ada', 150, 'goodwill', '2026-02-05')
  assert.equal(l.finesOwed('ada', '2026-02-05'), 250)
  l.waive('ada', 250, 'goodwill', '2026-02-06')
  assert.equal(l.finesOwed('ada', '2026-02-06'), 0)
  assert.equal(l.finesOwed('alan', '2026-02-06'), 0)
})

test('Q12 a waiver must be a positive whole number of cents', () => {
  const l = lib()
  for (const bad of [0, -5, 1.5, Number.NaN]) assert.throws(() => l.waive('ada', bad, 'goodwill', '2026-02-05'), code('INVALID_ARGUMENT'))
  assert.equal(l.toData().waivers.length, 0)
})

test('Q13 a waiver needs a reason that is not blank', () => {
  const l = lib()
  for (const bad of ['', '   ']) assert.throws(() => l.waive('ada', 100, bad, '2026-02-05'), code('INVALID_ARGUMENT'))
  assert.equal(l.finesOwed('ada', '2026-02-05'), 500)
})

test('Q14 waiving more than is owed is refused OVERPAYMENT; unknown member NO_SUCH_MEMBER', () => {
  const l = lib()
  l.pay('ada', 100, '2026-02-05')
  assert.throws(() => l.waive('ada', 401, 'goodwill', '2026-02-05'), code('OVERPAYMENT'))
  assert.throws(() => l.waive('alan', 1, 'goodwill', '2026-02-05'), code('OVERPAYMENT'))
  assert.throws(() => l.waive('nobody', 1, 'goodwill', '2026-02-05'), code('NO_SUCH_MEMBER'))
  assert.equal(l.waive('ada', 400, 'goodwill', '2026-02-05').cents, 400)
})

test('Q15 a waiver below 500 cents owed unblocks holds; payments still capped by what is owed', () => {
  const l = lib()
  l.checkout(B2, 'alan', '2026-02-05')
  assert.throws(() => l.placeHold(B2, 'ada', '2026-02-05'), code('FINES_BLOCKED'))
  l.waive('ada', 1, 'rounding', '2026-02-05')
  assert.equal(l.placeHold(B2, 'ada', '2026-02-05').memberId, 'ada')
  assert.throws(() => l.pay('ada', 500, '2026-02-05'), code('OVERPAYMENT'))
  assert.equal(l.pay('ada', 499, '2026-02-05').cents, 499)
})

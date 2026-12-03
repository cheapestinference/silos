// Hidden fail-to-pass tests: holds. Bound only to the API the spec names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { LibraryError } from '../../src/errors.ts'

const B1 = '9780141439518' // 1 copy
const B2 = '9780262033848' // 2 copies
const code = (c: string) => (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === c

type Any = any
function lib(): Any {
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 1 })
  l.addBook({ isbn: B2, title: 'Introduction to Algorithms', author: 'Cormen', copies: 2 })
  for (const id of ['ada', 'alan', 'grace', 'linus']) l.addMember(id, id, '2026-01-01')
  return l
}

test('H01 placeHold returns a waiting hold with the spec shape', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  const h = l.placeHold(B1, 'alan', '2026-03-02')
  assert.deepEqual({ ...h }, { id: 'h1', isbn: B1, memberId: 'alan', placed: '2026-03-02', status: 'waiting', readyOn: null })
  assert.equal(l.placeHold(B1, 'grace', '2026-03-02').id, 'h2')
})

test('H02 a hold on a book with a free copy is refused AVAILABLE', () => {
  const l = lib()
  assert.throws(() => l.placeHold(B1, 'alan', '2026-03-02'), code('AVAILABLE'))
  l.checkout(B2, 'ada', '2026-03-01')
  assert.throws(() => l.placeHold(B2, 'alan', '2026-03-02'), code('AVAILABLE'))
})

test('H03 holding a book you have out is refused ALREADY_BORROWED', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  assert.throws(() => l.placeHold(B1, 'ada', '2026-03-02'), code('ALREADY_BORROWED'))
})

test('H04 a second open hold of the same member is refused DUPLICATE', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  assert.throws(() => l.placeHold(B1, 'alan', '2026-03-03'), code('DUPLICATE'))
})

test('H05 unknown book and member are refused', () => {
  const l = lib()
  assert.throws(() => l.placeHold('9999999999', 'alan', '2026-03-02'), code('NO_SUCH_BOOK'))
  l.checkout(B1, 'ada', '2026-03-01')
  assert.throws(() => l.placeHold(B1, 'nobody', '2026-03-02'), code('NO_SUCH_MEMBER'))
})

test('H06 holdsOf lists open holds oldest first', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'grace', '2026-03-02')
  l.placeHold(B1, 'alan', '2026-03-03')
  assert.deepEqual(
    l.holdsOf(B1).map((h: Any) => h.memberId),
    ['grace', 'alan'],
  )
})

test('H07 a return readies the oldest waiting hold and reserves the copy', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.placeHold(B1, 'grace', '2026-03-03')
  l.returnBook(B1, 'ada', '2026-03-05')
  const [first, second] = l.holdsOf(B1)
  assert.deepEqual([first.memberId, first.status, first.readyOn], ['alan', 'ready', '2026-03-05'])
  assert.deepEqual([second.memberId, second.status, second.readyOn], ['grace', 'waiting', null])
  assert.equal(l.available(B1), 0)
})

test('H08 a reserved copy is refused to others RESERVED, given to the holder', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  const h = l.placeHold(B1, 'alan', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  assert.throws(() => l.checkout(B1, 'grace', '2026-03-06'), code('RESERVED'))
  const loan = l.checkout(B1, 'alan', '2026-03-06')
  assert.equal(loan.memberId, 'alan')
  assert.equal(l.toData().holds.find((x: Any) => x.id === h.id).status, 'fulfilled')
  assert.deepEqual(l.holdsOf(B1), [])
})

test('H09 every copy out is still UNAVAILABLE, not RESERVED', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  assert.throws(() => l.checkout(B1, 'grace', '2026-03-03'), code('UNAVAILABLE'))
})

test('H10 a reservation takes one copy of several', () => {
  const l = lib()
  l.checkout(B2, 'ada', '2026-03-01')
  l.checkout(B2, 'alan', '2026-03-01')
  l.placeHold(B2, 'grace', '2026-03-02')
  l.returnBook(B2, 'ada', '2026-03-04')
  assert.equal(l.available(B2), 0)
  l.returnBook(B2, 'alan', '2026-03-04')
  assert.equal(l.available(B2), 1)
  assert.equal(l.checkout(B2, 'linus', '2026-03-04').memberId, 'linus')
})

test('H11 a ready hold is valid through readyOn + 3 days', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  assert.throws(() => l.checkout(B1, 'grace', '2026-03-08'), code('RESERVED'))
  assert.equal(l.checkout(B1, 'alan', '2026-03-08').memberId, 'alan')
})

test('H12 a ready hold expires on readyOn + 4 and frees the copy', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  const h = l.placeHold(B1, 'alan', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  assert.equal(l.checkout(B1, 'grace', '2026-03-09').memberId, 'grace')
  assert.equal(l.toData().holds.find((x: Any) => x.id === h.id).status, 'expired')
})

test('H13 an expiry readies the next hold on the expiry day', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.placeHold(B1, 'grace', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  // nothing happens until 03-10: alan's expired on 03-09, grace's ready on 03-09
  assert.throws(() => l.checkout(B1, 'linus', '2026-03-10'), code('RESERVED'))
  const [g] = l.holdsOf(B1)
  assert.deepEqual([g.memberId, g.status, g.readyOn], ['grace', 'ready', '2026-03-09'])
})

test('H14 a late look walks a chain of expiries in order', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.placeHold(B1, 'grace', '2026-03-02')
  l.placeHold(B1, 'linus', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  // alan ready 03-05, expired 03-09 → grace ready 03-09, expired 03-13 → linus ready 03-13
  assert.throws(() => l.checkout(B1, 'ada', '2026-03-14'), code('RESERVED'))
  const open = l.holdsOf(B1)
  assert.equal(open.length, 1)
  assert.deepEqual([open[0].memberId, open[0].readyOn], ['linus', '2026-03-13'])
  const all = l.toData().holds.map((x: Any) => [x.memberId, x.status])
  assert.deepEqual(all, [
    ['alan', 'expired'],
    ['grace', 'expired'],
    ['linus', 'ready'],
  ])
})

test('H15 cancelling a waiting hold removes it from the queue', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.placeHold(B1, 'grace', '2026-03-02')
  const c = l.cancelHold(B1, 'alan', '2026-03-03')
  assert.equal(c.status, 'cancelled')
  assert.deepEqual(
    l.holdsOf(B1).map((h: Any) => h.memberId),
    ['grace'],
  )
  assert.throws(() => l.cancelHold(B1, 'alan', '2026-03-03'), code('NO_HOLD'))
})

test('H16 cancelling a ready hold readies the next one that day', () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  l.placeHold(B1, 'alan', '2026-03-02')
  l.placeHold(B1, 'grace', '2026-03-02')
  l.returnBook(B1, 'ada', '2026-03-05')
  l.cancelHold(B1, 'alan', '2026-03-06')
  const [g] = l.holdsOf(B1)
  assert.deepEqual([g.memberId, g.status, g.readyOn], ['grace', 'ready', '2026-03-06'])
})

test("H17 checking out a free copy fulfils the member's waiting hold", () => {
  const l = lib()
  l.checkout(B1, 'ada', '2026-03-01')
  const h = l.placeHold(B1, 'alan', '2026-03-02')
  l.addCopies(B1, 1)
  l.checkout(B1, 'alan', '2026-03-03')
  assert.equal(l.toData().holds.find((x: Any) => x.id === h.id).status, 'fulfilled')
})

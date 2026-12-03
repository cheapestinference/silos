import test from 'node:test'
import assert from 'node:assert/strict'
import { Library, LOAN_LIMIT } from '../src/library.ts'
import { emptyStore } from '../src/types.ts'
import { LibraryError } from '../src/errors.ts'

const ISBN_A = '9780141439518'
const ISBN_B = '9780262033848'

function lib(): Library {
  const l = new Library(emptyStore())
  l.addBook({ isbn: ISBN_A, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 2 })
  l.addBook({ isbn: ISBN_B, title: 'Introduction to Algorithms', author: 'Cormen et al.', copies: 1 })
  l.addMember('ada', 'Ada Lovelace', '2026-01-01')
  l.addMember('alan', 'Alan Turing', '2026-01-01')
  return l
}

const code = (c: string) => (e: unknown) => e instanceof LibraryError && e.code === c

test('a checkout is due 14 days later and takes a copy off the shelf', () => {
  const l = lib()
  const loan = l.checkout(ISBN_A, 'ada', '2026-03-01')
  assert.equal(loan.due, '2026-03-15')
  assert.equal(loan.id, 'l1')
  assert.equal(l.available(ISBN_A), 1)
})

test('the last copy out makes the book unavailable', () => {
  const l = lib()
  l.checkout(ISBN_B, 'ada', '2026-03-01')
  assert.throws(() => l.checkout(ISBN_B, 'alan', '2026-03-02'), code('UNAVAILABLE'))
})

test('a return puts the copy back', () => {
  const l = lib()
  l.checkout(ISBN_B, 'ada', '2026-03-01')
  const r = l.returnBook(ISBN_B, 'ada', '2026-03-05')
  assert.equal(r.returned, '2026-03-05')
  assert.equal(l.available(ISBN_B), 1)
  assert.equal(l.checkout(ISBN_B, 'alan', '2026-03-05').id, 'l2')
})

test('returning a book that is not out is refused', () => {
  const l = lib()
  assert.throws(() => l.returnBook(ISBN_A, 'ada', '2026-03-05'), code('NOT_ON_LOAN'))
})

test('a member is limited to five loans at once', () => {
  const l = new Library(emptyStore())
  l.addMember('ada', 'Ada', '2026-01-01')
  for (let i = 0; i < LOAN_LIMIT + 1; i++) l.addBook({ isbn: `978000000000${i}`, title: `Book ${i}`, author: '', copies: 1 })
  for (let i = 0; i < LOAN_LIMIT; i++) l.checkout(`978000000000${i}`, 'ada', '2026-03-01')
  assert.throws(() => l.checkout(`978000000000${LOAN_LIMIT}`, 'ada', '2026-03-01'), code('LIMIT_REACHED'))
})

test('unknown books and members are named', () => {
  const l = lib()
  assert.throws(() => l.checkout('9999999999', 'ada', '2026-03-01'), code('NO_SUCH_BOOK'))
  assert.throws(() => l.checkout(ISBN_A, 'nobody', '2026-03-01'), code('NO_SUCH_MEMBER'))
})

test('overdue lists loans past their due day, most overdue first', () => {
  const l = lib()
  l.checkout(ISBN_A, 'ada', '2026-03-01') // due 03-15
  l.checkout(ISBN_B, 'alan', '2026-02-20') // due 03-06
  l.checkout(ISBN_A, 'alan', '2026-03-10') // due 03-24
  assert.deepEqual(
    l.overdue('2026-03-14').map((x) => x.id),
    ['l2'],
  )
  assert.deepEqual(
    l.overdue('2026-03-16').map((x) => x.id),
    ['l2', 'l1'],
  )
  assert.deepEqual(
    l.overdue('2026-03-30').map((x) => x.id),
    ['l2', 'l1', 'l3'],
  )
})

test("loansOf lists a member's loans, newest first", () => {
  const l = lib()
  l.checkout(ISBN_A, 'ada', '2026-03-01')
  l.checkout(ISBN_B, 'ada', '2026-03-05')
  l.checkout(ISBN_A, 'ada', '2026-03-05')
  l.returnBook(ISBN_A, 'ada', '2026-03-12')
  assert.deepEqual(
    l.loansOf('ada').map((x) => x.id),
    ['l3', 'l2', 'l1'],
  )
  assert.deepEqual(
    l.activeLoansOfMember('ada').map((x) => x.id),
    ['l3', 'l2'],
  )
})

test('a loan is not overdue on its due day', () => {
  const l = lib()
  l.checkout(ISBN_A, 'ada', '2026-03-01') // due 03-15
  assert.deepEqual(l.overdue('2026-03-15'), [])
  assert.deepEqual(
    l.overdue('2026-03-16').map((x) => x.id),
    ['l1'],
  )
})

test('a book can be returned on the day it went out', () => {
  const l = lib()
  l.checkout(ISBN_B, 'ada', '2026-03-01')
  assert.equal(l.returnBook(ISBN_B, 'ada', '2026-03-01').returned, '2026-03-01')
  assert.equal(l.available(ISBN_B), 1)
})

test('duplicates are refused', () => {
  const l = lib()
  assert.throws(() => l.addBook({ isbn: ISBN_A, title: 'x', author: '', copies: 1 }), code('DUPLICATE'))
  assert.throws(() => l.addMember('ada', 'Again', '2026-01-02'), code('DUPLICATE'))
})

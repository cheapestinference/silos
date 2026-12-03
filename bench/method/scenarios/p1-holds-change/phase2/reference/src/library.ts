// library.ts — the Library: every rule of the catalog, over one StoreData.
// Fines never block a checkout: a member who owes too much cannot place a
// hold. It never reads the clock: every operation that depends on the day takes
// it as an argument, and holds expire lazily against that day.
import { LibraryError } from './errors.ts'
import { addDays, assertISODate, compareDates, daysBetween } from './dates.ts'
import type { Book, Hold, ISODate, Loan, Member, Payment, StoreData, Waiver } from './types.ts'

export const LOAN_DAYS = 14
export const LOAN_LIMIT = 5
/** a ready hold is valid through readyOn + HOLD_VALID_DAYS */
export const HOLD_VALID_DAYS = 3
export const FINE_PER_DAY_CENTS = 25
export const FINE_CAP_CENTS = 1000
/** owing this much or more blocks placing a hold */
export const FINES_BLOCK_CENTS = 500

const isOpen = (h: Hold): boolean => h.status === 'waiting' || h.status === 'ready'

export class Library {
  private data: StoreData

  constructor(data: StoreData) {
    this.data = data
  }

  /** The store as it stands now (the same object: save it to persist). */
  toData(): StoreData {
    return this.data
  }

  // ── catalog ────────────────────────────────────────────────────────────
  books(): Book[] {
    return [...this.data.books].sort((a, b) => a.title.localeCompare(b.title))
  }

  book(isbn: string): Book {
    const b = this.data.books.find((x) => x.isbn === isbn)
    if (!b) throw new LibraryError('NO_SUCH_BOOK', `no book ${isbn}`)
    return b
  }

  addBook(book: Book): Book {
    if (!/^\d{10}(\d{3})?$/.test(book.isbn)) throw new LibraryError('INVALID_ARGUMENT', `isbn must be 10 or 13 digits, got «${book.isbn}»`)
    if (!Number.isInteger(book.copies) || book.copies < 1) throw new LibraryError('INVALID_ARGUMENT', 'copies must be a whole number >= 1')
    if (book.title.trim() === '') throw new LibraryError('INVALID_ARGUMENT', 'a book needs a title')
    const existing = this.data.books.find((x) => x.isbn === book.isbn)
    if (existing) throw new LibraryError('DUPLICATE', `book ${book.isbn} is already in the catalog`)
    const b: Book = { isbn: book.isbn, title: book.title.trim(), author: book.author.trim(), copies: book.copies }
    this.data.books.push(b)
    return b
  }

  /** Adds copies of a book the catalog already has. */
  addCopies(isbn: string, n: number): Book {
    if (!Number.isInteger(n) || n < 1) throw new LibraryError('INVALID_ARGUMENT', 'add at least one copy')
    const b = this.book(isbn)
    b.copies += n
    return b
  }

  // ── members ────────────────────────────────────────────────────────────
  members(): Member[] {
    return [...this.data.members].sort((a, b) => a.id.localeCompare(b.id))
  }

  member(id: string): Member {
    const m = this.data.members.find((x) => x.id === id)
    if (!m) throw new LibraryError('NO_SUCH_MEMBER', `no member ${id}`)
    return m
  }

  addMember(id: string, name: string, today: ISODate): Member {
    assertISODate(today, 'today')
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) throw new LibraryError('INVALID_ARGUMENT', `member id must be a lowercase slug, got «${id}»`)
    if (name.trim() === '') throw new LibraryError('INVALID_ARGUMENT', 'a member needs a name')
    if (this.data.members.some((x) => x.id === id)) throw new LibraryError('DUPLICATE', `member ${id} already exists`)
    const m: Member = { id, name: name.trim(), joined: today }
    this.data.members.push(m)
    return m
  }

  // ── holds ──────────────────────────────────────────────────────────────
  /** The book's open holds (waiting and ready), oldest first. */
  holdsOf(isbn: string): Hold[] {
    this.book(isbn)
    return this.data.holds.filter((h) => h.isbn === isbn && isOpen(h))
  }

  private openHoldOf(isbn: string, memberId: string): Hold | undefined {
    return this.data.holds.find((h) => h.isbn === isbn && h.memberId === memberId && isOpen(h))
  }

  /** The oldest waiting hold of the book becomes ready on `day`. */
  private promote(isbn: string, day: ISODate): Hold | null {
    const next = this.data.holds.find((h) => h.isbn === isbn && h.status === 'waiting')
    if (!next) return null
    next.status = 'ready'
    next.readyOn = day
    return next
  }

  /** Expires every ready hold past its last valid day as of `today`; each
   *  expiry readies the next waiting hold on the expiry day — repeated, so
   *  a chain of expiries a late look finds is walked in order. */
  expireHolds(today: ISODate): void {
    assertISODate(today, 'today')
    for (;;) {
      const due = this.data.holds.find((h) => h.status === 'ready' && h.readyOn !== null && daysBetween(h.readyOn, today) > HOLD_VALID_DAYS)
      if (!due) return
      const expiryDay = addDays(due.readyOn!, HOLD_VALID_DAYS + 1)
      due.status = 'expired'
      this.promote(due.isbn, expiryDay)
    }
  }

  placeHold(isbn: string, memberId: string, today: ISODate): Hold {
    this.expireHolds(today)
    this.book(isbn)
    this.member(memberId)
    const owed = this.finesOwed(memberId, today)
    if (owed >= FINES_BLOCK_CENTS) throw new LibraryError('FINES_BLOCKED', `${memberId} owes ${owed} cents`)
    if (this.available(isbn) > 0) throw new LibraryError('AVAILABLE', `a copy of ${isbn} is on the shelf: check it out instead`)
    if (this.activeLoansOf(isbn).some((l) => l.memberId === memberId))
      throw new LibraryError('ALREADY_BORROWED', `${memberId} already has a copy of ${isbn} out`)
    if (this.openHoldOf(isbn, memberId)) throw new LibraryError('DUPLICATE', `${memberId} already holds ${isbn}`)
    const h: Hold = { id: `h${this.data.nextHold}`, isbn, memberId, placed: today, status: 'waiting', readyOn: null }
    this.data.nextHold += 1
    this.data.holds.push(h)
    return h
  }

  cancelHold(isbn: string, memberId: string, today: ISODate): Hold {
    this.expireHolds(today)
    this.book(isbn)
    this.member(memberId)
    const h = this.openHoldOf(isbn, memberId)
    if (!h) throw new LibraryError('NO_HOLD', `${memberId} holds no copy of ${isbn}`)
    const wasReady = h.status === 'ready'
    h.status = 'cancelled'
    if (wasReady) this.promote(isbn, today)
    return h
  }

  // ── loans ──────────────────────────────────────────────────────────────
  /** Loans still out, of one book. */
  private activeLoansOf(isbn: string): Loan[] {
    return this.data.loans.filter((l) => l.isbn === isbn && l.returned === null)
  }

  /** Copies of a book that are neither out nor reserved by a ready hold. */
  available(isbn: string): number {
    const b = this.book(isbn)
    const reserved = this.data.holds.filter((h) => h.isbn === isbn && h.status === 'ready').length
    return b.copies - this.activeLoansOf(isbn).length - reserved
  }

  /** Every loan of a member, newest first. */
  loansOf(memberId: string): Loan[] {
    this.member(memberId)
    return this.data.loans.filter((l) => l.memberId === memberId).sort((a, b) => compareDates(b.out, a.out) || b.id.localeCompare(a.id))
  }

  activeLoansOfMember(memberId: string): Loan[] {
    return this.loansOf(memberId).filter((l) => l.returned === null)
  }

  checkout(isbn: string, memberId: string, today: ISODate): Loan {
    this.expireHolds(today)
    const book = this.book(isbn)
    this.member(memberId)
    if (this.activeLoansOfMember(memberId).length >= LOAN_LIMIT) {
      throw new LibraryError('LIMIT_REACHED', `${memberId} already has ${LOAN_LIMIT} loans out`)
    }
    const hold = this.openHoldOf(isbn, memberId)
    if (hold?.status !== 'ready' && this.available(isbn) < 1) {
      if (this.activeLoansOf(isbn).length >= book.copies) throw new LibraryError('UNAVAILABLE', `every copy of ${isbn} is out`)
      throw new LibraryError('RESERVED', `every free copy of ${isbn} is reserved for another member`)
    }
    if (hold) hold.status = 'fulfilled'
    const loan: Loan = { id: `l${this.data.nextLoan}`, isbn, memberId, out: today, due: addDays(today, LOAN_DAYS), returned: null }
    this.data.nextLoan += 1
    this.data.loans.push(loan)
    return loan
  }

  /** Returns the member's oldest open loan of that book; the hold the
   *  returned copy made ready, if any. */
  returnAndReady(isbn: string, memberId: string, today: ISODate): { loan: Loan; ready: Hold | null } {
    this.expireHolds(today)
    this.book(isbn)
    this.member(memberId)
    const open = this.data.loans.filter((l) => l.isbn === isbn && l.memberId === memberId && l.returned === null).sort((a, b) => compareDates(a.out, b.out))
    const loan = open[0]
    if (!loan) throw new LibraryError('NOT_ON_LOAN', `${memberId} has no copy of ${isbn} out`)
    if (compareDates(today, loan.out) < 0) throw new LibraryError('INVALID_DATE', `a return (${today}) cannot come before the checkout (${loan.out})`)
    loan.returned = today
    return { loan, ready: this.promote(isbn, today) }
  }

  returnBook(isbn: string, memberId: string, today: ISODate): Loan {
    return this.returnAndReady(isbn, memberId, today).loan
  }

  /** Loans out past their due day on `asOf`, most overdue first. */
  overdue(asOf: ISODate): Loan[] {
    assertISODate(asOf, 'as-of')
    return this.data.loans
      .filter((l) => l.returned === null && compareDates(asOf, l.due) > 0)
      .sort((a, b) => compareDates(a.due, b.due) || a.id.localeCompare(b.id))
  }

  // ── fines ──────────────────────────────────────────────────────────────
  /** The fine of one loan as of `asOf`, in cents. */
  fineOf(loan: Loan, asOf: ISODate): number {
    const end = loan.returned !== null && compareDates(loan.returned, asOf) < 0 ? loan.returned : asOf
    const late = Math.max(0, daysBetween(loan.due, end))
    return Math.min(FINE_CAP_CENTS, late * FINE_PER_DAY_CENTS)
  }

  /** What the member owes on `asOf`, in cents: fines minus payments and
   *  waivers, >= 0. */
  finesOwed(memberId: string, asOf: ISODate): number {
    assertISODate(asOf, 'as-of')
    this.member(memberId)
    const fines = this.data.loans.filter((l) => l.memberId === memberId).reduce((s, l) => s + this.fineOf(l, asOf), 0)
    const paid = this.data.payments.filter((p) => p.memberId === memberId).reduce((s, p) => s + p.cents, 0)
    const waived = this.data.waivers.filter((w) => w.memberId === memberId).reduce((s, w) => s + w.cents, 0)
    return Math.max(0, fines - paid - waived)
  }

  pay(memberId: string, cents: number, today: ISODate): Payment {
    this.expireHolds(today)
    this.member(memberId)
    if (!Number.isInteger(cents) || cents < 1) throw new LibraryError('INVALID_ARGUMENT', 'a payment is a whole number of cents >= 1')
    const owed = this.finesOwed(memberId, today)
    if (cents > owed) throw new LibraryError('OVERPAYMENT', `${memberId} owes ${owed} cents, not ${cents}`)
    const p: Payment = { id: `p${this.data.nextPayment}`, memberId, cents, on: today }
    this.data.nextPayment += 1
    this.data.payments.push(p)
    return p
  }

  /** Forgives part of what a member owes; it counts as paid. */
  waive(memberId: string, cents: number, reason: string, today: ISODate): Waiver {
    this.expireHolds(today)
    this.member(memberId)
    if (!Number.isInteger(cents) || cents < 1) throw new LibraryError('INVALID_ARGUMENT', 'a waiver is a whole number of cents >= 1')
    if (reason.trim() === '') throw new LibraryError('INVALID_ARGUMENT', 'a waiver needs a reason')
    const owed = this.finesOwed(memberId, today)
    if (cents > owed) throw new LibraryError('OVERPAYMENT', `${memberId} owes ${owed} cents, not ${cents}`)
    const w: Waiver = { id: `w${this.data.nextWaiver}`, memberId, cents, on: today, reason: reason.trim() }
    this.data.nextWaiver += 1
    this.data.waivers.push(w)
    return w
  }
}

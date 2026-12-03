// library.ts — the Library: every rule of the catalog, over one StoreData.
// It never reads the clock: every operation that depends on the day takes
// it as an argument.
import { LibraryError } from './errors.ts'
import { addDays, assertISODate, compareDates } from './dates.ts'
import type { Book, ISODate, Loan, Member, StoreData } from './types.ts'

export const LOAN_DAYS = 14
export const LOAN_LIMIT = 5
/** a renewal moves the due day to the renewal day plus this many days */
export const RENEWAL_DAYS = 21
/** how many times one loan may be renewed */
export const RENEWAL_LIMIT = 2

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

  // ── loans ──────────────────────────────────────────────────────────────
  /** Loans still out, of one book. */
  private activeLoansOf(isbn: string): Loan[] {
    return this.data.loans.filter((l) => l.isbn === isbn && l.returned === null)
  }

  /** Copies of a book on the shelf now. */
  available(isbn: string): number {
    const b = this.book(isbn)
    return b.copies - this.activeLoansOf(isbn).length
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
    assertISODate(today, 'today')
    this.book(isbn)
    this.member(memberId)
    if (this.activeLoansOfMember(memberId).length >= LOAN_LIMIT) {
      throw new LibraryError('LIMIT_REACHED', `${memberId} already has ${LOAN_LIMIT} loans out`)
    }
    if (this.available(isbn) < 1) throw new LibraryError('UNAVAILABLE', `every copy of ${isbn} is out`)
    const loan: Loan = { id: `l${this.data.nextLoan}`, isbn, memberId, out: today, due: addDays(today, LOAN_DAYS), returned: null, renewals: 0 }
    this.data.nextLoan += 1
    this.data.loans.push(loan)
    return loan
  }

  /** The member's oldest open loan of that book. */
  private openLoan(isbn: string, memberId: string): Loan {
    this.book(isbn)
    this.member(memberId)
    const open = this.data.loans.filter((l) => l.isbn === isbn && l.memberId === memberId && l.returned === null).sort((a, b) => compareDates(a.out, b.out))
    const loan = open[0]
    if (!loan) throw new LibraryError('NOT_ON_LOAN', `${memberId} has no copy of ${isbn} out`)
    return loan
  }

  /** Returns the member's oldest open loan of that book. */
  returnBook(isbn: string, memberId: string, today: ISODate): Loan {
    assertISODate(today, 'today')
    const loan = this.openLoan(isbn, memberId)
    if (compareDates(today, loan.out) < 0) throw new LibraryError('INVALID_DATE', `a return (${today}) cannot come before the checkout (${loan.out})`)
    loan.returned = today
    return loan
  }

  /** Renews the member's oldest open loan of that book: at most
   *  RENEWAL_LIMIT times, only up to and including its due day, and the new
   *  due day counts from the renewal day. */
  renew(isbn: string, memberId: string, today: ISODate): Loan {
    assertISODate(today, 'today')
    const loan = this.openLoan(isbn, memberId)
    if (compareDates(today, loan.out) < 0) throw new LibraryError('INVALID_DATE', `a renewal (${today}) cannot come before the checkout (${loan.out})`)
    if (loan.renewals >= RENEWAL_LIMIT) throw new LibraryError('NOT_RENEWABLE', `loan ${loan.id} was already renewed ${RENEWAL_LIMIT} times`)
    if (compareDates(today, loan.due) > 0) throw new LibraryError('NOT_RENEWABLE', `loan ${loan.id} is overdue (due ${loan.due})`)
    loan.due = addDays(today, RENEWAL_DAYS)
    loan.renewals += 1
    return loan
  }

  /** Loans out past their due day on `asOf`, most overdue first. */
  overdue(asOf: ISODate): Loan[] {
    assertISODate(asOf, 'as-of')
    return this.data.loans
      .filter((l) => l.returned === null && compareDates(asOf, l.due) > 0)
      .sort((a, b) => compareDates(a.due, b.due) || a.id.localeCompare(b.id))
  }
}

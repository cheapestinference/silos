// types.ts — the data model of the store file.

/** A calendar day, `YYYY-MM-DD`. */
export type ISODate = string

export interface Book {
  isbn: string
  title: string
  author: string
  /** how many copies the library owns (>= 1) */
  copies: number
}

export interface Member {
  id: string
  name: string
  joined: ISODate
}

export interface Loan {
  id: string
  isbn: string
  memberId: string
  out: ISODate
  due: ISODate
  /** null while the book is still out */
  returned: ISODate | null
  /** how many times the loan was renewed (0 for a new loan) */
  renewals: number
}

export interface StoreData {
  version: 1
  books: Book[]
  members: Member[]
  loans: Loan[]
  /** the number the next loan id takes (`l<n>`) */
  nextLoan: number
}

export function emptyStore(): StoreData {
  return { version: 1, books: [], members: [], loans: [], nextLoan: 1 }
}

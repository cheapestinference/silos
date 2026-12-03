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
}

export const HOLD_STATUSES = ['waiting', 'ready', 'fulfilled', 'expired', 'cancelled'] as const
export type HoldStatus = (typeof HOLD_STATUSES)[number]

export interface Hold {
  id: string
  isbn: string
  memberId: string
  placed: ISODate
  status: HoldStatus
  /** the day the hold became ready (a copy reserved); null while waiting */
  readyOn: ISODate | null
}

export interface Payment {
  id: string
  memberId: string
  cents: number
  on: ISODate
}

export interface StoreData {
  version: 2
  books: Book[]
  members: Member[]
  loans: Loan[]
  holds: Hold[]
  payments: Payment[]
  /** the number the next loan id takes (`l<n>`) */
  nextLoan: number
  /** the number the next hold id takes (`h<n>`) */
  nextHold: number
  /** the number the next payment id takes (`p<n>`) */
  nextPayment: number
}

export function emptyStore(): StoreData {
  return { version: 2, books: [], members: [], loans: [], holds: [], payments: [], nextLoan: 1, nextHold: 1, nextPayment: 1 }
}

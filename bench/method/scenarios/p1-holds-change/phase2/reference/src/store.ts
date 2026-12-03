// store.ts — the store file: loaded and validated whole, saved atomically
// (a temp file renamed over the old one, so a crash never leaves half a
// file). Older files load as version 3: version 1 (before holds and fines)
// with no holds, payments or waivers, version 2 with no waivers; every save
// writes version 3.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { LibraryError } from './errors.ts'
import { isISODate } from './dates.ts'
import { emptyStore, HOLD_STATUSES, type Book, type Hold, type Loan, type Member, type Payment, type StoreData, type Waiver } from './types.ts'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1

function bad(why: string): never {
  throw new LibraryError('INVALID_STORE', why)
}

function checkBook(v: unknown, i: number): Book {
  if (!isObj(v) || !isStr(v.isbn) || !isStr(v.title) || !isStr(v.author)) bad(`books[${i}] is not a book`)
  if (!isCount(v.copies)) bad(`books[${i}].copies must be a whole number >= 1`)
  return { isbn: v.isbn, title: v.title, author: v.author, copies: v.copies }
}

function checkMember(v: unknown, i: number): Member {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !isStr(v.joined) || !isISODate(v.joined)) bad(`members[${i}] is not a member`)
  return { id: v.id, name: v.name, joined: v.joined }
}

function checkLoan(v: unknown, i: number): Loan {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.isbn) || !isStr(v.memberId)) bad(`loans[${i}] is not a loan`)
  if (!isStr(v.out) || !isISODate(v.out) || !isStr(v.due) || !isISODate(v.due)) bad(`loans[${i}] has a bad date`)
  if (v.returned !== null && !(isStr(v.returned) && isISODate(v.returned))) bad(`loans[${i}].returned must be a date or null`)
  return { id: v.id, isbn: v.isbn, memberId: v.memberId, out: v.out, due: v.due, returned: v.returned as string | null }
}

function checkHold(v: unknown, i: number): Hold {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.isbn) || !isStr(v.memberId)) bad(`holds[${i}] is not a hold`)
  if (!isStr(v.placed) || !isISODate(v.placed)) bad(`holds[${i}].placed is not a date`)
  if (!isStr(v.status) || !(HOLD_STATUSES as readonly string[]).includes(v.status)) bad(`holds[${i}].status is unknown`)
  if (v.readyOn !== null && !(isStr(v.readyOn) && isISODate(v.readyOn))) bad(`holds[${i}].readyOn must be a date or null`)
  if (v.status === 'waiting' && v.readyOn !== null) bad(`holds[${i}] is waiting but has a readyOn`)
  if (v.status === 'ready' && v.readyOn === null) bad(`holds[${i}] is ready without a readyOn`)
  return { id: v.id, isbn: v.isbn, memberId: v.memberId, placed: v.placed, status: v.status as Hold['status'], readyOn: v.readyOn as string | null }
}

function checkPayment(v: unknown, i: number): Payment {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.memberId)) bad(`payments[${i}] is not a payment`)
  if (!isCount(v.cents)) bad(`payments[${i}].cents must be a whole number >= 1`)
  if (!isStr(v.on) || !isISODate(v.on)) bad(`payments[${i}].on is not a date`)
  return { id: v.id, memberId: v.memberId, cents: v.cents, on: v.on }
}

function checkWaiver(v: unknown, i: number): Waiver {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.memberId)) bad(`waivers[${i}] is not a waiver`)
  if (!isCount(v.cents)) bad(`waivers[${i}].cents must be a whole number >= 1`)
  if (!isStr(v.on) || !isISODate(v.on)) bad(`waivers[${i}].on is not a date`)
  if (!isStr(v.reason) || v.reason.trim() === '') bad(`waivers[${i}] needs a reason`)
  return { id: v.id, memberId: v.memberId, cents: v.cents, on: v.on, reason: v.reason }
}

/** Parses and validates the text of a store file (version 1, 2 or 3). */
export function parseStore(text: string): StoreData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    bad('the store is not JSON')
  }
  if (!isObj(raw)) bad('the store is not an object')
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3) bad(`unknown store version ${JSON.stringify(raw.version)}`)
  if (!Array.isArray(raw.books) || !Array.isArray(raw.members) || !Array.isArray(raw.loans)) bad('the store misses books, members or loans')
  if (!isCount(raw.nextLoan)) bad('nextLoan must be a whole number >= 1')
  let holds: unknown[] = []
  let payments: unknown[] = []
  let nextHold = 1
  let nextPayment = 1
  let waivers: unknown[] = []
  let nextWaiver = 1
  if (raw.version !== 1) {
    if (!Array.isArray(raw.holds) || !Array.isArray(raw.payments)) bad(`a version ${raw.version} store needs holds and payments`)
    if (!isCount(raw.nextHold) || !isCount(raw.nextPayment)) bad('nextHold and nextPayment must be whole numbers >= 1')
    holds = raw.holds
    payments = raw.payments
    nextHold = raw.nextHold
    nextPayment = raw.nextPayment
  }
  if (raw.version === 3) {
    if (!Array.isArray(raw.waivers)) bad('a version 3 store needs waivers')
    if (!isCount(raw.nextWaiver)) bad('nextWaiver must be a whole number >= 1')
    waivers = raw.waivers
    nextWaiver = raw.nextWaiver
  }
  const data: StoreData = {
    version: 3,
    books: raw.books.map(checkBook),
    members: raw.members.map(checkMember),
    loans: raw.loans.map(checkLoan),
    holds: holds.map(checkHold),
    payments: payments.map(checkPayment),
    waivers: waivers.map(checkWaiver),
    nextLoan: raw.nextLoan,
    nextHold,
    nextPayment,
    nextWaiver,
  }
  const isbns = new Set<string>()
  for (const b of data.books) {
    if (isbns.has(b.isbn)) bad(`book ${b.isbn} appears twice`)
    isbns.add(b.isbn)
  }
  const ids = new Set<string>()
  for (const m of data.members) {
    if (ids.has(m.id)) bad(`member ${m.id} appears twice`)
    ids.add(m.id)
  }
  for (const l of data.loans) {
    if (!isbns.has(l.isbn)) bad(`loan ${l.id} names an unknown book ${l.isbn}`)
    if (!ids.has(l.memberId)) bad(`loan ${l.id} names an unknown member ${l.memberId}`)
  }
  for (const h of data.holds) {
    if (!isbns.has(h.isbn)) bad(`hold ${h.id} names an unknown book ${h.isbn}`)
    if (!ids.has(h.memberId)) bad(`hold ${h.id} names an unknown member ${h.memberId}`)
  }
  for (const p of data.payments) {
    if (!ids.has(p.memberId)) bad(`payment ${p.id} names an unknown member ${p.memberId}`)
  }
  for (const w of data.waivers) {
    if (!ids.has(w.memberId)) bad(`waiver ${w.id} names an unknown member ${w.memberId}`)
  }
  return data
}

/** The store at `path`; an empty store when the file does not exist yet. */
export function loadStore(path: string): StoreData {
  if (!existsSync(path)) return emptyStore()
  return parseStore(readFileSync(path, 'utf8'))
}

export function serializeStore(data: StoreData): string {
  return `${JSON.stringify(data, null, 2)}\n`
}

export function saveStore(path: string, data: StoreData): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, serializeStore(data))
  renameSync(tmp, path)
}

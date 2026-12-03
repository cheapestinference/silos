// store.ts — the store file: loaded and validated whole, saved atomically
// (a temp file renamed over the old one, so a crash never leaves half a
// file).
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { LibraryError } from './errors.ts'
import { isISODate } from './dates.ts'
import { emptyStore, type Book, type Loan, type Member, type StoreData } from './types.ts'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

function bad(why: string): never {
  throw new LibraryError('INVALID_STORE', why)
}

function checkBook(v: unknown, i: number): Book {
  if (!isObj(v) || !isStr(v.isbn) || !isStr(v.title) || !isStr(v.author)) bad(`books[${i}] is not a book`)
  if (!Number.isInteger(v.copies) || (v.copies as number) < 1) bad(`books[${i}].copies must be a whole number >= 1`)
  return { isbn: v.isbn, title: v.title, author: v.author, copies: v.copies as number }
}

function checkMember(v: unknown, i: number): Member {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !isStr(v.joined) || !isISODate(v.joined)) bad(`members[${i}] is not a member`)
  return { id: v.id, name: v.name, joined: v.joined }
}

function checkLoan(v: unknown, i: number): Loan {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.isbn) || !isStr(v.memberId)) bad(`loans[${i}] is not a loan`)
  if (!isStr(v.out) || !isISODate(v.out) || !isStr(v.due) || !isISODate(v.due)) bad(`loans[${i}] has a bad date`)
  if (v.returned !== null && !(isStr(v.returned) && isISODate(v.returned))) bad(`loans[${i}].returned must be a date or null`)
  // files written before renewals existed have no count: none were renewed
  const renewals = v.renewals === undefined ? 0 : v.renewals
  if (!Number.isInteger(renewals) || (renewals as number) < 0) bad(`loans[${i}].renewals must be a whole number >= 0`)
  return { id: v.id, isbn: v.isbn, memberId: v.memberId, out: v.out, due: v.due, returned: v.returned as string | null, renewals: renewals as number }
}

/** Parses and validates the text of a store file. */
export function parseStore(text: string): StoreData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    bad('the store is not JSON')
  }
  if (!isObj(raw)) bad('the store is not an object')
  if (raw.version !== 1) bad(`unknown store version ${JSON.stringify(raw.version)}`)
  if (!Array.isArray(raw.books) || !Array.isArray(raw.members) || !Array.isArray(raw.loans)) bad('the store misses books, members or loans')
  if (!Number.isInteger(raw.nextLoan) || (raw.nextLoan as number) < 1) bad('nextLoan must be a whole number >= 1')
  const data: StoreData = {
    version: 1,
    books: raw.books.map(checkBook),
    members: raw.members.map(checkMember),
    loans: raw.loans.map(checkLoan),
    nextLoan: raw.nextLoan as number,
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

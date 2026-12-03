// dates.ts — calendar-day arithmetic on `YYYY-MM-DD` strings. Days are
// counted in UTC so a daylight-saving change never shifts a due date.
import { LibraryError } from './errors.ts'
import type { ISODate } from './types.ts'

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

export function isISODate(s: string): boolean {
  const m = ISO_RE.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

export function assertISODate(s: string, what = 'date'): ISODate {
  if (!isISODate(s)) throw new LibraryError('INVALID_DATE', `${what} must be YYYY-MM-DD, got «${s}»`)
  return s
}

function toUTC(s: ISODate): number {
  assertISODate(s)
  const [y, mo, d] = s.split('-').map(Number)
  return Date.UTC(y!, mo! - 1, d!)
}

function fromUTC(t: number): ISODate {
  const d = new Date(t)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${mm}-${dd}`
}

/** `day` plus `n` calendar days (n may be negative). */
export function addDays(day: ISODate, n: number): ISODate {
  return fromUTC(toUTC(day) + n * DAY_MS)
}

/** Whole days from `a` to `b`: positive when b is later. */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS)
}

/** Negative when a is earlier than b, 0 on the same day. */
export function compareDates(a: ISODate, b: ISODate): number {
  return toUTC(a) < toUTC(b) ? -1 : 1
}

/** The machine's local calendar day. */
export function localToday(now: Date = new Date()): ISODate {
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${mm}-${dd}`
}

// format.ts — the text the CLI prints. One line per thing, stable columns,
// so the output can be read by people and by scripts alike.
import { addDays, daysBetween } from './dates.ts'
import { HOLD_VALID_DAYS } from './library.ts'
import type { Book, Hold, ISODate, Loan, Member } from './types.ts'

export function formatBook(b: Book, available: number): string {
  return `${b.isbn}  ${b.title} — ${b.author || 'unknown author'}  (${available}/${b.copies} on the shelf)`
}

export function formatMember(m: Member): string {
  return `${m.id}  ${m.name}  (joined ${m.joined})`
}

export function formatLoan(l: Loan): string {
  const state = l.returned === null ? `due ${l.due}` : `returned ${l.returned}`
  return `${l.id}  ${l.isbn}  ${l.memberId}  out ${l.out}  ${state}`
}

export function formatOverdue(l: Loan, asOf: ISODate): string {
  const late = daysBetween(l.due, asOf)
  return `${l.id}  ${l.isbn}  ${l.memberId}  due ${l.due}  ${late} day${late === 1 ? '' : 's'} late`
}

/** Cents as dollars: 75 → `$0.75`, 1000 → `$10.00`. */
export function formatCents(cents: number): string {
  return `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/** The last day a ready hold can be collected. */
export function readyUntil(h: Hold): ISODate {
  return addDays(h.readyOn!, HOLD_VALID_DAYS)
}

export function formatHold(h: Hold): string {
  return h.status === 'ready' ? `${h.id}  ${h.memberId}  ready until ${readyUntil(h)}` : `${h.id}  ${h.memberId}  ${h.status}`
}

/** Lines, or a single placeholder when there are none. */
export function lines(items: string[], empty: string): string {
  return items.length === 0 ? empty : items.join('\n')
}

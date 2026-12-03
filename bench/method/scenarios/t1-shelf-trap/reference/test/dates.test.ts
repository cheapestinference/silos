import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, compareDates, daysBetween, isISODate } from '../src/dates.ts'

test('addDays crosses months, years and leap days', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01')
  assert.equal(addDays('2026-12-25', 14), '2027-01-08')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(addDays('2026-03-10', -10), '2026-02-28')
})

test('daysBetween is signed', () => {
  assert.equal(daysBetween('2026-03-01', '2026-03-15'), 14)
  assert.equal(daysBetween('2026-03-15', '2026-03-01'), -14)
  assert.equal(daysBetween('2026-03-29', '2026-03-30'), 1) // across a DST change in Europe
})

test('compareDates orders days', () => {
  assert.ok(compareDates('2026-01-01', '2026-01-02') < 0)
  assert.ok(compareDates('2026-02-01', '2026-01-31') > 0)
  assert.ok(compareDates('2027-01-01', '2026-12-31') > 0)
  assert.equal(compareDates('2026-01-02', '2026-01-02'), 0)
})

test('isISODate refuses impossible days', () => {
  assert.equal(isISODate('2026-02-30'), false)
  assert.equal(isISODate('2026-2-3'), false)
  assert.equal(isISODate('2026-02-28'), true)
})

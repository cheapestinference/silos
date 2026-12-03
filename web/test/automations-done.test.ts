import { describe, expect, it } from 'vitest'
import { endedLabel, isEnded } from '../src/lib/automations'
import type { Automation } from '../src/lib/types'

// A `once` automation that has run is ENDED — a terminal state of its own,
// not "paused". The resident parks a fired once as paused:true (it has no
// other switch), and every surface read that word literally: the builder's
// sidebar counted 12 automations of which 9 were finished probes, each
// offering a "Resume" that would have re-fired the probe.
// The rule lives here once; the Automations list and page, the column and
// the agent page read it.
const once = (over: Partial<Automation> = {}): Automation => ({
  id: 'p1',
  name: 'Probe',
  agentId: 'a1',
  prompt: 'p',
  trigger: { kind: 'once', at: '2026-08-29T10:00:00Z' },
  thread: { mode: 'new' },
  approval: false,
  keepAlive: false,
  paused: true,
  createdAt: '2026-08-29T09:00:00Z',
  lastRun: { at: '2026-08-29T10:00:30Z', status: 'ok', durationMs: 1000 },
  ...over,
})
const AFTER = Date.parse('2026-09-01T00:00:00Z')
const BEFORE = Date.parse('2026-08-29T09:30:00Z')

describe('isEnded — a once that has run and will not fire again', () => {
  it('a fired once (paused by the resident, with a last run, its time passed) is ended', () => {
    expect(isEnded(once(), AFTER)).toBe(true)
  })
  it('a once paused BEFORE it fired is paused, not ended', () => {
    expect(isEnded(once({ lastRun: undefined }), AFTER)).toBe(false)
  })
  it('a once that has not fired and is armed is neither', () => {
    expect(isEnded(once({ paused: false, lastRun: undefined }), AFTER)).toBe(false)
  })
  it('a paused cron with runs is paused — only a once ends', () => {
    expect(isEnded(once({ trigger: { kind: 'cron', expr: '0 9 * * *' } }), AFTER)).toBe(false)
  })
  it('a once that fired and failed, or was skipped (missed by >6h), is ended too — it will not fire again', () => {
    expect(isEnded(once({ lastRun: { at: '2026-08-29T10:00:30Z', status: 'failed', durationMs: 5 } }), AFTER)).toBe(true)
    expect(isEnded(once({ lastRun: { at: '2026-08-29T10:00:30Z', status: 'skipped', durationMs: 0 } }), AFTER)).toBe(true)
  })
  it('a once run by hand and paused before its time is not ended: resumed, it still fires', () => {
    expect(isEnded(once(), BEFORE)).toBe(false)
  })
  it('a once with a run in flight (its «Run again») or a last run still waiting is not ended', () => {
    expect(isEnded(once(), AFTER, true)).toBe(false)
    expect(isEnded(once({ lastRun: { at: '2026-08-29T10:00:30Z', status: 'waiting_reset', durationMs: 0 } }), AFTER)).toBe(false)
  })
})

describe('endedLabel — what an ended once says instead of "paused"', () => {
  it('ran <date> on success', () => {
    expect(endedLabel(once())).toMatch(/^ran /)
  })
  it('failed <date> / skipped <date> otherwise — the outcome, not a switch', () => {
    expect(endedLabel(once({ lastRun: { at: '2026-08-29T10:00:30Z', status: 'failed', durationMs: 5 } }))).toMatch(/^failed /)
    expect(endedLabel(once({ lastRun: { at: '2026-08-29T10:00:30Z', status: 'skipped', durationMs: 0 } }))).toMatch(/^skipped /)
  })
})

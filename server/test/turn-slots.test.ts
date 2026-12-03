// turn-slots.test.ts — the live caps
// and the day on its own (own-turns.ts).
import { describe, expect, it } from 'vitest'
import { heldWords, TurnSlots } from '../src/turn-slots.js'
import { ownCapHold } from '../src/own-turns.js'
import { QuietTurns } from '../src/quiet-turns.js'
import type { WorkSignals } from '../src/work-live.js'

describe('TurnSlots: OWN_TURNS_LIVE per agent, UNATTENDED_TURNS_LIVE_GLOBAL for the fleet', () => {
  it('per agent: the third waits with its words', () => {
    const s = new TurnSlots({ agentMax: 2, globalMax: 9 })
    expect(s.tryAcquire({ id: 'a1', agentId: 'x', gesture: false, at: 1 }).ok).toBe(true)
    expect(s.tryAcquire({ id: 'a2', agentId: 'x', gesture: false, at: 2 }).ok).toBe(true)
    const third = s.tryAcquire({ id: 'a3', agentId: 'x', gesture: true, at: 3 })
    expect(third).toEqual({ ok: false, cap: 'agent', running: 2 })
    expect(heldWords('agent', 2, 'X')).toBe('X is running 2 things already — it starts when one ends')
    expect(heldWords('global', 3, 'X')).toBe('the fleet is running 3 things — X starts when one ends')
  })
  it("two classes: an owner's gesture goes ahead of everything inferred, FIFO inside each class (G1-r6)", () => {
    const s = new TurnSlots({ agentMax: 5, globalMax: 1 })
    const first = s.tryAcquire({ id: 'run', agentId: 'a', gesture: false, at: 0 })
    expect(first.ok).toBe(true)
    // seven inferred heartbeats queue on a Monday…
    for (let i = 0; i < 7; i++) expect(s.tryAcquire({ id: `hb${i}`, agentId: `b${i}`, gesture: false, at: 10 + i }).ok).toBe(false)
    // …then the owner gives work at 09:10
    expect(s.tryAcquire({ id: 'give', agentId: 'c', gesture: true, at: 100 }).ok).toBe(false)
    expect(s.queue().map((q) => q.id)).toEqual(['give', 'hb0', 'hb1', 'hb2', 'hb3', 'hb4', 'hb5', 'hb6'])
    if (first.ok) first.release()
    // an inferred one asking first in this pass still waits behind the gesture
    expect(s.tryAcquire({ id: 'hb0', agentId: 'b0', gesture: false, at: 10 }).ok).toBe(false)
    const g = s.tryAcquire({ id: 'give', agentId: 'c', gesture: true, at: 100 })
    expect(g.ok).toBe(true)
    if (g.ok) g.release()
    expect(s.tryAcquire({ id: 'hb0', agentId: 'b0', gesture: false, at: 10 }).ok).toBe(true)
  })
  it('a request nobody asks again for leaves the line; release is idempotent', () => {
    let t = 0
    const s = new TurnSlots({ agentMax: 5, globalMax: 1, now: () => t })
    const a = s.tryAcquire({ id: 'a', agentId: 'a', gesture: false, at: 0 })
    s.tryAcquire({ id: 'b', agentId: 'b', gesture: true, at: 0 })
    t = 10 * 60_000
    expect(s.queue()).toEqual([])
    if (a.ok) {
      a.release()
      a.release()
    }
    expect(s.liveTotal()).toBe(0)
  })
})

describe('the day on its own', () => {
  const day = (o: Partial<Parameters<typeof ownCapHold>[0]>) => ({ used: 0, costUsd: 0, unpriced: 0, ceiling: 10, spendCap: 5, exempt: false, ...o })
  it('the ceiling first, then the spend cap; «Let it continue today» lifts both; an accepted own run is outside the ceiling, inside the spend cap', () => {
    expect(ownCapHold(day({ used: 10 }))).toBe('ceiling')
    expect(ownCapHold(day({ costUsd: 5 }))).toBe('spend')
    expect(ownCapHold(day({ used: 10, costUsd: 9, exempt: true }))).toBeNull()
    expect(ownCapHold(day({ used: 10 }), { outsideCeiling: true })).toBeNull()
    expect(ownCapHold(day({ used: 10, costUsd: 6 }), { outsideCeiling: true })).toBe('spend')
  })
})

// (spec B.3 piece 8) a turn the work rule does not read as working, with no
// open question, QUIET_TURN_MS in a row: it gives its slot back — never
// cancelled (QuietTurns holds no cancel) — and says so; work again clears it
describe('QuietTurns: a quiet turn gives its slot back and is never cancelled', () => {
  const T = 1_000_000_000_000
  it('quiet for 10 minutes in a row: one fact, the slot free for the next; writing again clears it; an open question is never quiet', () => {
    const slots = new TurnSlots({ agentMax: 1, globalMax: 9, now: () => T })
    const quiet = new QuietTurns({ liveMs: 120_000 })
    const held = slots.tryAcquire({ id: 'wake:builder|t1', agentId: 'builder', gesture: false, at: T })
    if (!held.ok) throw new Error('no slot')
    quiet.track('turn-1', { agentId: 'builder', what: 'Close the month', kind: 'task', ref: 'folder:/home/user/books/p/tasks/t1', release: held.release })
    quiet.session('turn-1', '-home-user-books/sess-1')
    let signals: WorkSignals = { mtime: T, turnOpen: true }
    const sweep = (at: number): void => quiet.sweep(at, () => signals)
    sweep(T + 60_000) // it wrote a minute ago: working
    sweep(T + 3 * 60_000) // nothing written for 3 minutes, no tool: quiet from here
    sweep(T + 12 * 60_000)
    expect(quiet.isQuiet('turn-1')).toBe(false) // 9 minutes of quiet so far
    expect(slots.tryAcquire({ id: 'wake:builder|t2', agentId: 'builder', gesture: false, at: T }).ok).toBe(false)
    sweep(T + 13 * 60_000)
    expect(quiet.isQuiet('turn-1')).toBe(true)
    expect(quiet.quiet()).toEqual([
      {
        turnId: 'turn-1',
        agentId: 'builder',
        what: 'Close the month',
        kind: 'task',
        ref: 'folder:/home/user/books/p/tasks/t1',
        session: { id: 'sess-1', folder: '-home-user-books' },
        since: T + 3 * 60_000,
      },
    ])
    expect(slots.tryAcquire({ id: 'wake:builder|t2', agentId: 'builder', gesture: false, at: T }).ok).toBe(true)
    // it writes again: no longer quiet, no row
    signals = { mtime: T + 14 * 60_000, turnOpen: true }
    sweep(T + 14 * 60_000)
    expect(quiet.quiet()).toEqual([])
    // a tool in flight is work; an open question is waiting on a person — neither is quiet
    signals = { mtime: T, turnOpen: true, toolSince: T + 15 * 60_000 }
    sweep(T + 20 * 60_000)
    sweep(T + 40 * 60_000)
    expect(quiet.quiet()).toEqual([])
    signals = { mtime: T, turnOpen: true, pendingAsk: true }
    sweep(T + 50 * 60_000)
    sweep(T + 70 * 60_000)
    expect(quiet.quiet()).toEqual([])
    quiet.end('turn-1')
    expect(quiet.isQuiet('turn-1')).toBe(false)
  })
})

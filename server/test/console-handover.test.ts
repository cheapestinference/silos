// console-handover.test.ts — one engine process per session: a chat turn on
// a session whose console is live closes that console first (OpenCode and,
// since 31-10, Claude Code); a session with no console is left alone, and a
// console mid-turn is never closed (ConsoleBusyError → the route's 409).
import { describe, expect, it, vi } from 'vitest'
import { ConsoleBusyError, makeConsoleGate, type HandoverTerminals, type WrittenSession } from '../src/console-handover.js'

function terminals(over: { bound?: Record<string, string>; consoles?: string[] } = {}) {
  const killed: string[] = []
  return {
    killed,
    keyOfNativeId: (id: string) => over.bound?.[id] ?? null,
    hasConsole: (key: string) => over.consoles?.includes(key) ?? false,
    killConsoleAndWait: vi.fn(async (key: string) => {
      killed.push(key)
    }),
  }
}

const gate = (
  t: HandoverTerminals,
  written: Omit<WrittenSession, 'id'> & { id?: string } = {},
  threadKey?: string,
  log: (l: string) => void = () => undefined,
) =>
  makeConsoleGate({
    terminals: t,
    writtenBy: (_key, id) => ({ id, ...written }),
    ...(threadKey !== undefined ? { threadKeyOf: async () => threadKey } : {}),
    log,
  })
const owner = { ownerTurn: true }

describe('the console gate', () => {
  it('closes the console bound to the OpenCode session (by native id, or keyed by the id itself) and names it', async () => {
    const t1 = terminals({ bound: { ses_a: 'born-key' } })
    const log: string[] = []
    expect(await gate(t1, {}, undefined, (l) => log.push(l)).enter('ses_a', owner)).toBe('born-key')
    expect(t1.killed).toEqual(['born-key'])
    expect(log[0]).toContain('born-key closed: the chat engine takes session ses_a')
    expect(await gate(terminals({ consoles: ['ses_b'] })).enter('ses_b', owner)).toBe('ses_b')
  })

  it('hands a Claude session over too; leaves a session with no console alone', async () => {
    const claude = '11111111-2222-4333-8444-555555555555'
    const t = terminals({ bound: { [claude]: 'k' } })
    expect(await gate(t).enter(claude, owner)).toBe('k')
    expect(await gate(t).enter('ses_none', owner)).toBeNull()
    expect(t.killed).toEqual(['k'])
  })

  it('after a /clear the console lives under its first session: the new id finds it, idle or working', async () => {
    const idle = terminals({ consoles: ['old-id'] })
    expect(await gate(idle, {}, 'old-id').enter('new-id', owner)).toBe('old-id')
    const working = terminals({ consoles: ['old-id'] })
    expect(await gate(working, { turnOpen: true }, 'old-id').busy('new-id')).toBe(true)
    await expect(gate(working, { turnOpen: true }, 'old-id').enter('new-id', owner)).rejects.toBeInstanceOf(ConsoleBusyError)
    expect(working.killed).toEqual([])
    // the thread's key names no live console
    expect(await gate(terminals(), {}, 'old-id').enter('new-id', owner)).toBeNull()
  })

  it('a turn Silos starts by itself closes no console: it yields to the one on its session, and passes one that moved on', async () => {
    const t = terminals({ consoles: ['s1'], bound: { ses_a: 's1' } })
    await expect(gate(t).enter('s1', { ownerTurn: false })).rejects.toBeInstanceOf(ConsoleBusyError)
    await expect(gate(t).enter('ses_a', { ownerTurn: false })).rejects.toBeInstanceOf(ConsoleBusyError)
    expect(await gate(t, { id: 's2' }).enter('s1', { ownerTurn: false })).toBeNull()
    expect(t.killed).toEqual([])
  })

  it("a console that started another conversation inside it is not the first one's: it is neither busy for it nor closed by it", async () => {
    const t = { ...terminals({ bound: { ses_b: 'ses_a' }, consoles: ['ses_a'] }), nativeIdOf: (key: string) => (key === 'ses_a' ? 'ses_b' : null) }
    expect(await gate(t, { turnOpen: true }).busy('ses_a')).toBe(false)
    expect(await gate(t).enter('ses_a', owner)).toBeNull()
    expect(t.killed).toEqual([])
    expect(await gate(t).enter('ses_b', owner)).toBe('ses_a')
  })

  it('a live console mid-turn is busy (the chat turn must wait); idle, or no console, is not; an unreadable session is', async () => {
    const t = terminals({ bound: { ses_a: 'k' } })
    expect(await gate(t, { turnOpen: true }).busy('ses_a')).toBe(true)
    expect(await gate(t, { turnOpen: false }).busy('ses_a')).toBe(false)
    expect(await gate(t).busy('ses_a')).toBe(false)
    expect(await gate(t, { turnOpen: true }).busy('ses_none')).toBe(false)
    expect(await makeConsoleGate({ terminals: t, writtenBy: () => null }).busy('ses_a')).toBe(true)
  })

  // The staleness rule: an open turn is work only if the transcript moved
  // since the console was created. A turn left open by a dead claude (every
  // adopted pre-Silos conversation that was killed mid-turn) must not
  // refuse chat forever over a fresh `--resume` console sitting idle.
  it('an open turn older than the console is stale, not busy; one that moved since is busy; no creation time stays busy', async () => {
    const born = 1_000_000
    const busy = (createdMs: number | null, mtime?: number, turnOpen = true) =>
      gate({ ...terminals({ bound: { ses_a: 'k' } }), consoleCreatedMs: async () => createdMs }, { turnOpen, ...(mtime !== undefined ? { mtime } : {}) }).busy(
        'ses_a',
      )
    // the transcript last moved BEFORE this console existed: nothing runs in it
    expect(await busy(born, born - 60_000)).toBe(false)
    // records landed after the console's birth: its claude is working
    expect(await busy(born, born + 60_000)).toBe(true)
    // tmux could not say when, or the caller has no activity stamp: conservative
    expect(await busy(null, born - 60_000)).toBe(true)
    expect(await busy(born)).toBe(true)
    // a terminals without the probe (older embedders): conservative too
    expect(await gate(terminals({ bound: { ses_a: 'k' } }), { turnOpen: true, mtime: born - 60_000 }).busy('ses_a')).toBe(true)
    // a closed turn never asks the console's age
    expect(await busy(born, born + 60_000, false)).toBe(false)
  })
})

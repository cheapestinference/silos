// What Silos adds (lib/adds.ts): a cell says what IS for that app — a piece
// Silos does not give an app is never drawn as given.
import { describe, expect, it } from 'vitest'
import { whatSilosAdds, type ReachFacts } from '../src/lib/adds'
import type { AppGiven } from '../src/lib/api'

const facts: ReachFacts = { remoteSignIn: true, people: 0 }
const app = (over: Partial<AppGiven>): AppGiven => ({
  id: 'notes',
  silo: 'notes',
  app: 'notes',
  name: 'Notes',
  where: 'this machine',
  state: 'running',
  door: true,
  reach: 'owner',
  engines: [],
  providers: null,
  secrets: [],
  ...over,
})
const cell = (id: string, a: AppGiven, c: ReachFacts = facts) => whatSilosAdds(c, [a]).find((p) => p.id === id)!.apps[0]!

describe('what Silos adds to an app', () => {
  it('the sign-in is in front only of a door Silos guards, and only when people can reach it', () => {
    expect(cell('sign-in', app({})).mark).toBe('yes')
    expect(cell('sign-in', app({ reach: 'app' })).mark).toBe('no')
    expect(cell('sign-in', app({ reach: null, door: false })).mark).toBe('no')
    expect(cell('sign-in', app({}), { ...facts, remoteSignIn: false }).mark).toBe('part')
  })

  it('accounts: given, given in part, or its own', () => {
    const engine = (runsOn: string[]) =>
      ({
        engine: 'e',
        label: 'Engine',
        installed: true,
        runsOn: runsOn.map((label) => ({ account: label, label, login: 'signed-in' })),
      }) as unknown as AppGiven['engines'][number]
    expect(cell('accounts', app({ engines: [engine(['Team plan'])] })).mark).toBe('yes')
    expect(cell('accounts', app({ engines: [engine(['Team plan']), engine([])] })).mark).toBe('part')
    expect(cell('accounts', app({ engines: [engine([])] })).mark).toBe('no')
    expect(cell('accounts', app({ providers: ['Acme'] })).mark).toBe('yes')
  })

  it('secrets: only the ones the Vault holds count', () => {
    expect(cell('secrets', app({})).mark).toBe('no')
    expect(
      cell(
        'secrets',
        app({
          secrets: [
            { name: 'A', held: true },
            { name: 'B', held: false },
          ],
        }),
      ).mark,
    ).toBe('part')
    expect(cell('secrets', app({ secrets: [{ name: 'A', held: true }] })).mark).toBe('yes')
  })

  it('nothing of the Console is a piece: every row is something an app can have', () => {
    expect(whatSilosAdds(facts, [app({})]).map((p) => p.id)).toEqual(['sign-in', 'accounts', 'secrets', 'updates'])
  })

  it("updates are Silos's only for an app whose switch lets it", () => {
    expect(cell('updates', app({ upgrades: 'auto' })).mark).toBe('yes')
    expect(cell('updates', app({ upgrades: 'manual' })).mark).toBe('part')
    expect(cell('updates', app({ upgrades: 'pinned' })).mark).toBe('part')
  })

  it('one cell per app, in the order given', () => {
    const pieces = whatSilosAdds(facts, [app({ id: 'a' }), app({ id: 'b', state: 'absent' })])
    for (const p of pieces) expect(p.apps).toHaveLength(2)
    expect(pieces.find((p) => p.id === 'updates')!.apps.map((c) => c.mark)).toEqual(['yes', 'no'])
  })
})

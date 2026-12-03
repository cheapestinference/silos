// limits-resolver.test.ts — the limits store's cascade (limits-store.ts):
// the narrowest place with a value wins, null follows the wider place, every
// read says where it came from; what each place takes; the wall cap and the
// day's caps it hands the turns. Generic fixtures only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AUTOMATION_KEYS_ERROR,
  LIMIT_ERRORS,
  LimitsError,
  LimitsStore,
  TASK_KEYS_ERROR,
  parsePlace,
  parseSet,
  unknownKeyError,
  type Place,
} from '../src/limits-store.js'

const TASK = 'folder:/home/user/books/launch/tasks/t1'
const chain = { task: TASK, agent: 'builder', folder: '/home/user/books' }

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'limits-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const write = (s: LimitsStore, p: Place, set: Record<string, unknown>): void => {
  s.set(p, parseSet(p, set))
}
const words = (p: Place, set: unknown): string => {
  try {
    parseSet(p, set)
    return 'ok'
  } catch (e) {
    return e instanceof LimitsError ? e.message : String(e)
  }
}

describe('the cascade: the narrowest place with a value wins', () => {
  it("nothing set: the defaults — asked has no cap, own 30 min, 10 starts, $5, the engine's own shell time", () => {
    const s = new LimitsStore(dir)
    expect(s.resolveAll(chain)).toEqual({
      turnMinutesAsked: { value: 'none', from: 'default' },
      turnMinutesOwn: { value: 30, from: 'default' },
      ownTurnsPerDay: { value: 10, from: 'default' },
      ownSpendPerDay: { value: 5, from: 'default' },
      shellMinutes: { value: null, from: 'default' },
    })
  })

  it('global › project › agent › task, each read says where it came from; null follows the wider place again', () => {
    const s = new LimitsStore(dir)
    write(s, { kind: 'global' }, { turnMinutesOwn: 45, ownTurnsPerDay: 20 })
    expect(s.resolve('turnMinutesOwn', chain)).toEqual({ value: 45, from: 'global' })
    write(s, { kind: 'project', folder: '/home/user/books' }, { turnMinutesOwn: 60 })
    expect(s.resolve('turnMinutesOwn', chain)).toEqual({ value: 60, from: 'project' })
    write(s, { kind: 'agent', agent: 'builder' }, { turnMinutesOwn: 90, ownTurnsPerDay: 'none' })
    expect(s.resolve('turnMinutesOwn', chain)).toEqual({ value: 90, from: 'agent' })
    expect(s.resolve('ownTurnsPerDay', chain)).toEqual({ value: 'none', from: 'agent' })
    // a task's turnMinutes caps its turn whatever its class
    write(s, { kind: 'task', task: TASK }, { turnMinutes: 15 })
    expect(s.resolve('turnMinutesOwn', chain)).toEqual({ value: 15, from: 'task' })
    expect(s.resolve('turnMinutesAsked', chain)).toEqual({ value: 15, from: 'task' })
    // another task of the same agent follows the agent
    expect(s.resolve('turnMinutesOwn', { ...chain, task: `${TASK}x` })).toEqual({ value: 90, from: 'agent' })
    write(s, { kind: 'task', task: TASK }, { turnMinutes: null })
    write(s, { kind: 'agent', agent: 'builder' }, { turnMinutesOwn: null })
    expect(s.resolve('turnMinutesOwn', chain)).toEqual({ value: 60, from: 'project' })
    expect(s.resolve('ownTurnsPerDay', chain)).toEqual({ value: 'none', from: 'agent' })
    expect(s.at({ kind: 'task', task: TASK })).toEqual({})
  })

  it("an automation's run: automation › agent › project › global", () => {
    const s = new LimitsStore(dir)
    write(s, { kind: 'agent', agent: 'builder' }, { turnMinutesAsked: 120 })
    const run = { automation: 'nightly', agent: 'builder', folder: '/home/user/books' }
    expect(s.resolve('turnMinutesAsked', run)).toEqual({ value: 120, from: 'agent' })
    write(s, { kind: 'automation', automation: 'nightly' }, { turnMinutes: 'none' })
    expect(s.resolve('turnMinutesAsked', run)).toEqual({ value: 'none', from: 'automation' })
  })

  it('kept on disk 0600 and read back by a new store', () => {
    const s = new LimitsStore(dir)
    write(s, { kind: 'agent', agent: 'builder' }, { ownSpendPerDay: 12.5 })
    expect(statSync(join(dir, 'limits.json')).mode & 0o777).toBe(0o600)
    expect(new LimitsStore(dir).resolve('ownSpendPerDay', { agent: 'builder' })).toEqual({ value: 12.5, from: 'agent' })
  })

  it('a file that still carries secondLook or codeRule (keys nothing ever read) loads: they are left out, the rest holds, and the next write drops them', () => {
    writeFileSync(
      join(dir, 'limits.json'),
      JSON.stringify({
        global: { secondLook: true, codeRule: false, turnMinutesOwn: 45 },
        agents: { builder: { codeRule: true, ownTurnsPerDay: 3 } },
        tasks: { [TASK]: { secondLook: true, turnMinutes: 20 } },
      }),
      { mode: 0o600 },
    )
    const s = new LimitsStore(dir)
    expect(s.resolveAll(chain)).toEqual({
      turnMinutesAsked: { value: 20, from: 'task' },
      turnMinutesOwn: { value: 20, from: 'task' },
      ownTurnsPerDay: { value: 3, from: 'agent' },
      ownSpendPerDay: { value: 5, from: 'default' },
      shellMinutes: { value: null, from: 'default' },
    })
    expect(s.at({ kind: 'global' })).toEqual({ turnMinutesOwn: 45 })
    expect(s.at({ kind: 'task', task: TASK })).toEqual({ turnMinutes: 20 })
    write(s, { kind: 'global' }, { ownSpendPerDay: 8 })
    expect(readFileSync(join(dir, 'limits.json'), 'utf8')).not.toMatch(/secondLook|codeRule/)
    expect(new LimitsStore(dir).resolve('ownTurnsPerDay', { agent: 'builder' })).toEqual({ value: 3, from: 'agent' })
    // and a PATCH that names one is refused like any key that is not a limit
    expect(words({ kind: 'global' }, { secondLook: true })).toBe(unknownKeyError('secondLook'))
    expect(words({ kind: 'task', task: TASK }, { codeRule: false })).toBe(unknownKeyError('codeRule'))
  })
})

describe('what a turn reads', () => {
  it('the wall cap exists only when the resolved cap of THAT turn is a number', () => {
    const s = new LimitsStore(dir)
    expect(s.turnCapMs('asked', chain)).toBeNull()
    expect(s.turnCapMs('own', chain)).toBe(30 * 60_000)
    write(s, { kind: 'task', task: TASK }, { turnMinutes: 20 })
    expect(s.turnCapMs('asked', chain)).toBe(20 * 60_000)
    write(s, { kind: 'agent', agent: 'builder' }, { turnMinutesOwn: 'none' })
    expect(s.turnCapMs('own', { agent: 'builder' })).toBeNull()
  })

  it('the day\'s caps: agent › its main project › global; "none" is no limit', () => {
    const s = new LimitsStore(dir)
    write(s, { kind: 'project', folder: '/home/user/books' }, { ownTurnsPerDay: 3 })
    expect(s.dayCaps('builder', '/home/user/books')).toEqual({ ceiling: 3, spendCap: 5 })
    write(s, { kind: 'agent', agent: 'builder' }, { ownTurnsPerDay: 'none', ownSpendPerDay: 2 })
    expect(s.dayCaps('builder', '/home/user/books')).toEqual({ ceiling: Infinity, spendCap: 2 })
  })

  // how long a background command may run: no value anywhere is null (the
  // engine's own — the launch carries nothing); every place takes it, task
  // and automation included, the narrowest winning; "none" is no limit
  it('shellMinutes: null by default; task / automation › agent › project › global; "none" kept', () => {
    const s = new LimitsStore(dir)
    expect(s.shellMinutes(chain)).toBeNull()
    write(s, { kind: 'global' }, { shellMinutes: 90 })
    expect(s.resolve('shellMinutes', chain)).toEqual({ value: 90, from: 'global' })
    write(s, { kind: 'project', folder: '/home/user/books' }, { shellMinutes: 240 })
    expect(s.resolve('shellMinutes', chain)).toEqual({ value: 240, from: 'project' })
    write(s, { kind: 'agent', agent: 'builder' }, { shellMinutes: 'none' })
    expect(s.shellMinutes(chain)).toBe('none')
    write(s, { kind: 'task', task: TASK }, { shellMinutes: 600 })
    expect(s.resolve('shellMinutes', chain)).toEqual({ value: 600, from: 'task' })
    write(s, { kind: 'automation', automation: 'nightly' }, { shellMinutes: 45 })
    expect(s.resolve('shellMinutes', { automation: 'nightly', agent: 'builder', folder: '/home/user/books' })).toEqual({ value: 45, from: 'automation' })
    // a turnMinutes of the task is not a shell's: the two never mix
    write(s, { kind: 'task', task: TASK }, { shellMinutes: null, turnMinutes: 5 })
    expect(s.resolve('shellMinutes', chain)).toEqual({ value: 'none', from: 'agent' })
    expect(words({ kind: 'global' }, { shellMinutes: 0 })).toBe(LIMIT_ERRORS.shellMinutes)
    expect(words({ kind: 'global' }, { shellMinutes: 100_000 })).toBe('ok')
  })
})

describe('what each place takes — the 400s', () => {
  it('each key its sanity, "none" or null — defaults, never ceilings', () => {
    const g: Place = { kind: 'global' }
    expect(words(g, { turnMinutesAsked: 0 })).toBe('turnMinutesAsked must be a whole number of minutes (1 or more) or "none" — null follows the wider place')
    expect(words(g, { turnMinutesOwn: 2.5 })).toBe(LIMIT_ERRORS.turnMinutesOwn)
    expect(words(g, { ownTurnsPerDay: 0 })).toBe(LIMIT_ERRORS.ownTurnsPerDay)
    expect(words(g, { ownSpendPerDay: 0 })).toBe(LIMIT_ERRORS.ownSpendPerDay)
    // no upper bound on anything the owner sets
    expect(words(g, { turnMinutesAsked: 1, turnMinutesOwn: 100_000, ownTurnsPerDay: 5000, ownSpendPerDay: 0.5 })).toBe('ok')
    expect(words({ kind: 'automation', automation: 'nightly' }, { turnMinutes: 10_080 })).toBe('ok')
    expect(words(g, { turnMinutesAsked: 'none', turnMinutesOwn: null, ownTurnsPerDay: 'none' })).toBe('ok')
  })
  it('a task takes only turnMinutes and shellMinutes; an automation the same', () => {
    expect(TASK_KEYS_ERROR).toBe("a task takes only turnMinutes and shellMinutes: a day's count is its agent's")
    expect(words({ kind: 'task', task: TASK }, { ownTurnsPerDay: 3 })).toBe(TASK_KEYS_ERROR)
    expect(words({ kind: 'task', task: TASK }, { turnMinutes: 60, shellMinutes: 5 })).toBe('ok')
    expect(AUTOMATION_KEYS_ERROR).toBe('an automation takes only turnMinutes and shellMinutes')
    expect(words({ kind: 'automation', automation: 'nightly' }, { ownSpendPerDay: 2 })).toBe(AUTOMATION_KEYS_ERROR)
    expect(words({ kind: 'automation', automation: 'nightly' }, { turnMinutes: 'none' })).toBe('ok')
  })
  it('a place must name what it is', () => {
    expect(() => parsePlace({ kind: 'agent' })).toThrow(LimitsError)
    expect(parsePlace({ kind: 'project', folder: '/home/user/books' })).toEqual({ kind: 'project', folder: '/home/user/books' })
  })
})

// resident-unattended-turns.test.ts — the resident's unattended lanes.
// Message delivery was retired (no message wakes anyone); what stands:
//   - a turn that produced nothing (a synthetic API error with a
//     «success» result) never started
//   - a task wake's new conversation is born with origin `task`
//   - a refused engine is no failed run per automation: the beat waits and runs once
//   - (spec B.3 piece 8) a turn's wall cap by its class and its places; a
//     quiet turn gives its slot back, never cancelled; a fire over a live
//     run leaves a `skipped` row, once per live run
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentRegistry } from '../src/agent-registry.js'
import { NativeStore } from '../src/native-store.js'
import { LineageStore } from '../src/lineage.js'
import { ChatService } from '../src/chat-service.js'
import type { SessionIndex } from '../src/session-index.js'
import { claudeSessionIndex } from '../src/harnesses/claude-code/reader.js'
import { AutomationsStore } from '../src/automations-store.js'
import type { Automation } from '../src/automations-types.js'
import { Resident } from '../src/resident.js'
import { NO_OUTPUT } from '../src/resident/constants.js'
import { AgentStateStore } from '../src/agent-state.js'
import { SessionOriginsStore } from '../src/session-origins.js'
import type { QueryArgs, SdkMessage, SdkQueryHandle } from '../src/harnesses/claude-code/sdk-types.js'
import { LimitsStore } from '../src/limits-store.js'
import { QuietTurns } from '../src/quiet-turns.js'
import { TurnSlots } from '../src/turn-slots.js'

const REFUSED = 'Claude Code 2.0.1 is older than Silos needs (2.1.300) — update it: claude update'

let base: string, dataDir: string, agentFolder: string
let registry: AgentRegistry, native: NativeStore, index: SessionIndex, store: AutomationsStore, chat: ChatService, lineage: LineageStore
let state: AgentStateStore, origins: SessionOriginsStore
let calls: QueryArgs[]
let clock: Date
let scripts: SdkMessage[][]
// what the compat gate says at send time, and what the up-front reading says
let gateSays: string | null
let peekSays: string | null
// a turn that works and then waits here (its result only once let go)
let hang: { p: Promise<void>; go: () => void } | null
let hangs: Array<() => void> = []
const hold = (): void => {
  let go!: () => void
  const p = new Promise<void>((r) => {
    go = r
  })
  hang = { p, go }
  hangs.push(go)
}
let interrupts: number

const worked = (sid: string): SdkMessage[] => [
  { type: 'system', subtype: 'init', session_id: sid },
  { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'on it' } } },
  { type: 'result', subtype: 'success', total_cost_usd: 0.001 },
]
// an API error as the engine says it: a synthetic message, no output, a «success» result
const synthetic = (sid: string): SdkMessage[] => [
  { type: 'system', subtype: 'init', session_id: sid },
  {
    type: 'assistant',
    message: { model: '<synthetic>', content: [{ type: 'text', text: 'API Error: 401 invalid credentials' }], usage: { output_tokens: 0, input_tokens: 0 } },
  } as unknown as SdkMessage,
  { type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0 } as unknown as SdkMessage,
]

function fakeQuery(): (args: QueryArgs) => SdkQueryHandle {
  return (args) => {
    calls.push(args)
    const sid = typeof args.options.resume === 'string' ? args.options.resume : `sess-${calls.length}`
    const script = scripts.shift() ?? worked(sid)
    const waiting = hang
    return {
      async *[Symbol.asyncIterator]() {
        for (const m of script) {
          if (m.type === 'result' && waiting) await waiting.p
          yield m
        }
      },
      async interrupt() {
        interrupts++
        return undefined
      },
    }
  }
}

let residents: Resident[] = []
function mkResident(o: { up?: boolean; over?: Partial<ConstructorParameters<typeof Resident>[0]> } = {}): Resident {
  const r = new Resident({
    store,
    registry,
    chat,
    native,
    index,
    root: join(base, 'projects'),
    dataDir,
    lineage,
    agentState: state,
    origins,
    broadcast: () => {},
    now: () => clock,
    claudeSessionsDir: join(base, 'no-claude-sessions'),
    tickIntervalMs: 999_999_999,
    ...(o.up !== false ? { engineRefusal: () => peekSays } : {}),
    ...o.over,
  })
  residents.push(r)
  return r
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'deck-rev0911b-'))
  dataDir = join(base, 'data')
  agentFolder = join(base, 'project')
  mkdirSync(join(base, 'projects'), { recursive: true })
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(agentFolder, { recursive: true })
  registry = new AgentRegistry(join(dataDir, 'agents.json'))
  registry.load()
  registry.create({ id: 'finance', name: 'FINANCE', folder: agentFolder })
  registry.create({ id: 'builder', name: 'Builder', folder: join(base, 'builder') })
  native = new NativeStore(join(dataDir, 'native.json'))
  lineage = new LineageStore(join(dataDir, 'lineage.json'))
  index = claudeSessionIndex(join(base, 'projects'), join(dataDir, 'cache.json'))
  store = new AutomationsStore(dataDir)
  store.load()
  state = new AgentStateStore(join(dataDir, 'agent-state'))
  origins = new SessionOriginsStore(dataDir)
  calls = []
  scripts = []
  gateSays = null
  peekSays = null
  hang = null
  hangs = []
  interrupts = 0
  clock = new Date(2026, 10, 2, 12, 0, 0)
  chat = new ChatService({ registry, native, queryFn: fakeQuery(), dataDir, compatGate: async () => gateSays })
  residents = []
})

afterEach(async () => {
  vi.useRealTimers()
  for (const go of hangs) go()
  for (const r of residents) {
    r.stop()
    await r.drain()
  }
})

describe('a turn that produced nothing never started', () => {
  it('a task turn: started false with NO_OUTPUT; a refused one says `refused`; a new conversation is born with origin task', async () => {
    const r = mkResident()
    scripts.push(synthetic('sess-t1'))
    const a = r.openTaskTurn({
      agentId: 'finance',
      text: 'brief',
      resume: null,
      onSession: () => {},
      origin: { task: 'folder:/p/x/tasks/t1', ref: 'x#t1' },
      turn: { class: 'wake', taskKey: 'folder:/p/x/tasks/t1' },
    })
    expect(await a.done).toMatchObject({ started: false, error: NO_OUTPUT })
    expect(origins.get(`${agentFolder.replace(/[/.]/g, '-')}/sess-t1`)).toMatchObject({
      kind: 'task',
      agentId: 'finance',
      task: 'folder:/p/x/tasks/t1',
      ref: 'x#t1',
    })
    gateSays = REFUSED
    const b = r.openTaskTurn({ agentId: 'finance', text: 'brief', resume: null, onSession: () => {}, turn: { class: 'wake' } })
    expect(await b.done).toMatchObject({ started: false, refused: REFUSED })
    gateSays = null
    const c = r.openTaskTurn({ agentId: 'finance', text: 'brief', resume: null, onSession: () => {}, turn: { class: 'wake' } })
    expect(await c.done).toMatchObject({ started: true })
  })
})

describe('a refused engine is no failed run per automation: the beat waits and runs once', () => {
  const cron = (id: string): Automation => ({
    id,
    name: id,
    agentId: 'finance',
    prompt: 'do it',
    trigger: { kind: 'cron', expr: '0 * * * *' },
    thread: { mode: 'new' },
    approval: false,
    keepAlive: false,
    paused: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    nextRunAt: new Date(clock.getTime() - 60_000).toISOString(),
  })

  it('refused up front: no run row, the beat stays due; Run now says why (409); once ok it runs ONCE and reschedules', async () => {
    peekSays = REFUSED
    store.create(cron('a1'))
    const due = store.get('a1')!.nextRunAt
    const r = mkResident()
    for (let i = 0; i < 3; i++) {
      await r.tick(new Date(clock.getTime() + i * 3600_000))
      await r.drain()
    }
    expect(store.listRuns('a1')).toEqual([])
    expect(store.get('a1')!.nextRunAt).toBe(due)
    expect(await r.runNowManual('a1')).toEqual({ error: REFUSED, code: 409 })
    peekSays = null
    await r.tick(new Date(clock.getTime() + 3 * 3600_000))
    await r.drain()
    await r.tick(new Date(clock.getTime() + 3 * 3600_000 + 30_000))
    await r.drain()
    expect(store.listRuns('a1').map((x) => x.status)).toEqual(['ok'])
    expect(Date.parse(store.get('a1')!.nextRunAt!)).toBeGreaterThan(clock.getTime())
  })

  it('refused at send time: said plainly in the history as skipped — never a failure', async () => {
    gateSays = REFUSED
    store.create(cron('a2'))
    const r = mkResident({ up: false })
    await r.tick(clock)
    await r.drain()
    const runs = store.listRuns('a2')
    expect(runs.map((x) => x.status)).toEqual(['skipped'])
    expect(runs[0]!.reason).toBe(`its engine can't run: ${REFUSED}`)
  })

  it('a command automation needs no engine: it runs while the engine is refused', async () => {
    peekSays = REFUSED
    store.create({ ...cron('c1'), run: { kind: 'command', argv: ['true'] } } as Automation)
    const r = mkResident()
    expect(await r.runNowManual('c1')).toEqual({ ok: true })
  })
})

describe("a turn's wall cap is its class's and its places': no cap resolved, no timer", () => {
  const TASK = 'folder:/home/user/books/launch/tasks/t1'
  const brief = (cls: 'asked' | 'own', task = TASK) => ({
    agentId: 'finance',
    text: 'brief',
    resume: null,
    onSession: () => {},
    origin: { task, ref: 'launch#t1' },
    turn: { class: 'wake' as const, taskKey: task },
    workClass: cls,
    folder: '/home/user/books',
  })
  const capped = (limits: LimitsStore) => ({
    turnCapMs: (q: { cls: 'asked' | 'own'; agentId: string; task?: string | null; folder?: string | null }) =>
      limits.turnCapMs(q.cls, { task: q.task ?? null, agent: q.agentId, folder: q.folder ?? null }),
  })

  it('asked: no timer — hours go by and it ends on its own; a cap set on the task cuts it; own keeps its 30 minutes', async () => {
    const limits = new LimitsStore(dataDir)
    const r = mkResident({ over: capped(limits) })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    hold()
    const asked = r.openTaskTurn(brief('asked'))
    let settled = false
    void asked.done.then(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(5 * 3600_000)
    expect(settled).toBe(false)
    expect(interrupts).toBe(0)
    hang!.go()
    hang = null
    expect(await asked.done).toMatchObject({ started: true })
    expect(await asked.done).not.toHaveProperty('error')
    // the owner caps THIS task: its turn is cut at the minutes set there
    limits.set({ kind: 'task', task: TASK }, { turnMinutes: 5 })
    hold()
    const cut = r.openTaskTurn(brief('asked'))
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1)
    expect(await cut.done).toMatchObject({ error: 'timeout' })
    // own initiative: 30 minutes by default
    hold()
    const own = r.openTaskTurn(brief('own', 'folder:/home/user/books/launch/tasks/t2'))
    let ownSettled = false
    void own.done.then(() => {
      ownSettled = true
    })
    await vi.advanceTimersByTimeAsync(29 * 60_000)
    expect(ownSettled).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000 + 1)
    expect(await own.done).toMatchObject({ error: 'timeout' })
  })

  it('a quiet turn gives its slot back and goes on: never cancelled, it ends on its own', async () => {
    const quiet = new QuietTurns({ liveMs: 120_000 })
    const slots = new TurnSlots({ agentMax: 1, globalMax: 9, now: () => clock.getTime() })
    const r = mkResident({ over: { quiet, slots, turnCapMs: () => null } })
    const slot = slots.tryAcquire({ id: `wake:finance|${TASK}`, agentId: 'finance', gesture: false, at: clock.getTime() })
    if (!slot.ok) throw new Error('no slot')
    hold()
    let known!: () => void
    const session = new Promise<void>((res) => {
      known = res
    })
    const turn = r.openTaskTurn({ ...brief('asked'), onSession: () => known(), what: 'Close the month', slot })
    await session
    const t0 = clock.getTime()
    const idle = { mtime: t0, turnOpen: true }
    quiet.sweep(t0 + 3 * 60_000, () => idle) // nothing written for 3 minutes, no tool
    quiet.sweep(t0 + 13 * 60_000, () => idle) // …and 10 more
    expect(quiet.quiet()).toMatchObject([{ turnId: turn.turnId, agentId: 'finance', what: 'Close the month', kind: 'task', ref: TASK }])
    expect(slots.tryAcquire({ id: 'run:other', agentId: 'finance', gesture: false, at: t0 }).ok).toBe(true)
    expect(interrupts).toBe(0)
    hang!.go()
    hang = null
    expect(await turn.done).toMatchObject({ started: true })
    expect(quiet.quiet()).toEqual([])
  })
})

describe('a fire over a live run is said: one `skipped` row per live run, never a silent no-op', () => {
  it('the first fire while it runs records «still running since HH:MM»; a later one during the same run adds nothing', async () => {
    store.create({
      id: 'w1',
      name: 'w1',
      agentId: 'finance',
      prompt: 'do it',
      trigger: { kind: 'cron', expr: '0 * * * *' },
      thread: { mode: 'new' },
      approval: false,
      keepAlive: false,
      paused: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      nextRunAt: new Date(clock.getTime() - 60_000).toISOString(),
    } as Automation)
    const r = mkResident()
    hold()
    await r.tick(clock)
    await new Promise((res) => setTimeout(res, 0))
    expect(store.listRuns('w1').map((x) => x.status)).toEqual(['running'])
    expect(await r.executeRun(store.get('w1')!)).toBe(true)
    expect(store.listRuns('w1').map((x) => [x.status, x.reason])).toEqual([
      ['skipped', 'still running since 12:00'],
      ['running', undefined],
    ])
    expect(await r.executeRun(store.get('w1')!)).toBe(true)
    expect(store.listRuns('w1')).toHaveLength(2)
    hang!.go()
    hang = null
    await r.drain()
    expect(store.listRuns('w1').map((x) => x.status)).toEqual(['skipped', 'ok'])
  })
})

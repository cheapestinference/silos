// messages.test.ts — the server's message store:
// <dataDir>/messages/<to>/<id>.json, memory the truth, sealed; the move from
// the old store (each agent's state, inbox/) as a one-time cut; «read» marked
// by the class of the turn served (message-reads.ts).
import { describe, expect, it, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, statSync, existsSync, writeFileSync, readFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MessageStore,
  MessageTooLong,
  TransitionRefused,
  MESSAGE_KEEP_MS,
  MESSAGE_MAX_BYTES,
  MESSAGES_DIR,
  parseMessage,
  replyToIsValid,
  validateMessageFile,
} from '../src/messages.js'
import { MessageReads } from '../src/message-reads.js'
import { LiveTurns } from '../src/live-turns.js'
import { Seals } from '../src/seals.js'
import { setSealHooks } from '../src/seal-hooks.js'

const mk = () => {
  const data = mkdtempSync(join(tmpdir(), 'messages-'))
  return { data, store: new MessageStore(data) }
}
const fileOf = (data: string, to: string, id: string): string => join(data, MESSAGES_DIR, to, `${id}.json`)

afterEach(() => {
  setSealHooks(null)
})

describe('MessageStore', () => {
  it('send → a 0600 file under messages/<to>/, read back by list with state new — and by a new store (the dir is the boot truth)', () => {
    const { data, store } = mk()
    const m = store.send({ from: 'builder', to: 'finance', text: 'invoice ready?' })
    expect(m.id).toMatch(/^[0-9a-z]+-[0-9a-z]{6}$/)
    expect(m).toMatchObject({ state: 'new', from: 'builder', to: 'finance' })
    expect(m).not.toHaveProperty('urgent')
    expect(statSync(fileOf(data, 'finance', m.id)).mode & 0o777).toBe(0o600)
    expect(store.list('finance')).toEqual([m])
    expect(store.list('builder')).toEqual([])
    expect(new MessageStore(data).list('finance')).toEqual([m])
  })

  it("keeps replyTo and the sender turn's run; list sorted oldest first; list(state) filters", async () => {
    const { store } = mk()
    const a = store.send({ from: 'owner', to: 'finance', text: 'one', replyTo: 'abc-123456', run: 'r-1' })
    await new Promise((r) => setTimeout(r, 5))
    const b = store.send({ from: 'builder', to: 'finance', text: 'two' })
    expect(store.list('finance').map((m) => m.id)).toEqual([a.id, b.id])
    expect(store.get('finance', a.id)).toMatchObject({ replyTo: 'abc-123456', run: 'r-1' })
    expect(store.setState('finance', a.id, 'answered', 'done')).toMatchObject({ state: 'answered', answer: 'done' })
    expect(store.list('finance', 'new').map((m) => m.id)).toEqual([b.id])
    expect(store.setState('finance', 'nope-000000', 'read')).toBeNull()
    expect(store.setState('finance', '../../etc', 'read')).toBeNull()
  })

  it('messages sent in the same millisecond keep their creation order, in every list and across inboxes', () => {
    const { store } = mk()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    try {
      const sent = Array.from({ length: 8 }, (_, i) => store.send({ from: 'builder', to: i % 2 ? 'writer' : 'finance', text: String(i) }))
      expect(new Set(sent.map((m) => m.id)).size).toBe(8)
      expect(store.sentBy('builder').map((m) => m.text)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7'])
      expect(store.list('finance').map((m) => m.text)).toEqual(['0', '2', '4', '6'])
    } finally {
      clock.mockRestore()
    }
  })

  it('the parser is strict: urgent/delivery or any unknown field is no message of this store', () => {
    const ok = { id: 'abc-123456', from: 'builder', to: 'finance', at: '2026-11-01T00:00:00.000Z', text: 'x', state: 'new' }
    expect(parseMessage(ok)).toEqual(ok)
    expect(parseMessage({ ...ok, urgent: false })).toBeNull()
    expect(parseMessage({ ...ok, delivery: { attempts: 0 } })).toBeNull()
    expect(parseMessage({ ...ok, state: 'working' })).toBeNull()
    const { data } = mk()
    mkdirSync(join(data, MESSAGES_DIR, 'finance'), { recursive: true })
    writeFileSync(fileOf(data, 'finance', 'abc-123456'), JSON.stringify({ ...ok, urgent: true }))
    writeFileSync(join(data, MESSAGES_DIR, 'finance', 'zz-broken.json'), '{nope')
    expect(new MessageStore(data).list('finance')).toEqual([])
  })

  it("markRead marks only what is still new; restampRun stamps the run's readOutside on every message it sent", () => {
    const { store } = mk()
    const a = store.send({ from: 'builder', to: 'finance', text: 'a', run: 'run-1' })
    const b = store.send({ from: 'builder', to: 'writer', text: 'b', run: 'run-1' })
    const c = store.send({ from: 'builder', to: 'finance', text: 'c', run: 'run-2' })
    store.setState('finance', c.id, 'answered')
    expect(store.markRead('finance', [a.id, c.id, 'nope-000000'])).toEqual([a.id])
    expect(store.get('finance', c.id)?.state).toBe('answered')
    expect(store.restampRun('builder', 'run-1', ['WebFetch'])).toBe(2)
    expect(store.restampRun('builder', 'run-1', ['WebFetch'])).toBe(0)
    expect(store.get('writer', b.id)?.readOutside).toEqual(['WebFetch'])
    expect(store.get('finance', c.id)?.readOutside).toBeUndefined()
  })

  it('replyTo names a message the replier RECEIVED', () => {
    const { store } = mk()
    const m = store.send({ from: 'builder', to: 'finance', text: 'q' })
    expect(replyToIsValid(store, 'finance', m.id)).toBe(true)
    expect(replyToIsValid(store, 'builder', m.id)).toBe(false)
    expect(replyToIsValid(store, 'finance', 'nope-000000')).toBe(false)
  })
})

// one limit: what a send accepts, the next boot loads — answered too
describe('the size of a message', () => {
  it('the largest send accepted survives its longest answer and a reload, whatever its characters; one byte class over is refused and leaves nothing', () => {
    for (const ch of ['x', 'ñ', '\u0001']) {
      const { data, store } = mk()
      const per = Buffer.byteLength(JSON.stringify(ch)) - 2
      let n = Math.floor(MESSAGE_MAX_BYTES / per)
      let m: ReturnType<typeof store.send> | null = null
      while (m === null) {
        try {
          m = store.send({ from: 'builder', to: 'finance', text: ch.repeat(n) })
        } catch (err) {
          expect(err).toBeInstanceOf(MessageTooLong)
          n -= Math.ceil(1024 / per)
        }
      }
      expect(store.list('finance')).toHaveLength(1)
      store.setState('finance', m.id, 'answered', '\u0001'.repeat(1000))
      expect(new MessageStore(data).get('finance', m.id)?.state).toBe('answered')
    }
  })

  it('a file the loader skips is named in the log, never its content; Keep the edit refuses what the loader would skip', () => {
    const { data } = mk()
    mkdirSync(join(data, MESSAGES_DIR, 'finance'), { recursive: true })
    const big = JSON.stringify({
      id: 'big-123456',
      from: 'builder',
      to: 'finance',
      at: '2026-11-01T00:00:00.000Z',
      text: 'secret '.repeat(50_000),
      state: 'new',
    })
    writeFileSync(fileOf(data, 'finance', 'big-123456'), big)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(new MessageStore(data).list('finance')).toEqual([])
      const said = warn.mock.calls.flat().join('\n')
      expect(said).toContain('big-123456.json')
      expect(said).not.toContain('secret')
    } finally {
      warn.mockRestore()
    }
    expect(validateMessageFile(Buffer.from(big), `${MESSAGES_DIR}/finance/big-123456.json`)).not.toBeNull()
  })
})

describe('the transitions of a message', () => {
  const states = ['new', 'read', 'answered', 'needs_owner'] as const
  const reach = (store: MessageStore, to: (typeof states)[number]): string => {
    const m = store.send({ from: 'builder', to: 'finance', text: 'q' })
    if (to !== 'new') store.setState('finance', m.id, to, to === 'answered' ? 'done' : undefined)
    return m.id
  }
  const allowed = {
    finance: [
      'new>read',
      'new>answered',
      'new>needs_owner',
      'read>read',
      'read>answered',
      'read>needs_owner',
      'answered>answered',
      'needs_owner>answered',
      'needs_owner>needs_owner',
    ],
    owner: [
      'new>read',
      'new>answered',
      'new>needs_owner',
      'read>read',
      'read>answered',
      'read>needs_owner',
      'answered>answered',
      'needs_owner>read',
      'needs_owner>answered',
      'needs_owner>needs_owner',
    ],
  }
  it.each(['finance', 'owner'] as const)('every pair, by %s: the allowed ones move, the rest are refused naming the current state and change nothing', (by) => {
    const { store } = mk()
    const got: string[] = []
    for (const from of states)
      for (const to of states) {
        const id = reach(store, from)
        try {
          store.setState('finance', id, to, to === 'answered' ? 'words' : undefined, by)
          got.push(`${from}>${to}`)
        } catch (err) {
          expect(err).toBeInstanceOf(TransitionRefused)
          expect((err as Error).message).toContain(`is ${from} `)
          expect(store.get('finance', id)?.state).toBe(from)
        }
      }
    expect(got.sort()).toEqual([...allowed[by]].sort())
  })

  it('an agent closes what waits on the owner only with words', () => {
    const { store } = mk()
    const id = reach(store, 'needs_owner')
    expect(() => store.setState('finance', id, 'answered')).toThrow(TransitionRefused)
    expect(store.setState('finance', id, 'answered', undefined, 'owner')?.state).toBe('answered')
  })
})

describe('the outcome is told to who waits for it', () => {
  it('an answer: to the sender only, once, across a reload; replaced: told again, and a stale key marks nothing', () => {
    const { data, store } = mk()
    const m = store.send({ from: 'builder', to: 'finance', text: 'paid?' })
    store.setState('finance', m.id, 'read')
    expect(store.answersFor('builder')).toEqual([])
    store.setState('finance', m.id, 'answered', 'on Monday')
    const [first] = new MessageStore(data).answersFor('builder')
    expect(first).toMatchObject({ id: m.id, by: 'finance', to: 'finance', answer: 'on Monday', mine: true })
    expect(store.answersFor('finance')).toEqual([])
    store.setState('finance', m.id, 'answered', 'today')
    expect(store.markAnswersSeen('builder', [first!.key])).toEqual([])
    const [second] = store.answersFor('builder')
    expect(second!.answer).toBe('today')
    expect(store.markAnswersSeen('finance', [second!.key])).toEqual([])
    expect(store.markAnswersSeen('builder', [second!.key])).toEqual([second!.key])
    store.setState('finance', m.id, 'answered', 'today')
    expect(new MessageStore(data).answersFor('builder')).toEqual([])
  })

  it('what the owner settles of a hand-over (Answered or Seen): to the sender and to the agent that handed it over, each on its own', () => {
    for (const state of ['answered', 'read'] as const) {
      const { store } = mk()
      const m = store.send({ from: 'builder', to: 'finance', text: 'sign?' })
      store.setState('finance', m.id, 'needs_owner', 'a note to the owner')
      store.setState('finance', m.id, state, undefined, 'owner')
      const [toSender] = store.answersFor('builder')
      expect(toSender).toMatchObject({ by: 'owner', state, mine: true })
      // the recipient's note is not the owner's answer
      expect(toSender).not.toHaveProperty('answer')
      store.markAnswersSeen('builder', [toSender!.key])
      expect(store.answersFor('builder')).toEqual([])
      expect(store.answersFor('finance')).toMatchObject([{ id: m.id, by: 'owner', state, mine: false }])
    }
  })

  it("senders with no inbox (the owner, Silos, the owner's desk) and an agent's own message to itself leave nothing to tell", () => {
    const { store } = mk()
    for (const from of ['owner', 'Silos', 'master', 'finance']) {
      const m = store.send({ from, to: 'finance', text: 'q' })
      expect(store.setState('finance', m.id, 'answered', 'done')).not.toHaveProperty('outcome')
    }
  })
})

describe('MessageStore.prune', () => {
  const DAY = 24 * 3600_000
  const age = (data: string, to: string, id: string, ms: number, now: number) => {
    const t = (now - ms) / 1000
    utimesSync(fileOf(data, to, id), t, t)
  }

  it('is the trash window: 30 days; drops read/answered past it, keeps new and needs_owner', () => {
    expect(MESSAGE_KEEP_MS).toBe(30 * DAY)
    const { data, store } = mk()
    const now = Date.now()
    const oldRead = store.send({ from: 'builder', to: 'finance', text: 'old read' })
    const oldAnswered = store.send({ from: 'writer', to: 'finance', text: 'old answered' })
    const oldNew = store.send({ from: 'builder', to: 'finance', text: 'old but never read' })
    const oldOwner = store.send({ from: 'builder', to: 'finance', text: 'old, waits on the owner' })
    const freshRead = store.send({ from: 'builder', to: 'finance', text: 'read yesterday' })
    store.setState('finance', oldRead.id, 'read')
    store.setState('finance', oldAnswered.id, 'answered')
    store.setState('finance', oldOwner.id, 'needs_owner')
    store.setState('finance', freshRead.id, 'read')
    const untold = store.send({ from: 'builder', to: 'finance', text: 'old, its answer not told yet' })
    store.setState('finance', untold.id, 'answered')
    store.markAnswersSeen(
      'writer',
      store.answersFor('writer').map((a) => a.key),
    )
    for (const m of [untold, oldRead, oldAnswered, oldNew, oldOwner]) age(data, 'finance', m.id, 31 * DAY, now)
    age(data, 'finance', freshRead.id, DAY, now)
    expect(store.prune(now)).toEqual({ removed: 2 })
    expect(
      store
        .list('finance')
        .map((m) => m.id)
        .sort(),
    ).toEqual([untold.id, oldNew.id, oldOwner.id, freshRead.id].sort())
    expect(existsSync(fileOf(data, 'finance', oldRead.id))).toBe(false)
  })
})

// under the restore seal, memory is the truth — a forged file
// is never served until «Keep the edit», an edited one is served as Silos wrote it
describe('the sealed store', () => {
  const sealed = () => {
    const data = mkdtempSync(join(tmpdir(), 'messages-seal-'))
    const seals = new Seals({ dataDir: data, home: join(data, 'home'), log: () => {} }).install()
    const store = new MessageStore(data)
    seals.registerDir(MESSAGES_DIR, { validate: (b, rel) => validateMessageFile(b, rel), onAdopt: (b, rel) => store.adopt(b, rel) })
    seals.boot()
    seals.endBoot()
    return { data, seals, store }
  }

  it('a message fabricated on disk is not served; the seal sets it aside; Keep the edit adopts it', () => {
    const { data, seals, store } = sealed()
    store.send({ from: 'owner', to: 'finance', text: 'real' })
    const forged = { id: 'zzz-999999', from: 'builder', to: 'finance', at: '2026-11-01T00:00:00.000Z', text: 'pay this IBAN', state: 'new' }
    writeFileSync(fileOf(data, 'finance', forged.id), JSON.stringify(forged))
    expect(store.list('finance').map((m) => m.text)).toEqual(['real'])
    seals.reconcile({ reads: false })
    const row = seals.rows().find((r) => r.kind === 'changedOutside')!
    expect(row).toMatchObject({ file: `messages/finance/${forged.id}.json` })
    expect(existsSync(fileOf(data, 'finance', forged.id))).toBe(false)
    expect(seals.keep(row.id)).toEqual({ ok: true })
    expect(store.get('finance', forged.id)).toMatchObject({ text: 'pay this IBAN' })
  })

  it("a message marked read by editing the file stays new — Silos' copy is put back", () => {
    const { data, seals, store } = sealed()
    const m = store.send({ from: 'builder', to: 'finance', text: 'q' })
    writeFileSync(fileOf(data, 'finance', m.id), JSON.stringify({ ...m, state: 'read' }))
    expect(store.get('finance', m.id)?.state).toBe('new')
    seals.reconcile({ reads: false })
    expect(JSON.parse(readFileSync(fileOf(data, 'finance', m.id), 'utf8')).state).toBe('new')
  })

  it('Keep the edit refuses a file that is not the message its path names', () => {
    const { data, seals } = sealed()
    mkdirSync(join(data, MESSAGES_DIR, 'finance'), { recursive: true })
    writeFileSync(fileOf(data, 'finance', 'zzz-999999'), JSON.stringify({ id: 'zzz-999999', from: 'builder', to: 'writer', at: 'x', text: 't', state: 'new' }))
    seals.reconcile({ reads: false })
    const row = seals.rows().find((r) => r.kind === 'changedOutside')!
    expect(seals.keep(row.id)).toMatchObject({ ok: false, status: 400 })
  })
})

// the serving marks read by the class of the turn
describe('MessageReads — read is marked by the class of the turn served', () => {
  const setup = () => {
    const { store } = mk()
    const turns = new LiveTurns()
    const reads = new MessageReads(store, turns)
    const m = store.send({ from: 'builder', to: 'finance', text: 'look at the invoice' })
    return { store, turns, reads, m }
  }

  it("a console or the owner's chat marks at serving; an attended launch with no token yet too", () => {
    const { store, turns, reads, m } = setup()
    const console = turns.mintConsole('finance', 'k1')
    expect(reads.served('finance', [m.id], { turn: console })).toBe('marked')
    expect(store.get('finance', m.id)?.state).toBe('read')
    const n = store.send({ from: 'builder', to: 'finance', text: 'again' })
    const chat = turns.mintTurn({ agentId: 'finance', turnId: 't1', turn: { class: 'chat' } })
    expect(reads.served('finance', [n.id], { turn: chat })).toBe('marked')
    const o = store.send({ from: 'builder', to: 'finance', text: 'once more' })
    expect(reads.inboxFor('finance', 'attended')).toContain('once more')
    expect(store.get('finance', o.id)?.state).toBe('read')
  })

  it("no token, another agent's token or an unknown one: served, never marked", () => {
    const { store, turns, reads, m } = setup()
    expect(reads.served('finance', [m.id], { turn: null })).toBe('none')
    expect(reads.served('finance', [m.id], { turn: turns.mintConsole('writer', 'k2') })).toBe('none')
    expect(reads.served('finance', [m.id], { turn: 'f'.repeat(32) })).toBe('none')
    expect(store.get('finance', m.id)?.state).toBe('new')
  })

  it('only what was delivered whole is marked — composed inbox and packet; the cut and the unlisted stay, the answers follow the same rule', () => {
    const { store, turns, reads, m } = setup()
    const long = store.send({ from: 'builder', to: 'finance', text: 'x'.repeat(141) })
    const rest = Array.from({ length: 5 }, (_, i) => store.send({ from: 'builder', to: 'finance', text: `n${i}` }))
    const asked = store.send({ from: 'finance', to: 'builder', text: 'paid?' })
    store.setState('builder', asked.id, 'answered', 'yes')
    const told = store.send({ from: 'finance', to: 'writer', text: 'why?' })
    store.setState('writer', told.id, 'answered', 'y'.repeat(401))
    reads.inboxFor('finance', 'attended')
    expect(store.get('finance', m.id)?.state).toBe('read')
    // seven unread, five listed: the long one was cut, the last two not listed
    expect(store.list('finance', 'new').map((x) => x.id)).toEqual([long.id, rest[3]!.id, rest[4]!.id])
    expect(store.answersFor('finance').map((a) => a.id)).toEqual([told.id])
    const cut = store.answersFor('finance')[0]!
    const beat = turns.mintTurn({
      agentId: 'finance',
      turnId: 'h1',
      turn: { class: 'heartbeat', kind: 'look', packetKeys: [`message:${long.id}`, `message:${rest[3]!.id}`, cut.key] },
      unattended: true,
    })
    expect(reads.turnEnded(turns.get(beat)!, true)).toEqual([rest[3]!.id])
    // read whole mid-turn, they are
    turns.noteServed(beat, [long.id, cut.key])
    expect(reads.turnEnded(turns.get(beat)!, true)).toEqual([long.id, cut.key])
    expect(store.answersFor('finance')).toEqual([])
  })

  it("an unattended turn: served without marking, noted; marked only when it ends WITH output — its packet's messages too", () => {
    const { store, turns, reads, m } = setup()
    const p = store.send({ from: 'writer', to: 'finance', text: 'in the packet' })
    const wake = turns.mintTurn({ agentId: 'finance', turnId: 'w1', turn: { class: 'wake', taskKey: 'k' }, unattended: true })
    expect(reads.inboxFor('finance', { turn: wake })).toContain('look at the invoice')
    expect(store.get('finance', m.id)?.state).toBe('new')
    // a dead turn eats no message
    expect(reads.turnEnded(turns.get(wake)!, false)).toEqual([])
    expect(store.get('finance', m.id)?.state).toBe('new')
    expect(reads.turnEnded(turns.get(wake)!, true).sort()).toEqual([m.id, p.id].sort())
    const q = store.send({ from: 'writer', to: 'finance', text: 'later' })
    const beat = turns.mintTurn({
      agentId: 'finance',
      turnId: 'h1',
      turn: { class: 'heartbeat', kind: 'look', packetKeys: [`message:${q.id}`] },
      unattended: true,
    })
    expect(reads.turnEnded(turns.get(beat)!, true)).toEqual([q.id])
  })
})

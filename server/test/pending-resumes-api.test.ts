// auto-resume for interactive chats: the /api/agents/:id/chat route builds
// a durable record when an interactive turn hits a rate limit and does NOT
// continue via a fallback; the DELETE route cancels it; both notify over WS.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { appendFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import type { FastifyInstance } from 'fastify'
import type { SessionIndex } from '../src/session-index.js'
import { claudeSessionIndex } from '../src/harnesses/claude-code/reader.js'
import { AgentRegistry, mungePath } from '../src/agent-registry.js'
import { SessionStore } from '../src/session-store.js'
import { NativeStore } from '../src/native-store.js'
import { ChatService } from '../src/chat-service.js'
import { ExecService } from '../src/exec-service.js'
import { CompleteService } from '../src/complete-service.js'
import { PrefsStore } from '../src/prefs-store.js'
import { MemoryService } from '../src/memory-service.js'
import { ProvidersStore } from '../src/providers-store.js'
import { PendingResumesStore } from '../src/pending-resumes-store.js'
import { AutomationsStore } from '../src/automations-store.js'
import { ConversationPrefsStore } from '../src/conversation-prefs.js'
import { LineageStore } from '../src/lineage.js'
import { Resident } from '../src/resident.js'
import { TerminalService } from '../src/terminal-service.js'
import { buildServer } from '../src/server.js'
import type { QueryArgs, SdkMessage, SdkQueryHandle } from '../src/harnesses/claude-code/sdk-types.js'

const TOKEN = 't0k'

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timeout waiting for the condition')
    await new Promise((r) => setTimeout(r, 25))
  }
}

const successScript = (sessionId: string): SdkMessage[] => [
  { type: 'system', subtype: 'init', session_id: sessionId },
  { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } } },
  { type: 'result', subtype: 'success', total_cost_usd: 0 },
]
const limitedScript = (sessionId: string, resetsAtMs: number): SdkMessage[] => [
  { type: 'system', subtype: 'init', session_id: sessionId },
  { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: resetsAtMs, rateLimitType: 'five_hour' } } as unknown as SdkMessage,
  { type: 'result', subtype: 'error_during_execution', total_cost_usd: 0 },
]

const closedTurn = (): string =>
  `{"type":"user","cwd":"${folder}","message":{"role":"user","content":"old"}}\n{"type":"assistant","message":{"role":"assistant","stop_reason":"end_turn","content":[{"type":"text","text":"done"}]}}\n`

let app: FastifyInstance, calls: QueryArgs[], index: SessionIndex, native: NativeStore, root: string, base: string
let pending: PendingResumesStore, providers: ProvidersStore, registry: AgentRegistry
let scripts: SdkMessage[][] // queue of scripts, one per call to queryFn
let folder: string, mf: string
let chat: ChatService, convPrefs: ConversationPrefsStore, lineage: LineageStore, terminals: TerminalService
let consoles: string[], killed: string[] // the live tmux keys, and the ones a handover closed
let onQuery: (() => void) | null
let hold: Promise<void> | null // a turn stays with its engine until this settles
let rotations: string // where a console's /clear files its rotation

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'deck-prapi-'))
  root = join(base, 'projects')
  folder = mkdtempSync(join(tmpdir(), 'deck-folder-'))
  mkdirSync(join(base, 'data', 'trash'), { recursive: true })
  mkdirSync(root, { recursive: true })
  index = claudeSessionIndex(root, join(base, 'data', 'cache.json'))
  await index.init()
  registry = new AgentRegistry(join(base, 'data', 'agents.json'))
  registry.load()
  registry.create({ id: 'writer', name: 'Writer', folder })
  native = new NativeStore(join(base, 'data', 'native.json'))
  providers = new ProvidersStore(join(base, 'data'))
  providers.load()
  pending = new PendingResumesStore(join(base, 'data'))
  pending.load()
  calls = []
  scripts = []
  convPrefs = new ConversationPrefsStore(join(base, 'data'))
  convPrefs.load?.()
  lineage = new LineageStore(join(base, 'data', 'lineage.json'))
  onQuery = null
  hold = null
  chat = new ChatService({
    registry,
    native,
    providers,
    convPrefs,
    dataDir: join(base, 'data'),
    queryFn: (args) => {
      calls.push(args)
      onQuery?.()
      const script = scripts.shift() ?? successScript('sess-9')
      return {
        async *[Symbol.asyncIterator]() {
          if (hold) await hold
          for (const m of script) yield m
        },
        async interrupt() {
          return { status: 'interrupted' }
        },
      } as SdkQueryHandle
    },
  })
  const exec = new ExecService(registry)
  const complete = new CompleteService(registry, index)
  const prefs = new PrefsStore(join(base, 'data'))
  const memory = new MemoryService(root, join(base, 'data'), registry)
  rotations = join(base, 'rotations')
  terminals = new TerminalService(registry, index, undefined, undefined, { rotationsDir: rotations })
  consoles = []
  killed = []
  terminals.hasConsole = async (k) => consoles.includes(k)
  terminals.listConsoles = async () => consoles.map((key) => ({ key, attached: 1, createdMs: 1 }))
  terminals.killConsoleAndWait = async (k) => {
    killed.push(k)
    consoles = consoles.filter((c) => c !== k)
  }
  app = buildServer({
    convPrefs,
    lineage,
    terminals,
    index,
    registry,
    store: new SessionStore(root, join(base, 'data')),
    native,
    chat,
    exec,
    complete,
    prefs,
    memory,
    token: TOKEN,
    liveMs: 120_000,
    providers,
    pendingResumes: pending,
  })
  // a real native session in the index to resume into (resume append)
  mf = mungePath(folder)
  mkdirSync(join(root, mf), { recursive: true })
  writeFileSync(join(root, mf, 'sess.jsonl'), closedTurn())
  await index.refresh(mf, 'sess')
  native.register(mf, 'sess', { agentId: 'writer', createdAt: 'x' })
})
afterEach(async () => {
  await app.close()
})

async function sendChat(): Promise<void> {
  await app.inject({
    method: 'POST',
    url: '/api/agents/writer/chat',
    headers: { 'x-token': TOKEN },
    payload: { text: 'go-on', session: { folder: mf, id: 'sess' } },
  })
}

describe('auto-resume: POST /api/agents/:id/chat', () => {
  it('an interactive turn rejected by a rate limit (no fallback) -> builds a pending resume + WS pending-resume', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' })
    const port = (app.server.address() as { port: number }).port
    const seen: any[] = []
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${TOKEN}`)
    ws.on('message', (d) => seen.push(JSON.parse(String(d))))
    await new Promise((r) => ws.once('open', r))

    const resetsAtMs = Date.now() + 4 * 3600_000
    scripts = [limitedScript('sess', resetsAtMs)]
    await sendChat()
    await until(() => pending.get(mf, 'sess') !== null)

    const rec = pending.get(mf, 'sess')!
    expect(rec.agentId).toBe('writer')
    expect(rec.text).toBe('go-on')
    expect(rec.resetsAt).toBe(new Date(resetsAtMs).toISOString())
    expect(rec.resumeAt).toBe(new Date(resetsAtMs).toISOString()) // no fallback: waits for the reset
    expect(rec.fallbackProviderId).toBeUndefined()

    await until(() => seen.some((m) => m.ev === 'pending-resume'))
    ws.close()
  })

  it('a successful turn (no rate limit) -> builds nothing', async () => {
    scripts = [successScript('sess')]
    await sendChat()
    await until(() => calls.length > 0)
    await new Promise((r) => setTimeout(r, 50))
    expect(pending.get(mf, 'sess')).toBeNull()
  })

  it('a storage failure while arming the resume is swallowed, never an unhandled rejection (would crash the process)', async () => {
    // Regression: the turn-completion runs in a fire-and-forget IIFE. If the
    // durable write throws (disk full / read-only volume) with no .catch, the
    // rejection is unhandled and Node 22 kills the whole server. Assert the
    // route still answers and no unhandledRejection escapes.
    const rejections: unknown[] = []
    const onRej = (e: unknown): void => {
      rejections.push(e)
    }
    process.on('unhandledRejection', onRej)
    try {
      pending.upsert = () => {
        throw new Error('ENOSPC: no space left on device')
      }
      scripts = [limitedScript('sess', Date.now() + 4 * 3600_000)]
      const res = await app.inject({
        method: 'POST',
        url: '/api/agents/writer/chat',
        headers: { 'x-token': TOKEN },
        payload: { text: 'go-on', session: { folder: mf, id: 'sess' } },
      })
      expect(res.statusCode).toBe(202) // the route answered; arming runs async afterwards
      await new Promise((r) => setTimeout(r, 150)) // let the IIFE run and reject internally
      expect(rejections).toHaveLength(0) // .catch swallowed it — the process lives
      expect(pending.get(mf, 'sess')).toBeNull() // nothing persisted, as expected
    } finally {
      process.off('unhandledRejection', onRej)
    }
  })

  it('a fallback that DOES work -> the conversation continues there, NO pending resume gets built', async () => {
    // the agent has a fallback chain to a key-based provider
    const keyId = providers.create({ label: 'ci', baseUrl: 'https://api.ci.test/anthropic', apiKey: 'sk-ci-abcdef123456' }).id
    registry.update('writer', { fallback: [keyId] })
    // 1st call (primary) is limited -> triggers the fallback; 2nd (fallback) succeeds
    scripts = [limitedScript('sess', Date.now() + 3 * 3600_000), successScript('sess')]
    await sendChat()
    await until(() => calls.length >= 2) // primary + fallback retry
    await new Promise((r) => setTimeout(r, 50))
    expect(pending.get(mf, 'sess')).toBeNull() // continued on the fallback: no pending resume
  })
})

describe('auto-resume: GET/DELETE /api/pending-resumes', () => {
  it('GET lists the records; DELETE cancels and notifies over WS; DELETE of a nonexistent one -> 404', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' })
    const port = (app.server.address() as { port: number }).port
    const seen: any[] = []
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${TOKEN}`)
    ws.on('message', (d) => seen.push(JSON.parse(String(d))))
    await new Promise((r) => ws.once('open', r))

    scripts = [limitedScript('sess', Date.now() + 2 * 3600_000)]
    await sendChat()
    await until(() => pending.get(mf, 'sess') !== null)

    const list = await app.inject({ method: 'GET', url: '/api/pending-resumes', headers: { 'x-token': TOKEN } })
    expect(list.statusCode).toBe(200)
    expect(list.json().pending).toHaveLength(1)

    const del = await app.inject({ method: 'DELETE', url: `/api/pending-resumes/${mf}/sess`, headers: { 'x-token': TOKEN } })
    expect(del.statusCode).toBe(200)
    expect(pending.get(mf, 'sess')).toBeNull()
    await until(() => seen.some((m) => m.ev === 'pending-resume-removed' && m.folder === mf && m.id === 'sess'))

    const del2 = await app.inject({ method: 'DELETE', url: `/api/pending-resumes/${mf}/sess`, headers: { 'x-token': TOKEN } })
    expect(del2.statusCode).toBe(404)
    ws.close()
  })
})

// One engine process per session, whoever starts the turn: the console of the
// THREAD — after a /clear it runs under its first session's key — is found,
// never written beside, and never closed mid-turn.
describe('every turn on an existing session goes through the console gate', () => {
  const resident = (): Resident =>
    new Resident({
      store: new AutomationsStore(join(base, 'data')),
      registry,
      chat,
      native,
      index,
      root,
      dataDir: join(base, 'data'),
      broadcast: () => undefined,
      claudeSessionsDir: join(base, 'none'),
      tickIntervalMs: 999_999_999,
      pendingResumes: pending,
    })
  const due = () => ({
    agentId: 'writer',
    folder: mf,
    sessionId: 'sess',
    text: 'go-on',
    attempts: 0,
    resetsAt: new Date(0).toISOString(),
    resumeAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
  })
  // sess was born of a /clear in a console that still runs under `first`
  beforeEach(() => {
    lineage.record(`${mf}/sess`, `${mf}/first`)
  })
  // appended, as an engine writes its transcript (the index reads the tail)
  const midTurn = async (): Promise<void> => {
    appendFileSync(
      join(root, mf, 'sess.jsonl'),
      `${JSON.stringify({ type: 'user', cwd: folder, timestamp: new Date().toISOString(), message: { role: 'user', content: 'work' } })}\n`,
    )
    await index.refresh(mf, 'sess')
    expect(index.getMeta(mf, 'sess')?.turnOpen).toBe(true)
  }

  it('an owner send: an idle console is closed first; a working one is a 409 and stays', async () => {
    consoles = ['first']
    scripts = [successScript('sess')]
    await sendChat()
    await until(() => calls.length === 1)
    expect(killed).toEqual(['first'])

    consoles = ['first']
    await midTurn()
    const res = await app.inject({
      method: 'POST',
      url: '/api/agents/writer/chat',
      headers: { 'x-token': TOKEN },
      payload: { text: 'more', session: { folder: mf, id: 'sess' } },
    })
    expect(res.statusCode).toBe(409)
    expect(calls).toHaveLength(1)
    expect(killed).toEqual(['first'])
  })

  it('an auto-resume: an idle console is closed first; a working one keeps the record waiting, no attempt spent', async () => {
    await midTurn()
    consoles = ['first']
    pending.upsert(due())
    const r = resident()
    await r.tick(new Date())
    await r.drain()
    expect(calls).toHaveLength(0)
    expect(killed).toEqual([])
    expect(pending.get(mf, 'sess')).toMatchObject({ attempts: 0 })
    expect(pending.get(mf, 'sess')?.gaveUp).toBeUndefined()

    appendFileSync(join(root, mf, 'sess.jsonl'), closedTurn())
    await index.refresh(mf, 'sess')
    expect(index.getMeta(mf, 'sess')?.turnOpen).not.toBe(true)
    scripts = [successScript('sess')]
    await r.tick(new Date())
    await r.drain()
    r.stop()
    expect(killed).toEqual(['first'])
    expect(calls).toHaveLength(1)
    expect(pending.get(mf, 'sess')).toBeNull()
  })

  it('a fallback retry: a console opened meanwhile is closed first', async () => {
    const keyId = providers.create({ label: 'ci', baseUrl: 'https://api.example.com/anthropic', apiKey: 'sk-ci-abcdef123456' }).id
    registry.update('writer', { fallback: [keyId] })
    scripts = [limitedScript('sess', Date.now() + 3 * 3600_000), successScript('sess')]
    onQuery = () => {
      if (calls.length === 1) consoles = ['first']
    }
    await sendChat()
    await until(() => calls.length === 2)
    expect(killed).toEqual(['first'])
  })

  it("a run or a wake of Silos' own: refused beside a console on its session, which is never closed", async () => {
    consoles = ['first']
    const turn = async (): Promise<void> => {
      for await (const _ of chat.send({
        turnId: 'w',
        agentId: 'writer',
        text: 'x',
        resume: { sessionId: 'sess', mode: 'append' },
        unattended: true,
        turn: { class: 'wake', taskKey: 'k' },
      })) {
        /* drain */
      }
    }
    await expect(turn()).rejects.toThrow(/open in a console/)
    expect(killed).toEqual([])
    expect(calls).toHaveLength(0)
    expect(chat.liveOn('sess')).toBeNull()
  })
})

describe('what a resend keeps of the turn it resumes', () => {
  it("the record holds the turn's own overrides and the mode it ran with", async () => {
    convPrefs.patch(mf, 'sess', { permissionMode: 'plan' })
    scripts = [limitedScript('sess', Date.now() + 3600_000)]
    await app.inject({
      method: 'POST',
      url: '/api/agents/writer/chat',
      headers: { 'x-token': TOKEN },
      payload: { text: 'go-on', session: { folder: mf, id: 'sess' }, overrides: { model: 'opus' } },
    })
    await until(() => pending.get(mf, 'sess') !== null)
    expect(pending.get(mf, 'sess')).toMatchObject({ overrides: { model: 'opus' }, permissionMode: 'plan' })
  })

  it('a fallback retry goes on under the turn the client follows: one id, one end — its own', async () => {
    const seen: { ev: string; turnId?: string; subtype?: string }[] = []
    await app.listen({ port: 0, host: '127.0.0.1' })
    const ws = new WebSocket(`ws://127.0.0.1:${(app.server.address() as { port: number }).port}/ws?token=${TOKEN}`)
    ws.on('message', (d) => seen.push(JSON.parse(String(d))))
    await new Promise((r) => ws.once('open', r))
    const keyId = providers.create({ label: 'ci', baseUrl: 'https://api.example.com/anthropic', apiKey: 'sk-ci-abcdef123456' }).id
    registry.update('writer', { fallback: [keyId] })
    scripts = [limitedScript('sess', Date.now() + 3 * 3600_000), successScript('sess')]
    const { turnId } = (
      await app.inject({
        method: 'POST',
        url: '/api/agents/writer/chat',
        headers: { 'x-token': TOKEN },
        payload: { text: 'go-on', session: { folder: mf, id: 'sess' } },
      })
    ).json()
    await until(() => seen.some((e) => e.ev === 'chat-done'))
    ws.close()
    expect(calls).toHaveLength(2)
    expect(seen.filter((e) => e.ev === 'chat-done').map((e) => [e.turnId, e.subtype])).toEqual([[turnId, 'success']])
    expect(new Set(seen.filter((e) => e.turnId !== undefined).map((e) => e.turnId))).toEqual(new Set([turnId]))
  })

  it('stopping the retry stops the turn: nothing is left to resend', async () => {
    const keyId = providers.create({ label: 'ci', baseUrl: 'https://api.example.com/anthropic', apiKey: 'sk-ci-abcdef123456' }).id
    registry.update('writer', { fallback: [keyId] })
    let release = (): void => undefined
    const gate = new Promise<void>((r) => {
      release = r
    })
    // the retry waits at its console's handover: alive and cancellable there too
    terminals.killConsoleAndWait = async (k) => {
      killed.push(k)
      await gate
    }
    onQuery = () => {
      if (calls.length === 1) consoles = ['sess']
    }
    scripts = [limitedScript('sess', Date.now() + 3 * 3600_000), successScript('sess')]
    const { turnId } = (
      await app.inject({
        method: 'POST',
        url: '/api/agents/writer/chat',
        headers: { 'x-token': TOKEN },
        payload: { text: 'go-on', session: { folder: mf, id: 'sess' } },
      })
    ).json()
    await until(() => killed.length === 1)
    const get = (path: string, method: 'GET' | 'POST') => app.inject({ method, url: `/api/chat/${turnId}/${path}`, headers: { 'x-token': TOKEN } })
    expect((await get('alive', 'GET')).json()).toEqual({ alive: true })
    expect((await get('cancel', 'POST')).json()).toEqual({ ok: true })
    release()
    await until(() => chat.liveOn('sess') === null)
    await new Promise((r) => setTimeout(r, 20))
    expect(calls).toHaveLength(1)
    expect(pending.get(mf, 'sess')).toBeNull()
  })
})

describe('a turn the person stopped is never sent again', () => {
  const H = { 'x-token': TOKEN }
  const LIMIT = (id = 'sess') => limitedScript(id, Date.now() + 3 * 3600_000)
  const arm = (): void => {
    registry.update('writer', { fallback: [providers.create({ label: 'ci', baseUrl: 'https://api.example.com/anthropic', apiKey: 'sk-ci-abcdef123456' }).id] })
  }
  const stored = () => ({
    agentId: 'writer',
    folder: mf,
    sessionId: 'sess',
    text: 'go-on',
    attempts: 0,
    resetsAt: new Date(0).toISOString(),
    resumeAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
  })
  const latch = (): { wait: Promise<void>; open: () => void } => {
    let open = (): void => undefined
    const wait = new Promise<void>((r) => {
      open = r
    })
    return { wait, open }
  }
  let r: Resident
  beforeEach(() => {
    r = new Resident({
      store: new AutomationsStore(join(base, 'data')),
      registry,
      chat,
      native,
      index,
      root,
      dataDir: join(base, 'data'),
      broadcast: () => undefined,
      claudeSessionsDir: join(base, 'none'),
      tickIntervalMs: 999_999_999,
      pendingResumes: pending,
    })
  })
  afterEach(() => {
    r.stop()
  })
  const stop = () => app.inject({ method: 'POST', url: `/api/chat/${chat.liveOn('sess')!.turnId}/cancel`, headers: H })
  const withdraw = () => app.inject({ method: 'DELETE', url: `/api/pending-resumes/${mf}/sess`, headers: H })

  it.each([
    ['Stop', stop],
    ["the banner's Cancel", withdraw],
  ] as const)('a stored resume under way, %s: the record goes at once and a new limit does not bring it back', async (_n, act) => {
    arm()
    const l = latch()
    hold = l.wait
    scripts = [LIMIT()]
    pending.upsert(stored())
    await r.tick(new Date())
    await until(() => calls.length === 1)
    expect((await act()).statusCode).toBe(200)
    expect(pending.get(mf, 'sess')).toBeNull() // before the engine ends: a restart here finds no promise
    l.open()
    await r.drain()
    await r.tick(new Date())
    await r.drain()
    expect(calls).toHaveLength(1)
    expect(pending.get(mf, 'sess')).toBeNull()
  })

  it.each([
    ['Stop', stop],
    ["the banner's Cancel", withdraw],
  ] as const)('a stored resume waiting at the console gate, %s: it never starts', async (_n, act) => {
    const l = latch()
    consoles = ['sess']
    terminals.killConsoleAndWait = async (k) => {
      killed.push(k)
      await l.wait
    }
    pending.upsert(stored())
    await r.tick(new Date())
    await until(() => killed.length === 1)
    await act()
    l.open()
    await r.drain()
    expect(calls).toHaveLength(0)
    expect(pending.get(mf, 'sess')).toBeNull()
  })

  it.each([
    ['the turn itself', 1],
    ['its fallback retry', 2],
  ] as const)('Stop while %s is with the engine, which then reports a limit: not retried, not stored', async (_n, at) => {
    arm()
    const l = latch()
    onQuery = () => {
      hold = calls.length === at ? l.wait : null
    }
    scripts = [LIMIT(), LIMIT()]
    await sendChat()
    await until(() => calls.length === at)
    await stop()
    l.open()
    await until(() => chat.liveOn('sess') === null)
    await new Promise((res) => setTimeout(res, 20))
    expect(calls).toHaveLength(at)
    expect(pending.get(mf, 'sess')).toBeNull()
  })

  it("a console's /clear withdraws the resend of the conversation it leaves behind, and no other", async () => {
    pending.upsert(stored())
    pending.upsert({ ...stored(), sessionId: 'other' })
    writeFileSync(join(rotations, 'fresh.json'), JSON.stringify({ from: 'sess' }))
    await app.inject({ url: '/api/overview', headers: H })
    expect(pending.list().map((p) => p.sessionId)).toEqual(['other'])
  })

  it('a console bound to another session (a new conversation started inside it) withdraws the resend of the one it left, and no other', async () => {
    await app.ready()
    pending.upsert(stored())
    pending.upsert({ ...stored(), sessionId: 'other' })
    terminals.bindNativeId('sess', 'sess') // resumed under its own id
    terminals.bindNativeId('key-0001', 'other') // born in the console: nothing was left
    expect(pending.list()).toHaveLength(2)
    terminals.bindNativeId('sess', 'fresh')
    expect(pending.list().map((p) => p.sessionId)).toEqual(['other'])
  })

  describe('an archived agent', () => {
    const later = () => ({ ...stored(), resumeAt: new Date(Date.now() + 3600_000).toISOString() })
    const post = (what: string) => app.inject({ method: 'POST', url: `/api/agents/writer/${what}`, headers: H })
    const past = async () => {
      await r.tick(new Date(Date.now() + 5 * 3600_000))
      await r.drain()
    }

    it('its stored resume stops at the archive, kept for the owner: restored before the reset, nothing is sent', async () => {
      pending.upsert(later())
      expect((await post('archive')).statusCode).toBe(200)
      expect(pending.get(mf, 'sess')).toMatchObject({ text: 'go-on', gaveUp: { reason: 'archived', tries: 0 } })
      expect((await post('unarchive')).statusCode).toBe(200)
      await past()
      expect(calls).toHaveLength(0)
      expect(pending.get(mf, 'sess')?.gaveUp?.reason).toBe('archived')
    })

    it('one already stored when the agent was archived by an older Silos: the restore stops it', async () => {
      registry.archive('writer')
      pending.upsert(later())
      await post('unarchive')
      await past()
      expect(calls).toHaveLength(0)
    })

    it.each([
      ["the owner's turn", false],
      ['a stored resume being resent', true],
    ] as const)('%s running when it is archived meets a limit: stored stopped', async (_n, resent) => {
      const l = latch()
      hold = l.wait
      scripts = [LIMIT()]
      if (resent) {
        pending.upsert(stored())
        await r.tick(new Date())
      } else await sendChat()
      await until(() => calls.length === 1)
      await post('archive')
      expect(pending.get(mf, 'sess')?.gaveUp).toBeUndefined() // a running turn is not marked «not sent»
      l.open()
      await until(() => pending.get(mf, 'sess')?.gaveUp !== undefined)
      await r.drain()
      await post('unarchive')
      await past()
      expect(calls).toHaveLength(1)
    })
  })

  it('a conversation deleted while its turn waits for its engine: refused, as while it runs', async () => {
    const l = latch()
    consoles = ['sess']
    terminals.killConsoleAndWait = async (k) => {
      killed.push(k)
      await l.wait
    }
    await sendChat()
    await until(() => killed.length === 1)
    expect((await app.inject({ method: 'POST', url: `/api/sessions/${mf}/sess/trash`, headers: H })).statusCode).toBe(409)
    l.open()
    await until(() => chat.liveOn('sess') === null)
  })

  it('a conversation hidden while its turn runs: the limit that turn meets stores nothing', async () => {
    const id = 'ses_abc123'
    const real = index.getMeta.bind(index)
    index.getMeta = (f, i) => (i === id ? { ...real(mf, 'sess')!, id } : real(f, i))
    native.register(mf, id, { agentId: 'writer', createdAt: 'x' })
    const l = latch()
    hold = l.wait
    scripts = [LIMIT(id)]
    await app.inject({ method: 'POST', url: '/api/agents/writer/chat', headers: H, payload: { text: 'go-on', session: { folder: mf, id } } })
    await until(() => calls.length === 1)
    expect((await app.inject({ method: 'POST', url: `/api/sessions/${mf}/${id}/trash`, headers: H })).json()).toMatchObject({ hidden: true })
    l.open()
    await until(() => chat.liveOn(id) === null)
    await new Promise((res) => setTimeout(res, 20))
    expect(pending.list()).toEqual([])
  })
})

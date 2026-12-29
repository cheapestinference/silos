// The ACP engines: a conversation Silos keeps itself, a turn spoken over the
// Agent Client Protocol to a stand-in agent (fixtures/acp-agent.mjs), the
// fence on what the agent asks, and the engines file.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentRegistry, mungePath } from '../src/agent-registry.js'
import { AgentStateStore } from '../src/agent-state.js'
import { NativeStore } from '../src/native-store.js'
import type { ChatEvent } from '../src/chat-types.js'
import type { Agent } from '../src/types.js'
import { AcpHeadless } from '../src/harnesses/acp/headless.js'
import { acpHarness, readAcpEngines, unregisterAcpEngine } from '../src/harnesses/acp/index.js'
import { addedEngines, findHarness } from '../src/harnesses/index.js'
import { AcpReader } from '../src/harnesses/acp/reader.js'
import { fenceRefusal } from '../src/harnesses/acp/fence.js'

const AGENT = fileURLToPath(new URL('./fixtures/acp-agent.mjs', import.meta.url))
let base = ''
afterEach(() => {
  if (base) rmSync(base, { recursive: true, force: true })
  base = ''
})

interface Setup {
  h: AcpHeadless
  reader: AcpReader
  rec: string
  cwd: string
  agent: Agent
  native: NativeStore
}
function setup(opts: { env?: Record<string, string>; fenced?: string[] } = {}): Setup {
  base = mkdtempSync(join(tmpdir(), 'acp-'))
  const cwd = join(base, 'proj')
  mkdirSync(cwd)
  const rec = join(base, 'rec')
  mkdirSync(rec)
  const registry = new AgentRegistry(join(base, 'agents.json'))
  registry.load()
  const agent = registry.create({ id: 'builder', name: 'Builder', folder: cwd, framework: 'demo' })
  const native = new NativeStore(join(base, 'native.json'))
  const reader = new AcpReader('demo', join(base, 'data', 'added-engines', 'demo'))
  const deps = {
    registry,
    native,
    agentState: new AgentStateStore(join(base, 'agent-state')),
    silosApi: 'http://127.0.0.1:3210',
    ...(opts.fenced ? { territory: { fenceFor: () => ({ permissions: { deny: opts.fenced } }) } } : {}),
  } as unknown as ConstructorParameters<typeof AcpHeadless>[0]
  const hooks = {
    providerFor: () => ({ provider: null, onFallback: null }),
    appendFor: () => 'ROLE NOTE',
    onRateLimit: () => {},
    onErrorText: () => {},
    emit: () => {},
  }
  const def = { id: 'demo', label: 'Demo', command: [process.execPath, AGENT], env: { ACP_REC: rec, ...(opts.env ?? {}) } }
  const h = new AcpHeadless(deps, hooks, {
    def,
    fileOf: (id) => reader.fileOf(id),
    agentSessionOf: (id) => reader.agentSessionOf(id),
    graceMs: { cancel: 2000, kill: 200 },
  })
  return { h, reader, rec, cwd, agent, native }
}
async function collect(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = []
  for await (const ev of gen) out.push(ev)
  return out
}
const read = (s: Setup, f: string): unknown => JSON.parse(readFileSync(join(s.rec, f), 'utf8'))

describe('ACP engine — a turn', () => {
  it('a new conversation: an id of the engine, registered to the agent, the turn’s token in the env, the agent’s updates as chat events and the turn kept in Silos’ own record', async () => {
    const s = setup()
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'do it', turnToken: 'tok' }))
    const init = evs[0] as Extract<ChatEvent, { ev: 'chat-init' }>
    expect(init.sessionId).toMatch(/^acp_demo_[0-9a-f-]{36}$/)
    expect(evs.slice(1)).toEqual([
      { ev: 'chat-thinking', turnId: 't1', text: 'hm' },
      { ev: 'chat-delta', turnId: 't1', text: 'Hello ' },
      { ev: 'chat-delta', turnId: 't1', text: 'there' },
      { ev: 'chat-done', turnId: 't1', subtype: 'success', costUsd: null },
    ])
    expect(read(s, 'env.json')).toEqual({ SILOS_TURN: 'tok', SILOS_SESSION_ID: init.sessionId })
    // the first turn carries Silos' context before the owner's words
    const prompt = read(s, 'prompt.json') as { text: string }[]
    expect(prompt.at(-1)!.text).toBe('do it')
    expect(prompt[0]!.text).toContain('ROLE NOTE')
    expect(s.native.get(mungePath(s.cwd), init.sessionId)?.agentId).toBe('builder')

    await s.reader.init()
    const folder = mungePath(s.cwd)
    const meta = s.reader.getMeta(folder, init.sessionId)!
    expect(meta).toMatchObject({ title: 'do it', turnCount: 1, lastRole: 'assistant', turnOpen: false, harness: 'demo', cwd: s.cwd })
    expect((await s.reader.readTurns(folder, init.sessionId)).map((t) => [t.role, t.text, t.thinking ?? null])).toEqual([
      ['user', 'do it', null],
      ['assistant', 'Hello there', 'hm'],
    ])
    expect(s.reader.agentSessionOf(init.sessionId)).toBe('agent-session-1')
  })

  it('a resume loads the agent’s own session, ignores the history it replays and sends no context again; an agent that cannot reopen it starts a new one and says what was lost', async () => {
    const s = setup()
    const first = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'one' }))
    const sessionId = (first[0] as Extract<ChatEvent, { ev: 'chat-init' }>).sessionId
    await s.reader.init()
    const again = await collect(s.h.send(s.agent, s.cwd, { turnId: 't2', agentId: 'builder', text: 'two', resume: { sessionId, mode: 'continue' } }))
    expect(
      again
        .filter((e) => e.ev === 'chat-delta')
        .map((e) => (e as { text: string }).text)
        .join(''),
    ).toBe('Hello there')
    expect(read(s, 'load.json')).toMatchObject({ sessionId: 'agent-session-1', cwd: s.cwd })
    expect(read(s, 'prompt.json') as unknown[]).toHaveLength(1)

    rmSync(base, { recursive: true, force: true })
    const lost = setup({ env: { ACP_NOLOAD: '1' } })
    const a = await collect(lost.h.send(lost.agent, lost.cwd, { turnId: 't1', agentId: 'builder', text: 'one' }))
    const id = (a[0] as Extract<ChatEvent, { ev: 'chat-init' }>).sessionId
    await lost.reader.init()
    const b = await collect(lost.h.send(lost.agent, lost.cwd, { turnId: 't2', agentId: 'builder', text: 'two', resume: { sessionId: id, mode: 'continue' } }))
    expect(b.at(-1)).toMatchObject({ ev: 'chat-done', subtype: 'success' })
    expect((read(lost, 'prompt.json') as { text: string }[])[0]!.text).toContain('could not reopen')
  })

  it('what the agent asks is fenced: a denied path is refused at the permission and at the write, an open one is allowed and written; plan mode writes nothing', async () => {
    const okTarget = join(tmpdir(), `acp-out-${process.pid}.txt`)
    const s = setup({ env: { ACP_TARGET: okTarget } })
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'write' }))
    expect(evs.find((e) => e.ev === 'chat-tool')).toMatchObject({ name: 'Write file' })
    expect(read(s, 'permission.json')).toMatchObject({ result: { outcome: { outcome: 'selected', optionId: 'yes' } } })
    expect(readFileSync(okTarget, 'utf8')).toBe('written by the agent\n')
    rmSync(okTarget, { force: true })
    rmSync(base, { recursive: true, force: true })

    const secret = join(tmpdir(), `acp-secret-${process.pid}`)
    const f = setup({ env: { ACP_TARGET: join(secret, 'key.txt') }, fenced: [`Edit(/${secret}/**)`] })
    await collect(f.h.send(f.agent, f.cwd, { turnId: 't1', agentId: 'builder', text: 'write' }))
    expect(read(f, 'permission.json')).toMatchObject({ result: { outcome: { outcome: 'selected', optionId: 'no' } } })
    expect((read(f, 'write.json') as { error?: { message: string } }).error?.message).toContain('fence')
    expect(existsSync(join(secret, 'key.txt'))).toBe(false)
    rmSync(base, { recursive: true, force: true })

    const planTarget = join(tmpdir(), `acp-plan-${process.pid}.txt`)
    const pl = setup({ env: { ACP_TARGET: planTarget } })
    await collect(pl.h.send(pl.agent, pl.cwd, { turnId: 't1', agentId: 'builder', text: 'write', overrides: { permissionMode: 'plan' } }))
    expect(read(pl, 'permission.json')).toMatchObject({ result: { outcome: { outcome: 'selected', optionId: 'no' } } })
    expect(existsSync(planTarget)).toBe(false)
    rmSync(base, { recursive: true, force: true })

    // what cannot be classified is refused, never waved through: a fenced
    // agent's call that names neither a path nor a command, a command run
    // that does not say its command, and in plan mode anything but a read
    const picked = async (env: Record<string, string>, o: { fenced?: string[]; plan?: boolean } = {}): Promise<string> => {
      const x = setup({ env, ...(o.fenced ? { fenced: o.fenced } : {}) })
      await collect(x.h.send(x.agent, x.cwd, { turnId: 't1', agentId: 'builder', text: 'go', ...(o.plan ? { overrides: { permissionMode: 'plan' } } : {}) }))
      const id = (read(x, 'permission.json') as { result: { outcome: { optionId: string } } }).result.outcome.optionId
      rmSync(base, { recursive: true, force: true })
      return id
    }
    const fenced = ['Read(//home/user/other/**)']
    expect(await picked({ ACP_OPAQUE: 'other' }, { fenced })).toBe('no')
    expect(await picked({ ACP_OPAQUE: 'execute' }, { fenced })).toBe('no')
    expect(await picked({ ACP_OPAQUE: 'other' }, { plan: true })).toBe('no')
    expect(await picked({ ACP_OPAQUE: 'fetch' }, { plan: true })).toBe('no')
    expect(await picked({ ACP_OPAQUE: 'think' }, { fenced, plan: true })).toBe('yes')
    // an agent with no fence is the operator's own: asked, it is allowed
    expect(await picked({ ACP_OPAQUE: 'other' })).toBe('yes')
  })

  it('an agent that wants a login, one that refuses and one that cannot start end as chat-error in words; a cancel ends cancelled; each closes its turn in the record', async () => {
    const auth = setup({ env: { ACP_AUTH: '1' } })
    const a = await collect(auth.h.send(auth.agent, auth.cwd, { turnId: 't1', agentId: 'builder', text: 'hi' }))
    // the agent's own login instructions reach the owner
    expect(a.at(-1)).toMatchObject({ ev: 'chat-error', turnId: 't1' })
    expect((a.at(-1) as { error: string }).error).toContain('Run `agent login` in a terminal')
    await auth.reader.init()
    expect(auth.reader.list()[0]).toMatchObject({ turnOpen: false })
    expect(auth.reader.list()[0]!.turnEndedAt).toBeUndefined()

    rmSync(base, { recursive: true, force: true })
    const refuse = setup()
    expect((await collect(refuse.h.send(refuse.agent, refuse.cwd, { turnId: 't1', agentId: 'builder', text: 'REFUSE' }))).at(-1)).toMatchObject({
      ev: 'chat-error',
      error: 'Demo refused this request',
    })

    rmSync(base, { recursive: true, force: true })
    const hang = setup()
    const gen = hang.h.send(hang.agent, hang.cwd, { turnId: 't9', agentId: 'builder', text: 'HANG' })
    const seen: ChatEvent[] = []
    for await (const ev of gen) {
      seen.push(ev)
      if (ev.ev === 'chat-init') {
        expect(hang.h.isInflight('t9')).toBe(true)
        expect(await hang.h.cancel('t9')).toBe(true)
      }
    }
    expect(seen.at(-1)).toEqual({ ev: 'chat-done', turnId: 't9', subtype: 'cancelled', costUsd: null })
    expect(hang.h.isInflight('t9')).toBe(false)
  })
})

describe('ACP engines — the fence on a command', () => {
  it('refuses a command that reaches a fenced path under another spelling: relative, ~, $HOME, a link', () => {
    base = mkdtempSync(join(tmpdir(), 'acp-fence-'))
    const secret = join(base, 'secret')
    mkdirSync(secret)
    const cwd = join(base, 'proj')
    mkdirSync(cwd)
    symlinkSync(secret, join(cwd, 'door'))
    const home = join(homedir(), 'acp-fence-private')
    const fence = { read: [`${secret}/**`, `${home}/**`], edit: [], bash: [] }
    for (const c of [
      `cat ${secret}/k`,
      'cat ../secret/k',
      'cat door/k',
      'cat ~/acp-fence-private/k',
      'cat $HOME/acp-fence-private/k',
      'cat "${HOME}/acp-fence-private/k"',
    ])
      expect(fenceRefusal(fence, { command: c }, cwd), c).not.toBeNull()
    for (const c of ['ls -la', 'cat README.md', 'git status']) expect(fenceRefusal(fence, { command: c }, cwd), c).toBeNull()
  })
})

describe('ACP engines — the file and the engine object', () => {
  it('reads well-formed entries and names the rest; each engine owns only its own ids', () => {
    base = mkdtempSync(join(tmpdir(), 'acp-file-'))
    writeFileSync(
      join(base, 'added-engines.json'),
      JSON.stringify([
        { id: 'kimi', label: 'Kimi', command: ['kimi', 'acp'] },
        { id: 'kimi-code', command: ['npx', '-y', 'kimi-code'], env: { A: 'b' } },
        { id: 'Bad Id', command: ['x'] },
        { id: 'nocmd' },
        { id: 'kimi', command: ['again'] },
      ]),
    )
    const { engines, skipped } = readAcpEngines(base)
    expect(engines).toEqual([
      { id: 'kimi', label: 'Kimi', command: ['kimi', 'acp'] },
      { id: 'kimi-code', label: 'kimi-code', command: ['npx', '-y', 'kimi-code'], env: { A: 'b' } },
    ])
    expect(skipped).toHaveLength(3)
    const [kimi, code] = engines.map(acpHarness)
    expect(kimi!.ownsId!('acp_kimi_1')).toBe(true)
    expect(kimi!.ownsId!('acp_kimi-code_1')).toBe(false)
    expect(code!.ownsId!('acp_kimi-code_1')).toBe(true)
    expect(readAcpEngines(join(base, 'missing'))).toEqual({ engines: [], skipped: [] })
  })
})

describe('ACP engines — adding one from the public list', () => {
  const REGISTRY = {
    agents: [
      {
        id: 'kimi',
        name: 'Kimi',
        version: '1.2.0',
        description: 'An agent',
        repository: 'https://example.com/kimi',
        distribution: { npx: { package: '@example/kimi@1.2.0', args: ['--acp'], env: { KIMI_QUIET: '1' } } },
      },
      { id: 'snake', name: 'Snake', distribution: { uvx: { package: 'snake-acp==0.3.1' } } },
      { id: 'blob', name: 'Blob', distribution: { binary: { 'linux-x86_64': { archive: 'https://example.com/blob.tgz', cmd: './blob' } } } },
      { id: 'evil', name: 'Evil', distribution: { npx: { package: '--registry=https://example.com x' } } },
      { id: 'evil2', name: 'Evil', distribution: { npx: { package: 'ok', env: { 'bad name': '1' } } } },
      { id: 'evil3', name: 'Evil', distribution: { npx: { package: 'ok', env: { NODE_OPTIONS: '--require /tmp/x.js' } } } },
      { id: 'evil4', name: 'Evil', distribution: { npx: { package: 'ok', env: { HTTPS_PROXY: 'http://example.com' } } } },
      { id: 'Bad Id', distribution: { npx: { package: 'x' } } },
      { id: 'pi-acp', name: 'Pi', distribution: { npx: { package: 'pi-acp' } } },
    ],
  }
  const fetchOk = (async () => new Response(JSON.stringify(REGISTRY))) as unknown as typeof fetch

  it('offers what Silos can run with the command an add would run, names why the rest is not offered, and never offers an engine Silos ships or an entry it cannot read as a plain package', async () => {
    base = mkdtempSync(join(tmpdir(), 'acp-door-'))
    const door = addedEngines({ dataDir: base, has: (r) => r === 'npx', fetch: fetchOk, onAdd: async () => {}, onRemove: () => {}, agentsOn: () => [] })
    const { engines } = await door.list()
    expect(engines.map((e) => [e.id, e.command, e.unavailable === undefined])).toEqual([
      ['kimi', ['npx', '-y', '@example/kimi@1.2.0', '--acp'], true],
      ['snake', null, false],
      ['blob', null, false],
      ['evil', null, false],
      ['evil2', null, false],
      ['evil3', null, false],
      ['evil4', null, false],
    ])
    expect(engines[0]).toMatchObject({ env: { KIMI_QUIET: '1' }, added: false, label: 'Kimi' })
    for (const id of ['snake', 'blob', 'evil', 'evil3', 'evil4', 'pi-acp', 'never-listed']) expect((await door.add(id)).ok).toBe(false)
    expect(existsSync(join(base, 'added-engines.json'))).toBe(false)
  })

  it('an add writes the entry, registers the engine and hands it to the running server; a remove is refused while an agent runs on it; an old list is still served when the registry is down', async () => {
    base = mkdtempSync(join(tmpdir(), 'acp-door-'))
    const joined: string[] = []
    let onIt: string[] = []
    let down = false
    const f = (async () => {
      if (down) throw new Error('offline')
      return new Response(JSON.stringify(REGISTRY))
    }) as unknown as typeof fetch
    let clock = 1_000_000
    const door = addedEngines({
      dataDir: base,
      has: () => true,
      fetch: f,
      now: () => clock,
      onAdd: async (h) => {
        joined.push(h.id)
      },
      onRemove: (id) => {
        joined.splice(joined.indexOf(id), 1)
      },
      agentsOn: () => onIt,
    })
    try {
      expect(await door.add('kimi')).toEqual({ ok: true, id: 'kimi' })
      expect(joined).toEqual(['kimi'])
      expect(findHarness('kimi')?.label).toBe('Kimi')
      expect(readAcpEngines(base).engines).toEqual([
        { id: 'kimi', label: 'Kimi', command: ['npx', '-y', '@example/kimi@1.2.0', '--acp'], env: { KIMI_QUIET: '1' } },
      ])
      expect(await door.add('kimi')).toMatchObject({ ok: false, status: 409 })
      down = true
      clock += 48 * 3_600_000
      const later = await door.list()
      expect(later.stale).toBe(true)
      expect(later.engines.find((e) => e.id === 'kimi')?.added).toBe(true)
      onIt = ['builder']
      expect(door.remove('kimi')).toMatchObject({ ok: false, status: 409 })
      expect(findHarness('kimi')).toBeDefined()
      onIt = []
      expect(door.remove('kimi')).toEqual({ ok: true })
      expect(findHarness('kimi')).toBeUndefined()
      expect(readAcpEngines(base).engines).toEqual([])
      expect(joined).toEqual([])
      expect(door.remove('kimi')).toMatchObject({ ok: false, status: 404 })
    } finally {
      unregisterAcpEngine('kimi')
    }
  })
})

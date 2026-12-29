// Pi (harnesses/pi-coding-agent): its session files read as conversations,
// the launch argv, a chat turn, and the fence its extension enforces — Pi has no
// permission system, so that extension IS the fence.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { piCodingAgent } from '../src/harnesses/pi-coding-agent/index.js'
import { contextOf, metaOf, parseSession, silosIdOf, turnsOf } from '../src/harnesses/pi-coding-agent/map.js'
import { piOwnLoginEmpty } from '../src/harnesses/pi-coding-agent/paths.js'
import { PI_HARNESS_ID, PiReader } from '../src/harnesses/pi-coding-agent/reader.js'
import { piFence } from '../src/harnesses/pi-coding-agent/fence.js'
import silosExtension, { globToRegExp, parseFence, refusalOf } from '../src/harnesses/pi-coding-agent/extension.js'
import { piProviderLaunch } from '../src/harnesses/pi-coding-agent/provider.js'
import type { ResolvedProvider } from '../src/providers-store.js'
import { PiHeadless, PLAN_TOOLS, isRateLimit } from '../src/harnesses/pi-coding-agent/headless.js'
import { AgentRegistry, mungePath } from '../src/agent-registry.js'
import { AgentStateStore } from '../src/agent-state.js'
import { NativeStore } from '../src/native-store.js'
import type { ChatEvent } from '../src/chat-types.js'
import type { HarnessBootContext, LaunchSpec } from '../src/harnesses/contract.js'
import type { Agent } from '../src/types.js'

const AT = '2026-11-03T10:00:00.000Z'
const line = (o: unknown): string => JSON.stringify(o)
const msg = (id: string, parentId: string | null, message: Record<string, unknown>): string => line({ type: 'message', id, parentId, timestamp: AT, message })
const usage = { input: 100, output: 7, cacheRead: 20, cacheWrite: 5, cost: { total: 0.002 } }
const assistant = (content: unknown[], stopReason: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  role: 'assistant',
  content,
  provider: 'example',
  model: 'model-1',
  usage,
  stopReason,
  ...extra,
})

// the shape Pi 1.11.0 writes for a turn with one tool call (lab run, 22-12)
const TOOL_TURN = [
  line({ type: 'session', version: 3, id: 'pi_one', timestamp: AT, cwd: '/home/user/proj' }),
  line({ type: 'model_change', id: 'm0', parentId: null, timestamp: AT, provider: 'example', modelId: 'model-1' }),
  msg('s1', 'm0', { role: 'system', content: '', sections: { preamble: 'You are…' } }),
  msg('u1', 's1', { role: 'user', content: [{ type: 'text', text: 'read the notes\nplease' }] }),
  msg(
    'a1',
    'u1',
    assistant(
      [
        { type: 'thinking', thinking: 'look first' },
        { type: 'toolCall', id: 'call_1', name: 'read', arguments: { path: 'notes.md' } },
      ],
      'toolUse',
    ),
  ),
  msg('r1', 'a1', { role: 'toolResult', toolCallId: 'call_1', toolName: 'read', content: [{ type: 'text', text: 'the notes' }], isError: false }),
  msg('a2', 'r1', assistant([{ type: 'text', text: 'Done.' }], 'stop')),
]
const parse = (lines: string[]): NonNullable<ReturnType<typeof parseSession>> => parseSession(lines.join('\n') + '\n')!

describe('a Pi session file read as a conversation', () => {
  it('turns: the user message, then the assistant with its tool call joined to its result; system and tool-result entries are not turns', () => {
    const turns = turnsOf(parse(TOOL_TURN))
    expect(turns.map((t) => [t.role, t.text, t.tools])).toEqual([
      ['user', 'read the notes\nplease', []],
      ['assistant', '', ['read']],
      ['assistant', 'Done.', []],
    ])
    expect(turns[1]!.toolUses).toEqual([{ name: 'read', skill: null, input: '{"path":"notes.md"}', result: 'the notes' }])
    expect(turns[1]!.thinking).toBe('look first')
    expect([turns[1]!.turnEnded, turns[2]!.turnEnded]).toEqual([false, true])
  })

  it('meta: the id Silos routes by, the folder key, the first line as title, the model, and a closed turn', () => {
    const meta = metaOf(parse(TOOL_TURN), { mtime: 5, size: 9 }, '-home-user-proj', 'pi-coding-agent')
    expect(meta).toMatchObject({
      id: 'pi_one',
      folder: '-home-user-proj',
      title: 'read the notes',
      cwd: '/home/user/proj',
      turnCount: 1,
      model: 'example/model-1',
      contextTokens: 125,
      lastRole: 'assistant',
      turnOpen: false,
      harness: 'pi-coding-agent',
    })
  })

  it('turnEndedAt: when the reply that ended the turn was written — never an aborted or failed one', () => {
    const ended = (lines: string[]) => metaOf(parse(lines), { mtime: 5, size: 9 }, 'f', 'h').turnEndedAt
    expect(ended(TOOL_TURN)).toBe(Date.parse(AT))
    expect(ended(TOOL_TURN.slice(0, 6))).toBeUndefined()
    for (const stop of ['aborted', 'error']) expect(ended([...TOOL_TURN.slice(0, 6), msg('a2', 'r1', assistant([], stop))]), stop).toBeUndefined()
  })

  it('the turn is open while the model owes an answer: after a user message, a tool call, or a tool result', () => {
    for (const upTo of [4, 5, 6]) {
      expect(metaOf(parse(TOOL_TURN.slice(0, upTo)), { mtime: 1, size: 1 }, 'f', 'h').turnOpen, `first ${upTo} lines`).toBe(true)
    }
  })

  it('a session started by hand (a bare id) gets the prefix on Silos’ side; one Silos started keeps its own', () => {
    expect(silosIdOf('0b5e9c1a-1111-4222-8333-444455556666')).toBe('pi_0b5e9c1a-1111-4222-8333-444455556666')
    expect(silosIdOf('pi_one')).toBe('pi_one')
  })

  it('only the active branch is the conversation: an abandoned branch stays out', () => {
    const lines = [
      ...TOOL_TURN,
      // a second branch from the first user message, written later
      msg('b1', 'u1', assistant([{ type: 'text', text: 'Another way.' }], 'stop')),
    ]
    expect(turnsOf(parse(lines)).map((t) => t.text)).toEqual(['read the notes\nplease', 'Another way.'])
  })

  it('a torn last line is skipped, a file with no header is not a session, a name set in Pi is the title', () => {
    expect(turnsOf(parseSession(TOOL_TURN.join('\n') + '\n{"type":"mess')!)).toHaveLength(3)
    expect(parseSession(TOOL_TURN.slice(1).join('\n'))).toBeNull()
    const named = [...TOOL_TURN, line({ type: 'session_info', id: 'n1', parentId: 'a2', timestamp: AT, name: 'Notes review' })]
    expect(metaOf(parse(named), { mtime: 1, size: 1 }, 'f', 'h').title).toBe('Notes review')
  })

  it('context: cost as Pi priced it, files by tool, and a fence refusal counted with the path the call named', () => {
    const lines = [
      ...TOOL_TURN,
      msg('u2', 'a2', { role: 'user', content: 'now the key' }),
      msg('a3', 'u2', assistant([{ type: 'toolCall', id: 'call_2', name: 'read', arguments: { path: '/home/user/.pi/agent/auth.json' } }], 'toolUse')),
      msg('r2', 'a3', {
        role: 'toolResult',
        toolCallId: 'call_2',
        toolName: 'read',
        content: [{ type: 'text', text: 'Denied by the Silos territory fence: reading /home/user/.pi/agent/auth.json' }],
        isError: true,
      }),
    ]
    const ctx = contextOf(parse(lines))
    expect(ctx.cost).toMatchObject({ totalUsd: 0.006, byModel: [{ model: 'example/model-1', inputTokens: 300, outputTokens: 21 }] })
    expect(ctx.files.find((f) => f.path === 'notes.md')).toMatchObject({ reads: 1 })
    expect(ctx.refused).toEqual([{ at: AT, path: '/home/user/.pi/agent/auth.json' }])
    expect(ctx.flags.model).toBe('example/model-1')
  })
})

describe('PiReader', () => {
  let base = ''
  afterEach(() => {
    if (base) rmSync(base, { recursive: true, force: true })
  })
  const setup = (): { reader: PiReader; file: string } => {
    base = mkdtempSync(join(tmpdir(), 'pi-reader-'))
    const dir = join(base, 'sessions', '--home-user-proj--')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `2026-11-03T10-00-00-000Z_pi_one.jsonl`)
    writeFileSync(file, TOOL_TURN.join('\n') + '\n')
    // a session started by hand: Pi's own bare id
    writeFileSync(
      join(dir, '2026-11-03T11-00-00-000Z_0b5e9c1a.jsonl'),
      line({ type: 'session', version: 3, id: '0b5e9c1a', timestamp: AT, cwd: '/home/user/proj' }) + '\n',
    )
    writeFileSync(join(dir, 'notes.txt'), 'not a session')
    return { reader: new PiReader({ sessionsDir: join(base, 'sessions'), dataDir: join(base, 'data') }), file }
  }

  it('lists every session file under its Silos id and gives a resume the file', async () => {
    const { reader, file } = setup()
    await reader.init()
    expect(
      reader
        .list()
        .map((m) => m.id)
        .sort(),
    ).toEqual(['pi_0b5e9c1a', 'pi_one'])
    expect(reader.fileOf('pi_one')).toBe(file)
    expect(reader.getMeta('-home-user-proj', 'pi_one')?.turnCount).toBe(1)
    expect(reader.getMeta('-other', 'pi_one')).toBeNull()
  })

  it('refresh re-reads a file that grew; a missing sessions folder is an empty list', async () => {
    const { reader, file } = setup()
    await reader.init()
    appendFileSync(file, msg('u2', 'a2', { role: 'user', content: 'more' }) + '\n')
    expect((await reader.refresh('-home-user-proj', 'pi_one'))?.turnCount).toBe(2)
    const empty = new PiReader({ sessionsDir: join(base, 'nowhere'), dataDir: join(base, 'data') })
    await empty.init()
    expect(empty.list()).toEqual([])
  })

  it('remove hides on Silos’ side and never touches Pi’s file; the hide survives a new reader', async () => {
    const { reader, file } = setup()
    await reader.init()
    expect(reader.remove('-home-user-proj', 'pi_one')).toBe(true)
    expect(reader.list().map((m) => m.id)).toEqual(['pi_0b5e9c1a'])
    expect(reader.fileOf('pi_one')).toBe(file)
    const again = new PiReader({ sessionsDir: join(base, 'sessions'), dataDir: join(base, 'data') })
    await again.init()
    expect(again.list().map((m) => m.id)).toEqual(['pi_0b5e9c1a'])
  })
})

describe('the launch', () => {
  const spec = (over: Partial<LaunchSpec>): LaunchSpec => ({
    agent: { id: 'builder', name: 'Builder', folder: '/home/user/proj' } as Agent,
    cwd: '/home/user/proj',
    key: 'pi_new',
    fence: null,
    provider: null,
    env: { SILOS_AGENT_ID: 'builder' },
    ...over,
  })
  const fence = { permissions: { deny: ['Read(//home/user/.silos/token)', 'Edit(//home/user/other/**)', 'Bash(curl *)'], additionalDirectories: [] } }

  it('a new console is born under the id Silos chose; a fenced one never loads the project’s own extensions', () => {
    const argv = piCodingAgent.console.command(spec({ append: 'You are the builder.', model: 'example/model-1' }))
    expect(argv.slice(1, 3)).toEqual(['--session-id', 'pi_new'])
    expect(argv).toContain('--extension')
    expect(argv.slice(-4)).toEqual(['--append-system-prompt', 'You are the builder.', '--model', 'example/model-1'])
    expect(argv).not.toContain('--no-approve')
    expect(piCodingAgent.console.command(spec({ fence }))).toContain('--no-approve')
  })

  it('the fence rides the env, never argv; no fence, no variable', () => {
    const env = piCodingAgent.console.env(spec({ fence }))
    const sent = JSON.parse(env.SILOS_PI_FENCE!) as { read: string[]; edit: string[]; bash: string[] }
    expect(sent.read).toEqual(['/home/user/.silos/token'])
    expect(sent.bash).toEqual(['curl *'])
    expect(sent.edit).toEqual(expect.arrayContaining(['/home/user/other/**', '/home/user/proj/.pi/**']))
    expect(env.SILOS_AGENT_ID).toBe('builder')
    expect(piCodingAgent.console.env(spec({}))).not.toHaveProperty('SILOS_PI_FENCE')
  })

  const gateway = {
    id: 'gw',
    kind: 'anthropic-compatible',
    label: 'Gateway',
    baseUrl: 'https://gw.example.com/v1/',
    apiKey: 'sk-secret-1',
    models: ['model-a', 'model-b'],
    modelLimits: { 'model-a': { context: 1000, output: 100 } },
  } as const
  const keyed = { id: 'k1', kind: 'harness-provider', label: 'Keyed', harness: 'pi-coding-agent', providerId: 'openrouter', apiKey: 'sk-secret-2' } as const

  it('a gateway Silos holds is its own provider on the launch: named in the env, its key there alone, the model under its name', () => {
    const s = spec({ provider: gateway, model: 'model-b' })
    const argv = piCodingAgent.console.command(s)
    expect(argv.slice(-2)).toEqual(['--model', 'silos-gw/model-b'])
    expect(argv.join(' ')).not.toContain('sk-secret-1')
    const env = piCodingAgent.console.env(s)
    expect(env.SILOS_PROVIDER_KEY).toBe('sk-secret-1')
    expect(env.SILOS_PI_PROVIDER).not.toContain('sk-secret-1')
    const reg = JSON.parse(env.SILOS_PI_PROVIDER!) as {
      name: string
      config: { baseUrl: string; api: string; models: { id: string; contextWindow: number }[] }
    }
    expect(reg.name).toBe('silos-gw')
    // Pi appends /v1/messages itself
    expect(reg.config.baseUrl).toBe('https://gw.example.com')
    expect(reg.config.api).toBe('anthropic-messages')
    expect(reg.config.models.map((m) => [m.id, m.contextWindow])).toEqual([
      ['model-a', 1000],
      ['model-b', 200000],
    ])
  })

  it('the model of a provider: a gateway’s goes under its alias; a key for one of Pi’s providers and Pi’s own login prefix theirs; none passes only a full id', () => {
    expect(piProviderLaunch(gateway, 'silos-gw/model-b').model).toBe('silos-gw/model-b')
    // a key whose models were never asked: the pin is declared so Pi finds it
    const unlisted = piProviderLaunch({ ...gateway, models: undefined }, 'model-z')
    expect(unlisted.model).toBe('silos-gw/model-z')
    expect(unlisted.registration!.config.models!.map((m) => m.id)).toEqual(['model-z'])
    const k = piProviderLaunch(keyed, 'vendor/model-1')
    expect(k).toEqual({ registration: { name: 'openrouter', config: {} }, model: 'openrouter/vendor/model-1', providerKey: 'sk-secret-2' })
    const native = piProviderLaunch({ id: 'n1', kind: 'harness-native', label: 'Own', harness: 'pi-coding-agent', providerId: 'openai' }, 'model-1')
    expect(native).toEqual({ registration: null, model: 'openai/model-1' })
    expect(piProviderLaunch(null, 'opus')).toEqual({ registration: null, model: null })
    expect(piProviderLaunch(null, 'example/model-1').model).toBe('example/model-1')
    // an invalidated key never falls through to the operator's login
    expect(() => piProviderLaunch({ ...keyed, apiKey: '' }, null)).toThrow(/no key/)
  })

  // each test is a Pi process of its own: what the extension keeps in one goes
  const forgetProvider = () => {
    delete (globalThis as Record<symbol, unknown>)[Symbol.for('silos.pi.provider')]
  }

  it('the extension registers it with the key as a literal and takes both variables out of the environment its tools inherit', () => {
    const calls: [string, Record<string, unknown>][] = []
    const pi = {
      on: () => {},
      registerProvider: (name: string, config: Record<string, unknown>) => {
        calls.push([name, config])
      },
    }
    const saved = { ...process.env }
    try {
      process.env.SILOS_PI_PROVIDER = JSON.stringify({ name: 'silos-gw', config: { baseUrl: 'https://gw.example.com' } })
      process.env.SILOS_PROVIDER_KEY = '!k$ey'
      silosExtension(pi)
      expect(calls).toEqual([['silos-gw', { baseUrl: 'https://gw.example.com', apiKey: '$!k$$ey' }]])
      expect(process.env.SILOS_PROVIDER_KEY).toBeUndefined()
      expect(process.env.SILOS_PI_PROVIDER).toBeUndefined()
      // one without its key stops the launch
      process.env.SILOS_PI_PROVIDER = JSON.stringify({ name: 'silos-gw', config: {} })
      expect(() => silosExtension(pi)).toThrow(/no key/)
    } finally {
      delete process.env.SILOS_PI_PROVIDER
      delete process.env.SILOS_PROVIDER_KEY
      Object.assign(process.env, saved)
      forgetProvider()
    }
  })

  // `/new` runs the extension again over providers Pi has emptied; `/reload`
  // evaluates its file anew as well
  it('every later load in the same process registers the same provider, with nothing of it back in the environment', async () => {
    const calls: [string, Record<string, unknown>][] = []
    const pi = {
      on: () => {},
      registerProvider: (name: string, config: Record<string, unknown>) => {
        calls.push([name, config])
      },
    }
    try {
      silosExtension(pi)
      expect(calls).toEqual([]) // a launch with no provider registers none
      process.env.SILOS_PI_PROVIDER = JSON.stringify({ name: 'silos-gw', config: { baseUrl: 'https://gw.example.com' } })
      process.env.SILOS_PROVIDER_KEY = 'sk-secret-1'
      silosExtension(pi)
      silosExtension(pi)
      vi.resetModules()
      const anew = (await import('../src/harnesses/pi-coding-agent/extension.js')).default
      expect(anew).not.toBe(silosExtension)
      anew(pi)
      expect(calls).toEqual(Array.from({ length: 3 }, () => ['silos-gw', { baseUrl: 'https://gw.example.com', apiKey: 'sk-secret-1' }]))
      expect(JSON.stringify(process.env)).not.toContain('sk-secret-1')
    } finally {
      delete process.env.SILOS_PI_PROVIDER
      delete process.env.SILOS_PROVIDER_KEY
      forgetProvider()
    }
  })
})

// `/new`, `/resume`, `/fork` change the session inside a running console: the
// extension says which one it is on, the harness answers it as sessionNow
describe('the session a Pi console is on', () => {
  const ENV = 'SILOS_PI_SESSION_REPORT'
  afterEach(() => {
    delete process.env[ENV]
  })
  // the handler the extension registers, as Pi fires it after each change
  const extensionIn = (env: Record<string, string>): ((sessionId: string) => void) | null => {
    process.env[ENV] = env[ENV] ?? ''
    let handler: ((e: unknown, ctx: unknown) => void) | null = null
    silosExtension({
      on: (event: string, h: never) => {
        if (event === 'session_start') handler = h
      },
      registerProvider: () => {},
    })
    return handler && ((id) => handler!({}, { sessionManager: { getSessionId: () => id } }))
  }

  it("each console tells its own, at every change; an earlier console's report under the same key is not this one's", () => {
    const base = mkdtempSync(join(tmpdir(), 'pi-moves-'))
    mkdirSync(join(base, 'console-rotations'))
    piCodingAgent.boot!({ home: join(base, 'home'), dataDir: base } as HarnessBootContext)
    const envOf = (key: string) =>
      piCodingAgent.console.env({
        agent: { id: 'builder', name: 'Builder', folder: '/home/user/proj' } as Agent,
        cwd: '/home/user/proj',
        key,
        fence: null,
        provider: null,
        env: {},
      })
    const now = (key: string, createdMs = 1) => piCodingAgent.console.sessionNow!({ key, agentId: 'builder', harness: 'pi-coding-agent', createdMs })
    const one = extensionIn(envOf('pi_one'))!
    const two = extensionIn(envOf('pi_two'))!
    expect(now('pi_one')).toBeNull()
    one('pi_one')
    two('pi_two')
    expect([now('pi_one'), now('pi_two')]).toEqual(['pi_one', 'pi_two'])
    one('0b5e9c1a-1111-4222-8333-444455556666') // Pi's own id for a `/new`
    expect([now('pi_one'), now('pi_two')]).toEqual(['pi_0b5e9c1a-1111-4222-8333-444455556666', 'pi_two'])
    one('pi_one')
    expect(now('pi_one')).toBe('pi_one')
    expect(now('pi_one', Date.now() + 3_600_000)).toBeNull()
    writeFileSync(join(base, 'console-rotations', 'pi_two.pi-session'), '../x\n')
    expect(now('pi_two')).toBeNull()
  })

  it('a chat turn, which names no file, reports nothing', () => {
    expect(extensionIn({})).toBeNull()
  })
})

describe('the fence Silos’ extension enforces inside Pi', () => {
  const f = piFence(
    {
      permissions: {
        deny: [
          'Read(//home/user/.silos/token)',
          'Read(//home/user/.silos/*.json)',
          'Edit(//home/user/other/**)',
          'Write(//home/user/other/**)',
          'Bash(curl *)',
        ],
        additionalDirectories: [],
      },
    },
    { worktree: '/home/user/proj', home: '/home/user' },
  )
  const cwd = '/home/user/proj'

  it('refuses a denied read or write however the path is spelled, and lets the rest through', () => {
    const cases: [string, Record<string, unknown>, boolean][] = [
      ['read', { path: '/home/user/.silos/token' }, true],
      ['read', { path: '../.silos/token' }, true],
      ['read', { path: '/home/user/proj/../.silos/ui.json' }, true],
      // `*` stays inside one segment: a file deeper down is not this rule's
      ['read', { path: '/home/user/.silos/agent-state/builder/notes.json' }, false],
      ['read', { path: 'src/index.ts' }, false],
      ['write', { path: '/home/user/other/a/b.txt' }, true],
      ['edit', { path: '../other/x' }, true],
      ['edit', { path: '/home/user/other' }, true],
      ['edit', { path: '.pi/extensions/x.ts' }, true],
      ['edit', { path: '/home/user/.pi/agent/settings.json' }, true],
      ['write', { path: 'src/new.ts' }, false],
      // a read of a write-only rule is allowed
      ['read', { path: '/home/user/other/a.txt' }, false],
    ]
    for (const [tool, input, refused] of cases) expect(refusalOf(f, tool, input, cwd) !== null, `${tool} ${JSON.stringify(input)}`).toBe(refused)
  })

  it('refuses a command a Bash rule matches or that names a denied path', () => {
    expect(refusalOf(f, 'bash', { command: 'curl https://example.com' }, cwd)).not.toBeNull()
    expect(refusalOf(f, 'bash', { command: 'cat /home/user/.silos/token' }, cwd)).not.toBeNull()
    expect(refusalOf(f, 'bash', { command: 'echo x > /home/user/other/f' }, cwd)).not.toBeNull()
    // the same path spelled another way reaches the file tools' check
    for (const command of [
      'cat ../.silos/token',
      'cat "/home/user/proj/../.silos/ui.json"',
      'cat /home/user//.silos/token',
      'true;tee ../other/x<in',
      "cp a '.pi/extensions/x.ts'",
    ])
      expect(refusalOf(f, 'bash', { command }, cwd), command).not.toBeNull()
    expect(refusalOf(f, 'bash', { command: 'ls src && git status; cat ../proj/src/index.ts' }, cwd)).toBeNull()
    // padding never pushes a denied path out of the check, and a command too long to check is refused
    expect(refusalOf(f, 'bash', { command: `echo ${Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ')}; cat ../.silos/token` }, cwd)).not.toBeNull()
    expect(refusalOf(f, 'bash', { command: `echo ${Array.from({ length: 6000 }, (_, i) => `w${i}`).join(' ')}` }, cwd)).not.toBeNull()
    // a Bash rule reaches every simple command of a compound one, however it is prefixed
    for (const command of [
      'true; curl https://example.com',
      ' curl https://example.com',
      'X=1 Y=2 curl https://example.com',
      '/usr/bin/curl https://example.com',
      'ls && env -i curl https://example.com',
      'echo $(curl https://example.com)',
      'sh -c "curl https://example.com"',
      'cat a | command curl -d @- https://example.com',
    ])
      expect(refusalOf(f, 'bash', { command }, cwd), command).not.toBeNull()
    expect(refusalOf(f, 'bash', { command: 'echo curl is a tool; man curling' }, cwd)).toBeNull()
    expect(refusalOf(f, 'bash', { command: 'npm test' }, cwd)).toBeNull()
  })

  it('a link never walks around it: a linked file, a linked folder, a link to a file not there yet, a pattern behind a link, and `~`', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'pi-fence-')))
    try {
      const work = join(base, 'work'),
        closed = join(base, 'closed')
      mkdirSync(work)
      mkdirSync(closed)
      writeFileSync(join(closed, 'secret'), 'x')
      symlinkSync(join(closed, 'secret'), join(work, 'innocent'))
      symlinkSync(closed, join(work, 'dir'))
      symlinkSync(join(closed, 'not-yet'), join(work, 'dangling'))
      symlinkSync(closed, join(base, 'alias'))
      const fence = { read: [`${closed}/**`], edit: [`${closed}/**`], bash: [] }
      expect(refusalOf(fence, 'read', { path: 'innocent' }, work)).not.toBeNull()
      expect(refusalOf(fence, 'read', { path: 'dir/secret' }, work)).not.toBeNull()
      expect(refusalOf(fence, 'write', { path: 'dir/new.txt' }, work)).not.toBeNull()
      expect(refusalOf(fence, 'write', { path: 'dangling' }, work)).not.toBeNull()
      expect(refusalOf(fence, 'read', { path: 'plain.txt' }, work)).toBeNull()
      // the rule names the link, the call the real folder
      expect(refusalOf({ read: [`${join(base, 'alias')}/**`], edit: [], bash: [] }, 'read', { path: join(closed, 'secret') }, work)).not.toBeNull()
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
    const home = { read: [`${homedir()}/.pi/agent/auth.json`], edit: [], bash: [] }
    expect(refusalOf(home, 'read', { path: '~/.pi/agent/auth.json' }, cwd)).not.toBeNull()
    expect(refusalOf(home, 'read', { path: '@~/.pi/agent/auth.json' }, cwd)).not.toBeNull()
  })

  it('no variable is no fence; an unreadable one closes everything', () => {
    expect(parseFence(undefined)).toBeNull()
    const closed = parseFence('{not json')!
    expect(refusalOf(closed, 'read', { path: 'src/index.ts' }, cwd)).not.toBeNull()
    expect(refusalOf(closed, 'bash', { command: 'ls' }, cwd)).not.toBeNull()
  })

  it('a pattern’s other characters are literal', () => {
    expect(globToRegExp('/a/b.json').test('/a/bxjson')).toBe(false)
    expect(globToRegExp('/a/**').test('/a')).toBe(true)
    expect(globToRegExp('/a/*').test('/a/b/c')).toBe(false)
  })
})

// The binary is a stub shell script: a REAL child, emitting the records Pi
// 1.11.0 wrote against a stub provider (lab run, 24-12), and recording its
// argv, stdin and env — the assertions are on what a real spawn gets.
describe('a chat turn (`pi --mode json`)', () => {
  let base = ''
  afterEach(() => {
    if (base) rmSync(base, { recursive: true, force: true })
  })

  const u = { input: 100, output: 7, cacheRead: 0, cacheWrite: 0, cost: { total: 0.001 } }
  const upd = (e: Record<string, unknown>): string => line({ type: 'message_update', usage: u, assistantMessageEvent: e })
  const end = (stopReason: string, extra: Record<string, unknown> = {}): string =>
    line({ type: 'message_end', message: { role: 'assistant', content: [], usage: u, stopReason, ...extra } })
  const header = (id: string): string => line({ type: 'session', version: 3, id, timestamp: AT, cwd: '/home/user/proj' })
  const TOOL_RUN = [
    line({ type: 'agent_start' }),
    line({ type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: 'hi' }] } }),
    upd({ type: 'toolcall_start', contentIndex: 0, id: 'call_1', toolName: 'bash' }),
    end('toolUse'),
    line({ type: 'tool_execution_start', toolCallId: 'call_1', toolName: 'bash', args: { command: 'echo ok' } }),
    upd({ type: 'thinking_delta', contentIndex: 0, delta: 'hm' }),
    upd({ type: 'text_start', contentIndex: 1 }),
    upd({ type: 'text_delta', contentIndex: 1, delta: 'Hello ' }),
    upd({ type: 'text_delta', contentIndex: 1, delta: 'there' }),
    end('stop'),
    line({ type: 'agent_settled', aborted: false }),
  ]

  interface Setup {
    h: PiHeadless
    rec: string
    cwd: string
    native: NativeStore
    agent: Agent
    lineage: string[][]
  }
  /** `body` runs after the stub recorded its launch; `$SID` is the id it was asked for. */
  function setup(body: string, opts: { fenced?: boolean; fileOf?: (id: string) => string | null; provider?: ResolvedProvider } = {}): Setup {
    base = mkdtempSync(join(tmpdir(), 'pi-headless-'))
    const cwd = join(base, 'proj')
    mkdirSync(cwd)
    const rec = join(base, 'rec')
    mkdirSync(rec)
    const bin = join(base, 'pi-stub.sh')
    writeFileSync(
      bin,
      [
        '#!/bin/sh',
        `printf '%s\\n' "$@" > '${rec}/argv'`,
        `cat > '${rec}/stdin'`,
        `env > '${rec}/env'`,
        'SID=""; prev=""; for a in "$@"; do [ "$prev" = "--session-id" ] && SID="$a"; prev="$a"; done',
        body,
      ].join('\n'),
    )
    chmodSync(bin, 0o755)
    const registry = new AgentRegistry(join(base, 'agents.json'))
    registry.load()
    const agent = registry.create({ id: 'builder', name: 'Builder', folder: cwd, framework: 'pi-coding-agent' })
    const native = new NativeStore(join(base, 'native.json'))
    const lineage: string[][] = []
    const deps = {
      registry,
      native,
      agentState: new AgentStateStore(join(base, 'agent-state')),
      silosApi: 'http://127.0.0.1:3210',
      lineage: {
        record: (a: string, b: string) => {
          lineage.push([a, b])
        },
      },
      ...(opts.fenced ? { territory: { fenceFor: () => ({ permissions: { deny: ['Read(//home/user/other/**)', 'Bash(curl:*)'] } }) } } : {}),
    } as unknown as ConstructorParameters<typeof PiHeadless>[0]
    const hooks = {
      runsOn: () => ({
        provider: opts.provider ?? null,
        model: opts.provider ? 'model-a' : null,
        lost: null,
        unplaced: false,
        refusal: null,
        onFallback: null,
      }),
      appendFor: () => 'ROLE NOTE',
      onRateLimit: () => {},
      onErrorText: () => {},
      emit: () => {},
    }
    return {
      h: new PiHeadless(deps, hooks, { home: base, fileOf: opts.fileOf ?? (() => null), binary: bin, killGraceMs: 200 }),
      rec,
      cwd,
      native,
      agent,
      lineage,
    }
  }
  const emit = (lines: string[]): string => lines.map((l) => `printf '%s\\n' '${l.replace(/'/g, `'\\''`)}'`).join('\n')
  const born = `printf '{"type":"session","version":3,"id":"%s"}\\n' "$SID"`
  async function collect(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
    const out: ChatEvent[] = []
    for await (const ev of gen) out.push(ev)
    return out
  }
  const read = (s: Setup, f: string): string => readFileSync(join(s.rec, f), 'utf8')

  it('a new conversation: born under an id Silos chose and registered to the agent, the prompt on stdin, its records as chat events', async () => {
    const s = setup(`${born}\n${emit(TOOL_RUN)}`)
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'do it', turnToken: 'tok' }))
    const init = evs[0] as Extract<ChatEvent, { ev: 'chat-init' }>
    expect(init.sessionId).toMatch(/^pi_[0-9a-f-]{36}$/)
    expect(evs.slice(1)).toEqual([
      { ev: 'chat-usage', turnId: 't1', outputTokens: 7, contextTokens: 100 },
      { ev: 'chat-tool', turnId: 't1', name: 'bash', input: '{"command":"echo ok"}' },
      { ev: 'chat-thinking', turnId: 't1', text: 'hm' },
      { ev: 'chat-delta', turnId: 't1', text: 'Hello ' },
      { ev: 'chat-delta', turnId: 't1', text: 'there' },
      { ev: 'chat-usage', turnId: 't1', outputTokens: 7, contextTokens: 100 },
      { ev: 'chat-done', turnId: 't1', subtype: 'success', costUsd: 0.002 },
    ])
    expect(s.native.get(mungePath(s.cwd), init.sessionId)?.agentId).toBe('builder')
    const argv = read(s, 'argv').split('\n')
    expect(argv.slice(0, 4)).toEqual(['--mode', 'json', '--session-id', init.sessionId])
    expect(argv).not.toContain('do it')
    expect(argv).not.toContain('--no-approve')
    expect(argv[argv.indexOf('--append-system-prompt') + 1]).toBeDefined()
    expect(read(s, 'argv')).toContain('ROLE NOTE')
    expect(read(s, 'stdin')).toBe('do it')
    const env = read(s, 'env')
    expect(env).toContain('SILOS_AGENT_ID=builder')
    expect(env).toContain(`SILOS_SESSION_ID=${init.sessionId}`)
    expect(env).toContain('SILOS_TURN=tok')
    expect(env).not.toContain('SILOS_PI_FENCE')
    expect(s.h.isSessionActive(init.sessionId)).toBe(false)
  })

  it('a fenced agent’s turn carries its fence and never loads the project’s extensions; plan declares only the read-only tools', async () => {
    const s = setup(`${born}\n${emit(TOOL_RUN)}`, { fenced: true })
    await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x', overrides: { permissionMode: 'plan' } }))
    const argv = read(s, 'argv').split('\n')
    expect(argv).toContain('--no-approve')
    expect(argv[argv.indexOf('--tools') + 1]).toBe(PLAN_TOOLS)
    const fence = JSON.parse(/^SILOS_PI_FENCE=(.*)$/m.exec(read(s, 'env'))![1]!) as { read: string[]; bash: string[] }
    expect(fence.read).toContain('/home/user/other/**')
    expect(fence.bash).toContain('curl:*')
  })

  it('a turn on a provider Silos holds: the key in the env alone, the model under the provider’s name; an invalidated key ends the turn before Pi starts', async () => {
    const provider = {
      id: 'gw',
      kind: 'anthropic-compatible',
      label: 'Gateway',
      baseUrl: 'https://gw.example.com',
      apiKey: 'sk-secret-1',
      models: ['model-a'],
    } as const
    const s = setup(`${born}\n${emit(TOOL_RUN)}`, { provider })
    await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    const argv = read(s, 'argv')
    expect(argv.split('\n')).toContain('silos-gw/model-a')
    expect(argv).not.toContain('sk-secret-1')
    expect(read(s, 'env')).toContain('SILOS_PROVIDER_KEY=sk-secret-1')
    expect(/^SILOS_PI_PROVIDER=(.*)$/m.exec(read(s, 'env'))![1]).not.toContain('sk-secret-1')
    const dead = setup(`${born}\n${emit(TOOL_RUN)}`, { provider: { ...provider, apiKey: '' } })
    const evs = await collect(dead.h.send(dead.agent, dead.cwd, { turnId: 't2', agentId: 'builder', text: 'x' }))
    expect(evs.map((e) => e.ev)).toEqual(['chat-error'])
    expect(existsSync(join(dead.rec, 'argv'))).toBe(false)
  })

  it('a failed response ends the turn as an error although Pi exits 0; one a later response cleared does not', async () => {
    const failed = end('error', { errorMessage: '429 rate limit reached' })
    const a = setup(`${born}\n${emit([failed, line({ type: 'agent_settled', aborted: false })])}`)
    expect((await collect(a.h.send(a.agent, a.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))).slice(1)).toEqual([
      { ev: 'chat-ratelimit', turnId: 't1', status: 'rejected' },
      { ev: 'chat-error', turnId: 't1', error: '429 rate limit reached' },
    ])
    rmSync(base, { recursive: true, force: true })
    const b = setup(`${born}\n${emit([failed, end('stop')])}`)
    expect((await collect(b.h.send(b.agent, b.cwd, { turnId: 't2', agentId: 'builder', text: 'x' }))).at(-1)).toMatchObject({
      ev: 'chat-done',
      subtype: 'success',
    })
    rmSync(base, { recursive: true, force: true })
    const c = setup(`${born}\n${emit([failed, line({ type: 'auto_retry_end', success: false, attempt: 3, finalError: 'overloaded' })])}`)
    expect((await collect(c.h.send(c.agent, c.cwd, { turnId: 't3', agentId: 'builder', text: 'x' }))).at(-1)).toEqual({
      ev: 'chat-error',
      turnId: 't3',
      error: 'overloaded',
    })
  })

  it('a Pi that stops before any response says why from stderr, past its warnings', async () => {
    const s = setup(
      `${born}\necho "Warning: No models available. Use /login. See:" >&2\necho "  /docs/providers.md" >&2\necho "No API key found for the selected model." >&2\necho "" >&2\necho "Use /login to log in." >&2\nexit 1`,
    )
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs.at(-1)).toEqual({ ev: 'chat-error', turnId: 't1', error: 'No API key found for the selected model.' })
  })

  it('a session id Silos did not ask for is refused, and nothing of that stream becomes the turn’s', async () => {
    const s = setup(`${emit([header('pi_someone-elses'), ...TOOL_RUN])}\nsleep 5`)
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs.map((e) => e.ev)).toEqual(['chat-error'])
    // the refusal names a random id: its hex is never read as HTTP 429
    expect(isRateLimit('Pi answered as session pi_someone-elses, not pi_3f429a1c-0b7e-4d2a-9c1e-5a4290b7d611')).toBe(false)
    expect(isRateLimit('HTTP 429: slow down')).toBe(true)
  })

  it('a resume names the session’s file; a fork is a new session with its lineage; a session with a turn running takes no second one', async () => {
    const file = '/home/user/.pi/agent/sessions/--home-user-proj--/a_pi_one.jsonl'
    const a = setup(emit([header('one'), ...TOOL_RUN]), { fileOf: (id) => (id === 'pi_one' ? file : null) })
    const evs = await collect(a.h.send(a.agent, a.cwd, { turnId: 't1', agentId: 'builder', text: 'x', resume: { sessionId: 'pi_one', mode: 'append' } }))
    expect(evs[0]).toMatchObject({ ev: 'chat-init', sessionId: 'pi_one' })
    expect(read(a, 'argv').split('\n').slice(2, 4)).toEqual(['--session', file])
    expect(a.native.get(mungePath(a.cwd), 'pi_one')).toBeFalsy()
    rmSync(base, { recursive: true, force: true })

    const b = setup(`${born}\n${emit(TOOL_RUN)}`, { fileOf: (id) => (id === 'pi_one' ? file : null) })
    const forked = (
      await collect(b.h.send(b.agent, b.cwd, { turnId: 't2', agentId: 'builder', text: 'x', resume: { sessionId: 'pi_one', mode: 'fork' } }))
    )[0] as Extract<ChatEvent, { ev: 'chat-init' }>
    expect(forked.sessionId).not.toBe('pi_one')
    expect(read(b, 'argv').split('\n').slice(2, 6)).toEqual(['--fork', file, '--session-id', forked.sessionId])
    expect(b.lineage).toEqual([[`${mungePath(b.cwd)}/${forked.sessionId}`, `${mungePath(b.cwd)}/pi_one`]])
    expect(b.native.get(mungePath(b.cwd), forked.sessionId)?.agentId).toBe('builder')
    rmSync(base, { recursive: true, force: true })

    const c = setup(`${emit([header('pi_one')])}\nsleep 5`)
    const first = c.h.send(c.agent, c.cwd, { turnId: 't3', agentId: 'builder', text: 'x', resume: { sessionId: 'pi_one', mode: 'append' } })
    expect((await first.next()).value).toMatchObject({ ev: 'chat-init' })
    await expect(
      c.h.send(c.agent, c.cwd, { turnId: 't4', agentId: 'builder', text: 'x', resume: { sessionId: 'pi_one', mode: 'append' } }).next(),
    ).rejects.toThrow(/already in progress/)
    expect(await c.h.cancel('t3')).toBe(true)
    expect((await collect(first)).at(-1)).toEqual({ ev: 'chat-done', turnId: 't3', subtype: 'cancelled', costUsd: null })
    expect(c.h.isSessionActive('pi_one')).toBe(false)
  })
})

describe('Pi own login', () => {
  it('is empty with no auth.json, an empty or broken one; a saved login or a models.json fills it', () => {
    const prev = process.env.PI_CODING_AGENT_DIR
    delete process.env.PI_CODING_AGENT_DIR
    const home = mkdtempSync(join(tmpdir(), 'pi-own-'))
    try {
      const dir = join(home, '.pi', 'agent')
      mkdirSync(dir, { recursive: true })
      expect(piOwnLoginEmpty(home)).toBe(true)
      writeFileSync(join(dir, 'auth.json'), '{}')
      expect(piOwnLoginEmpty(home)).toBe(true)
      writeFileSync(join(dir, 'auth.json'), '{not json')
      expect(piOwnLoginEmpty(home)).toBe(true)
      writeFileSync(join(dir, 'auth.json'), JSON.stringify({ anthropic: { type: 'api_key', key: 'sk-test' } }))
      expect(piOwnLoginEmpty(home)).toBe(false)
      writeFileSync(join(dir, 'auth.json'), '{}')
      writeFileSync(join(dir, 'models.json'), '{}')
      expect(piOwnLoginEmpty(home)).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
      if (prev !== undefined) process.env.PI_CODING_AGENT_DIR = prev
    }
  })
})

describe('Pi: the model list is read per provider the operator has', () => {
  const TABLE = (rows: string[]): string => ['provider   model     context  max-out  thinking  images', ...rows].join('\n')
  const key = (providerId: string): ResolvedProvider => ({
    id: `k-${providerId}`,
    kind: 'harness-provider',
    label: providerId,
    harness: PI_HARNESS_ID,
    providerId,
    apiKey: 'k-1234567890',
  })

  it('reads the table Pi prints, and nothing from the sentence it prints with no key', async () => {
    const { parsePiModels } = await import('../src/harnesses/pi-coding-agent/models.js')
    expect(parsePiModels(TABLE(['example    model-1   200K     64K      yes       yes', 'example    model-2   1M       128K     no        no']))).toEqual([
      { provider: 'example', model: 'model-1' },
      { provider: 'example', model: 'model-2' },
    ])
    expect(parsePiModels('No models available. Use /login to log into a provider via OAuth or API key. See:\n  /home/user/docs/providers.md')).toEqual([])
  })

  it('one run on Pi’s own login, one per key Silos holds; a key’s run adds only its provider; a failed run empties nothing', async () => {
    const { fetchPiModels, piModelsFor } = await import('../src/harnesses/pi-coding-agent/models.js')
    const runs: { args: string[]; keyed: boolean }[] = []
    const run = async (args: string[], env: Record<string, string>): Promise<string> => {
      runs.push({ args, keyed: 'SILOS_PROVIDER_KEY' in env })
      if (!('SILOS_PI_PROVIDER' in env)) return TABLE(['own        model-a   200K     64K      yes       yes'])
      if (env.SILOS_PI_PROVIDER!.includes('broken')) throw new Error('exit 1')
      // Pi lists its own login beside the registered key
      return TABLE(['own        model-a   200K     64K      yes       yes', 'held       model-b   200K     64K      yes       yes'])
    }
    const gateway: ResolvedProvider = {
      id: 'g1',
      kind: 'anthropic-compatible',
      label: 'Gateway',
      baseUrl: 'https://gateway.example',
      apiKey: 'k-1234567890',
      models: ['model-g'],
    }
    const models = await fetchPiModels(run, [key('held'), key('broken'), gateway], '/ext.ts')
    expect(models.map((m) => m.value)).toEqual(['own/model-a', 'held/model-b'])
    // the gateway is never asked: three runs, the keyed ones with the extension
    expect(runs).toEqual([
      { args: [], keyed: false },
      { args: ['--extension', '/ext.ts'], keyed: true },
      { args: ['--extension', '/ext.ts'], keyed: true },
    ])
    const view = { models, fetchedAt: null }
    const of = (p: ResolvedProvider | null): string[] => piModelsFor(view, p).models.map((m) => m.value)
    expect(of(key('held'))).toEqual(['held/model-b'])
    // Pi's own login never offers a model only a key of Silos' reaches
    expect(of({ id: 'default', kind: 'claude-account', label: 'Default', configDir: null })).toEqual(['own/model-a'])
    expect(of({ id: 'n1', kind: 'harness-native', label: 'Own', harness: PI_HARNESS_ID, providerId: 'own' })).toEqual(['own/model-a'])
    expect(of(gateway)).toEqual([])
    expect(of(null)).toEqual([])
  })
})

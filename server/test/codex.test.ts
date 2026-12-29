// Codex (harnesses/codex): its rollout files read as conversations, the
// fence as a permission profile, the launch argv, and a chat turn.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { codex, codexConsoleOwner, threadBornAtMs } from '../src/harnesses/codex/index.js'
import { BirthsStore } from '../src/births-store.js'
import { ConsoleRegistrar } from '../src/console-registrar.js'
import { codexFence, codexFencePermission } from '../src/harnesses/codex/fence.js'
import { CodexHeadless } from '../src/harnesses/codex/headless.js'
import {
  MAX_ARG_BYTES,
  codexBirthHookArgs,
  codexInstructionArgs,
  codexPermissionArgs,
  codexProviderLaunch,
  projectLayers,
} from '../src/harnesses/codex/launch.js'
import { contextOf, metaOf, parseSession, turnsOf } from '../src/harnesses/codex/map.js'
import { CodexReader } from '../src/harnesses/codex/reader.js'
import { AgentRegistry, mungePath } from '../src/agent-registry.js'
import { AgentStateStore } from '../src/agent-state.js'
import { NativeStore } from '../src/native-store.js'
import type { ChatEvent } from '../src/chat-types.js'
import type { LaunchSpec } from '../src/harnesses/contract.js'
import type { ResolvedProvider } from '../src/providers-store.js'
import type { Agent } from '../src/types.js'

const AT = '2026-11-03T10:00:00.000Z'
const line = (o: unknown): string => JSON.stringify(o)
const ev = (payload: Record<string, unknown>): string => line({ timestamp: AT, type: 'event_msg', payload })
const item = (i: Record<string, unknown>): string => ev({ type: 'item_completed', item: i })
const usage = (out: number, input = 100, cached = 60): string =>
  line({
    timestamp: AT,
    type: 'token_usage_record',
    payload: { model: 'model-1', usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: out } },
  })
const command = (cmd: string, o: Record<string, unknown> = {}): string =>
  item({
    type: 'CommandExecution',
    id: `c-${cmd}`,
    command: ['/bin/bash', '-lc', cmd],
    cwd: 'file:///home/user/proj',
    parsed_cmd: [],
    status: 'completed',
    aggregated_output: '',
    exit_code: 0,
    ...o,
  })
const HEAD = [
  line({ timestamp: AT, type: 'session_meta', payload: { id: 'one', timestamp: AT, cwd: '/home/user/proj', source: 'exec' } }),
  ev({ type: 'task_started', turn_id: 't1' }),
  // what Codex injects for the model: never part of the conversation
  line({ timestamp: AT, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>…' }] } }),
  line({ timestamp: AT, type: 'turn_context', payload: { turn_id: 't1', model: 'model-1' } }),
  item({ type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'read the notes\nplease' }] }),
]
// the shape codex-cli 0.180.0 writes for a turn with shell calls (lab run, 25-12)
const TOOL_TURN = [
  ...HEAD,
  usage(4),
  command('cat notes.md', { parsed_cmd: [{ type: 'read', cmd: 'cat notes.md', path: 'notes.md' }], aggregated_output: 'the notes\n' }),
  ev({ type: 'token_count', info: { last_token_usage: { input_tokens: 5988 } } }),
  usage(3),
  command('cat /home/user/other/secret', { status: 'failed', aggregated_output: 'Command denied by sandbox', exit_code: 1 }),
  usage(9),
  item({ type: 'AgentMessage', id: 'm1', content: [{ type: 'Text', text: 'Done.' }] }),
  ev({ type: 'task_complete', turn_id: 't1', last_agent_message: 'Done.' }),
]
const parse = (lines: string[]): NonNullable<ReturnType<typeof parseSession>> => parseSession(lines.join('\n') + '\n')!

describe('a Codex rollout file read as a conversation', () => {
  it('reads the turn from Codex’s own events: the person’s text, the commands with their results, the answer', () => {
    const s = parse(TOOL_TURN)
    const turns = turnsOf(s)
    expect(turns.map((t) => [t.role, t.text])).toEqual([
      ['user', 'read the notes\nplease'],
      ['assistant', 'Done.'],
    ])
    expect(turns[1]!.toolUses).toEqual([
      { name: 'Bash', skill: null, input: '{"command":"cat notes.md"}', result: 'the notes\n' },
      { name: 'Bash', skill: null, input: '{"command":"cat /home/user/other/secret"}', result: 'Command denied by sandbox', isError: true },
    ])
    expect(turns[1]).toMatchObject({ outputTokens: 16, turnEnded: true })
    const meta = metaOf(s, { mtime: 5, size: 9 }, '-home-user-proj', 'codex')
    expect(meta).toMatchObject({
      id: 'codex_one',
      title: 'read the notes',
      cwd: '/home/user/proj',
      turnCount: 1,
      model: 'model-1',
      contextTokens: 5988,
      lastRole: 'assistant',
      turnOpen: false,
    })
  })

  it('a turn still running is open; a cancelled one is closed and keeps what it ran', () => {
    const running = [...HEAD, command('sleep 30')]
    expect(metaOf(parse(running), { mtime: 1, size: 1 }, 'f', 'codex').turnOpen).toBe(true)
    const cancelled = parse([...running, ev({ type: 'turn_aborted', turn_id: 't1' })])
    expect(metaOf(cancelled, { mtime: 1, size: 1 }, 'f', 'codex').turnOpen).toBe(false)
    expect(turnsOf(cancelled).at(-1)).toMatchObject({ role: 'assistant', tools: ['Bash'], turnEnded: true })
  })

  it('a turn the provider failed ends in the reason, marked as the system’s', () => {
    const s = parse([...HEAD, ev({ type: 'task_complete', turn_id: 't1', last_agent_message: null, error: { message: 'unexpected status 404 Not Found' } })])
    expect(turnsOf(s).at(-1)).toMatchObject({ role: 'assistant', text: 'unexpected status 404 Not Found', synthetic: true, turnEnded: true })
  })

  it('the column: files read, tools used, tokens per model with no invented price, and what the sandbox refused', () => {
    const c = contextOf(parse(TOOL_TURN))
    expect(c.files).toEqual([{ path: '/home/user/proj/notes.md', edits: 0, writes: 0, reads: 1, sent: 0, disk: 0 }])
    expect(c.tools).toEqual([{ name: 'Bash', server: null, count: 2 }])
    expect(c.cost).toEqual({
      totalUsd: 0,
      unknownModels: true,
      unpricedModels: ['model-1'],
      byModel: [{ model: 'model-1', usd: 0, inputTokens: 120, outputTokens: 16, cacheReadTokens: 180, cacheCreationTokens: 0 }],
    })
    expect(c.refused).toEqual([{ at: AT, path: null }])
  })

  it('a file with no session_meta is not a session; a torn last line is skipped', () => {
    expect(parseSession(line({ type: 'event_msg', payload: {} }) + '\n')).toBeNull()
    expect(turnsOf(parseSession(TOOL_TURN.join('\n') + '\n{"timestamp":"2026')!)).toHaveLength(2)
  })
})

describe('CodexReader', () => {
  let base = ''
  afterEach(() => {
    if (base) rmSync(base, { recursive: true, force: true })
  })

  it('lists the rollouts of the dated tree under their Silos id, and hides — never deletes — one', async () => {
    base = mkdtempSync(join(tmpdir(), 'codex-reader-'))
    const day = join(base, 'sessions', '2026', '11', '03')
    mkdirSync(day, { recursive: true })
    const file = join(day, 'rollout-2026-11-03T10-00-00-one.jsonl')
    writeFileSync(file, TOOL_TURN.join('\n') + '\n')
    writeFileSync(join(day, 'notes.txt'), 'not a session')
    const reader = new CodexReader({ sessionsDir: join(base, 'sessions'), dataDir: join(base, 'data') })
    await reader.init()
    const folder = mungePath('/home/user/proj')
    expect(reader.list().map((m) => [m.id, m.folder])).toEqual([['codex_one', folder]])
    expect((await reader.readTurns(folder, 'codex_one')).length).toBe(2)
    expect(reader.remove(folder, 'codex_one')).toBe(true)
    expect(reader.list()).toEqual([])
    expect(readFileSync(file, 'utf8')).toContain('session_meta')
    reader.stop()
  })
})

const FENCE = {
  permissions: {
    deny: [
      'Read(//home/user/other/**)',
      'Edit(//home/user/other/**)',
      'Edit(//home/user/proj/CLAUDE.md)',
      'Read(//proc/*/environ)',
      'Read(//proc*/**/cmdline)',
      'Bash(tmux *)',
      'Read(relative/**)',
    ],
    additionalDirectories: ['/home/user/shared'],
  },
}

describe('the fence as a Codex permission profile', () => {
  it('a Read rule denies, an Edit rule leaves read-only, a denied path stays denied, a folder’s /** is the folder', () => {
    const f = codexFence(FENCE, { worktree: '/home/user/proj', home: '/home/user' })
    expect(f.filesystem).toMatchObject({ '/home/user/other': 'deny', '/home/user/proj/CLAUDE.md': 'read' })
    // the sandbox has a procfs of its own: Codex refuses a rule there
    expect(Object.keys(f.filesystem).some((p) => p.startsWith('/proc'))).toBe(false)
    // its own config and hooks, and the project's: never the agent's to write
    expect(f.filesystem['/home/user/proj/.codex']).toBe('read')
    expect(Object.keys(f.filesystem).some((p) => !p.startsWith('/'))).toBe(false)
    expect(f.bash).toEqual(['tmux *'])
  })

  it('a glob closed to Edit: denied where the agent could write, left out where it could not (Codex takes read-only on exact paths only)', () => {
    const fence = {
      permissions: {
        deny: [
          'Edit(//home/user/.claude/settings*.json)',
          'Edit(//home/user/proj/.env*)',
          'Edit(//home/user/proj/docs/**)',
          'Edit(//home/user/state/*/plugin/**)',
        ],
        additionalDirectories: [],
      },
    }
    const f = codexFence(fence, { worktree: '/home/user/proj', home: '/home/user', writable: ['/home/user/state'] })
    expect(f.filesystem['/home/user/.claude/settings*.json']).toBeUndefined()
    expect(f.filesystem['/home/user/proj/.env*']).toBe('deny')
    expect(f.filesystem['/home/user/proj/docs']).toBe('read')
    expect(f.filesystem['/home/user/state/*/plugin']).toBe('deny')
    expect(Object.entries(f.filesystem).some(([p, a]) => a === 'read' && /[*?[\]{}]/.test(p))).toBe(false)
  })

  it('the report names what the sandbox closes, and never the command rules it does not apply', () => {
    const r = codexFencePermission(FENCE, { worktree: '/home/user/proj', home: '/home/user' })
    expect(Object.keys(r.read as object)).toEqual(['/home/user/other'])
    expect(Object.keys(r.edit as object)).toContain('/home/user/proj/CLAUDE.md')
    expect(r.bash).toBeUndefined()
  })
})

describe('the launch', () => {
  const profile = (args: string[]): string => args.find((a) => a.startsWith('permissions.silos=')) ?? ''

  it('every launch runs in the workspace profile with the network on; the fence closes after what the launch opens', () => {
    const args = codexPermissionArgs({
      fence: { permissions: { deny: ['Read(//home/user/state/**)'], additionalDirectories: [] } },
      cwd: '/home/user/proj',
      home: '/home/user',
      writable: ['/home/user/state'],
    })
    expect(args).toContain('default_permissions="silos"')
    expect(profile(args)).toContain('extends=":workspace",network={enabled=true}')
    expect(profile(args)).toContain('"/home/user/state"="deny"')
    expect(profile(args)).not.toContain('"/home/user/state"="write"')
  })

  it('plan is the read-only profile and opens nothing for writing', () => {
    const p = profile(codexPermissionArgs({ fence: null, cwd: '/home/user/proj', home: '/home/user', permissionMode: 'plan', writable: ['/home/user/state'] }))
    expect(p).toContain('extends=":read-only"')
    expect(p).not.toContain('"write"')
  })

  it('only an unfenced agent in bypassPermissions leaves the sandbox', () => {
    expect(codexPermissionArgs({ fence: null, cwd: '/p', home: '/h', permissionMode: 'bypassPermissions' })).toEqual([
      '-c',
      'default_permissions=":danger-full-access"',
    ])
    expect(profile(codexPermissionArgs({ fence: FENCE, cwd: '/p', home: '/h', permissionMode: 'bypassPermissions' }))).toContain('"/home/user/other"="deny"')
  })

  it('a gateway Silos holds is a provider of the launch alone, its key only in the env; Codex’s own config by name; any other kind fails', () => {
    const native: ResolvedProvider = { id: 'p', kind: 'harness-native', label: 'Mine', harness: 'codex', providerId: 'example' }
    expect(codexProviderLaunch(native, 'model-1')).toEqual({ args: ['-c', 'model_provider="example"', '--model=model-1'], env: {} })
    expect(codexProviderLaunch(null, null)).toEqual({ args: [], env: {} })
    const gateway = (baseUrl: string, more: object = {}): ResolvedProvider =>
      ({ id: 'g', kind: 'anthropic-compatible', label: 'Gate "way"', baseUrl, apiKey: 'sk-secret', ...more }) as ResolvedProvider
    // the gateway's OpenAI root, whatever Anthropic path Silos keeps for it
    for (const base of ['https://api.example.com/anthropic', 'https://api.example.com/anthropic/', 'https://api.example.com', 'https://api.example.com/v1']) {
      const l = codexProviderLaunch(gateway(base, { models: ['model-a', 'model-b'] }), null)
      expect(l.args).toEqual([
        '-c',
        'model_providers.silos={name="Gate \\"way\\"",base_url="https://api.example.com/v1",env_key="SILOS_PROVIDER_KEY",wire_api="responses"}',
        '-c',
        'model_provider="silos"',
        '--model=model-a',
      ])
      expect(l.env).toEqual({ SILOS_PROVIDER_KEY: 'sk-secret' })
      expect(l.args.join(' ')).not.toContain('sk-secret')
    }
    expect(codexProviderLaunch(gateway('https://api.example.com'), 'model-z').args.at(-1)).toBe('--model=model-z')
    expect(() => codexProviderLaunch(gateway('https://api.example.com', { apiKey: '' }), null)).toThrow(/has no key/)
    const keyed = { id: 'k', kind: 'harness-provider', label: 'Keyed', harness: 'codex', providerId: 'x', apiKey: 'sk-secret' } as unknown as ResolvedProvider
    expect(() => codexProviderLaunch(keyed, null)).toThrow(/cannot run Codex/)
  })

  it('the birth hook: a new session born in a console writes its marker once; anything else writes nothing', () => {
    const args = codexBirthHookArgs('/home/user/none', '/home/user/.codex', '/usr/bin/node')
    expect(args).toHaveLength(3)
    expect(args[0]).toBe('--dangerously-bypass-hook-trust')
    // the hook's command, as the shell Codex hands it to would run it
    const command = (JSON.parse(/command=(".*")\}\]\}\]$/.exec(args[2]!)![1]!) as string).replace("'/usr/bin/node'", `'${process.execPath}'`)
    const state = mkdtempSync(join(tmpdir(), 'codex-hook-'))
    const run = (stdin: object, env: Record<string, string>): void => {
      execFileSync('/bin/sh', ['-c', command], { input: JSON.stringify(stdin), env: { PATH: process.env.PATH ?? '', ...env } })
    }
    const env = { SILOS_AGENT_STATE: state, SILOS_AGENT_ID: 'builder', SILOS_CONSOLE_KEY: 'key-1' }
    const born = { session_id: '01a2ae9b-1260-7410-92f3-69c61aeb2822', cwd: '/home/user/proj', source: 'startup' }
    run({ ...born, source: 'resume' }, env)
    run(born, { ...env, SILOS_CONSOLE_KEY: '' })
    run({ ...born, session_id: '../../x' }, env)
    expect(existsSync(join(state, 'births'))).toBe(false)
    run(born, env)
    const file = join(state, 'births', 'codex_01a2ae9b-1260-7410-92f3-69c61aeb2822.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      sessionId: 'codex_01a2ae9b-1260-7410-92f3-69c61aeb2822',
      agentId: 'builder',
      parent: null,
      cwd: '/home/user/proj',
      source: 'startup',
      harness: 'codex',
      consoleKey: 'key-1',
    })
    // the first birth wins
    run(born, { ...env, SILOS_CONSOLE_KEY: 'key-2' })
    expect(JSON.parse(readFileSync(file, 'utf8')).consoleKey).toBe('key-1')
    rmSync(state, { recursive: true, force: true })
  })

  it('a value too long for one argument fails the launch; quotes and newlines survive as TOML', () => {
    expect(() => codexInstructionArgs('x'.repeat(MAX_ARG_BYTES))).toThrow(/too long/)
    expect(codexInstructionArgs('say "hi"\nnow')).toEqual(['-c', 'developer_instructions="say \\"hi\\"\\nnow"'])
  })

  it('the console’s resume names Codex’s own id, under the same profile', () => {
    const spec = {
      agent: { id: 'builder' },
      cwd: '/home/user/proj',
      key: 'codex_abc',
      resumeId: 'codex_abc',
      fence: FENCE,
      provider: null,
      env: {},
    } as unknown as LaunchSpec
    const argv = codex.console.command(spec)
    expect(argv.slice(1, 3)).toEqual(['resume', 'abc'])
    expect(profile(argv)).toContain('"/home/user/other"="deny"')
  })
})

// The binary is a stub shell script: a REAL child, emitting the records
// codex-cli 0.180.0 wrote (lab run, 25-12), and recording its argv, stdin
// and env — the assertions are on what a real spawn gets.
describe('a chat turn (`codex exec --json`)', () => {
  let base = ''
  afterEach(() => {
    if (base) rmSync(base, { recursive: true, force: true })
  })

  const RUN = [
    line({ type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Model metadata not found', severity: 'warning' } }),
    line({ type: 'turn.started' }),
    line({ type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: "/bin/bash -lc 'echo ok'", status: 'in_progress' } }),
    line({
      type: 'item.completed',
      item: { id: 'item_1', type: 'command_execution', command: "/bin/bash -lc 'echo ok'", aggregated_output: 'ok\n', exit_code: 0, status: 'completed' },
    }),
    line({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: 'Hello' } }),
    line({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'there' } }),
    line({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 7 } }),
  ]

  interface Setup {
    h: CodexHeadless
    rec: string
    cwd: string
    native: NativeStore
    agent: Agent
    lineage: string[][]
  }
  function setup(body: string, opts: { fenced?: boolean; provider?: ResolvedProvider } = {}): Setup {
    base = mkdtempSync(join(tmpdir(), 'codex-headless-'))
    const cwd = join(base, 'proj')
    mkdirSync(cwd)
    const rec = join(base, 'rec')
    mkdirSync(rec)
    const bin = join(base, 'codex-stub.sh')
    writeFileSync(bin, ['#!/bin/sh', `printf '%s\\n' "$@" > '${rec}/argv'`, `cat > '${rec}/stdin'`, `env > '${rec}/env'`, body].join('\n'))
    chmodSync(bin, 0o755)
    const registry = new AgentRegistry(join(base, 'agents.json'))
    registry.load()
    const agent = registry.create({ id: 'builder', name: 'Builder', folder: cwd, framework: 'codex' })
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
      ...(opts.fenced ? { territory: { fenceFor: () => FENCE } } : {}),
    } as unknown as ConstructorParameters<typeof CodexHeadless>[0]
    const hooks = {
      runsOn: (a: { model?: string }, l: { turn?: { model?: string } | null; conversation?: { model?: string } | null }) => ({
        provider: opts.provider ?? null,
        model: l.turn?.model ?? l.conversation?.model ?? a.model ?? null,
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
    return { h: new CodexHeadless(deps, hooks, { home: base, binary: bin, killGraceMs: 200 }), rec, cwd, native, agent, lineage }
  }
  const emit = (lines: string[]): string => lines.map((l) => `printf '%s\\n' '${l.replace(/'/g, `'\\''`)}'`).join('\n')
  const started = (id: string): string => emit([line({ type: 'thread.started', thread_id: id })])
  async function collect(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
    const out: ChatEvent[] = []
    for await (const e of gen) out.push(e)
    return out
  }
  const read = (s: Setup, f: string): string => readFileSync(join(s.rec, f), 'utf8')

  it('a new conversation: the id Codex minted is registered to the agent, the prompt goes on stdin, its records become chat events', async () => {
    const s = setup(`${started('abc')}\n${emit(RUN)}`, { fenced: true })
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'do it', turnToken: 'tok' }))
    expect(evs).toEqual([
      { ev: 'chat-init', turnId: 't1', folder: mungePath(s.cwd), sessionId: 'codex_abc' },
      { ev: 'chat-tool', turnId: 't1', name: 'Bash', input: '{"command":"echo ok"}' },
      { ev: 'chat-delta', turnId: 't1', text: 'Hello' },
      { ev: 'chat-delta', turnId: 't1', text: '\n\nthere' },
      { ev: 'chat-usage', turnId: 't1', outputTokens: 7 },
      { ev: 'chat-done', turnId: 't1', subtype: 'success', costUsd: null },
    ])
    expect(s.native.get(mungePath(s.cwd), 'codex_abc')?.agentId).toBe('builder')
    const argv = read(s, 'argv').split('\n')
    expect(argv.slice(0, 3)).toEqual(['exec', '--json', '--skip-git-repo-check'])
    expect(argv.filter((a) => a !== '').at(-1)).toBe('-')
    expect(argv).not.toContain('do it')
    expect(read(s, 'stdin')).toBe('do it')
    // the fence rides the launch; the role reaches the model as developer instructions
    expect(argv.some((a) => a.startsWith('permissions.silos=') && a.includes('"/home/user/other"="deny"'))).toBe(true)
    expect(argv.some((a) => a.startsWith('developer_instructions=') && a.includes('ROLE NOTE'))).toBe(true)
    expect(read(s, 'env')).toContain('SILOS_TURN=tok')
    expect(s.h.isSessionActive('codex_abc')).toBe(false)
  })

  it('a resume names Codex’s own id and must be answered with it; a fork is born under a new one, with its lineage', async () => {
    const s = setup(`${started('abc')}\n${emit(RUN)}`)
    await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'more', resume: { sessionId: 'codex_abc', mode: 'continue' } }))
    expect(read(s, 'argv').split('\n').slice(0, 3)).toEqual(['exec', 'resume', 'abc'])
    expect(read(s, 'env')).toContain('SILOS_SESSION_ID=codex_abc')

    const other = setup(`${started('zzz')}\n${emit(RUN)}`)
    const evs = await collect(
      other.h.send(other.agent, other.cwd, { turnId: 't2', agentId: 'builder', text: 'more', resume: { sessionId: 'codex_abc', mode: 'continue' } }),
    )
    expect(evs.map((e) => e.ev)).toEqual(['chat-error'])
    // Codex counts the whole thread on a resume: no usage is reported as this turn's
    expect(evs.some((e) => e.ev === 'chat-usage')).toBe(false)
    expect(other.native.get(mungePath(other.cwd), 'codex_zzz')).toBeFalsy()

    const fork = setup(`${started('new')}\n${emit(RUN)}`)
    const forked = await collect(
      fork.h.send(fork.agent, fork.cwd, { turnId: 't3', agentId: 'builder', text: 'branch', resume: { sessionId: 'codex_abc', mode: 'fork' } }),
    )
    expect(read(fork, 'argv').split('\n').slice(0, 3)).toEqual(['exec', 'fork', 'abc'])
    expect((forked[0] as Extract<ChatEvent, { ev: 'chat-init' }>).sessionId).toBe('codex_new')
    expect(fork.native.get(mungePath(fork.cwd), 'codex_new')?.agentId).toBe('builder')
    expect(fork.lineage).toEqual([[`${mungePath(fork.cwd)}/codex_new`, `${mungePath(fork.cwd)}/codex_abc`]])
  })

  it('a session id that is not an id never reaches argv: nothing is spawned', async () => {
    for (const sessionId of ['codex_--dangerously-bypass-approvals-and-sandbox', 'codex_-c', 'codex_a b', 'codex_']) {
      const s = setup(`${started('abc')}\n${emit(RUN)}`)
      for (const mode of ['continue', 'fork'] as const) {
        const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x', resume: { sessionId, mode } }))
        expect(evs.map((e) => e.ev)).toEqual(['chat-error'])
        expect(() => read(s, 'argv')).toThrow()
        expect(s.h.isSessionActive(sessionId)).toBe(false)
      }
      rmSync(base, { recursive: true, force: true })
    }
    const spec = {
      agent: { id: 'builder' },
      cwd: '/home/user/proj',
      key: 'k',
      resumeId: 'codex_--search',
      fence: null,
      provider: null,
      env: {},
    } as unknown as LaunchSpec
    expect(() => codex.console.command(spec)).toThrow(/not a Codex session id/)
  })

  it('a failed turn is an error with Codex’s reason, whatever it exits with; its retries are not', async () => {
    const failed = [
      line({ type: 'turn.started' }),
      line({ type: 'error', message: 'Reconnecting... 1/5' }),
      line({ type: 'turn.failed', error: { message: 'unexpected status 404 Not Found' } }),
    ]
    const s = setup(`${started('abc')}\n${emit(failed)}\nexit 0`)
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs.at(-1)).toEqual({ ev: 'chat-error', turnId: 't1', error: 'unexpected status 404 Not Found' })
    expect(evs.some((e) => e.ev === 'chat-done')).toBe(false)
  })

  it('a child that exits 0 without completing a turn (a fork given no prompt) is an error, never a success', async () => {
    const s = setup(`${started('abc')}\nexit 0`)
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs.map((e) => e.ev)).toEqual(['chat-init', 'chat-error'])
  })

  it('a child that dies before naming a session is an error with what it said, not a success', async () => {
    const s = setup(`echo 'Reading additional input from stdin.' >&2\necho 'Error: Not logged in. Run \`codex login\`.' >&2\nexit 1`)
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs).toEqual([{ ev: 'chat-error', turnId: 't1', error: 'Not logged in. Run `codex login`.' }])
  })

  it('a turn on a gateway carries its key in the env, never in argv; a provider Codex cannot run fails the turn before anything is spawned', async () => {
    const gateway = {
      id: 'g',
      kind: 'anthropic-compatible',
      label: 'Gateway',
      baseUrl: 'https://example.com/anthropic',
      apiKey: 'sk-secret',
      models: ['model-a'],
    } as unknown as ResolvedProvider
    const s = setup(`${started('abc')}\n${emit(RUN)}`, { provider: gateway })
    const evs = await collect(s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
    expect(evs.at(-1)).toMatchObject({ ev: 'chat-done', subtype: 'success' })
    expect(read(s, 'argv')).toContain('base_url="https://example.com/v1"')
    expect(read(s, 'argv')).not.toContain('sk-secret')
    expect(read(s, 'env')).toContain('SILOS_PROVIDER_KEY=sk-secret')
    rmSync(base, { recursive: true, force: true })
    for (const bad of [
      { ...gateway, apiKey: '' },
      { id: 'k', kind: 'harness-provider', label: 'Keyed', harness: 'codex', providerId: 'x', apiKey: 'sk-secret' },
    ] as unknown as ResolvedProvider[]) {
      const f = setup(`${started('abc')}\n${emit(RUN)}`, { provider: bad })
      const failed = await collect(f.h.send(f.agent, f.cwd, { turnId: 't1', agentId: 'builder', text: 'x' }))
      expect(failed.map((e) => e.ev)).toEqual(['chat-error'])
      expect(() => read(f, 'argv')).toThrow()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('cancel kills the child and ends the turn as cancelled', async () => {
    const s = setup(`${started('abc')}\nsleep 30`)
    const gen = s.h.send(s.agent, s.cwd, { turnId: 't1', agentId: 'builder', text: 'x' })
    const first = await gen.next()
    expect((first.value as ChatEvent).ev).toBe('chat-init')
    expect(await s.h.cancel('t1')).toBe(true)
    const rest = await collect(gen)
    expect(rest.at(-1)).toEqual({ ev: 'chat-done', turnId: 't1', subtype: 'cancelled', costUsd: null })
    expect(s.h.isSessionActive('codex_abc')).toBe(false)
  })
})

describe('the launch that runs Silos’ hook loads no project layer', () => {
  it('every folder above that holds a .codex is declared untrusted; Codex’s own home is not one', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'codex-layers-')))
    const cwd = join(root, 'repo', 'pkg', 'src')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(join(root, 'repo', '.codex'))
    mkdirSync(join(root, 'repo', 'pkg', '.codex'))
    mkdirSync(join(root, '.codex'))
    expect(projectLayers(cwd, join(root, '.codex'))).toEqual([join(root, 'repo', 'pkg'), join(root, 'repo')])
    // reached through a link: the folder under both names, and the layer above the real one
    const link = join(root, 'link')
    symlinkSync(join(root, 'repo', 'pkg', 'src'), link)
    expect(new Set(projectLayers(link, join(root, '.codex')))).toEqual(new Set([join(root, 'repo', 'pkg'), join(root, 'repo')]))
    mkdirSync(join(root, 'elsewhere', '.codex'), { recursive: true })
    symlinkSync(join(root, 'elsewhere'), join(root, 'alias'))
    expect(new Set(projectLayers(join(root, 'alias'), join(root, '.codex')))).toEqual(new Set([join(root, 'alias'), join(root, 'elsewhere')]))
    // Codex's home reached through a link is still Codex's home
    symlinkSync(join(root, '.codex'), join(root, 'elsewhere', 'home-link'))
    expect(projectLayers(root, join(root, 'elsewhere', 'home-link'))).toEqual([])
    const args = codexBirthHookArgs(cwd, join(root, '.codex'), '/usr/bin/node')
    expect(args.at(-1)).toBe(
      `projects={${JSON.stringify(join(root, 'repo', 'pkg'))}={trust_level="untrusted"},${JSON.stringify(join(root, 'repo'))}={trust_level="untrusted"}}`,
    )
    // Codex's notice for it is a dialog Silos never types into
    expect(codex.console.dialogOnScreen?.('  Folder access\n  /home/user/repo\n› 1. Open restricted\n  2. Back')).toBe('trust')
    expect(codex.console.dialogOnScreen?.('› Ask Codex to do anything')).toBeNull()
    rmSync(root, { recursive: true, force: true })
  })
})

// A console's id is Codex's to mint: its hook reports it and the neutral
// registrar (console-registrar.ts) seals it, under the rules index.ts
// gives it for Codex — every agent's sessions share one tree, so a session
// is the marker's agent's only where the reader lists it, and never when
// it was born before the console that claims it.
describe('sealing a console’s reported id', () => {
  const ID = 'codex_01a2ae9b-1260-7410-92f3-69c61aeb2822'
  function bench(createdMs: number) {
    const dir = mkdtempSync(join(tmpdir(), 'codex-reg-'))
    const births = new BirthsStore(new AgentStateStore(join(dir, 'agent-state')), { ttlMs: 0 })
    const native = new NativeStore(join(dir, 'native.json'))
    const bound: [string, string][] = []
    const cwds = new Map<string, string>()
    // where Silos launched the console (its record), whatever a marker says
    const launchedIn = { k1: '/home/user/proj' } as Record<string, string>
    const terminals = {
      listConsoles: () => [{ key: 'k1', attached: 0, createdMs }],
      consoleAgent: (k: string) => (k === 'k1' ? 'builder' : null),
      nativeIdOf: (k: string) => bound.find(([key]) => key === k)?.[1] ?? null,
      bindNativeId: (k: string, id: string) => {
        bound.push([k, id])
      },
      setConsoleAgent: () => {},
      consoleRecords: () => [],
      consoleRecord: (k: string) => ({ key: k, agentId: 'builder', harness: 'codex', createdMs, modelPick: 'model-a' }),
    }
    const pinned: string[] = []
    const registrar = new ConsoleRegistrar({
      harness: 'codex',
      births,
      native,
      terminals: terminals as never,
      mungePath,
      agentOfDb: codexConsoleOwner({ cwdOf: (id) => cwds.get(id) ?? null, launchedIn: (key) => launchedIn[key] ?? null }),
      bornAtMs: threadBornAtMs,
      pinModel: (_f, _id, model) => {
        pinned.push(model)
      },
    })
    const put = (agent: string, over: Record<string, unknown> = {}): void => {
      const d = join(dir, 'agent-state', agent, 'births')
      mkdirSync(d, { recursive: true })
      writeFileSync(
        join(d, `${ID}.json`),
        JSON.stringify({
          sessionId: ID,
          agentId: agent,
          parent: null,
          cwd: '/home/user/proj',
          source: 'startup',
          harness: 'codex',
          consoleKey: 'k1',
          at: AT,
          ...over,
        }),
      )
    }
    return { dir, native, bound, cwds, registrar, put, pinned, launchedIn }
  }
  const BORN = threadBornAtMs(ID)!

  it('reads when a thread was born off its id', () => {
    expect(new Date(BORN).toISOString().slice(0, 4)).toBe('2026')
    expect(threadBornAtMs('codex_not-a-uuid')).toBeNull()
    expect(threadBornAtMs('codex_01a2ae9b-1260-4410-92f3-69c61aeb2822')).toBeNull()
  })

  it('waits for the reader, then seals: native record, binding, the console’s model pick', async () => {
    const b = bench(0)
    b.put('builder')
    expect(await b.registrar.sweep()).toBe(0)
    // listed in another folder: still not this marker's session
    b.cwds.set(ID, '/home/user/other')
    expect(await b.registrar.sweep()).toBe(0)
    b.cwds.set(ID, '/home/user/proj')
    expect(await b.registrar.sweep()).toBe(1)
    expect(b.native.get(mungePath('/home/user/proj'), ID)?.agentId).toBe('builder')
    expect(b.bound).toEqual([['k1', ID]])
    expect(b.pinned).toEqual(['model-a'])
    rmSync(b.dir, { recursive: true, force: true })
  })

  it('a marker cannot claim a session of another folder by naming that folder', async () => {
    const b = bench(0)
    // the session lives in another project; the marker says so too, and names this agent's console
    b.cwds.set(ID, '/home/user/other')
    b.put('builder', { cwd: '/home/user/other' })
    expect(await b.registrar.sweep()).toBe(0)
    expect(b.bound).toEqual([])
    expect(b.native.get(mungePath('/home/user/other'), ID)).toBeNull()
    // nor a console Silos keeps no folder for
    b.cwds.set(ID, '/home/user/proj')
    delete b.launchedIn.k1
    b.put('builder')
    expect(await b.registrar.sweep()).toBe(0)
    rmSync(b.dir, { recursive: true, force: true })
  })

  it('refuses a session born before the console, another agent’s console, and another engine’s marker', async () => {
    for (const [createdMs, agent, over] of [
      [BORN + 60_000, 'builder', {}],
      [0, 'finance', {}],
      [0, 'builder', { harness: 'opencode' }],
    ] as const) {
      const b = bench(createdMs)
      b.cwds.set(ID, '/home/user/proj')
      b.put(agent, over)
      expect(await b.registrar.sweep()).toBe(0)
      expect(b.bound).toEqual([])
      expect(b.native.get(mungePath('/home/user/proj'), ID)).toBeNull()
      rmSync(b.dir, { recursive: true, force: true })
    }
  })
})

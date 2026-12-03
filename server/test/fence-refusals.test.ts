// fence-refusals.test.ts — Settings › Territory's «N refused in beta ›»: each
// reader records a refused call as its time and the path its own input
// named — or, for a refused skill shell injection (whose call names no
// command), the path the engine's refusal names — never the refusal text,
// the command, the pattern, contents or output; the count buckets those
// paths by project (project-scope.ts projectOfPath; no project → elsewhere).
// Generic data only.
import { describe, expect, it } from 'vitest'
import { ContextAccumulator } from '../src/harnesses/claude-code/context.js'
import { refusedSince } from '../src/fence-refusals.js'
import { projectOfPath } from '../src/project-scope.js'
import { refusedPathInText, refusedPathOf } from '../src/territory.js'

const line = (o: unknown): string => JSON.stringify(o)
const call = (id: string, name: string, input: Record<string, unknown>, ts: string, result: string, isError: boolean): string[] => [
  line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }),
  line({
    type: 'user',
    timestamp: ts,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result, ...(isError ? { is_error: true } : {}) }] },
  }),
]

describe('projectOfPath — the project a refused path lies in', () => {
  const folders = ['/home/user/acme', '/home/user/acme/web', '/home/user/beta']
  it('the outermost folder that holds it; a sibling prefix, a parent and a dotfile are no project', () => {
    expect(projectOfPath('/home/user/acme/web/src/a.ts', folders)).toBe('/home/user/acme')
    expect(projectOfPath('/home/user/beta', folders)).toBe('/home/user/beta')
    expect(projectOfPath('/home/user/acme-web/a', folders)).toBeNull()
    expect(projectOfPath('/home/user', folders)).toBeNull()
    expect(projectOfPath('/home/user/.ssh/id_ed25519', folders)).toBeNull()
  })
})

describe('refusedPathOf — the path only, never what could carry a secret', () => {
  it('a file tool its path; a search its folder; a command the first absolute path it names, without the rest', () => {
    expect(refusedPathOf('Read', { file_path: '/home/user/beta/notes.md' })).toBe('/home/user/beta/notes.md')
    expect(refusedPathOf('Grep', { pattern: 'TOKEN=', path: '/home/user/beta/' })).toBe('/home/user/beta')
    expect(refusedPathOf('read', { filePath: '/home/user/beta/a.ts' })).toBe('/home/user/beta/a.ts')
    expect(refusedPathOf('Bash', { command: 'cat /home/user/beta/.env | grep API_KEY=sk_live_123' })).toBe('/home/user/beta/.env')
    expect(refusedPathOf('Bash', { command: 'echo hello' })).toBeNull()
    expect(refusedPathOf('WebFetch', { url: 'https://example.com/x' })).toBeNull()
  })
})

describe('Claude Code: the reader records a refused call — time and path, nothing else', () => {
  it('counts whole refusal shapes on is_error results; a file quoting the phrase is no refusal; no text, command or output kept', () => {
    const acc = new ContextAccumulator()
    acc.feedLines([
      ...call(
        't1',
        'Read',
        { file_path: '/home/user/beta/secret.md' },
        '2026-11-24T09:00:00Z',
        '<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>',
        true,
      ),
      ...call(
        't2',
        'Bash',
        { command: 'cat /home/user/beta/.env | grep API_KEY=sk_live_123' },
        '2026-11-24T09:05:00Z',
        'Permission to use Bash with command cat /home/user/beta/.env | grep API_KEY=sk_live_123 has been denied.',
        true,
      ),
      // a file whose CONTENT quotes the phrase: read fine, not refused
      ...call(
        't3',
        'Read',
        { file_path: '/home/user/acme/docs.md' },
        '2026-11-24T09:06:00Z',
        'File is in a directory that is denied by your permission settings.',
        false,
      ),
      // another error: not a refusal
      ...call('t4', 'Read', { file_path: '/home/user/acme/missing.md' }, '2026-11-24T09:07:00Z', 'File does not exist.', true),
    ])
    const refused = acc.state.refused
    expect(refused).toEqual([
      { at: '2026-11-24T09:00:00Z', path: '/home/user/beta/secret.md' },
      { at: '2026-11-24T09:05:00Z', path: '/home/user/beta/.env' },
    ])
    const kept = JSON.stringify(refused)
    expect(kept).not.toContain('API_KEY')
    expect(kept).not.toContain('sk_live')
    expect(kept).not.toContain('denied')
    // what the cache keeps comes back as it was
    expect(new ContextAccumulator(acc.state).state.refused).toEqual(refused)
  })
})

describe("Claude Code: a skill's refused shell injection is counted — the path the refusal names, nothing else", () => {
  const SECRET = 'API_KEY=sk_live_123'
  const cmd = `cat /home/user/beta/notes.txt | grep ${SECRET}`
  const wrapped = (pattern: string, inner: string): string => `Shell command permission check failed for pattern "${pattern}": ${inner}`
  const denied = (c: string): string => `Permission to use Bash with command ${c} has been denied.`
  const typed = (ts: string, stderr: string): string =>
    line({ type: 'system', subtype: 'local_command', timestamp: ts, content: `<local-command-stderr>${stderr}</local-command-stderr>`, level: 'info' })
  const keepsNothingBut = (acc: ContextAccumulator): void => {
    const kept = JSON.stringify(acc.state)
    for (const s of ['sk_live', 'API_KEY', 'grep', 'denied', 'permission check', 'blocked by']) expect(kept).not.toContain(s)
    expect(acc.state.events ?? []).toEqual([])
  }

  it("a Skill result, an Agent result (a preloaded skill) and a typed load's local_command record — a multi-line fenced block too", () => {
    const acc = new ContextAccumulator()
    const fencedBlock = '```!\n' + cmd + '\n```'
    acc.feedLines([
      ...call('s1', 'Skill', { skill: 'replies' }, '2026-12-01T09:00:00Z', `<tool_use_error>${wrapped('!`' + cmd + '`', denied(cmd))}</tool_use_error>`, true),
      ...call('s2', 'Agent', { prompt: 'summarize the notes', subagent_type: 'reader' }, '2026-12-01T09:01:00Z', wrapped('!`' + cmd + '`', denied(cmd)), true),
      typed('2026-12-01T09:02:00Z', wrapped(fencedBlock, denied(cmd.replace(' | ', '\n| ')))),
    ])
    expect(acc.state.refused).toEqual([
      { at: '2026-12-01T09:00:00Z', path: '/home/user/beta/notes.txt' },
      { at: '2026-12-01T09:01:00Z', path: '/home/user/beta/notes.txt' },
      { at: '2026-12-01T09:02:00Z', path: '/home/user/beta/notes.txt' },
    ])
    keepsNothingBut(acc)
  })

  it("«blocked by a deny rule»: a Bash call keeps its input's path; wrapped, the quoted one; relative only → elsewhere (null)", () => {
    const acc = new ContextAccumulator()
    acc.feedLines([
      ...call(
        'b1',
        'Bash',
        { command: `cd /home/user/beta && grep -r ${SECRET} .` },
        '2026-12-01T10:00:00Z',
        "grep from '/home/user/beta/src' was blocked by a deny rule.",
        true,
      ),
      ...call(
        'b2',
        'Skill',
        { skill: 'scan' },
        '2026-12-01T10:01:00Z',
        wrapped(`!\`cd /home/user/beta && grep -r ${SECRET} .\``, "grep from '/home/user/beta/src' was blocked by a deny rule."),
        true,
      ),
      ...call('b3', 'Skill', { skill: 'peek' }, '2026-12-01T10:02:00Z', wrapped(`!\`cat ../beta/x ${SECRET}\``, denied(`cat ../beta/x ${SECRET}`)), true),
    ])
    expect(acc.state.refused).toEqual([
      { at: '2026-12-01T10:00:00Z', path: '/home/user/beta' },
      { at: '2026-12-01T10:01:00Z', path: '/home/user/beta/src' },
      { at: '2026-12-01T10:02:00Z', path: null },
    ])
    keepsNothingBut(acc)
  })

  it("a mode's answer, a command that ran and failed, an output quoting a refusal, other typed stderr: not the fence", () => {
    const acc = new ContextAccumulator()
    const py = `python3 -c "print(open('/home/user/beta/notes.txt').read())"`
    acc.feedLines([
      ...call('m1', 'Skill', { skill: 'a' }, '2026-12-01T11:00:00Z', wrapped('!`' + py + '`', 'This command requires approval'), true),
      ...call(
        'm2',
        'Skill',
        { skill: 'b' },
        '2026-12-01T11:01:00Z',
        wrapped('!`echo $(cat /home/user/beta/x)`', "A nested command in echo $(cat /home/user/beta/x) can't be checked"),
        true,
      ),
      ...call(
        'm3',
        'Skill',
        { skill: 'c' },
        '2026-12-01T11:02:00Z',
        'Shell command failed for pattern "!`cat /home/user/acme/missing`": [stderr] cat: /home/user/acme/missing: No such file or directory',
        true,
      ),
      ...call('m4', 'Bash', { command: 'cat /home/user/acme/log.txt' }, '2026-12-01T11:03:00Z', `Exit code 1\n${wrapped('!`' + cmd + '`', denied(cmd))}`, true),
      typed('2026-12-01T11:04:00Z', 'Unknown skill: nope'),
      typed('2026-12-01T11:05:00Z', wrapped('!`' + py + '`', 'This command requires approval')),
    ])
    expect(acc.state.refused).toBeUndefined()
  })

  it('a 600 KB text built to make a matcher backtrack is no refusal', () => {
    const acc = new ContextAccumulator()
    const huge = 'Shell command permission check failed for pattern "' + '": Permission to use Bash with command x'.repeat(15_000) + ' has been denied.'
    acc.feedLines([...call('h1', 'Skill', { skill: 'big' }, '2026-12-01T12:00:00Z', huge, true), typed('2026-12-01T12:01:00Z', huge)])
    expect(acc.state.refused).toBeUndefined()
  })
})

describe('refusedPathInText — the path a refusal names, capped', () => {
  it('the quoted path; else the first absolute path of the echoed command; none or too long → null', () => {
    expect(refusedPathInText("grep from '/home/user/beta/src/' was blocked by a deny rule.")).toBe('/home/user/beta/src')
    expect(refusedPathInText('Permission to use Bash with command cp /home/user/beta/a.env /home/user/acme/b has been denied.')).toBe('/home/user/beta/a.env')
    expect(refusedPathInText('Permission to use Bash with command tmux -V has been denied.')).toBeNull()
    expect(refusedPathInText('Permission to use Bash with command cat ../beta/x has been denied.')).toBeNull()
    expect(refusedPathInText(`Permission to use Bash with command cat /home/user/beta/${'a'.repeat(600)} has been denied.`)).toBeNull()
    expect(refusedPathInText(`grep from '/home/user/${'b'.repeat(600)}' was blocked by a deny rule.`)).toBeNull()
  })
})

describe('refusedSince — per agent, per project, today only', () => {
  const agents = [
    { id: 'builder', folder: '/home/user/acme' },
    { id: 'maker', folder: '/home/user/beta' },
    { id: 'old', folder: '/home/user/gone', archived: true },
  ]
  const ctx: Record<string, { refused: { at: string; path: string | null }[] }> = {
    'f/s1': {
      refused: [
        { at: '2026-11-24T09:00:00Z', path: '/home/user/beta/a' },
        { at: '2026-11-24T10:00:00Z', path: '/home/user/beta/b' },
        { at: '2026-11-23T10:00:00Z', path: '/home/user/beta/yesterday' },
        { at: '2026-11-24T11:00:00Z', path: '/home/user/.aws/credentials' },
        { at: '2026-11-24T11:30:00Z', path: null },
        // an archived agent's folder is no project any more
        { at: '2026-11-24T11:40:00Z', path: '/home/user/gone/x' },
      ],
    },
    'f/s2': { refused: [{ at: '2026-11-24T12:00:00Z', path: '/home/user/beta/c' }] },
    'f/s3': { refused: [{ at: '2026-11-24T12:00:00Z', path: '/home/user/acme/x' }] },
  }
  const sessions = [
    { folder: 'f', id: 's1', agentId: 'builder' },
    { folder: 'f', id: 's2', agentId: 'builder' },
    { folder: 'f', id: 's3', agentId: 'maker' },
    { folder: 'f', id: 's4', agentId: null },
  ]
  const since = Date.parse('2026-11-24T00:00:00Z')
  const read = refusedSince(sessions, (f, i) => ctx[`${f}/${i}`] ?? null, agents, since)

  it("counts each agent's refusals since the start of the day, bucketed by the project the path lies in", () => {
    const builder = read.find((a) => a.agentId === 'builder')!
    expect(builder.total).toBe(6)
    expect(builder.buckets.map((b) => [b.project, b.count])).toEqual([
      ['/home/user/beta', 3],
      [null, 3],
    ])
    // the door: the conversations where it happened, newest first
    expect(builder.buckets[0]!.conversations.map((c) => [c.id, c.count])).toEqual([
      ['s2', 1],
      ['s1', 2],
    ])
    expect(read.find((a) => a.agentId === 'maker')!.buckets).toEqual([
      { project: '/home/user/acme', count: 1, conversations: [{ folder: 'f', id: 's3', count: 1, lastAt: '2026-11-24T12:00:00Z' }] },
    ])
  })
  it('an agent with nothing refused today is absent', () => {
    expect(refusedSince(sessions, (f, i) => ctx[`${f}/${i}`] ?? null, agents, Date.parse('2026-11-25T00:00:00Z'))).toEqual([])
  })
})

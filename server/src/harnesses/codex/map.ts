// harnesses/codex/map — pure mapping from a Codex rollout file (JSONL: one
// `{ timestamp, ordinal, type, payload }` per line, the first a
// `session_meta`) to the records the Silos UI consumes: SessionMeta,
// TranscriptTurn[], SessionContext. No I/O. Verified against codex-cli
// 0.180.0 (`codex exec --json`: a turn with shell calls, a resumed turn, a
// failed one, a cancelled one); same caps as claude-code/parser.ts so a
// Codex turn weighs what a Claude one does.
//
// The conversation is read from the `event_msg` records — Codex's own
// account of what happened (`item_completed`: UserMessage, AgentMessage,
// CommandExecution…; `task_started` / `task_complete` / `turn_aborted`) —
// not from the `response_item` records, which also carry what Codex itself
// injects for the model (skills, permissions, the environment).

import type { SessionContext, SessionMeta, ToolUseDetail, TranscriptTurn } from '../../types.js'

const TEXT_CAP = 8000
const THINKING_CAP = 4000
const TOOL_IO_CAP = 2000
const TITLE_CAP = 80
const FILES_CAP = 200
const EVENTS_CAP = 50

/** The id prefix Silos gives every Codex session (index.ts ownsId). Codex
 *  mints its own thread id (a UUID); the prefix exists on Silos' side only. */
export const ID_PREFIX = 'codex_'
export const silosIdOf = (threadId: string): string => (threadId.startsWith(ID_PREFIX) ? threadId : `${ID_PREFIX}${threadId}`)
const THREAD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
/** Codex's own id of a session Silos knows: what `codex resume <id>` takes.
 *  It goes into argv, so it is an id and nothing else — one that starts
 *  with `-` would be read by Codex as an option. Throws on any other shape. */
export function threadIdOf(silosId: string): string {
  const id = silosId.startsWith(ID_PREFIX) ? silosId.slice(ID_PREFIX.length) : silosId
  if (!THREAD_ID_RE.test(id)) throw new Error('not a Codex session id')
  return id
}

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export interface CodexRecord {
  type: string
  timestamp: string | null
  payload: Rec
}
export interface CodexSession {
  /** the `session_meta` payload */
  header: { id: string; cwd: string; timestamp: string | null }
  records: CodexRecord[]
}

/** Parse a rollout file's text. `null`: no readable `session_meta` (not a
 *  session). A line that is not JSON is skipped — Codex may be mid-write. */
export function parseSession(text: string): CodexSession | null {
  const records: CodexRecord[] = []
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      const o = JSON.parse(line) as unknown
      const r = rec(o)
      if (typeof r.type === 'string') records.push({ type: r.type, timestamp: str(r.timestamp), payload: rec(r.payload) })
    } catch {
      /* a torn last line */
    }
  }
  const first = records[0]
  if (!first || first.type !== 'session_meta') return null
  const id = str(first.payload.id),
    cwd = str(first.payload.cwd)
  if (!id || !cwd) return null
  return { header: { id, cwd, timestamp: str(first.payload.timestamp) ?? first.timestamp }, records }
}

/** The text of an item's `content` (`[{ type, text }]`). */
function contentText(item: Rec): string {
  const c = item.content
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return typeof item.text === 'string' ? item.text : ''
  return c
    .flatMap((b) => {
      const t = rec(b).text
      return typeof t === 'string' ? [t] : []
    })
    .join('\n')
}

/** What a refused command's output is (the kernel sandbox said no). */
export const SANDBOX_REFUSAL = 'Command denied by sandbox'

/** One finished item that is not a message → the tool use it stands for. */
function toolOf(item: Rec): ToolUseDetail {
  if (item.type === 'CommandExecution') {
    const argv = Array.isArray(item.command) ? item.command.filter((a): a is string => typeof a === 'string') : []
    // `/bin/bash -lc '<command>'`: the command is what the model asked for
    const command = argv.length >= 3 && /sh$/.test(argv[0]!) ? argv[argv.length - 1]! : argv.join(' ') || (str(item.command) ?? '')
    const use: ToolUseDetail = {
      name: 'Bash',
      skill: null,
      input: JSON.stringify({ command }).slice(0, TOOL_IO_CAP),
      result: (str(item.aggregated_output) ?? '').slice(0, TOOL_IO_CAP),
    }
    if (typeof item.exit_code === 'number' && item.exit_code !== 0) use.isError = true
    return use
  }
  const { id: _id, type, ...rest } = item
  const use: ToolUseDetail = { name: str(type) ?? '?', skill: null, input: JSON.stringify(rest).slice(0, TOOL_IO_CAP), result: null }
  if (item.status === 'failed') use.isError = true
  return use
}

type Step =
  | { kind: 'user'; text: string; ts: string | null }
  | { kind: 'assistant'; text: string; ts: string | null }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; item: Rec; ts: string | null }
  | { kind: 'start'; ts: string | null }
  | { kind: 'end'; error: string | null; ts: string | null }
  | { kind: 'compact'; ts: string | null }
  | { kind: 'usage'; model: string | null; usage: Rec }
  | { kind: 'context'; input: number }
  | { kind: 'model'; model: string; ts: string | null }

/** The records Silos reads, in order, as what each one means. */
function stepsOf(s: CodexSession): Step[] {
  const out: Step[] = []
  for (const r of s.records) {
    const p = r.payload
    if (r.type === 'compacted') {
      out.push({ kind: 'compact', ts: r.timestamp })
      continue
    }
    if (r.type === 'turn_context') {
      const m = str(p.model)
      if (m) out.push({ kind: 'model', model: m, ts: r.timestamp })
      continue
    }
    if (r.type === 'token_usage_record') {
      out.push({ kind: 'usage', model: str(p.model), usage: rec(p.usage) })
      continue
    }
    if (r.type !== 'event_msg') continue
    switch (p.type) {
      case 'task_started':
        out.push({ kind: 'start', ts: r.timestamp })
        break
      case 'task_complete':
        out.push({ kind: 'end', error: str(rec(p.error).message), ts: r.timestamp })
        break
      case 'turn_aborted':
        out.push({ kind: 'end', error: null, ts: r.timestamp })
        break
      case 'token_count':
        out.push({ kind: 'context', input: num(rec(rec(p.info).last_token_usage).input_tokens) })
        break
      case 'item_completed': {
        const item = rec(p.item)
        if (item.type === 'UserMessage') out.push({ kind: 'user', text: contentText(item), ts: r.timestamp })
        else if (item.type === 'AgentMessage') out.push({ kind: 'assistant', text: contentText(item), ts: r.timestamp })
        else if (item.type === 'Reasoning')
          out.push({
            kind: 'thinking',
            text: contentText(item) || (Array.isArray(item.summary) ? item.summary.filter((x) => typeof x === 'string').join('\n') : ''),
          })
        else if (typeof item.type === 'string') out.push({ kind: 'tool', item, ts: r.timestamp })
        break
      }
      default:
        break
    }
  }
  return out
}

export function turnsOf(s: CodexSession): TranscriptTurn[] {
  const turns: TranscriptTurn[] = []
  let tools: ToolUseDetail[] = []
  let thinking = ''
  let out = 0
  let ts: string | null = null
  const assistant = (text: string, at: string | null): TranscriptTurn => {
    const turn: TranscriptTurn = { index: turns.length, role: 'assistant', text: text.slice(0, TEXT_CAP), tools: tools.map((t) => t.name), ts: at ?? ts }
    if (thinking) turn.thinking = thinking.slice(0, THINKING_CAP)
    if (tools.length) turn.toolUses = tools
    turn.outputTokens = out
    turn.turnEnded = false
    tools = []
    thinking = ''
    out = 0
    ts = null
    turns.push(turn)
    return turn
  }
  // tools and thinking that no message followed still happened
  const flush = (): void => {
    if (tools.length || thinking) assistant('', null)
  }
  for (const st of stepsOf(s)) {
    switch (st.kind) {
      case 'compact':
        flush()
        turns.push({ index: turns.length, role: 'assistant', text: '', tools: [], ts: st.ts, compact: true })
        break
      case 'user':
        flush()
        turns.push({ index: turns.length, role: 'user', text: st.text.slice(0, TEXT_CAP), tools: [], ts: st.ts })
        break
      case 'thinking':
        thinking = thinking ? `${thinking}\n\n${st.text}` : st.text
        break
      case 'tool':
        tools.push(toolOf(st.item))
        ts ??= st.ts
        break
      case 'usage':
        out += num(st.usage.output_tokens)
        break
      case 'assistant':
        assistant(st.text, st.ts)
        break
      case 'end': {
        flush()
        let last = turns.at(-1)
        if (st.error !== null) {
          // the provider refused or failed: the same system band a Claude warning gets
          last = assistant(st.error, st.ts)
          last.synthetic = true
        }
        if (last?.role === 'assistant') {
          last.turnEnded = true
          last.outputTokens = (last.outputTokens ?? 0) + out
          out = 0
        }
        break
      }
      default:
        break
    }
  }
  flush()
  return turns
}

export function metaOf(s: CodexSession, file: { mtime: number; size: number }, folder: string, harness: string): SessionMeta {
  const steps = stepsOf(s)
  const users = steps.filter((x) => x.kind === 'user')
  const first = users[0]?.kind === 'user' ? (users[0].text.trim().split('\n')[0] ?? '') : ''
  const meta: SessionMeta = {
    id: silosIdOf(s.header.id),
    folder,
    title: (first || '(untitled)').slice(0, TITLE_CAP),
    skills: [],
    cwd: s.header.cwd,
    mtime: file.mtime,
    size: file.size,
    turnCount: users.length,
    harness,
  }
  const started = Date.parse(s.header.timestamp ?? '')
  if (Number.isFinite(started)) meta.startedAt = started
  let open = false
  for (const st of steps) {
    if (st.kind === 'model') meta.model = st.model
    else if (st.kind === 'context') {
      if (st.input > 0) meta.contextTokens = st.input
    } else if (st.kind === 'start') open = true
    else if (st.kind === 'end') open = false
    else if (st.kind === 'user') meta.lastRole = 'user'
    else if (st.kind === 'assistant' || st.kind === 'tool') meta.lastRole = 'assistant'
  }
  if (meta.lastRole !== undefined) meta.turnOpen = open
  return meta
}

/** A path the model's command read, as Codex parsed it (`parsed_cmd`),
 *  absolute against the command's own cwd (`file://…`). */
function readsOf(item: Rec): string[] {
  const cwd = (str(item.cwd) ?? '').replace(/^file:\/\//, '').replace(/\/+$/, '')
  if (!Array.isArray(item.parsed_cmd)) return []
  return item.parsed_cmd.flatMap((c) => {
    const p = rec(c)
    const path = str(p.path)
    if (p.type !== 'read' || !path) return []
    return [path.startsWith('/') || cwd === '' ? path : `${cwd}/${path}`]
  })
}

export function contextOf(s: CodexSession): SessionContext {
  type FileRow = SessionContext['files'][number]
  const files = new Map<string, FileRow>()
  const tools = new Map<string, SessionContext['tools'][number]>()
  const byModel = new Map<string, NonNullable<SessionContext['cost']>['byModel'][number]>()
  const events: SessionContext['events'] = []
  const refused: NonNullable<SessionContext['refused']> = []
  let model: string | null = null
  for (const st of stepsOf(s)) {
    if (st.kind === 'compact') events.push({ ts: st.ts ?? '', kind: 'compact', text: 'Context compacted' })
    else if (st.kind === 'model') {
      if (model !== null && model !== st.model) events.push({ ts: st.ts ?? '', kind: 'model', text: `Model: ${st.model}` })
      model = st.model
    } else if (st.kind === 'usage') {
      const name = st.model ?? model
      if (!name) continue
      const row = byModel.get(name) ?? { model: name, usd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }
      const cached = num(st.usage.cached_input_tokens)
      // Codex's input_tokens counts the cached ones too
      row.inputTokens += Math.max(0, num(st.usage.input_tokens) - cached)
      row.outputTokens += num(st.usage.output_tokens)
      row.cacheReadTokens += cached
      row.cacheCreationTokens += num(st.usage.cache_write_input_tokens)
      byModel.set(name, row)
    } else if (st.kind === 'tool') {
      const use = toolOf(st.item)
      const t = tools.get(use.name) ?? { name: use.name, server: null, count: 0 }
      t.count += 1
      tools.set(use.name, t)
      if (st.item.type !== 'CommandExecution') continue
      const reads = readsOf(st.item)
      if (st.item.status === 'failed' && str(st.item.aggregated_output) === SANDBOX_REFUSAL) refused.push({ at: st.ts ?? '', path: reads[0] ?? null })
      for (const path of reads) {
        if (!files.has(path) && files.size >= FILES_CAP) continue
        const f = files.get(path) ?? { path, edits: 0, writes: 0, reads: 0, sent: 0, disk: 0 }
        f.reads += 1
        files.set(path, f)
      }
    }
  }
  const list = [...byModel.values()]
  return {
    plan: null,
    agents: [],
    pending: null,
    links: { prs: [], artifacts: [], worktree: null },
    events: events.slice(-EVENTS_CAP),
    files: [...files.values()],
    tools: [...tools.values()],
    flags: { remote: false, permissionMode: null, gitBranch: null, effort: null, model },
    waiting: null,
    // Codex records tokens, never a price: the models are named as unpriced
    cost: list.length > 0 ? { totalUsd: 0, unknownModels: true, unpricedModels: list.map((r) => r.model), byModel: list } : null,
    documents: [],
    fileHistory: [],
    ...(refused.length > 0 ? { refused } : {}),
  }
}

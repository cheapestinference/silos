// harnesses/pi-coding-agent/map — pure mapping from a Pi session file
// (JSONL, format version 3: a `session` header line, then entries linked by
// id/parentId into a tree) to the records the Silos UI consumes: SessionMeta,
// TranscriptTurn[], SessionContext. No I/O. Verified against Pi 1.11.0
// (`pi --mode json`, a tool call and a resumed turn); same caps as
// claude-code/parser.ts so a Pi turn weighs what a Claude one does.
//
// The conversation is the ACTIVE BRANCH: the path from the last entry of the
// file back to its root. Pi appends, so the newest line is on the branch the
// person is on; entries of an abandoned branch stay in the file and are not
// part of what the model sees.

import type { SessionContext, SessionMeta, ToolUseDetail, TranscriptTurn } from '../../types.js'

const TEXT_CAP = 8000
const THINKING_CAP = 4000
const TOOL_IO_CAP = 2000
const TITLE_CAP = 80
const FILES_CAP = 200
const EVENTS_CAP = 50

/** The id prefix Silos gives every Pi session (index.ts ownsId). A session
 *  Silos started carries it in Pi's own header (`--session-id`); one started
 *  by hand has Pi's bare UUID and gets the prefix on Silos' side only. */
export const ID_PREFIX = 'pi_'
export const silosIdOf = (headerId: string): string => (headerId.startsWith(ID_PREFIX) ? headerId : `${ID_PREFIX}${headerId}`)

interface Block {
  type?: string
  text?: string
  thinking?: string
  id?: string
  name?: string
  arguments?: unknown
}
interface Usage {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  cost?: { total?: number }
}
interface Message {
  role?: string
  content?: string | Block[]
  provider?: string
  model?: string
  usage?: Usage
  stopReason?: string
  errorMessage?: string
  toolCallId?: string
  isError?: boolean
}
export interface PiEntry {
  type: string
  id?: string
  parentId?: string | null
  timestamp?: string
  message?: Message
  // header
  cwd?: string
  parentSession?: string
  // session_info, model_change, compaction
  name?: string
  provider?: string
  modelId?: string
}

export interface PiSession {
  header: PiEntry & { id: string; cwd: string }
  /** the active branch, root first */
  branch: PiEntry[]
}

/** Parse a session file's text. `null`: no readable header (not a session).
 *  A line that is not JSON is skipped — Pi may be mid-write on the last one. */
export function parseSession(text: string): PiSession | null {
  const entries: PiEntry[] = []
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      const e = JSON.parse(line) as PiEntry
      if (e && typeof e === 'object' && typeof e.type === 'string') entries.push(e)
    } catch {
      /* a torn last line */
    }
  }
  const header = entries[0]
  if (!header || header.type !== 'session' || typeof header.id !== 'string' || typeof header.cwd !== 'string') return null
  const byId = new Map<string, PiEntry>()
  for (const e of entries.slice(1)) if (typeof e.id === 'string') byId.set(e.id, e)
  const branch: PiEntry[] = []
  const seen = new Set<string>()
  let at: PiEntry | undefined = entries.length > 1 ? entries[entries.length - 1] : undefined
  while (at && typeof at.id === 'string' && !seen.has(at.id)) {
    seen.add(at.id)
    branch.push(at)
    at = typeof at.parentId === 'string' ? byId.get(at.parentId) : undefined
  }
  branch.reverse()
  return { header: header as PiSession['header'], branch }
}

const blocksOf = (m: Message): Block[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m.content) ? m.content : [])
const textOf = (m: Message): string =>
  blocksOf(m)
    .flatMap((b) => (b.type === 'text' && typeof b.text === 'string' ? [b.text] : []))
    .join('\n')
const modelOf = (m: Message): string | null => (m.model ? (m.provider ? `${m.provider}/${m.model}` : m.model) : null)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
/** Did this assistant message end its turn? `toolUse` means more is coming. */
const ended = (m: Message): boolean => m.stopReason !== undefined && m.stopReason !== 'toolUse'

const messagesOf = (s: PiSession): { entry: PiEntry; message: Message }[] =>
  s.branch.flatMap((e) => (e.type === 'message' && e.message && typeof e.message === 'object' ? [{ entry: e, message: e.message }] : []))

export function metaOf(s: PiSession, file: { mtime: number; size: number }, folder: string, harness: string): SessionMeta {
  const msgs = messagesOf(s)
  const users = msgs.filter((m) => m.message.role === 'user')
  const named = s.branch.filter((e) => e.type === 'session_info' && typeof e.name === 'string' && e.name).at(-1)?.name
  const first = users[0] ? (textOf(users[0].message).trim().split('\n')[0] ?? '') : ''
  const meta: SessionMeta = {
    id: silosIdOf(s.header.id),
    folder,
    title: (named || first || '(untitled)').slice(0, TITLE_CAP),
    skills: [],
    cwd: s.header.cwd,
    mtime: file.mtime,
    size: file.size,
    turnCount: users.length,
    harness,
  }
  const started = Date.parse(s.header.timestamp ?? '')
  if (Number.isFinite(started)) meta.startedAt = started
  const lastAssistant = msgs.filter((m) => m.message.role === 'assistant').at(-1)
  if (lastAssistant) {
    const model = modelOf(lastAssistant.message)
    if (model) meta.model = model
    const u = lastAssistant.message.usage ?? {}
    meta.contextTokens = num(u.input) + num(u.cacheRead) + num(u.cacheWrite)
  }
  const ender = msgs
    .filter((m) => m.message.role === 'assistant' && ended(m.message) && m.message.stopReason !== 'error' && m.message.stopReason !== 'aborted')
    .at(-1)
  const endedAt = Date.parse(ender?.entry.timestamp ?? '')
  if (Number.isFinite(endedAt)) meta.turnEndedAt = endedAt
  const last = msgs.filter((m) => m.message.role !== 'system').at(-1)
  if (last) {
    // a tool result belongs to the assistant's side of the turn
    meta.lastRole = last.message.role === 'user' ? 'user' : 'assistant'
    // a user message or a tool result waits for the model; an assistant
    // message that asked for a tool waits for its result
    meta.turnOpen = last.message.role === 'assistant' ? !ended(last.message) : true
  }
  return meta
}

export function turnsOf(s: PiSession): TranscriptTurn[] {
  const results = new Map<string, Message>()
  for (const { message } of messagesOf(s)) if (message.role === 'toolResult' && message.toolCallId) results.set(message.toolCallId, message)
  const turns: TranscriptTurn[] = []
  for (const e of s.branch) {
    const ts = e.timestamp ?? null
    if (e.type === 'compaction') {
      turns.push({ index: turns.length, role: 'assistant', text: '', tools: [], ts, compact: true })
      continue
    }
    const m = e.type === 'message' ? e.message : undefined
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue
    const blocks = blocksOf(m)
    const turn: TranscriptTurn = { index: turns.length, role: m.role, text: textOf(m).slice(0, TEXT_CAP), tools: [], ts }
    if (m.role === 'assistant') {
      const thinking = blocks
        .flatMap((b) => (b.type === 'thinking' && typeof b.thinking === 'string' ? [b.thinking] : []))
        .join('\n\n')
        .slice(0, THINKING_CAP)
      if (thinking) turn.thinking = thinking
      const toolUses: ToolUseDetail[] = blocks.flatMap((b) => {
        if (b.type !== 'toolCall' || typeof b.name !== 'string') return []
        const r = b.id ? results.get(b.id) : undefined
        const use: ToolUseDetail = {
          name: b.name,
          skill: null,
          input: JSON.stringify(b.arguments ?? {}).slice(0, TOOL_IO_CAP),
          result: r ? textOf(r).slice(0, TOOL_IO_CAP) : null,
        }
        if (r?.isError) use.isError = true
        return [use]
      })
      if (toolUses.length) {
        turn.toolUses = toolUses
        turn.tools = toolUses.map((t) => t.name)
      }
      turn.outputTokens = num(m.usage?.output)
      turn.turnEnded = ended(m)
      if (m.stopReason === 'error') {
        // the provider refused or failed: the same system band a Claude warning gets
        if (turn.text === '') turn.text = (m.errorMessage ?? 'error').slice(0, TEXT_CAP)
        turn.synthetic = true
      }
    }
    turns.push(turn)
  }
  return turns
}

/** What the fence extension answers a refused call with (extension.ts FENCE_REFUSAL — change both together). */
export const FENCE_REFUSAL = 'Denied by the Silos territory fence'

export function contextOf(s: PiSession): SessionContext {
  type FileRow = SessionContext['files'][number]
  const files = new Map<string, FileRow>()
  const tools = new Map<string, SessionContext['tools'][number]>()
  const byModel = new Map<string, NonNullable<SessionContext['cost']>['byModel'][number]>()
  const events: SessionContext['events'] = []
  const refused: NonNullable<SessionContext['refused']> = []
  const calls = new Map<string, { path: string | null }>()
  let model: string | null = null
  let allZero = true
  for (const e of s.branch) {
    if (e.type === 'compaction') events.push({ ts: e.timestamp ?? '', kind: 'compact', text: 'Context compacted' })
    const m = e.type === 'message' ? e.message : undefined
    if (!m) continue
    if (m.role === 'toolResult') {
      const call = m.toolCallId ? calls.get(m.toolCallId) : undefined
      if (m.isError && call && textOf(m).startsWith(FENCE_REFUSAL)) refused.push({ at: e.timestamp ?? '', path: call.path })
      continue
    }
    if (m.role !== 'assistant') continue
    const name = modelOf(m)
    if (name) {
      if (model !== null && model !== name) events.push({ ts: e.timestamp ?? '', kind: 'model', text: `Model: ${name}` })
      model = name
      const u = m.usage ?? {}
      const row = byModel.get(name) ?? { model: name, usd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }
      row.usd += num(u.cost?.total)
      row.inputTokens += num(u.input)
      row.outputTokens += num(u.output)
      row.cacheReadTokens += num(u.cacheRead)
      row.cacheCreationTokens += num(u.cacheWrite)
      if (num(u.cost?.total) !== 0) allZero = false
      byModel.set(name, row)
    }
    for (const b of blocksOf(m)) {
      if (b.type !== 'toolCall' || typeof b.name !== 'string') continue
      const t = tools.get(b.name) ?? { name: b.name, server: null, count: 0 }
      t.count += 1
      tools.set(b.name, t)
      const args = (b.arguments ?? {}) as { path?: unknown }
      const path = typeof args.path === 'string' ? args.path : null
      if (b.id) calls.set(b.id, { path })
      if (path === null || (!files.has(path) && files.size >= FILES_CAP)) continue
      const f = files.get(path) ?? { path, edits: 0, writes: 0, reads: 0, sent: 0, disk: 0 }
      if (b.name === 'read') f.reads += 1
      else if (b.name === 'edit') f.edits += 1
      else if (b.name === 'write') f.writes += 1
      else continue
      files.set(path, f)
    }
  }
  const list = [...byModel.values()]
  let cost: SessionContext['cost'] = null
  if (list.length > 0) {
    cost = { totalUsd: list.reduce((n, r) => n + r.usd, 0), unknownModels: false, byModel: list }
    // Pi prices a model from its own table; a subscription login reports $0
    if (allZero) cost.planPriced = true
  }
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
    cost,
    documents: [],
    fileHistory: [],
    ...(refused.length > 0 ? { refused } : {}),
  }
}

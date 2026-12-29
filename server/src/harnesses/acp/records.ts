// harnesses/acp/records — the conversation as SILOS keeps it. An ACP agent's
// own session store is its own business (each one's format, some none at
// all), so Silos writes what passed through it: one JSONL file per
// conversation under `<dataDir>/added-engines/<engine>/<id>.jsonl` —
//   {type:'session', id, engine, cwd, at}          the header, once
//   {type:'agent-session', agentSessionId, at}     the agent's own session id (the newest wins)
//   {type:'user', text, at}                        a turn opens
//   {type:'assistant', at, text, thinking?, tools, stop, error?}  the turn closed
// A user record with no assistant after it is a turn still open (or one its
// process died in). Read here into Silos' meta, turns and context.

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { SessionContext, SessionMeta, ToolUseDetail, TranscriptTurn } from '../../types.js'

export const ID_PREFIX = 'acp_'
/** `acp_<engine>_<uuid>` — the engine's own ids start with its name. */
export const idPrefixOf = (engine: string): string => `${ID_PREFIX}${engine}_`

export interface ToolRec {
  id: string
  name: string
  kind?: string
  input?: string
  result?: string
  isError?: boolean
  paths?: string[]
}
export type AcpRecord =
  | { type: 'session'; id: string; engine: string; cwd: string; at: string }
  | { type: 'agent-session'; agentSessionId: string; at: string }
  | { type: 'user'; text: string; at: string }
  | { type: 'assistant'; at: string; text: string; thinking?: string; tools: ToolRec[]; stop: string; error?: string }
export interface AcpSession {
  header: Extract<AcpRecord, { type: 'session' }>
  records: AcpRecord[]
}

const TITLE_CAP = 120
const TEXT_CAP = 200_000
const IO_CAP = 20_000
const FILES_CAP = 500

export function appendRecord(file: string, rec: AcpRecord): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  appendFileSync(file, `${JSON.stringify(rec)}\n`, { mode: 0o600 })
}

/** `null`: no readable header. A torn last line is skipped. */
export function parseSession(text: string): AcpSession | null {
  const records: AcpRecord[] = []
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      const r = JSON.parse(line) as AcpRecord
      if (r && typeof r === 'object' && typeof r.type === 'string') records.push(r)
    } catch {
      /* mid-write */
    }
  }
  const header = records[0]
  if (!header || header.type !== 'session' || typeof header.id !== 'string' || typeof header.cwd !== 'string') return null
  return { header, records: records.slice(1) }
}

/** The agent's own id for this conversation, when it gave one. */
export function agentSessionOf(s: AcpSession): string | null {
  const r = s.records.filter((x): x is Extract<AcpRecord, { type: 'agent-session' }> => x.type === 'agent-session').at(-1)
  return r?.agentSessionId ?? null
}

/** A stop that ended the turn by itself (never a cancel or a failure). */
const completed = (stop: string): boolean => stop !== 'cancelled' && stop !== 'error'

export function metaOf(s: AcpSession, file: { mtime: number; size: number }, folder: string, harness: string): SessionMeta {
  const users = s.records.filter((r): r is Extract<AcpRecord, { type: 'user' }> => r.type === 'user')
  const first = users[0]?.text.trim().split('\n')[0] ?? ''
  const meta: SessionMeta = {
    id: s.header.id,
    folder,
    title: (first || '(untitled)').slice(0, TITLE_CAP),
    skills: [],
    cwd: s.header.cwd,
    mtime: file.mtime,
    size: file.size,
    turnCount: users.length,
    harness,
  }
  const started = Date.parse(s.header.at)
  if (Number.isFinite(started)) meta.startedAt = started
  const turns = s.records.filter((r) => r.type === 'user' || r.type === 'assistant')
  const last = turns.at(-1)
  if (last) {
    meta.lastRole = last.type === 'user' ? 'user' : 'assistant'
    meta.turnOpen = last.type === 'user'
  }
  const ender = s.records.filter((r): r is Extract<AcpRecord, { type: 'assistant' }> => r.type === 'assistant' && completed(r.stop)).at(-1)
  const endedAt = Date.parse(ender?.at ?? '')
  if (Number.isFinite(endedAt)) meta.turnEndedAt = endedAt
  return meta
}

export function turnsOf(s: AcpSession): TranscriptTurn[] {
  const turns: TranscriptTurn[] = []
  for (const r of s.records) {
    if (r.type === 'user') turns.push({ index: turns.length, role: 'user', text: r.text.slice(0, TEXT_CAP), tools: [], ts: r.at })
    if (r.type !== 'assistant') continue
    const turn: TranscriptTurn = { index: turns.length, role: 'assistant', text: r.text.slice(0, TEXT_CAP), tools: [], ts: r.at, turnEnded: true }
    if (r.thinking) turn.thinking = r.thinking.slice(0, TEXT_CAP)
    const uses: ToolUseDetail[] = r.tools.map((t) => ({
      name: t.name,
      skill: null,
      input: (t.input ?? '').slice(0, IO_CAP),
      result: t.result !== undefined ? t.result.slice(0, IO_CAP) : null,
      ...(t.isError ? { isError: true } : {}),
    }))
    if (uses.length > 0) {
      turn.toolUses = uses
      turn.tools = uses.map((u) => u.name)
    }
    if (r.stop === 'error') {
      // the agent refused or failed: the same system band another engine's failure gets
      if (turn.text === '') turn.text = (r.error ?? 'error').slice(0, TEXT_CAP)
      turn.synthetic = true
    }
    turns.push(turn)
  }
  return turns
}

export function contextOf(s: AcpSession): SessionContext {
  type FileRow = SessionContext['files'][number]
  const files = new Map<string, FileRow>()
  const tools = new Map<string, SessionContext['tools'][number]>()
  for (const r of s.records) {
    if (r.type !== 'assistant') continue
    for (const t of r.tools) {
      const row = tools.get(t.name) ?? { name: t.name, server: null, count: 0 }
      row.count += 1
      tools.set(t.name, row)
      for (const path of t.paths ?? []) {
        if (!files.has(path) && files.size >= FILES_CAP) continue
        const f = files.get(path) ?? { path, edits: 0, writes: 0, reads: 0, sent: 0, disk: 0 }
        if (t.kind === 'read' || t.kind === 'search') f.reads += 1
        else if (t.kind === 'edit' || t.kind === 'delete' || t.kind === 'move') f.edits += 1
        else continue
        files.set(path, f)
      }
    }
  }
  return {
    plan: null,
    agents: [],
    pending: null,
    links: { prs: [], artifacts: [], worktree: null },
    events: [],
    files: [...files.values()],
    tools: [...tools.values()],
    flags: { remote: false, permissionMode: null, gitBranch: null, effort: null, model: null },
    waiting: null,
    cost: null,
    documents: [],
    fileHistory: [],
  }
}

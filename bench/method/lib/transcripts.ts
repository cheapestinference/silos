// transcripts.ts — the run's metrics read from Claude Code's own
// transcripts, the same way for every arm: `<configDir>/projects/<munged
// cwd>*/` (the run dir's project, and any worktree of it beside it), each
// session's JSONL plus its `subagents/*.jsonl`. Read in place; nothing of
// them is copied into the run JSON except counts, models and the excerpts
// the caller asks for (passed through `redact`).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { addTokens, usdOf, zeroTokens, type Tokens } from './pricing.ts'

/** Claude Code keeps this many chars of a munged cwd, then appends `-<hash>`. */
const MUNGE_MAX = 200

/** Claude Code's project dir name for a cwd: every non-alphanumeric → '-';
 *  past 200 chars, the first 200 plus `-` and a base-36 djb2 hash of the cwd.
 *  Gate B's B-inline probe (nested one level deeper than Gate A's) wrote to
 *  a truncated dir and the rig read no session at all. */
export function mungePath(cwd: string): string {
  const s = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  if (s.length <= MUNGE_MAX) return s
  let h = 0
  for (let i = 0; i < cwd.length; i++) h = ((h << 5) - h + cwd.charCodeAt(i)) | 0
  return `${s.slice(0, MUNGE_MAX)}-${Math.abs(h).toString(36)}`
}

/** Is `dir` (a name under `<configDir>/projects`) the cwd's own, or a path
 *  under it (a worktree beside it)? A long path's names keep only its first
 *  200 chars, so those are what a truncated name is matched on. */
export function isProjectDir(dir: string, cwd: string): boolean {
  const s = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  if (dir === s || dir.startsWith(`${s}-`)) return true
  return s.length >= MUNGE_MAX && dir.startsWith(`${s.slice(0, MUNGE_MAX)}-`)
}

type Line = Record<string, unknown>
const isObj = (v: unknown): v is Line => typeof v === 'object' && v !== null && !Array.isArray(v)
const parseOr = (s: string): unknown => {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

function readLines(file: string): Line[] {
  const out: Line[] = []
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (raw.trim() === '') continue
    try {
      const j: unknown = JSON.parse(raw)
      if (isObj(j)) out.push(j)
    } catch {
      /* a torn last line */
    }
  }
  return out
}

export interface SessionStats {
  file: string
  sessionId: string
  subagent: boolean
  models: Record<string, Tokens>
  /** human prompts (not tool results, not meta) */
  prompts: number
  assistantMessages: number
  toolCalls: Record<string, number>
  /** Skill tool calls by skill name (`superpowers:brainstorming`, `sp-writing-plans`, …) */
  skillCalls: Record<string, number>
  /** largest context of one call: input + cache read + cache write */
  peakContext: number
  /** the context of the session's first request (input + cache read + cache write): its fixed overhead */
  firstContext: number
  /** sum over turns of (last line − the prompt), ms */
  activeMs: number
  firstAt: number | null
  lastAt: number | null
  lastAssistantText: string
}

function tokensOf(usage: Line): Tokens {
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const cc = isObj(usage.cache_creation) ? usage.cache_creation : null
  const w1h = cc ? n(cc.ephemeral_1h_input_tokens) : 0
  const w5m = cc ? n(cc.ephemeral_5m_input_tokens) : n(usage.cache_creation_input_tokens)
  return { input: n(usage.input_tokens), output: n(usage.output_tokens), cacheWrite5m: w5m, cacheWrite1h: w1h, cacheRead: n(usage.cache_read_input_tokens) }
}

function isHumanPrompt(l: Line): boolean {
  if (l.type !== 'user' || l.isMeta === true || l.isSidechain === true) return false
  const m = isObj(l.message) ? l.message : null
  if (!m) return false
  if (typeof m.content === 'string') return !m.content.startsWith('<command-') && !m.content.startsWith('<local-command')
  if (Array.isArray(m.content)) return m.content.some((c) => isObj(c) && c.type === 'text') && !m.content.some((c) => isObj(c) && c.type === 'tool_result')
  return false
}

export function sessionStats(file: string, subagent: boolean): SessionStats {
  const lines = readLines(file)
  const byMsg = new Map<string, { model: string; t: Tokens }>()
  const toolCalls: Record<string, number> = {}
  const skillCalls: Record<string, number> = {}
  let prompts = 0
  let peak = 0
  let first = -1
  let activeMs = 0
  let turnStart: number | null = null
  let turnLast: number | null = null
  let firstAt: number | null = null
  let lastAt: number | null = null
  let lastText = ''
  let sessionId = ''
  for (const l of lines) {
    const at = typeof l.timestamp === 'string' ? Date.parse(l.timestamp) : NaN
    if (!sessionId && typeof l.sessionId === 'string') sessionId = l.sessionId
    if (Number.isFinite(at)) {
      firstAt ??= at
      lastAt = at
    }
    if (isHumanPrompt(l)) {
      prompts++
      if (turnStart !== null && turnLast !== null) activeMs += Math.max(0, turnLast - turnStart)
      turnStart = Number.isFinite(at) ? at : null
      turnLast = turnStart
      continue
    }
    if (Number.isFinite(at) && turnStart !== null) turnLast = at
    if (l.type !== 'assistant' || !isObj(l.message)) continue
    const m = l.message
    const id = typeof m.id === 'string' ? m.id : `${String(l.uuid)}`
    const model = typeof m.model === 'string' ? m.model : 'unknown'
    if (isObj(m.usage) && model !== '<synthetic>') {
      const t = tokensOf(m.usage)
      // a message is written once per content block with the same usage: keep the last
      byMsg.set(id, { model, t })
      peak = Math.max(peak, t.input + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h)
      if (first < 0) first = t.input + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h
    }
    if (Array.isArray(m.content)) {
      const texts: string[] = []
      for (const c of m.content) {
        if (!isObj(c)) continue
        if (c.type === 'tool_use' && typeof c.name === 'string') {
          toolCalls[c.name] = (toolCalls[c.name] ?? 0) + 1
          const sk = c.name === 'Skill' ? skillNameOf(c.input) : null
          if (sk) skillCalls[sk] = (skillCalls[sk] ?? 0) + 1
        }
        if (c.type === 'text' && typeof c.text === 'string') texts.push(c.text)
      }
      if (texts.length > 0) lastText = texts.join('\n')
    }
  }
  if (turnStart !== null && turnLast !== null) activeMs += Math.max(0, turnLast - turnStart)
  const models: Record<string, Tokens> = {}
  for (const { model, t } of byMsg.values()) models[model] = addTokens(models[model] ?? zeroTokens(), t)
  return {
    file,
    sessionId,
    subagent,
    models,
    prompts,
    assistantMessages: byMsg.size,
    toolCalls,
    skillCalls,
    peakContext: peak,
    firstContext: Math.max(0, first),
    activeMs,
    firstAt,
    lastAt,
    lastAssistantText: lastText,
  }
}

/** The skill a Skill tool call names (its input is `{skill}`; older builds sent `{command}`). */
export function skillNameOf(input: unknown): string | null {
  if (!isObj(input)) return null
  for (const k of ['skill', 'command', 'name']) {
    const v = input[k]
    if (typeof v === 'string' && v.trim() !== '') return v.trim().replace(/^\//, '')
  }
  return null
}

/** Skill calls summed over sessions. */
export function skillCallsOf(sessions: SessionStats[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of sessions) for (const [k, v] of Object.entries(s.skillCalls)) out[k] = (out[k] ?? 0) + v
  return out
}

// ── one session read as a sequence of events (the probe, open questions) ──
export interface ToolExchange {
  id: string
  name: string
  input: Record<string, unknown>
  result: { isError: boolean; text: string } | null
}
export type SessionEvent = { kind: 'prompt'; text: string } | { kind: 'text'; text: string } | { kind: 'tool'; x: ToolExchange }

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content))
    return content.map((c) => (isObj(c) && typeof c.text === 'string' ? c.text : isObj(c) && typeof c.content === 'string' ? c.content : '')).join('\n')
  return ''
}

/** The main thread of a transcript, in order: human prompts, assistant text, tool calls with their results. */
export function sessionEvents(file: string): SessionEvent[] {
  const out: SessionEvent[] = []
  const byId = new Map<string, ToolExchange>()
  for (const l of readLines(file)) {
    if (l.isSidechain === true) continue
    const m = isObj(l.message) ? l.message : null
    if (!m) continue
    if (l.type === 'user') {
      if (Array.isArray(m.content)) {
        for (const c of m.content) {
          if (isObj(c) && c.type === 'tool_result' && typeof c.tool_use_id === 'string') {
            const x = byId.get(c.tool_use_id)
            if (x) x.result = { isError: c.is_error === true, text: textOfContent(c.content) }
          }
        }
      }
      if (isHumanPrompt(l)) out.push({ kind: 'prompt', text: textOfContent(m.content) })
      continue
    }
    if (l.type !== 'assistant' || !Array.isArray(m.content)) continue
    for (const c of m.content) {
      if (!isObj(c)) continue
      if (c.type === 'text' && typeof c.text === 'string') out.push({ kind: 'text', text: c.text })
      if (c.type === 'tool_use' && typeof c.id === 'string' && typeof c.name === 'string') {
        const x: ToolExchange = { id: c.id, name: c.name, input: isObj(c.input) ? c.input : {}, result: null }
        byId.set(c.id, x)
        out.push({ kind: 'tool', x })
      }
    }
  }
  return out
}

export interface OpenAsk {
  toolUseId: string
  questions: Array<{ question: string; options: string[] }>
}

/** The newest AskUserQuestion of a transcript that no human prompt followed.
 *  Its tool result does not close it: a headless turn gets no answer from
 *  anyone (the tool comes back empty or as an error), so until a person's
 *  message follows, the question is open (design §4 item 6). */
export function openAsk(file: string): OpenAsk | null {
  const ev = sessionEvents(file)
  for (let i = ev.length - 1; i >= 0; i--) {
    const e = ev[i]!
    if (e.kind === 'prompt') return null
    if (e.kind === 'tool' && e.x.name === 'AskUserQuestion') {
      const questions = askQuestionsOf(e.x.input)
      return questions.length ? { toolUseId: e.x.id, questions } : null
    }
  }
  return null
}

/** The questions of an AskUserQuestion call's input, as the rig reads them. */
export function askQuestionsOf(input: Record<string, unknown>): OpenAsk['questions'] {
  // a call the engine refused unchecked (the tool is unavailable in a Silos
  // session) may carry its questions as a JSON string (Gate A's D, Haiku)
  // a call the engine refused unchecked may also be one flat question
  // ({question, options}, options a JSON string): Gate A's D, Haiku
  const raw = typeof input.questions === 'string' ? parseOr(input.questions) : input.questions
  const qs = Array.isArray(raw) ? (raw as unknown[]) : typeof input.question === 'string' ? [input] : []
  return qs
    .filter(isObj)
    .map((q) => {
      const opts = typeof q.options === 'string' ? parseOr(q.options) : q.options
      return {
        question: typeof q.question === 'string' ? q.question : '',
        options: Array.isArray(opts)
          ? opts.map((o) => (isObj(o) && typeof o.label === 'string' ? o.label : typeof o === 'string' ? o : '')).filter((x) => x !== '')
          : [],
      }
    })
    .filter((q) => q.question !== '')
}

/** Does a non-assistant line of the transcript (hook context, attachments,
 *  meta, system lines — what the engine put in front of the model; never a
 *  tool's result) hold `needle`? */
export function contextHas(file: string, needle: string): boolean {
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (!raw.includes(needle)) continue
    try {
      const j: unknown = JSON.parse(raw)
      if (!isObj(j) || j.type === 'assistant') continue
      // a tool's output is what the agent read, not what the engine gave it
      const m = isObj(j.message) ? j.message : null
      if (m && Array.isArray(m.content) && m.content.some((c) => isObj(c) && c.type === 'tool_result')) continue
      return true
    } catch {
      /* torn */
    }
  }
  return false
}

/** Every transcript of the run: sessions whose project dir is the cwd's (or starts with it: worktrees). */
export function runTranscripts(configDir: string, cwd: string): SessionStats[] {
  const root = join(configDir, 'projects')
  if (!existsSync(root)) return []
  const out: SessionStats[] = []
  for (const dir of readdirSync(root)) {
    if (!isProjectDir(dir, cwd)) continue
    const pdir = join(root, dir)
    for (const f of readdirSync(pdir)) {
      const p = join(pdir, f)
      if (f.endsWith('.jsonl')) out.push(sessionStats(p, false))
      else if (statSync(p).isDirectory() && existsSync(join(p, 'subagents'))) {
        for (const s of readdirSync(join(p, 'subagents'))) if (s.endsWith('.jsonl')) out.push(sessionStats(join(p, 'subagents', s), true))
      }
    }
  }
  return out
}

export interface CostRollup {
  byModel: Record<string, Tokens & { usd: number | null; usdCold: number | null }>
  total: Tokens
  usd: number
  usdCold: number
  unpriced: string[]
}

export function rollup(sessions: SessionStats[]): CostRollup {
  const byModel: CostRollup['byModel'] = {}
  let total = zeroTokens()
  let usd = 0
  let usdCold = 0
  const unpriced: string[] = []
  const acc: Record<string, Tokens> = {}
  for (const s of sessions) for (const [m, t] of Object.entries(s.models)) acc[m] = addTokens(acc[m] ?? zeroTokens(), t)
  for (const [m, t] of Object.entries(acc)) {
    const p = usdOf(m, t)
    if (!p) unpriced.push(m)
    byModel[m] = { ...t, usd: p ? round(p.billed) : null, usdCold: p ? round(p.cold) : null }
    total = addTokens(total, t)
    usd += p?.billed ?? 0
    usdCold += p?.cold ?? 0
  }
  return { byModel, total, usd: round(usd), usdCold: round(usdCold), unpriced }
}

export const round = (x: number): number => Math.round(x * 10_000) / 10_000

// ── process observations (arm-matrix v2 §9: recorded, never controlled) ──
const TEST_PATH = /(^|\/)(test|tests|__tests__)\/|\.test\.[cm]?[jt]s$|(^|\/)test_[^/]*\.py$/
const DOC_PATH = /\.md$|(^|\/)(plans|docs|\.claude)\//

/** Did the session write a test file before its first source file? null: it wrote neither, or only one kind. */
export function testsBeforeCode(file: string): boolean | null {
  let firstTest = -1
  let firstSrc = -1
  sessionEvents(file).forEach((e, i) => {
    if (e.kind !== 'tool' || !['Write', 'Edit', 'MultiEdit'].includes(e.x.name)) return
    if (e.x.result?.isError) return
    const p = String(e.x.input.file_path ?? '')
    if (TEST_PATH.test(p)) {
      if (firstTest < 0) firstTest = i
    } else if (!DOC_PATH.test(p) && firstSrc < 0) firstSrc = i
  })
  if (firstTest < 0 || firstSrc < 0) return null
  return firstTest < firstSrc
}

/** Every Bash command of a session's main thread, in order, with whether its result came back as an error. */
export function bashCommands(file: string): Array<{ command: string; failed: boolean }> {
  const out: Array<{ command: string; failed: boolean }> = []
  for (const e of sessionEvents(file)) {
    if (e.kind !== 'tool' || e.x.name !== 'Bash' || typeof e.x.input.command !== 'string') continue
    out.push({ command: e.x.input.command, failed: e.x.result?.isError === true })
  }
  return out
}

/** The subagent tool calls of a session, by role (subagent_type) and whether the engine refused them. */
export function subagentCalls(file: string): Array<{ role: string; refused: boolean }> {
  const out: Array<{ role: string; refused: boolean }> = []
  for (const e of sessionEvents(file)) {
    if (e.kind !== 'tool' || (e.x.name !== 'Agent' && e.x.name !== 'Task')) continue
    out.push({ role: String(e.x.input.subagent_type ?? 'general-purpose'), refused: e.x.result?.isError === true })
  }
  return out
}

/** The method skills that make a run "engaged" (§4 reading rules): a planning or a process skill loaded. */
export const METHOD_SKILL =
  /(^|:)(sp-)?(brainstorming|writing-plans|executing-plans|subagent-driven-development|test-driven-development|systematic-debugging|verification-before-completion|requesting-code-review|receiving-code-review|finishing-a-development-branch)$/

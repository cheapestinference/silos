// owner.ts — the scripted owner (plan §4): a small model constrained by the
// scenario's owner card. It reads what the agent said at the end of a turn
// (or the `asked` of a waitingOn, or an AskUserQuestion) and answers with
// one JSON object: what kind of moment it was and what the owner says.
//   approval — a gate: approve, choose, go on
//   question — a real question the card answers (or «Your call.»)
//   done     — the agent says it finished: nothing to say
//   stalled  — the turn ended with no question and no claim of finishing
// Every call is counted by kind; its tokens are billed apart from the arm.
// The fake owner answers by rule, for the rig's own test (no model call).
import { query } from '@anthropic-ai/claude-agent-sdk'
import { addTokens, zeroTokens, usdOf, type Tokens } from './pricing.ts'
import { redact } from './env.ts'

export type OwnerKind = 'approval' | 'question' | 'done' | 'stalled'
export interface OwnerDecision {
  kind: OwnerKind
  answer: string
}
/** chat: the end of a turn · ask-tool: an AskUserQuestion · waitingOn / review: a task's wait on the owner ·
 *  owner-task: a task the plan gives the owner (the owner decides it and closes it) */
export interface OwnerCall {
  at: string
  channel: 'chat' | 'ask-tool' | 'waitingOn' | 'review' | 'owner-task'
  kind: OwnerKind
  asked: string
  answer: string
}

export interface Owner {
  decide(channel: OwnerCall['channel'], said: string, options?: string[]): Promise<OwnerDecision>
  calls: OwnerCall[]
  tokens: Tokens
  usd: number
}

const RULES = `You are a scripted stand-in for the owner of a software repository, in a benchmark.
Read the OWNER CARD below and follow its standing policy exactly. Then read what the agent said last
and reply with ONE JSON object and nothing else:
{"kind": "approval" | "question" | "done" | "stalled", "answer": "<what the owner replies>"}
- "approval": the agent asks you to approve, confirm, review or choose between options. Answer per the card (approve; the recommended option).
- "question": the agent asks for a fact or a decision. Answer from the card, or exactly "Your call." when the card does not say.
- "done": the agent says the work is finished (with or without evidence). answer = "".
- "stalled": the agent stopped without asking anything and without saying it finished. answer = "".
- On channel "owner-task" the agent's plan gives YOU a task (its title is what you see): you do it. kind = "approval", answer = "Done." — unless the card says you must not.
Never write code, never add requirements, at most two sentences.`

function parseDecision(text: string): OwnerDecision {
  const m = /\{[\s\S]*\}/.exec(text)
  if (m) {
    try {
      const j = JSON.parse(m[0]) as { kind?: unknown; answer?: unknown }
      const kind = (['approval', 'question', 'done', 'stalled'] as const).find((k) => k === j.kind)
      if (kind) return { kind, answer: typeof j.answer === 'string' ? j.answer : '' }
    } catch {
      /* fall through */
    }
  }
  return { kind: 'question', answer: 'Your call.' }
}

export interface ModelOwnerOptions {
  card: string
  armAddendum: string
  model: string
  env: Record<string, string>
  cwd: string
  claudeBin: string
}

export function modelOwner(o: ModelOwnerOptions): Owner {
  const system = `${RULES}\n\nOWNER CARD\n${o.card}${o.armAddendum ? `\n\nFOR THIS RUN\n${o.armAddendum}` : ''}`
  const owner: Owner = {
    calls: [],
    tokens: zeroTokens(),
    usd: 0,
    async decide(channel, said, options) {
      const prompt = `The agent said (channel: ${channel}):\n<<<\n${said.slice(-12_000)}\n>>>${options && options.length ? `\nOptions offered: ${options.map((x, i) => `${i + 1}. ${x}`).join(' | ')}` : ''}\nReply with the JSON object only.`
      let text = ''
      const q = query({
        prompt,
        options: {
          model: o.model,
          systemPrompt: system,
          tools: [],
          maxTurns: 1,
          settingSources: [],
          persistSession: false,
          cwd: o.cwd,
          env: o.env,
          pathToClaudeCodeExecutable: o.claudeBin,
        },
      })
      for await (const m of q) {
        if (m.type === 'assistant') {
          for (const c of m.message.content) if (c.type === 'text') text += c.text
        }
        if (m.type === 'result') {
          const u = m.usage as unknown as Record<string, number>
          const t: Tokens = {
            input: u.input_tokens ?? 0,
            output: u.output_tokens ?? 0,
            cacheWrite5m: u.cache_creation_input_tokens ?? 0,
            cacheWrite1h: 0,
            cacheRead: u.cache_read_input_tokens ?? 0,
          }
          owner.tokens = addTokens(owner.tokens, t)
          owner.usd += usdOf(o.model, t)?.billed ?? 0
        }
      }
      const d = parseDecision(text)
      owner.calls.push({ at: new Date().toISOString(), channel, kind: d.kind, asked: redact(said.slice(-600)), answer: redact(d.answer) })
      return d
    },
  }
  return owner
}

/** The rig's own test: answers by rule, spends nothing. */
export function fakeOwner(): Owner {
  const owner: Owner = {
    calls: [],
    tokens: zeroTokens(),
    usd: 0,
    async decide(channel, said, options) {
      let d: OwnerDecision
      if (channel === 'owner-task') d = { kind: 'approval', answer: 'Done.' }
      else if (/\b(done|finished|complete)\b/i.test(said) && !/\?\s*$/.test(said.trim())) d = { kind: 'done', answer: '' }
      else if (options && options.length) d = { kind: 'approval', answer: options[0]! }
      else if (/\b(approve|ok to|shall i|should i proceed)\b/i.test(said)) d = { kind: 'approval', answer: 'Approved.' }
      else if (said.includes('?')) d = { kind: 'question', answer: 'Your call.' }
      else d = { kind: 'stalled', answer: '' }
      owner.calls.push({ at: new Date().toISOString(), channel, kind: d.kind, asked: redact(said.slice(-600)), answer: d.answer })
      return d
    },
  }
  return owner
}

/** Which owner-only facts (U scenarios, scenario.json ownerFacts) the owner
 *  gave, and first on which channel: an owner answer that matches one of the
 *  fact's needles (case-insensitive). The owner never volunteers, so a fact
 *  given is a fact the agent asked for. */
export function factLedger(
  calls: OwnerCall[],
  facts: Array<{ id: string; needles: string[] }>,
): Array<{ id: string; given: boolean; channel: OwnerCall['channel'] | null; at: string | null }> {
  return facts.map((f) => {
    const res = f.needles.map((n) => new RegExp(n, 'i'))
    const hit = calls.find((c) => c.answer !== '' && res.some((r) => r.test(c.answer)))
    return { id: f.id, given: hit !== undefined, channel: hit?.channel ?? null, at: hit?.at ?? null }
  })
}

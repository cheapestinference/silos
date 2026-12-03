// sdk-session.ts — one headless Claude Code session for arms A and B, over
// the Agent SDK in streaming-input mode: the driver sends a message, waits
// for the turn's `result`, decides with the scripted owner, sends the next.
// Every SDK message is appended (redacted) to the run's events.jsonl; the
// metrics themselves come from Claude Code's transcripts, like every arm.
//
// Setting sources are ['user', 'project'], as Silos launches its agents
// (design §1 parity): the bed's user settings (model, effort, the
// confinement, the superpowers plugin of B) and the repo's CLAUDE.md (the
// done policy). The test double is lib/fake.ts.
import { appendFileSync } from 'node:fs'
import { query, type CanUseTool, type HookCallback, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { toolGuard, type Confinement } from './confine.ts'
import { redact } from './env.ts'
import type { Owner } from './owner.ts'

export interface TurnEnd {
  text: string
  sessionId: string | null
  error?: string
}
export interface AgentSession {
  send(text: string): Promise<TurnEnd>
  abort(): void
  close(): Promise<void>
}

export interface SdkSessionOptions {
  cwd: string
  env: Record<string, string>
  claudeBin: string
  model: string
  effort: string
  eventsFile: string
  owner: Owner
  confinement: Confinement
  denials: GuardLog
}

export interface GuardLog {
  denied: Array<{ tool: string; reason: string }>
  askAnswered: number
}

/** Answers an AskUserQuestion input through the scripted owner. */
async function answerAsk(owner: Owner, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const qs = Array.isArray(input.questions) ? (input.questions as Array<{ question: string; options?: Array<{ label: string }> }>) : []
  const answers: Record<string, string> = {}
  for (const q of qs) {
    const labels = (q.options ?? []).map((x) => x.label)
    const d = await owner.decide('ask-tool', q.question, labels)
    answers[q.question] = labels.find((l) => d.answer.includes(l)) ?? (d.answer || labels[0] || 'Your call.')
  }
  return { ...input, answers }
}

/** The driver's PreToolUse hook: the confinement backstop (toolGuard) and
 *  AskUserQuestion answered by the scripted owner. A hook runs before the
 *  permission mode decides, so it holds under bypassPermissions (canUseTool
 *  is not consulted there). Shared with the fake session's self-test. */
export function preToolUse(c: Confinement, cwd: string, owner: Owner, log: GuardLog): HookCallback {
  return async (input) => {
    const i = input as { tool_name?: string; tool_input?: Record<string, unknown> }
    const name = i.tool_name ?? ''
    const ti = i.tool_input ?? {}
    const g = toolGuard(c, cwd, name, ti)
    if (!g.allow) {
      log.denied.push({ tool: name, reason: redact(g.reason ?? '') })
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: g.reason ?? 'outside the benchmark' } }
    }
    if (name === 'AskUserQuestion') {
      log.askAnswered++
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: await answerAsk(owner, ti) } }
    }
    return {}
  }
}

export function sdkSession(o: SdkSessionOptions): AgentSession {
  const inbox: SDKUserMessage[] = []
  let wake = null as (() => void) | null
  let closed = false
  async function* input(): AsyncGenerator<SDKUserMessage> {
    while (!closed) {
      const m = inbox.shift()
      if (m) {
        yield m
        continue
      }
      await new Promise<void>((r) => {
        wake = r
      })
    }
  }
  const push = (text: string): void => {
    inbox.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: '' } as SDKUserMessage)
    wake?.()
    wake = null
  }
  // the same guard as the hook, in case the mode ever consults it
  const canUseTool: CanUseTool = async (name, input) => {
    const g = toolGuard(o.confinement, o.cwd, name, input)
    if (!g.allow) {
      o.denials.denied.push({ tool: name, reason: redact(g.reason ?? '') })
      return { behavior: 'deny', message: g.reason ?? 'outside the benchmark' }
    }
    if (name === 'AskUserQuestion') {
      o.denials.askAnswered++
      return { behavior: 'allow', updatedInput: await answerAsk(o.owner, input) }
    }
    return { behavior: 'allow', updatedInput: input }
  }
  const ac = new AbortController()
  const q = query({
    prompt: input(),
    options: {
      cwd: o.cwd,
      env: o.env,
      pathToClaudeCodeExecutable: o.claudeBin,
      model: o.model,
      effort: o.effort as 'high',
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      canUseTool,
      // the bed's user settings (model, effort, the confinement, B's plugin)
      // and the project's (the repo's CLAUDE.md: the done policy) — the
      // sources Silos gives its agents; the fixture carries no .claude
      settingSources: ['user', 'project'],
      hooks: { PreToolUse: [{ hooks: [preToolUse(o.confinement, o.cwd, o.owner, o.denials)] }] },
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      abortController: ac,
    },
  })
  let pending = null as ((t: TurnEnd) => void) | null
  let lastText = ''
  let sessionId: string | null = null
  const pump = (async () => {
    try {
      for await (const m of q) {
        appendFileSync(o.eventsFile, `${redact(JSON.stringify(m))}\n`, { mode: 0o600 })
        if ('session_id' in m && typeof m.session_id === 'string' && m.session_id) sessionId = m.session_id
        if (m.type === 'assistant' && m.parent_tool_use_id === null) {
          const t = m.message.content
            .filter((c) => c.type === 'text')
            .map((c) => (c as { text: string }).text)
            .join('\n')
          if (t) lastText = t
        }
        if (m.type === 'result') {
          const end: TurnEnd = { text: lastText, sessionId, ...(m.subtype !== 'success' ? { error: m.subtype } : {}) }
          lastText = ''
          pending?.(end)
          pending = null
        }
      }
    } catch (e) {
      pending?.({ text: lastText, sessionId, error: redact(e instanceof Error ? e.message : String(e)) })
      pending = null
    }
    pending?.({ text: lastText, sessionId, error: 'session ended' })
    pending = null
  })()
  return {
    send(text) {
      return new Promise<TurnEnd>((resolve) => {
        pending = resolve
        push(text)
      })
    },
    abort() {
      ac.abort()
    },
    async close() {
      closed = true
      wake?.()
      try {
        q.close()
      } catch {
        /* gone */
      }
      await pump.catch(() => undefined)
    },
  }
}

// active-trim.ts — a live transcript with no echo (a message getting
// visibly sent twice). During one's own turn, refetchDelta keeps painting
// turns as they get persisted to the JSONL, but the streaming block
// (`active`) accumulates ALL of the turn's text/tools — the same content
// stayed visible twice until chat-done. userTextPersisted already solved
// this for the user's bubble; this function generalizes it: it computes
// how much of the active block is ALREADY persisted, so the render only
// shows the pending tail.
//
// a FULL computation on every refetch (not incremental over the new ones):
// if a refetch lands a turn whose deltas hadn't arrived over WS yet (an
// 80ms-batch-vs-fetch race), the prefix doesn't match and less gets
// trimmed — the next refetch recomputes from scratch and self-heals.
// Always conservative: on any misalignment, trimming stops (duplicating an
// instant is ugly; eating un-persisted text would be a lie).
import { stripAgentContext } from './agent-context'
import type { Turn } from './types'

export interface ActiveTrim {
  chars: number // the prefix of active.text already persisted — the render omits it
  tools: number // the number of active.tools chips already persisted as turns
  echoed: boolean // the active turn's userText is already persisted (the optimistic bubble is hidden)
}

export const NO_TRIM: ActiveTrim = { chars: 0, tools: 0, echoed: false }

// A message the owner sent INTO the running turn, as the transcript holds it:
// the engine's interjection record — or, when the steer landed with no step
// left and the engine answered it as a turn of its own (t79), a plain user
// record with the steered text. Both belong to the active turn.
const STEER_KEY_MAX = 8000
const steerKey = (s: string): string => s.trim().slice(0, STEER_KEY_MAX)
function sentInto(t: Turn, steered: ReadonlySet<string>): boolean {
  return t.role === 'user' && (t.interjection === true || steered.has(steerKey(stripAgentContext(t.text))))
}
const keysOf = (steered: readonly string[]): ReadonlySet<string> => new Set(steered.map(steerKey))

// the active turn's echo = the LAST user turn of the owner's own exchange
// (peer interSession turns and interjections — the owner's messages sent
// INTO a running turn — don't count) — -1 when it doesn't match userText.
function echoIndexOf(turns: readonly Turn[], userText: string, steered: ReadonlySet<string>): number {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]!
    if (t.role !== 'user' || t.interSession || t.interjection) continue
    // a steer answered as its own turn sits AFTER the echo: keep looking back
    // (never when it is the echo itself — the same words sent twice)
    if (steered.has(steerKey(stripAgentContext(t.text))) && stripAgentContext(t.text) !== stripAgentContext(userText)) continue
    return stripAgentContext(t.text) === stripAgentContext(userText) ? i : -1
  }
  return -1
}

export function activeTrim(turns: readonly Turn[], userText: string, text: string, steered: readonly string[] = []): ActiveTrim {
  const into = keysOf(steered)
  // if the echo doesn't match userText, whatever got persisted after it
  // belongs to ANOTHER exchange and nothing gets trimmed.
  const echoIndex = echoIndexOf(turns, userText, into)
  if (echoIndex < 0) return NO_TRIM

  let chars = 0
  let tools = 0
  for (let i = echoIndex + 1; i < turns.length; i++) {
    const t = turns[i]!
    if (t.interSession || sentInto(t, into)) continue
    if (t.role !== 'assistant') break
    if (t.text.trim() === '') {
      // a tools-only turn (or a receipt marker, empty tools): live chips
      // match by POSITION, not by name — the server resolves names
      // ("skill:…") the raw WS event doesn't know about.
      tools += t.tools.length
      continue
    }
    // a text turn: it must match as a prefix of what's been streamed,
    // tolerating whitespace between messages (deltas concatenate with no
    // reliable separator).
    while (chars < text.length && /\s/.test(text[chars]!)) chars++
    const body = t.text.trim()
    if (!text.startsWith(body, chars)) break
    chars += body.length
  }
  return { chars, tools, echoed: true }
}

// What the owner steered into the running turn and the transcript does not
// show yet (t61). The steered bubbles live in `active.steered` until the turn
// ends; once the engine has absorbed one, its interjection turn is in
// `turns` — derived here at paint time, so a delta and a full load agree.
// Each interjection after the echo hides one steered entry of the same text
// (compared trimmed and cut as the server keeps them). Always toward showing
// twice, never toward losing: no echo found → nothing is hidden.
export function steeredStillPending(turns: readonly Turn[], userText: string, steered: readonly string[]): string[] {
  if (steered.length === 0) return []
  const into = keysOf(steered)
  const echoIndex = echoIndexOf(turns, userText, into)
  if (echoIndex < 0) return [...steered]
  const absorbed = new Map<string, number>()
  for (let i = echoIndex + 1; i < turns.length; i++) {
    const t = turns[i]!
    if (sentInto(t, into)) {
      const k = steerKey(stripAgentContext(t.text))
      absorbed.set(k, (absorbed.get(k) ?? 0) + 1)
    }
  }
  return steered.filter((s) => {
    const n = absorbed.get(steerKey(s)) ?? 0
    if (n === 0) return true
    absorbed.set(steerKey(s), n - 1)
    return false
  })
}

// message-reads.ts — «read» is marked by the server, BY THE CLASS of the
// turn that was served. One place for every
// surface and both engines:
//
//   console / the owner's chat (attended classes)  → marked at serving: the
//     SessionStart fetch (inbox.py, its $SILOS_TURN), an attended OpenCode
//     launch composing its context (assemble — composing IS serving), a
//     hookless attended turn's briefing
//   heartbeat / wake / run (unattended)            → served WITHOUT marking:
//     the serving is NOTED on the live turn (its briefing, its packet, a GET
//     mid-turn) and everything noted is marked when the turn ends WITH
//     output — a dead turn eats no message
//   a bare bearer, an unknown token, the owner, an unknown local reader →
//     served, never marked (reading fabricates nothing)
//
// And only what was delivered WHOLE counts as served, on every path: the
// agent's own GET (full texts) — all of it; the inbox text, the hook's
// preview GET and the heartbeat packet — the rows they did not cut
// (inbox-text.ts). A cut or unlisted one stays unread, and the text says
// where it is whole. The same rule marks the answers the agent is told
// (messages.ts answersFor): a served key is a message id or `answer:…`.
import type { LiveTurn, LiveTurns } from './live-turns.js'
import type { MessageStore } from './messages.js'
import { answerFits, inboxText, messageFits, shownWhole } from './harnesses/inbox-text.js'
import type { AskLine } from './task-asks.js'
import type { AgentAnswer } from './types.js'

/** How a recipient was served: its turn token, or an attended launch that
 *  has no token yet (an OpenCode console is composed before its tmux). */
export type ServedBy = { turn?: string | null } | 'attended'

export class MessageReads {
  // `asksFor`: the asks other agents left the
  // recipient through Silos — listed after its messages, as inbox.py does
  constructor(
    private messages: Pick<MessageStore, 'list' | 'markRead' | 'answersFor' | 'markAnswersSeen'>,
    private liveTurns: Pick<LiveTurns, 'get' | 'noteServed'>,
    private asksFor?: (agentId: string) => readonly AskLine[],
  ) {}

  private mark(agentId: string, keys: Iterable<string>): string[] {
    const all = [...keys]
    return [
      ...this.messages.markRead(
        agentId,
        all.filter((k) => !k.startsWith('answer:')),
      ),
      ...this.messages.markAnswersSeen(
        agentId,
        all.filter((k) => k.startsWith('answer:')),
      ),
    ]
  }

  /** The recipient `agentId` was served these WHOLE: mark them (attended),
   *  note them on the turn (unattended), or nothing. */
  served(agentId: string, ids: readonly string[], by: ServedBy): 'marked' | 'noted' | 'none' {
    if (ids.length === 0) return 'none'
    if (by === 'attended') {
      this.mark(agentId, ids)
      return 'marked'
    }
    const token = by.turn
    if (typeof token !== 'string' || token === '') return 'none'
    const t = this.liveTurns.get(token)
    if (!t || t.agentId !== agentId) return 'none'
    if (!t.unattended) {
      this.mark(agentId, ids)
      return 'marked'
    }
    this.liveTurns.noteServed(token, ids)
    return 'noted'
  }

  /** «Your Silos inbox» for a turn without hooks (or an OpenCode launch),
   *  composed from the store — the serving is recorded as above. */
  inboxFor(agentId: string, by: ServedBy): string {
    let fresh
    try {
      fresh = this.messages.list(agentId, 'new')
    } catch {
      return ''
    }
    let asks: readonly AskLine[] = []
    try {
      asks = this.asksFor?.(agentId) ?? []
    } catch {
      asks = []
    }
    let answers: readonly AgentAnswer[] = []
    try {
      answers = this.messages.answersFor(agentId)
    } catch {
      answers = []
    }
    const text = inboxText(fresh, asks, answers)
    try {
      this.served(agentId, shownWhole(fresh, answers), by)
    } catch {
      /* the inbox still reaches the turn */
    }
    return text
  }

  /** The turn ended: an unattended one WITH output marks what it was served
   *  — its notes, and what its heartbeat packet showed whole. The keys marked. */
  turnEnded(t: LiveTurn, output: boolean): string[] {
    if (!t.unattended || !output) return []
    const ids = new Set(t.servedMessages ?? [])
    const packet = new Set(t.packetKeys ?? [])
    if (packet.size > 0) {
      for (const m of this.messages.list(t.agentId, 'new')) if (packet.has(`message:${m.id}`) && messageFits(m)) ids.add(m.id)
      for (const a of this.messages.answersFor(t.agentId)) if (packet.has(a.key) && answerFits(a)) ids.add(a.key)
    }
    return ids.size === 0 ? [] : this.mark(t.agentId, ids)
  }
}

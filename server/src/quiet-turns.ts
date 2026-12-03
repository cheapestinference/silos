// quiet-turns.ts — the unattended turns that went QUIET (spec B.3 piece 8):
// a turn the ONE work rule (work-live.ts conversationWorking) does not read
// as working, and that awaits no open question (pendingAsk), for
// QUIET_TURN_MS in a row.
//
// A quiet turn is never cancelled: it gives its execution slot back
// (turn-slots.ts — the release it was granted, idempotent) so the rest of
// the fleet goes on, and Needs you says it, one row per conversation
// (inbox.ts quietTurnRows) with «Open ›», «Stop it» and «Seen». The row
// leaves on its own the moment the turn works again, or its turn ends.
//
// Every unattended turn the resident runs registers here — a task wake
// (resident/task-turns.ts) or a run (resident/runs.ts) — with its slot's
// release; its conversation joins at chat-init; it leaves at its end. The
// resident's tick sweeps (resident.ts). Nothing is persisted: a restart ends
// every turn there was.
import { QUIET_TURN_MS } from './limits.js'
import { conversationWorking, type WorkSignals } from './work-live.js'

export interface QuietTurnInfo {
  agentId: string
  /** what the turn works: its task's title or its automation's name */
  what: string
  kind: 'task' | 'automation'
  /** the task's key or the automation's id */
  ref: string
  /** its execution slot's release (turn-slots.ts) — absent: it holds none */
  release?: () => void
}

interface Entry extends QuietTurnInfo {
  turnId: string
  sessionKey?: string
  /** the first sweep that found it not working (reset by work) */
  quietSince?: number
  quiet: boolean
  released: boolean
}

/** A quiet turn, as the inbox row is made of it. */
export interface QuietFact {
  turnId: string
  agentId: string
  what: string
  kind: 'task' | 'automation'
  ref: string
  session: { id: string; folder: string }
  since: number
}

export class QuietTurns {
  private turns = new Map<string, Entry>()

  constructor(private o: { liveMs?: number } = {}) {}

  /** A turn starts (merged with what is known of it already). */
  track(turnId: string, info: QuietTurnInfo): void {
    const prev = this.turns.get(turnId)
    this.turns.set(turnId, { ...(prev ?? { quiet: false, released: false }), ...info, turnId })
  }

  /** Its conversation is known (chat-init): `<folder>/<session id>`. */
  session(turnId: string, sessionKey: string): void {
    const e = this.turns.get(turnId)
    if (e) e.sessionKey = sessionKey
  }

  /** It ended (whatever way): it leaves, and with it its row. */
  end(turnId: string): void {
    this.turns.delete(turnId)
  }

  /** Each turn read against the work rule: working (or awaiting an open
   *  question) clears its quiet; not working for QUIET_TURN_MS in a row
   *  makes it quiet and gives its slot back, once. A turn whose
   *  conversation is not known (yet, or its reading is gone) is left as it
   *  was — never judged on nothing. */
  sweep(now: number, signalsOf: (sessionKey: string) => WorkSignals | null): void {
    const liveMs = this.o.liveMs ?? 120_000
    for (const e of this.turns.values()) {
      if (!e.sessionKey) continue
      let s: WorkSignals | null = null
      try {
        s = signalsOf(e.sessionKey)
      } catch {
        s = null
      }
      if (!s) continue
      if (s.pendingAsk === true || conversationWorking(s, now, liveMs)) {
        delete e.quietSince
        e.quiet = false
        continue
      }
      e.quietSince ??= now
      if (now - e.quietSince < QUIET_TURN_MS) continue
      e.quiet = true
      if (!e.released) {
        e.released = true
        try {
          e.release?.()
        } catch {
          /* a slot already gone */
        }
      }
    }
  }

  isQuiet(turnId: string): boolean {
    return this.turns.get(turnId)?.quiet === true
  }

  /** The quiet turns now, one per conversation (the oldest quiet wins). */
  quiet(): QuietFact[] {
    const by = new Map<string, QuietFact>()
    for (const e of this.turns.values()) {
      if (!e.quiet || !e.sessionKey || e.quietSince === undefined) continue
      const slash = e.sessionKey.indexOf('/')
      const fact: QuietFact = {
        turnId: e.turnId,
        agentId: e.agentId,
        what: e.what,
        kind: e.kind,
        ref: e.ref,
        session: { id: e.sessionKey.slice(slash + 1), folder: e.sessionKey.slice(0, slash) },
        since: e.quietSince,
      }
      const prev = by.get(e.sessionKey)
      if (!prev || fact.since < prev.since) by.set(e.sessionKey, fact)
    }
    return [...by.values()]
  }
}

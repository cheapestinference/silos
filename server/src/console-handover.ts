// console-handover.ts — one engine process per session, for an engine whose
// console and chat engine write the SAME session (traits.handover). OpenCode
// is one: the TUI (console) and `opencode run --session <id>` (the chat
// engine) write the SAME session in the agent's DB (so OpenCode gets
// the chat mode as well as the console, as Claude Code does).
// Claude Code is one too: the console is
// registered at birth (native.json), so a chat turn APPENDS to it through
// the SDK's resume, and the console comes back with --resume. What must
// never happen is both at once: two processes on one session. Before a chat
// turn on a session whose console is live, Silos closes that console (the
// same kill + wait the ↻ and the sleep sweep use) — never while that console
// is mid-turn: closing it would kill the work (ConsoleBusyError, the route's 409).
//
// ONE gate for every turn on an existing session (ChatService.send enters it,
// so no caller can start one beside it): resolve the THREAD's console — after
// a `/clear` tmux keeps the first session's id as its key while the web holds
// the new one — then the busy check, then the handover.
import type { TerminalService } from './terminal-service.js'
import { harnessById, harnessForId } from './harnesses/registry.js'

export type HandoverTerminals = Pick<TerminalService, 'keyOfNativeId' | 'hasConsole' | 'killConsoleAndWait'> &
  Partial<Pick<TerminalService, 'consoleCreatedMs' | 'nativeIdOf'>>

/** A session as the busy check reads it: its turn, and its transcript's last movement. */
export interface WrittenSession {
  id: string
  turnOpen?: boolean
  mtime?: number
}

export interface ConsoleGateDeps {
  terminals: HandoverTerminals
  /** the key the session's THREAD would have a console under (server.ts
   *  consoleKeyFor over the ancestry); absent: only the session's own id */
  threadKeyOf?: (sessionId: string) => Promise<string>
  /** the session of that console's thread that moved last — the one the
   *  console writes; null when the index holds none of them */
  writtenBy: (key: string, sessionId: string) => WrittenSession | null
  log?: (line: string) => void
}

export interface ConsoleGate {
  /** The thread's live console is mid-turn: a chat turn must wait. */
  busy(sessionId: string): Promise<boolean>
  /** Let a turn onto the session, or throw ConsoleBusyError. The owner's own
   *  chat turn (`ownerTurn`) takes the session: an idle console is closed. A
   *  turn Silos starts by itself (a run, a wake) never closes a console: it
   *  yields to the one that writes this session. Returns the key it closed. */
  enter(sessionId: string, o: { ownerTurn: boolean }): Promise<string | null>
}

export const CONSOLE_WORKING = 'The console is still working on this conversation — let it finish (or stop it there), then send from chat.'

export class ConsoleBusyError extends Error {
  constructor(message = CONSOLE_WORKING) {
    super(message)
    this.name = 'ConsoleBusyError'
  }
}

export function makeConsoleGate(d: ConsoleGateDeps): ConsoleGate {
  const { terminals } = d

  // The live console a turn on this session would share it with, or null.
  // `bound`: the console is known to hold this very session.
  const consoleOf = async (sessionId: string): Promise<{ key: string; bound: boolean } | null> => {
    if (!harnessById(harnessForId(sessionId)).traits.handover) return null
    const native = terminals.keyOfNativeId(sessionId)
    if (native !== null) return { key: native, bound: true }
    // the console under this id started another conversation: not this one's
    const writes = terminals.nativeIdOf?.(sessionId) ?? null
    if (writes !== null && writes !== sessionId) return null
    if (await terminals.hasConsole(sessionId)) return { key: sessionId, bound: false }
    const key = (await d.threadKeyOf?.(sessionId)) ?? sessionId
    return key !== sessionId && (await terminals.hasConsole(key)) ? { key, bound: false } : null
  }

  // An open turn alone is not work: a transcript whose last turn never
  // closed (its claude crashed or was killed — every pre-Silos conversation
  // adopted from disk can be one) stays open FOREVER, and the console the
  // conversation page opens over it is a fresh `--resume` sitting idle — a
  // busy answer there refused chat on that conversation for good. The
  // console is working only if the transcript moved SINCE that console was
  // created (tmux's own clock, consoleCreatedMs): a turn that this console
  // is running writes records after its birth. No creation time (probe
  // failed, console mid-spawn) and no reading of the session stay
  // conservative: busy.
  const working = async (key: string, written: WrittenSession | null): Promise<boolean> => {
    if (written === null) return true
    if (written.turnOpen !== true) return false
    if (written.mtime === undefined || !terminals.consoleCreatedMs) return true
    const created = await terminals.consoleCreatedMs(key)
    return created === null || written.mtime >= created
  }

  return {
    async busy(sessionId) {
      const c = await consoleOf(sessionId)
      return c !== null && working(c.key, d.writtenBy(c.key, sessionId))
    },
    async enter(sessionId, { ownerTurn }) {
      const c = await consoleOf(sessionId)
      if (c === null) return null
      const written = d.writtenBy(c.key, sessionId)
      if (!ownerTurn) {
        // a console that moved on (`/clear`) writes another session: no clash
        if (!c.bound && written !== null && written.id !== sessionId) return null
        if (c.bound && !(await terminals.hasConsole(c.key))) return null
        throw new ConsoleBusyError('the conversation is open in a console')
      }
      if (await working(c.key, written)) throw new ConsoleBusyError()
      await terminals.killConsoleAndWait(c.key)
      ;(d.log ?? console.log)(
        `console ${c.key} closed: the chat engine takes session ${sessionId} (one ${harnessById(harnessForId(sessionId)).label} process per session)`,
      )
      return c.key
    },
  }
}

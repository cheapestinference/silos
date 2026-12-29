// console-moves.ts — a console that moved on to another session, for the
// engines whose hooks do not tell Silos themselves.
//
// A console outlives its first conversation: a new one is started inside it,
// or an older one reopened. An engine whose hooks report it binds the pair on
// the spot (TerminalService.bindNativeId). Any other declares
// `HarnessConsole.sessionNow`: what it can observe, read here for each of its
// LIVE consoles, every few seconds. The answer becomes the same binding, so
// everything that hangs from it is one path for every engine: `session-left`
// (a stored resend of the conversation left behind goes), `native-bound`
// (Usage, the open page), and one engine process per session.
//
// Bound only once the engine's reader lists the session: an id nobody can
// read yet (nothing said in it) names no conversation. An answer is acted on
// when it CHANGES, never again: two consoles on one session would otherwise
// take it from each other at every pass.
//
// The first pass of a process also rebuilds what a restart lost: the agent
// and the binding of each such console, from its Silos-owned record.
import { findHarness } from './harnesses/registry.js'
import type { NativeStore } from './native-store.js'
import type { TerminalService } from './terminal-service.js'
import type { SessionMeta } from './types.js'

export interface ConsoleMovesDeps {
  terminals: Pick<TerminalService, 'listConsoles' | 'consoleRecords' | 'consoleAgent' | 'setConsoleAgent' | 'nativeIdOf' | 'bindNativeId'>
  /** a session its engine's reader lists */
  metaById(id: string): SessionMeta | null
  native: Pick<NativeStore, 'get' | 'register'>
}

const SWEEP_MS = 5_000

export class ConsoleMoves {
  // one launch of a console → the last answer acted on
  private seen = new Map<string, string>()
  private timer: ReturnType<typeof setInterval> | null = null
  private sweeping = false

  constructor(private d: ConsoleMovesDeps) {}

  start(): void {
    const quietly = (): void => {
      this.sweep().catch((err: unknown) => console.warn('consoles: reading the session each one holds failed —', err instanceof Error ? err.message : err))
    }
    quietly()
    this.timer = setInterval(quietly, SWEEP_MS)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async sweep(): Promise<void> {
    if (this.sweeping) return
    const observed = () => this.d.terminals.consoleRecords().filter((r) => findHarness(r.harness)?.console.sessionNow)
    if (observed().length === 0) {
      this.seen.clear()
      return
    } // no tmux call for nothing
    this.sweeping = true
    try {
      const live = new Set((await this.d.terminals.listConsoles()).map((c) => c.key))
      const launches = new Set<string>()
      for (const rec of observed()) {
        if (!live.has(rec.key)) continue
        const launch = `${rec.key}:${rec.createdMs}`
        launches.add(launch)
        if (rec.agentId && this.d.terminals.consoleAgent(rec.key) === null) this.d.terminals.setConsoleAgent(rec.key, rec.agentId)
        if (rec.nativeId && this.d.terminals.nativeIdOf(rec.key) === null) this.d.terminals.bindNativeId(rec.key, rec.nativeId)
        const h = findHarness(rec.harness)!
        let id: string | null = null
        try {
          id = h.console.sessionNow!(rec)
        } catch {
          /* not known now */
        }
        if (id === null || this.seen.get(launch) === id || h.ownsId?.(id) !== true) continue
        if (id !== (this.d.terminals.nativeIdOf(rec.key) ?? rec.key)) {
          const meta = this.d.metaById(id)
          if (meta === null) continue // not listed yet: the next pass
          // born inside this console: its launch agent's, like the first one
          if (rec.agentId && meta.startedAt !== undefined && meta.startedAt >= rec.createdMs && this.d.native.get(meta.folder, id) === null) {
            this.d.native.register(meta.folder, id, { agentId: rec.agentId, createdAt: new Date(meta.startedAt).toISOString() })
          }
          this.d.terminals.bindNativeId(rec.key, id)
        }
        this.seen.set(launch, id)
      }
      if (live.size > 0) for (const k of this.seen.keys()) if (!launches.has(k)) this.seen.delete(k)
    } finally {
      this.sweeping = false
    }
  }
}

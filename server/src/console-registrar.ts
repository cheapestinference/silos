// console-registrar.ts — seals the id a console got, for an engine that
// mints its own session ids (console.idDiscovery 'reported-by-plugin').
//
// Such a console cannot be born under an id Silos picks. What runs inside
// it reports the id in a birth marker (births-store.ts) carrying the Silos
// console key it was launched in (SILOS_CONSOLE_KEY), and this sweep turns
// that marker into what a Silos launch leaves behind: a native record
// (owner + "Silos launched it", so the session is never read as a nested
// run) and the console key ↔ native id binding on the terminals.
//
// Trust: an agent can write any marker in its own state dir (births-store
// checks only that the marker names that dir's agent), and agents share the
// uid, so any of them can list the console keys on Silos' tmux socket and
// read other agents' session ids. A marker is therefore sealed only when
// ALL hold:
//   · it has no `parent`: a child session shares its parent's console key;
//   · the session it names is in the marker agent's OWN store (agentOfDb)
//     — never another engine's or another agent's. Not there yet (null) =
//     wait: the reader's 'created' event and the engine's tick retry;
//   · its console key is a LIVE Silos console, launched by Silos for that
//     same agent (consoleAgent; null = not recorded yet → wait);
//   · the marker landed (ctime) no earlier than that console was created,
//     and the session was not born before it (bornAtMs, where known);
//   · the key is not bound yet — or, a new conversation started inside the
//     console (a second session under the same key): the key is bound to
//     an older genuine seal of the SAME agent, and this marker is no older
//     than that seal's marker nor than the console's Silos-owned record.
//     The session is sealed as a new conversation and the binding MOVES to
//     it. Anything else bound: refused;
//   · the id is not contested (isContested);
//   · no other UNSEALED marker claims the same console key.
// A refusal is warned once per marker; a "wait" is silent. Idempotent: a
// sealed marker (native record present) is skipped.
//
// On a seal, the account and the model the owner picked for the console
// (the record's picks, written by POST /api/console before the id was
// known) are pinned on the conversation.
//
// rehydrate() — the terminals keep key ↔ id and each console's launch
// agent in memory; a Silos restart loses them while the tmux consoles live
// on. They are rebuilt from the console RECORDS only (terminal-service:
// Silos-owned files under the data dir), intersected with the live tmux
// keys — never from markers or the tmux env, which agents can write.
import type { Birth, BirthsStore } from './births-store.js'
import type { NativeStore } from './native-store.js'
import type { TerminalService } from './terminal-service.js'
import type { ConversationPrefsStore } from './conversation-prefs.js'

// ConsoleRegistrarDeps.pinProvider over the conversation-prefs store: the
// console's pick becomes the conversation's `provider` pin unless the owner
// already pinned one.
export function pinProviderInto(prefs: Pick<ConversationPrefsStore, 'get' | 'patch'>): (folder: string, sessionId: string, provider: string) => void {
  return (folder, sessionId, provider) => {
    if (!prefs.get(folder, sessionId)?.provider) prefs.patch(folder, sessionId, { provider })
  }
}

/** the model pick the same way — never over a model already pinned */
export function pinModelInto(prefs: Pick<ConversationPrefsStore, 'get' | 'patch'>): (folder: string, sessionId: string, model: string) => void {
  return (folder, sessionId, model) => {
    if (!prefs.get(folder, sessionId)?.model) prefs.patch(folder, sessionId, { model })
  }
}

export interface ConsoleRegistrarDeps {
  /** the engine whose markers this registrar seals (Birth.harness) */
  harness: string
  births: Pick<BirthsStore, 'all'>
  native: Pick<NativeStore, 'get' | 'register'>
  terminals: Pick<TerminalService, 'listConsoles' | 'bindNativeId' | 'consoleAgent' | 'nativeIdOf' | 'setConsoleAgent' | 'consoleRecords' | 'consoleRecord'>
  mungePath: (p: string) => string
  // the agent whose own store holds the session the marker names; null =
  // not there (yet). An engine with one store for every agent answers the
  // marker's agent once its reader lists the session where the marker says.
  agentOfDb: (sessionId: string, marker: Birth) => string | null
  // the id is in more than one store
  isContested?: (sessionId: string) => boolean
  // pins the console's account pick on a sealed conversation
  // (conversation-prefs `provider`); never overwrites a pin already there
  pinProvider?: (folder: string, sessionId: string, provider: string) => void
  // pins the console's model pick the same way (conversation-prefs `model`)
  pinModel?: (folder: string, sessionId: string, model: string) => void
  // when the session was born (ms), where the engine's reader knows it: a
  // session older than the console a marker claims is not that console's
  bornAtMs?: (sessionId: string) => number | null
}

export class ConsoleRegistrar {
  private warned = new Set<string>()
  constructor(private deps: ConsoleRegistrarDeps) {}

  // Seals every pending console marker of its engine; resolves how many it
  // sealed. Sweeps never overlap (the tmux listing is async now): a sweep
  // asked while one runs runs right after it, so a caller that awaits it
  // (POST /api/console's beforeOpen) always sees a pass that began after
  // its own ask.
  private sweeping: Promise<unknown> = Promise.resolve()
  sweep(): Promise<number> {
    const next = this.sweeping.then(
      () => this.sweepOnce(),
      () => this.sweepOnce(),
    )
    this.sweeping = next.catch(() => undefined)
    return next
  }

  private async sweepOnce(): Promise<number> {
    let sealed = 0
    // ONE tmux listing per sweep, and only if some marker gets that far
    let live: Map<string, number | null> | null = null
    const consoles = async (): Promise<Map<string, number | null>> =>
      (live ??= new Map((await this.deps.terminals.listConsoles()).map((c) => [c.key, c.createdMs])))
    const markers = this.deps.births.all().filter((b) => b.harness === this.deps.harness && !!b.consoleKey)
    const sealedAlready = (b: Birth): boolean => !!b.cwd && this.deps.native.get(this.deps.mungePath(b.cwd), b.sessionId) !== null
    const claims = new Map<string, number>()
    for (const b of markers) if (!sealedAlready(b)) claims.set(b.consoleKey as string, (claims.get(b.consoleKey as string) ?? 0) + 1)
    for (const b of markers) {
      if (!b.consoleKey) continue
      if (!b.cwd) {
        this.refuse(b.sessionId, 'no cwd')
        continue
      }
      const folder = this.deps.mungePath(b.cwd)
      if (this.deps.native.get(folder, b.sessionId)) continue
      if ((claims.get(b.consoleKey) ?? 0) > 1) {
        this.refuse(b.sessionId, `console ${b.consoleKey} is claimed by more than one marker`)
        continue
      }
      const verdict = await this.check(b, b.consoleKey, consoles, markers)
      if (verdict !== 'seal') {
        if (verdict !== 'wait') this.refuse(b.sessionId, verdict)
        continue
      }
      try {
        this.deps.native.register(folder, b.sessionId, { agentId: b.agentId, createdAt: b.at })
      } catch (err) {
        // runs from a watch callback and a timer: never throw — next sweep retries
        console.warn(`${this.deps.harness} registrar: could not seal ${b.sessionId}: ${(err as Error).message}`)
        continue
      }
      this.deps.terminals.bindNativeId(b.consoleKey, b.sessionId)
      const rec = this.deps.terminals.consoleRecord(b.consoleKey)
      const pick = rec?.providerPick
      if (pick && this.deps.pinProvider) {
        try {
          this.deps.pinProvider(folder, b.sessionId, pick)
        } catch (err) {
          console.warn(`${this.deps.harness} registrar: could not pin ${pick} on ${b.sessionId}: ${(err as Error).message}`)
        }
      }
      // the model picked for the new console pins with it (the panel's pending pin)
      if (rec?.modelPick && this.deps.pinModel) {
        try {
          this.deps.pinModel(folder, b.sessionId, rec.modelPick)
        } catch (err) {
          console.warn(`${this.deps.harness} registrar: could not pin model ${rec.modelPick} on ${b.sessionId}: ${(err as Error).message}`)
        }
      }
      sealed++
    }
    return sealed
  }

  // Rebuilds key ↔ id and launch agents for the live consoles after a
  // restart, from the console records (see the header). Returns how many
  // consoles it rebound to a session.
  async rehydrate(): Promise<number> {
    let rebound = 0
    // the listing also prunes the records of consoles that are gone
    const live = new Set((await this.deps.terminals.listConsoles()).map((c) => c.key))
    for (const r of this.deps.terminals.consoleRecords()) {
      if (!live.has(r.key) || r.harness !== this.deps.harness) continue
      if (r.agentId) this.deps.terminals.setConsoleAgent(r.key, r.agentId)
      if (!r.nativeId || this.deps.terminals.nativeIdOf(r.key) !== null || this.deps.isContested?.(r.nativeId)) continue
      this.deps.terminals.bindNativeId(r.key, r.nativeId)
      rebound++
    }
    return rebound
  }

  // 'seal', 'wait' (may pass on a later sweep — silent), or the reason a
  // marker is refused.
  private async check(
    b: Birth,
    key: string,
    consoles: () => Promise<Map<string, number | null>>,
    markers: readonly Birth[],
  ): Promise<'seal' | 'wait' | string> {
    if (b.parent != null) return 'child session (has a parent)'
    if (this.deps.isContested?.(b.sessionId)) return 'the session is in more than one database'
    const inDb = this.deps.agentOfDb(b.sessionId, b)
    if (inDb === null) return 'wait' // not in the agent's store (yet) — or never: another engine's id
    if (inDb !== b.agentId) return `the session is in ${inDb}'s database`
    const live = await consoles()
    if (!live.has(key)) return 'wait' // not up yet, or gone
    const consoleAgent = this.deps.terminals.consoleAgent(key)
    if (consoleAgent === null) return 'wait'
    if (consoleAgent !== b.agentId) return `console ${key} was not launched for ${b.agentId}`
    const createdMs = live.get(key) ?? null
    if (createdMs === null) this.warnOnce(`created:${key}`, `${this.deps.harness} registrar: console ${key} has no creation time — marker age not checked`)
    else if (b.ctimeMs < createdMs) return `the marker is older than console ${key}`
    const bornAt = createdMs === null ? null : (this.deps.bornAtMs?.(b.sessionId) ?? null)
    // one second of slack: the two clocks are stamped by different processes
    if (bornAt !== null && createdMs !== null && bornAt < createdMs - 1000) return `the session is older than console ${key}`
    // bound to this very id already: seal the record, the binding stands
    const bound = this.deps.terminals.nativeIdOf(key)
    if (bound !== null && bound !== b.sessionId) return this.newConversation(b, key, bound, markers)
    return 'seal'
  }

  // `/new` inside a console bound to `bound` (see the header): 'seal' when
  // the bound session is a genuine seal of the marker's agent and this
  // marker is no older than that seal nor than the console's record.
  private newConversation(b: Birth, key: string, bound: string, markers: readonly Birth[]): 'seal' | string {
    const boundMarker = markers.find((m) => m.sessionId === bound && m.agentId === b.agentId)
    const boundFolder = this.deps.mungePath(boundMarker?.cwd ?? (b.cwd as string))
    if (this.deps.native.get(boundFolder, bound)?.agentId !== b.agentId) return `console ${key} is already bound`
    const rec = this.deps.terminals.consoleRecord(key)
    if (!rec) return `console ${key} is already bound (no console record)`
    if (b.ctimeMs < rec.createdMs) return `the marker is older than console ${key}`
    if (boundMarker && b.ctimeMs < boundMarker.ctimeMs) return `the marker is older than the session console ${key} is bound to`
    return 'seal'
  }

  private warnOnce(tag: string, message: string): void {
    if (this.warned.has(tag)) return
    this.warned.add(tag)
    console.warn(message)
  }

  private refuse(sessionId: string, reason: string): void {
    this.warnOnce(sessionId, `${this.deps.harness} registrar: marker ${sessionId} refused — ${reason}`)
  }
}

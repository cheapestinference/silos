// registrar.ts — seals the id an OpenCode console got.
//
// A Claude console is born under the id Silos picks (`--session-id`); an
// OpenCode console cannot be: OpenCode mints its own `ses_…` id. So the
// plugin (plugin-opencode/silos.ts) reports it in a birth marker carrying
// the Silos console key it was launched in (SILOS_CONSOLE_KEY), and this
// sweep turns that marker into what a Silos launch leaves behind: a native
// record (owner + "Silos launched it", so the session is never read as a
// nested run) and the console key ↔ native id binding on the terminals.
//
// Trust: an agent can write any marker in its own state dir (births-store
// checks only that the marker names that dir's agent), and agents share the
// uid, so any of them can list the console keys on Silos' tmux socket and
// read other agents' session ids. A marker is therefore sealed only when
// ALL hold:
//   · it has no `parent`: a child/subagent session shares its parent's
//     console key, and binding the console to it would be wrong;
//   · the session it names is in the marker agent's OWN opencode.db
//     (agentOfDb === agentId) — never a Claude session, a global-DB one or
//     another agent's. Not there yet (null) = wait: the reader's 'created'
//     event and the 5 s tick retry;
//   · its console key is a LIVE Silos console, launched by Silos for that
//     same agent (consoleAgent; null = not recorded yet → wait);
//   · the marker landed (ctime) no earlier than that console was created —
//     a marker planted before the console cannot be its birth;
//   · the key is not bound yet — or, `/new` typed inside the console (a
//     second session under the same key): the key is bound to an older
//     genuine seal of the SAME agent (its native record names that agent),
//     and this marker is no older than that seal's marker nor than the
//     console's Silos-owned record. Same agent + same key + newer is the
//     proof: the session is sealed as a new conversation and the binding
//     MOVES to it; the previous one keeps its native record (a finished
//     conversation of the same agent). Anything else bound: refused.
//   · the id is not contested (in more than one DB — reader isContested).
// A refusal (a check that fails for good) is warned once per marker; a
// "wait" is silent. Idempotent: a sealed marker (native record present) is
// skipped.
//
//   · no other UNSEALED marker claims the same console key (an agent can
//     write a marker naming any key it can list; two pending claims →
//     nobody, warned once). A sealed marker no longer claims: after `/new`
//     the console's first session and its second share the key.
//
// On a seal, the account the owner picked for the console (the record's
// `providerPick`, written by POST /api/console before the id was known) is
// pinned on the conversation — the "account per conversation" rule holds
// past a wake, a headless turn and the runs-on line.
//
// rehydrate() — the terminals keep key ↔ id and each console's launch
// agent in memory; a Silos restart loses them while the tmux consoles live
// on. They are rebuilt from the console RECORDS only (terminal-service:
// Silos-owned files under the data dir, written at launch and on bind),
// intersected with the live tmux keys — never from markers or the tmux env,
// which agents can write. A bound id that became contested is not rebound.
import { ConsoleRegistrar as NeutralRegistrar, type ConsoleRegistrarDeps as NeutralDeps } from '../../console-registrar.js'

export { pinModelInto, pinProviderInto } from '../../console-registrar.js'

// reader.ts agentOfDb — the agent whose own opencode.db holds the session;
// reader.ts isContested — the id is in more than one DB
export type ConsoleRegistrarDeps = Omit<NeutralDeps, 'harness' | 'agentOfDb'> & { agentOfDb: (sessionId: string) => string | null }

/** The neutral registrar (console-registrar.ts) over OpenCode's markers. */
export class ConsoleRegistrar extends NeutralRegistrar {
  constructor(deps: ConsoleRegistrarDeps) {
    super({ ...deps, harness: 'opencode' })
  }
}

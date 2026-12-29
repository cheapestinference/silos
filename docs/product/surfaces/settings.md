# Settings

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **Settings** — the platform's own settings, tabs grouped by whose each
  thing is, the server's or the Console's; no conversations sidebar beside
  it (one house per thing, edited where it is shown;
  a tab is never «the rest» or «configuration»; each tab has one address,
  `/settings/<id>` — a bare `/settings` opens Access; a tab made of several
  independent parts — Engines: one per engine, More engines, unattended turns
  and new projects —
  lists them under itself in the menu and shows one at a time, the moment
  being «I came for this one thing and should not have to scroll past the
  others»; each part has its address, `/settings/<id>/<part>`, and the tab's
  bare address opens its first part):
  The groups are **Silos** (Access · People · Accounts &
  providers · Projects · Silos · Notifications · Appearance · About) and
  **Console** (Engines · Territory · Archived agents · Memories · Skills ·
  Maintenance),
  there only while the Console is on.
  Access (who can open this Silos: Google sign-in/out; never the
  machine's Claude login, which is an account; and, where Google sign-in is
  on, «Trusted proxy» — the moment is an operator installing Silos behind
  their own proxy, who names its address so that one visitor's sign-in
  attempts never use up another's; where remote sign-in is off, the steps that
  turn it on: the two lines of `server.env` and a restart) · People (who else may sign in from
  another machine — the moment is «what runs here, and on what?»: who
  reaches it, from the tab or from an app's «Reached by» line: the owner's
  email, each added person with «Remove», an address to add, and «Copy link»
  for the address to hand over — Silos sends no email —; one plain sentence
  says what adding gives: their apps, and an app is a terminal on the
  server. Only the owner changes the list; an added person reads it and has
  otherwise the owner's access. With remote sign-in off it says so, with
  the door to Access («How to turn it on»), and adding is disabled) · Appearance (theme, console
  text size, each engine's console colours) · Notifications (Silos' doorbell,
  its devices and the digest hour; then «From Claude Code's app», its phone
  push, written in `~/.claude/settings.json`). Projects
  (the moment: «what runs here, and on what?» — which folders the apps are
  handed; reached from the Projects row of Home's «Shared by your apps», read
  only, and there with the Console off: each project's name and path, the
  apps handed it, each a door to its page, and, only while the Console is on,
  how many agents work there and «Open in the Console»; a folder that is not
  on the machine says so. Nothing is created or deleted here). Accounts &
  providers (the moment: «what does this server hold to run agents on, and
  who is using it?»: ONE list of every account and provider — Claude
  accounts with this machine's own, signed in from its card while it is not
  (the moment: «an app or an agent says nobody is signed in»), model
  providers and each engine's own —, each saying which engines run on it,
  what uses it (apps and how many agents) and whether it needs signing in or
  its key pasted again; under it «Add one»: another account, a key, an
  engine's sign-in by link, its logins to import, one by hand. A provider
  saved that could not be reached is listed and says so on its row. Every
  place that names an account or a provider points here) · Engines (per engine: version
  and Update, its upgrade switch — manual, auto, pinned, written in the
  engine's own setting —, the compatibility verdict, transcript retention, Silos hooks —
  every «update your engine» door lands here; **More engines**: the
  moment is «the agent I want is not one Silos ships» — the public list of
  agents that speak the Agent Client Protocol, searched, each with the
  command an add will run before the click; an added one is an engine under
  its own name wherever an agent's engine is chosen, runs in chat on its own
  login, and is removed here once no agent runs on it —; unattended turns;
  and «New projects — what they start with»: one line for what you set
  up on this machine and one each for the plugins, the connectors and the
  skills your Claude account sends, each with a switch, «Recommended»
  said on each, and «Back to recommended» when one differs; a line this
  machine keeps off says «Off for this whole machine — new projects can't
  add it · change ›», opening its machine line right there — the one house
  of what a new project starts with, reached from Welcome's At start, an
  account group's head in any Tools and
  ⌘K; it changes new projects only) · Territory (the roster of the
  three surfaces, what holds each — the Files post holds other projects'
  folders, conversations and memory for every agent, territory on or off,
  and each agent says what stayed open and why; under each agent's name,
  what the file fence refused today by the project of the path — «12
  refused in beta ›», «2 refused elsewhere ›» — opening its row on the
  conversations where it happened —, private paths) · Archived agents
  (Restore). Memories (in three sections, «This machine» ·
  «Projects» · «Agents»: your machine's instruction files, rules
  included, listed, created and edited here — and from every page that
  shows them, Save confirming its reach —, your organization's read-only;
  a project's files, an agent's memory and auto memory read here, each
  with its door to the page where it is changed — the Skills grammar) ·
  Skills (read-only inventory) · Silos. Maintenance (the Console's: the
  Sessions ledger, the muted folders folded under it, and Trashed files:
  what agents moved to the trash — what, from where, who and in which
  conversation, when, «empties in N days», Restore; the 30 days always
  hold, nothing is deleted early) · About (the version, and Silos' own
  upgrade switch: auto only where Silos can take a release itself — an npm
  install running as the service —, elsewhere it says how). (The vault
  has its own page: with per-agent visibility it is fleet
  operation, not platform config.)

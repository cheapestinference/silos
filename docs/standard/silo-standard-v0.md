# Silo Standard v0

**Status:** v0, frozen vocabulary — entries are only added (see [Versioning](#versioning)).
**Parts:** this document (the standard) · [`silo.schema.json`](silo.schema.json)
(the manifest schema) · [`catalogs.md`](catalogs.md) (slots, archetypes, actions,
field types, kernel kinds, the steps and targets of apps) · [`expressions.md`](expressions.md) (the predicate and
aggregator language) · [`conformance.md`](conformance.md) (what the validator
checks and what the conformance suite proves) · [`proposed-extensions.md`](proposed-extensions.md)
(designed pieces not yet in the schema) · [`reference/*.silo.json`](reference/)
(reference manifests) · [`authoring.md`](authoring.md) (a guide for authors).

The key words MUST, MUST NOT, SHOULD and MAY are used in their usual sense.

## Terminology

- **Kernel** — the host program that implements this standard: it reads records,
  validates manifests, evaluates expressions, renders surfaces and performs
  actions. In the Silos console the kernel is the Silos server.
- **Agent** — a coding agent the kernel runs (for example a Claude Code or OpenCode
  session) with an identity, its own state folder and, optionally, a **bearer**
  token that identifies it to the kernel's API.
- **Owner** — the human who runs the kernel. Only the owner approves silos and
  performs owner actions.
- **Operator** — the owner acting on placement and switches: which slots are on,
  which agents produce for a silo, the order of terms, where else an app
  runs.
- **Producer** — the role in a silo that writes its records; the operator binds it
  to one or more agents.
- **Engine** — the agent runtime (Claude Code, OpenCode…). Producer instructions
  are delivered through each engine's own start-of-session channel.
- **Hub** — an entity records anchor to: an agent, a project folder, a
  conversation (an agent session), and, for a few kernel kinds, a task.
- **App** — a program a silo has the kernel install and keep alive
  (`spec.apps`): neither the kernel's nor an agent's, but third-party code that
  runs beside them.
- **Target** — a place the kernel can run an app (where the kernel itself
  runs, a hosting platform), from a closed catalog the kernel implements.
- **Step** — one thing the kernel does for an app on a target (install a
  package and run a command of it, or run a published image with its
  variables; port, health, data, sign-in, a door, secrets), from a closed
  catalog.
- **Instance** — one app on one target: a record the kernel keeps. An app
  has one by default, where its kernel runs.
- **Door** — how an app is reached through the kernel: at the kernel's own
  address — the addresses the app declares, its page inside a page of the
  kernel's. No name, port or route is set up for it, and the kernel opens no
  other way in for an app.
- **Vault** — the kernel's secret store: entries the owner keeps by name. A
  manifest names them; it never holds one.
- **Surfaces** named in this standard are the kernel's places: **Home** (the
  landing page, with a one-sentence **pulse** and a **Done today** list), **Needs
  you** (the owner's inbox), the **rail** (global navigation), an agent's page, a
  project's page, **⌘K** (global search) and the per-record **record** page.

## What a silo is

**A silo is an installable way of working**: a package the owner installs and
binds to agents, carrying a protocol for the agents that work it, the records
they write, and the views and actions the kernel offers on those records. A silo
need not use all three — a protocol with records the kernel keeps is a *mode*,
relations alone are a *view*, records with their producer are a *function* or a
line of the operator's business.

Mechanically: **a silo is a convention of records that agents write to disk, plus
a manifest that tells the kernel how to anchor them, show them and act on them.**

Everything else follows from that sentence:

- The data are the operator's files — not the kernel's and not the silo's.
- The boundary is *silos see, the kernel acts*: a manifest declares. It MUST NOT
  carry UI, and it carries **no free code**: the only thing it can make the
  kernel run is steps from a closed catalog, which the kernel executes and the
  owner sees literally at approval (see «Apps» below).
- The trust model fits in one line: what an agent can write is bounded by where it
  can write.

**Every silo you install multiplies with the ones you already have**: records of
different silos cross by their anchors (agent, folder, conversation, time) — in
⌘K and, once two silos co-anchor, in the hubs strip of each record page (annex). Installing a second silo improves the first.

A silo packages **two halves**:

1. the **producer instructions** — how an agent writes the records. They are
   delivered only to the declared producers, in every engine;
2. the **manifest** (`silo.json`) — how the kernel reads the records, anchors them,
   shows them and which actions it offers.

Besides its records, a silo MAY bring **a look** (`spec.theme`): declared colour
values for the kernel's own surfaces, light and dark. It is an optional extra a
silo declares, not a fourth part of what a silo is — values, never CSS, checked
for contrast by the kernel and offered, once approved, beside the built-in looks
(see «Looks» below). A silo whose only content is a look is valid.

A silo MAY also bring **apps** (`spec.apps`): programs the kernel installs and
keeps alive on a target, by declared steps. It is the one part of a manifest
that makes the kernel run something — so it is the one part a kernel must
understand whole or refuse (see «Apps» and «Versioning» below).

That is why a silo is not only a data dimension: protocol, convention and views
travel in one package. What a silo never carries is an agent's identity (name,
folder, skills, secrets): the owner binds the silo's role to agents of their own.

## The decision ladder

1. **The standard** decides the *vocabulary*: which knobs exist (this document and
   its catalogs).
2. **The silo author** decides the *values*: which knobs the silo uses and how (the
   manifest).
3. **The operator** decides *placement and switches*: order, slots switched off,
   lenses, which agent produces.

Every question that can be pushed down the ladder is pushed down; that is what
keeps the standard small enough to fit in one agent skill.

## The record envelope

Every kind maps six core fields; everything else is the author's free schema.

| Field | What it is |
|---|---|
| `id` | stable identity (from the file name or from a field; when both exist they MUST match) |
| `identity` | the sentence that IS the thing in a row — a template with a declared fallback, never invented |
| `state` | the lifecycle state (a field, or computed from the children) |
| `at` | the record's moment (a field, inherited from the parent, or written-authoritative) |
| `anchors` | which hubs it belongs to — derived from the location, not configured |
| `updatedBy` | who touched it last (may be declared absent; never invented) |

From the envelope alone the kernel derives the pulse, ⌘K, Done today,
freshness and the `record` page. The first conformance test is the envelope: *does
every record produce a valid envelope and, if not, which field fails?* An
unreadable record does not disappear: it is shown with its reason, in plain words.

### Kinds and sub-kinds

A **kind** is a type of record a silo reads (`invoice`, `case`, `plan`). Kinds are
published qualified by the silo id (`invoices/invoice`).

A **sub-kind** is a set of child records inside the parent's file (the threads and
notes of a case, the tasks of a plan), each with its own envelope. Sub-kinds MAY
nest one more level (record → child → grandchild); a third level does not
validate (`catalogs.md`, «Nested sub-kinds»).

- A parent's aggregate fields are declared **computed** and derived on read —
  never materialized.
- Tolerances are declarative, not heroic: per-field **aliases**, **conditional
  aliases** (accepted only when the value has a declared form), and **`lift`** (a
  loose field is lifted into a synthesized child holding what the file says —
  empty, not invented).

### The `due` role

`roles.due` (optional) is the record's future — what falls due, renews or expires.
It feeds inbox predicates (`due < now + 7d`). Other envelope roles are in
`catalogs.md`, «Envelope roles».

### Kernel sources

A silo MAY read no one's files and instead declare presentation over data the
kernel already holds — a kind of the **kernel-kinds catalog** (`catalogs.md`,
«Kernel kinds», versioned like the slots; v0 publishes `task-wake`,
`execution`, `process` (the processes conversations leave on the machine),
`worktree` and — 25-12 — `instance` (the apps a silo has the kernel keep
alive: «Apps» below)).

- The kernel writes those records (producer `kernel`, no agent to bind — except a
  kind the catalog declares with `binds: producers`).
- The silo supplies labels, identity, views and slots, and over them only the
  actions `open`, `ack` and the `kernel-verb`s the kind admits (a closed
  catalog; v0: `stop-process` over `process`, `remove-worktree` over `worktree`, 21-11, and the
  seven verbs of `instance`, 25-12 — the kernel's mutations, an owner gesture).
- They are platform data: their anchor is `platform` — no agent, folder or
  conversation.
- A kernel kind MAY declare in the catalog a PARENT that the kernel resolves
  (`execution` hangs from a task of the plans silo); the manifest presents it with
  the anchor `{hub: task, from: parent}` (annex, «`task` anchor»).

## States and the voice contract

`states` is an ordered list with plain-word labels and at least one `terminal`.
Five decisions derive from it that no silo takes again:

1. what the pulse counts (the live, non-terminal states);
2. what enters Done today (the observed transition to a terminal state — except
   an end the kernel-kinds catalog declares `quiet`: a process that ends is no
   work done);
3. the columns of a board;
4. when folding considers a record inactive;
5. what inbox predicates exclude.

A raw value is never painted («2 invoices_v2» does not exist). A state MAY *read*
differently under a predicate (`labelOverrides`: a `done` whose note starts with
«Dropped:» reads «dropped»).

## The transition journal

Files hold the current state, not its changes — so the kernel keeps, by
convention, an append-only journal of every transition it **observes** (and of
disappearances: `removed`). Honest Done today, `since(state)` («in
waiting_customer for 5 days»), the history of each record and the catch-up
(«since Friday: 3 invoices paid») all come from it.

Honesty rules:

- the first observation is a baseline, never an event;
- «arrived closed» is not «was closed»;
- what is observed late is dated when it was seen, and says so.

## Sources, freshness and writing

### Sources

v0 has one file source: **`files`** — globs by convention inside a location class,
a declarative parser, confinement enforced by the validator.

- `agent-state`: under `silos/<id>/` of every agent's state folder.
- `project`: the project folders the kernel knows (a worktree resolves to its main
  checkout).

(A `kernel` source is described above; it reads no files.)

«Synced» is not a source: it is a producer that syncs from an outside service and
writes `files`, under a contract — idempotent, one record per file, money and
dates normalized, never over the owner's values. The kernel has no connectors.

### Producers

A manifest names one producer **role** (`spec.producer.role`), never an agent id.
The operator binds the role to one or more agents when approving; `any-agent`
means any agent with the skill named in `via`. The producer's instructions
(`summary`, `protocol`) are prose delivered only to bound producers. The role
`kernel` is reserved for kernel sources. The schema's `$defs/producer` gives the
full shape, including `sync`.

With several agents bound, **the producer of a record is the agent that wrote
it** (its `agent` anchor) while that agent is bound and in play: a routed row, a
task made from the record and a message about it go to that agent. A record no
bound agent wrote (a project record, a writer since unbound) falls to the first
bound agent in play. One silo therefore serves several projects by binding one
agent per project; nothing is declared per project.

### The convention is derived, never declared

The kernel computes a source's **convention** from its canonical root. Two silos
MAY read the same convention — your data are files; a silo is only a way to see
them — but only one is active with slots: the second is a declared gesture of
coexistence (`conformance.md` §4).

### Freshness

A source declares `expects {cadence, producer}`. When the last write is older than
the cadence, *every* slot of the silo says so («no new cases since Sat · the
check-inbox run last wrote Fri»).

### Writing

Every write re-reads, merges and replaces atomically with compare-and-swap (CAS).
Because CAS binds only the kernel, the fields the owner writes over a sync source
live in a reconciled **overlay**:

- it seals the base value it was written over;
- it is retired when the source reaches the owner's value;
- a contradiction surfaces in Needs you — nobody wins silently.

The sync producer reads the merged view through the API. That is a precondition
the validator enforces (`conformance.md` §8), not a courtesy.

## Views, surfaces and actions

- **Archetypes** are page shapes the kernel builds once and silos parametrize
  (`list`, `board`, `tree`; `record` is derived).
- **Slots** are placements a silo requests (grants) and the operator can switch
  off (`rail`, `pulse`, `needs-you`, `agent-section`, `project-machinery`,
  `lens`).
- **Derived surfaces** (the `record` page, ⌘K, the sidebar glyph) are
  not requested: nothing is hidden from them.
- **Actions** are declared invocations of kernel primitives — no code. A silo that
  needs more than the catalog is an engine, and engines belong to the kernel.

Full catalogs are in `catalogs.md`; the single grammar of predicates and
aggregators is in `expressions.md`.

## Conduct

A silo MAY supply **method text** for a conduct slot (`spec.conduct`): how an agent
behaves at a place where the kernel already composes what it reads — a turn about
one task (`task-turn`), leaving a task (`tasks`), a review ask (`review`). The
facts and recipes of the kernel's API, its frames, the lines its code recognises
and what it enforces by refusal are the kernel's floor and are never replaced.

- A unit replaces its slot **whole**; there is no per-sentence override and no
  type field — the slot is the type.
- **One unit per slot and agent**: the first silo in the operator's order for that
  slot that is active, has the slot on and counts the agent among its producers.
- A **clash** is decided by the owner at approval («use these» or «keep the one in
  force»); never last-wins. Uninstalling gives the slot back to the next silo.
- Each text has a cap; no slot carries text into the start briefing, so a silo
  never adds always-on text. Rules in `catalogs.md`, «Conduct slots»; checks in
  `conformance.md` §13.

## Relations

A silo MAY declare typed relations between existing hubs (`spec.relations[]`,
v0: agent → agent, cardinality one). The kernel stores the edges and the owner
writes them. A silo with relations MAY have no producer, sources or kinds (an
**edge-only silo**). Rules in `catalogs.md`, «Relations».

## Looks

A silo MAY declare a theme (`spec.theme` = `{name, light, dark}`): for each mode,
a value for every token of the closed vocabulary in `catalogs.md`, «Theme
tokens», in the standard's own words (`background`, `panel`, `text`, `text-2`,
`text-3`, `border`, `accent`, `on-accent`; `accent-soft` optional, derived from
`accent` when absent). Values are `#rrggbb` only: no alpha, no names, no
functions — that is what keeps a manifest from carrying CSS. A theme never sets
fonts, layout, status colours or the terminal's palette; the kernel derives what
the vocabulary does not name (its shimmer, the dark console frame, the selection).

- **Contrast is checked at validation** (conformance §12): a pair of the rule
  under its minimum, in either mode, rejects the manifest — the error names the
  mode, the pair, the measured ratio and the minimum.
- **Approval makes it available, nothing more**: the dialog says the silo brings a
  look, by name, and shows its colours; an update says when the look changes,
  appears or goes. No one's screen changes at approval.
- **Choosing it is the viewer's, per browser**, among the built-in looks. When the
  silo is turned off or uninstalled, or its theme disappears, a browser that had
  chosen it falls back to the default.

A silo with a theme MAY have no producer, sources or kinds (a silo that brings
**only a look**); one that does declare records keeps every rule for them.

## Apps

One app is not a program at all: a **part of Silos** (`apps[].part`,
`{path, holds?}`) is something the kernel itself serves at a path of its own —
the Console, `reference/console.silo.json`, at `/console`. It has no upstream,
targets, secrets or instance, the manifest declares nothing else, and only the
manifest Silos ships under that id may use the form: a submitted one is
refused, whoever submits it, so no third party can claim a kernel page or
power. It comes installed, is turned off and on by the owner (never
uninstalled), and turning it off hides its pages and stops nothing. The rest of
this section is about the apps the kernel installs.

A silo MAY declare apps (`spec.apps[]`): programs the **kernel** installs and
keeps alive on a target — a web workspace for agents, a dashboard, a service
the operator's work needs. It is the one place where a manifest makes the
kernel run something, and it is built so that the boundary holds:

- **Steps, not code.** An app is steps from a closed catalog, declared per
  target in the form that target takes. On a machine, the **package form**:
  `install` (the app's own upstream package at an exact release) and `run`
  (one command of that package and its arguments) — and, when the app needs
  them, `add` (further packages, each named whole, whose files the kernel
  lays in the app's data), `providers` (the operator's keyed providers, given
  in a file the app reads), `home` (its home a folder of its own inside its
  data), `projects` (the operator's project folders, linked in that home),
  `machines` (one command that prints the machines the app works on, and
  where in its JSON their names are) and `door` (below). On a container platform,
  the **image form**: `image` (a published image, named whole) and `env` (its
  variables — each one a placeholder or a short literal). In both: `port`,
  `health`, `data`, optionally `signin` (a one-use sign-in link the app
  prints, handed to the owner alone and never stored; in the package form it
  may name the command that makes a fresh one when the owner asks), and the app's `secrets`
  (names of the Vault, required or optional). No shell, no script, no build
  recipe; placeholders come from a fixed set the kernel resolves. Catalog in
  `catalogs.md`, «Steps».
- **The kernel executes; the agents do not.** The steps are run by the kernel
  and by nobody else. The silo's producers are the app's **keepers**: when a
  step fails the kernel sends them what ran and what it answered, and they
  reply in words. An agent that wants different steps drafts a new version of
  the silo; it does not install, start or upgrade the app from its shell.
- **An app runs where its kernel runs.** Where an app can run is a closed
  catalog the kernel implements, and its first entry is the kernel's own
  place: `this-machine` — the machine the kernel itself runs on, whatever it
  is: the owner's computer, a server, a container on a hosting platform. An
  app that declares it is born there, one instance, so an app follows its
  kernel. The other entries are *elsewhere* — v0: `railway`, a service of
  its own on the owner's account that runs the image the manifest names,
  driven through the platform's API with a token from the Vault — and each
  is an offer the owner takes on the instance's page, never an instance the
  kernel makes by itself. A manifest names targets; it never describes one,
  and it does not choose which comes first. Catalog in `catalogs.md`,
  «Targets».
- **Reached at the kernel's own address.** The kernel opens no port for an
  app and asks for no host name, certificate or route. An app that declares
  `door` answers at the address the kernel itself is reached by — for a
  browser, the same origin — at the addresses it declares, HTTP and
  WebSocket alike: it opens wherever its kernel does, with nothing to set
  up. Those addresses are closed and literal — prefixes and exact paths
  written whole; never the root, never one the kernel uses, never one
  another installed app holds. Without a door an instance opens from the
  kernel's own machine only.
- **Shown inside the kernel.** The app's page opens inside a page of the
  kernel's own: the kernel around it, the app in a frame. An app whose page
  is the root of its origin keeps it there: the kernel answers the root
  with the app's page when the browser says the request is a frame's, and
  with its own home in every other case (`catalogs.md`, «Targets»: the
  frame rule, and what it costs). For the frame the kernel changes ONE
  thing in what the app answers: who may frame it — the kernel's own
  origin, and nobody else.
- **One origin, one trust.** From outside the kernel's machine an app's
  addresses open only in a browser the owner signed in to the kernel, unless
  the operator opened that instance to anyone — then the app's own sign-in
  is all that stands there. And an
  app at the kernel's address is not kept apart from it: in the browser its
  pages can do what the kernel's own can, as on the machine it runs as the
  kernel's user. Installing an app beside the kernel is trusting it as much
  as the kernel itself; an app to be kept apart runs on a target of its
  own. The dialog says both.
- **Instances are kernel records.** For each app the kernel keeps one record
  of the kernel kind `instance` — and one more for each further target the
  owner placed it on: where it runs, the address it answers at, the
  release it is on, the newer one its upstream has, whether it
  answers, how its last upgrade ended, the release it can go back to. The silo
  presents them like any kernel kind and declares the doors — `open-instance`,
  `start-instance`, `stop-instance`, `upgrade-instance`, `rollback-instance`,
  `retire-instance` and, with a `signin` step, `signin-instance`:
  kernel-verbs, the owner's gesture alone. A silo with apps MUST declare at
  least the stop and the retire.
- **Approval is consent, not a start.** The dialog shows every step of every
  target literally, the secrets by name with where each goes, and the target's
  own words (what the app can reach there, what the target bills, that an
  app at the kernel's own address is not behind the kernel's sign-in and is
  trusted there as much as the kernel itself). Approving installs nothing
  and starts nothing: an instance comes to life when the owner starts it,
  and on a target that bills the kernel says so again and waits for a yes.
- **Retire never deletes data.** No step and no verb of v0 deletes an
  instance's data: stopping, upgrading, rolling back, retiring and uninstalling
  the silo all leave it where it is, and the record keeps saying where — and,
  when the target keeps billing for it, that too, before the owner's yes.

A silo with apps reads `instance` as its only source, and its producer is an
agent role — the keepers; binding none is allowed. How an instance follows its
upstream and whether it also runs elsewhere are the operator's — a switch
and a placement kept in the operator's store — not the author's: see
«Versions and the upgrade switch» below and `catalogs.md`, «Targets». Checks
in `conformance.md` §14.

## Security: derived, not configured

Everything else is computed from *where the records live*: who writes (the
producer, in its territory), who reads (the owner through the API; an agent's
bearer only what its location already lets it read on disk), what the fence
denies to the other agents, and what the records anchor to. Agents cannot
misconfigure what they do not configure.

**The limit, said aloud:** the chain unconditionally guarantees the behaviour **of
the API** (masking, authorization, approvals). Enforcement **at file level** is
the kernel's territory fence: opt-in per agent and without bash rules in any
engine — a local agent in bypass mode can `cat` whatever the file system lets it.
The hard boundary (containers, Unix users) is separate work, and this standard
does not promise it.

**For apps the limit is this:** the kernel guarantees what **it** runs — the
approved steps, with no shell, no inherited environment and no secret the
manifest did not name — not what the app's own code does once it runs.
Approving an app is trusting its publisher — and the publisher of every
package its steps add, and in the image form the image's: each is code the
manifest names, not code the kernel wrote or read. On `this-machine` the app
runs as the kernel's OS user, wherever the kernel runs; on a container
platform it runs apart from the kernel's machine, with the secrets the owner
agreed to deliver. The fence is for agents; it does not contain an app. Nor
does the door: an app with one is served at the kernel's own address, so a
browser keeps nothing between the two — the app's pages can read what the
kernel's page keeps there and ask the kernel as the owner who is signed in —
and the kernel's authentication does not stand in front of the app's
addresses: the app's own sign-in is all that stands there, and the kernel
does not vouch for whom the app lets in. An app beside the kernel is trusted as
much as the kernel; a target of its own is the isolation this standard
offers.

**The trust model as a whole:** with a local, bearer-less identity treated as the
owner, the install gate and the events guarantee **legibility** — nothing appears
without a trace or without passing through `pending` — not a wall against a
hostile local process. The adversary this design does protect you from is the
agent that is confused, or injected by the content it reads.

## Install, approve, update, uninstall

**Submit.** An agent submits a manifest through the API. **Every third-party
submission lands `pending`.** An invalid manifest creates nothing and answers with
the validator's errors (`conformance.md`).

**Approve.** The only activation is the owner's click, in front of **rendered
derived consequences**: the exact paths it will read, and the slots painted with
real records (a dry-run under the viewer's authorization) or with the mandatory
`examples`. The author's prose is shown as a quote, never as authority. A silo
with apps adds its plan, literally: every step of every target as the manifest
writes it, the secrets by name, and each target's own words — among them,
for an app that declares `door`, the addresses of the kernel's own it will
answer at, who reaches them from outside the machine, and that the
app is trusted there as much as the kernel itself. Approving runs none of it
(«Apps»).

**Draft.** The author iterates in a `draft` state (a file in the author's own
agent state) against the text preview — the exact words the kernel will say —
without disturbing anyone.

**Update.** A new version goes through the same door. The examples of the
installed version MUST still read with the new manifest or declare aliases, and
the diff lists every loosening of fence or authorization on its own line
(`conformance.md` §9). So does every difference under `spec.apps` and every
change to the words agents read, one line each, and the dialog says in plain
words what the version may newly see or do, what it stops doing and what
stays (`conformance.md` §9); a version that carries any of
them is never applied without the owner (the floor, «Versioning»). Approved
steps take effect at once — each instance is
started again under them and asked for health — and an app or a target the new
version drops has its instance retired, said on its own line.

**Uninstall does not destroy.** It removes views, slots, instructions and the
derived fence — never a record, the owner's overlay or the journal (they are
pinned to the convention, not to the silo). The dialog lists the producers still
alive, and records that keep growing with no silo to show them are a term on
Home, not a line buried in settings. *Your data are files in your folders; a silo
is only a way to see them.* Uninstalling a silo with apps retires its
instances — they stop, their data stays, the addresses they held on the
kernel's own are no longer answered — and the dialog names each one, where
its data is left and what its target keeps billing for.

## Versioning

Four versions with four owners:

- the standard's (`apiVersion`);
- the silo's (`metadata.version`);
- the records' (field-map aliases — records outlive manifests and are never
  migrated);
- an app's (the release an instance runs) — its upstream's to publish, the
  operator's to follow («Versions and the upgrade switch» below).

Catalogs only add; renaming or retiring an entry is a major version of the
standard. Schema fields fall into two classes:

- **additive** — unknown ⇒ loaded without it and listed in `wants`;
- **restrictive** — unknown ⇒ the install is refused (an old kernel does not
  approve a restriction it cannot derive, nor run steps it only half
  understands). The class has one member, `spec.apps` with everything under
  it: what the kernel would execute is installed whole or not at all, and
  nothing inside it is additive. `sensitive` will be the next (annex). A kernel
  published before a member existed cannot know its name, so a member also
  rests on a rule every kernel already applies: a silo with apps MUST read the
  kernel kind `instance`, and a kernel kind a kernel does not publish was
  always an error, never a want.

**Additions within v0.** New verbs within v0 follow one path: they enter the
schema's enum and `catalogs.md` with fixed semantics, with no new signature
(`ensure-record` was the first). `claim` and `release`, with their properties
`link` and `set`, the value `task-owner` of `by` and the role
`roles.task.releases`, are **additive**: a kernel that does not know them lists
them as `wants` (the properties) or refuses the manifest with an error in words
(the enum value) — it never applies them halfway. Equally **additive**: the
`dispose` property of `release` (the state disposition on release, in the same
write as the mark), the `undated` property of `rotate` and the language operand
`monthStart`. The semantics of `roles.task.waitingOn` grows from `{owner, action}`
to `{owner, action, asked?, options?}` without touching the field dictionary: the
kernel reads those keys from the raw object, and an invalid shape is ignored — it
never invalidates a record. `spec.apps` (25-12) — with the kernel kind
`instance`, its seven kernel-verbs and the catalogs of steps and targets — is the
first **restrictive** addition: a kernel that does not run apps refuses the
silo. What is added UNDER it is restrictive too: the steps `add` and `door`
(25-12, Roam 0.2.0) and `signin.mint` (Roam 0.3.0) and `providers` (Roam
0.4.0) refuse the silo on a kernel from before them; so does what Orca 0.1.0
(27-12) needed — an upstream on GitHub with `install.release`, `run.env`,
`engines` and `door.mount` (`catalogs.md` «Steps»); and `home`,
`projects` and `machines` (28-12, Orca 0.5.0).

### Versions and the upgrade switch

Everything the kernel keeps at a version has **one switch per thing**, the
operator's, with three positions:

- `manual` — a newer version raises one row in Needs you («Roam 1.12.0
  available · Upgrade») and waits for the owner;
- `auto` — the kernel asks upstream, upgrades by itself, checks that the thing
  still answers and, when it does not, **goes back to the version before** and
  raises a row saying so;
- `pinned` — it stays on the version it is on: no upgrade and no row.

An app's instance is born `auto` when the app is newly added (a further place
of it takes the app's switch, and an instance that already exists keeps the one
it has); for the other things the default is the kernel's, said where the switch is shown. The switch is kept in the operator's
store, never in a manifest, and it is the same three positions and the same
row for:

- **an app's instance** — `upgrade-instance`'s path, health-checked, with
  `rollback-instance`'s path when the new release does not come up
  (`catalogs.md`, «Kernel-verbs»). A release that failed here is not tried
  again by the switch, and an owner's rollback pins.
- **an installed silo** — the switch governs the versions that come from the
  silo's upstream, and v0 defines one: the kernel's own release, for the silos
  it ships (a registry of silos is annex). `auto` applies such a version as a
  visible event, like any install; `manual` raises the row. A version
  SUBMITTED through the door is not an upstream release: it lands `pending`
  and waits for the owner's click, whatever the switch says.
- **an engine, and the kernel itself** — not silos, so not a manifest's to
  declare: their switches are the kernel's own settings (in Silos, Settings),
  shown beside the others and raising the same row. The kernel upgrades itself
  the way it was installed. An engine is switched only through what that
  engine documents: one that updates itself keeps doing so under its own
  auto-update setting, which the kernel shows and — where the engine documents
  a way — changes. The kernel never replaces, pins or blocks an engine's files
  by another road.

**The floor.** A new version of a SILO that changes what the silo may do, or
what it tells agents, is never applied by a switch, whatever its position. It
goes to the owner's approval with the diff, line by line, when it carries any
of:

- a difference under `spec.apps` — a step, an argument, an added package, an
  image or one of its variables, the `door` step or one of its addresses, a
  target, a secret, the upstream or its line;
- a loosening of fence or authorization (`conformance.md` §9);
- a change to the words agents read: `producer.instructions` and the texts of
  `spec.conduct`.

The floor holds for the silos the kernel ships as for anyone's: one of their
new versions that carries such a line waits for approval instead of arriving
with the kernel's release. A kernel MAY send more to approval; it MUST NOT
send less. Upgrading an app inside its declared line is not a change of the
silo: the steps the owner approved are the ones that run the new release.

## Conformance

This standard is not asserted; it is measured.

- The validator's checks, in order, and the conformance suite are in
  [`conformance.md`](conformance.md).
- The reference manifests in `reference/` are written against real record shapes;
  every piece of the host that moves onto the standard publishes its manifest
  there, so «the host is made of silos» is verifiable.
- The correctness metric is public: a new silo = a manifest + instructions, zero
  lines of kernel code.

## In other words

- **For operators**: Notion-like views whose data your agents write.
- **For engineers**: Kubernetes CRDs for your agent fleet — the author's spec, the
  kernel's status, must-understand fields, a conformance suite.

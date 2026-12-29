# Silo Standard v0 — Catalogs

The closed vocabularies a manifest chooses from: slots, relations, derived
surfaces, icons, theme tokens, archetypes, actions, kernel-verbs, field types,
envelope roles, the kernel-kinds catalog, the steps and targets of apps, conduct
slots, urgencies and schema field classes. They are derived from the reference
manifests (`reference/`).

**Evolution rule:** entries are **only added**; renaming or retiring one is a major
version of the standard. Designed pieces that no reference manifest exercises yet
live in [`proposed-extensions.md`](proposed-extensions.md), not here.

## Slots

Slots are grants: what the approval dialog lists and what the operator switches
off, slot by slot.

| Slot | Surface | Condition / contract |
|---|---|---|
| `rail` | an entry in the global rail + a page of its own | only if the kind deserves its own detail; `{label, view}` |
| `pulse` | a term in Home's pulse sentence | `aggregate: count \| sum(<money>)`, optional `when`; over LIVE (non-terminal) states and the complete set; different currencies = separate terms; the order between silos is the operator's and the kernel folds the excess |
| `needs-you` | a dispatchable item in the inbox | requires `when` + `urgency` + `clears` (a dispatchable condition) + `actions`; an unconditional `blocking` does not validate; the per-silo budget folds only `due`/`routine`; more than N simultaneous `blocking` items ⇒ the silo's `status: warning` |
| `agent-section` | a section on the agent's page | `house: knows \| machinery`, never a third |
| `project-machinery` | a row in the project's machinery line | `{label}` |
| `lens` | grouping/folding over an existing surface | `{over: tasks, label?, groupBy: {relation, by: subtree}}`; the relation is an acyclic agent → agent relation of the same silo; **kernel floor**: it folds, never hides — what blocks, what is escalated and what is ready for the owner is shown unfolded above the groups, and what falls in no group goes to «No team»; a visible chip switches it off in one click |

Annex (v0.x): `column-block`, `mention`.

## Relations

`spec.relations[]`: `{name, from: agent, to: agent, cardinality: one, acyclic,
writableBy: owner}`. A silo with relations MAY have no producer, sources or kinds
(an edge-only silo).

- The KERNEL stores the edges (`<dataDir>/silos/<id>/relations.json`,
  `GET/PUT /api/silos/:id/relations/:name`), and only the owner writes them — an
  agent's bearer gets 403: a job title or a reporting line grants no access.
- The kernel refuses in words a dangling id, an edge to itself and, if `acyclic`,
  a cycle.
- An edge whose agent is archived or deleted stays in the file, said, and out of
  every chain.

## Derived surfaces

Always on, free, never requested: the `record` page of every kind, `cmdk` (⌘K —
the house rule), `sidebar-glyph` (emerges from state anchored to an agent with
needs-you items), and — once two silos can co-anchor — the **hubs strip**
(annex). **Sub-kinds do NOT get derived surfaces by
default**: they are declared if wanted.

## Icons

`metadata.icon` names the silo's glyph from a closed catalog; the kernel draws it
wherever the silo is named by a mark (the rail, its pages). Absent = the kernel's
own silo glyph. A manifest names an icon and never carries one.

| name | for |
|---|---|
| `help` | support, helpdesk, questions |
| `invoice` | invoices, receipts, money owed |
| `document` | documents, contracts, files to answer |
| `people` | who reports to whom, contacts, teams |
| `system` | the machine: processes, limits, health |
| `inbox` | mail and messages that arrive |
| `tasks` | work to do, lists |
| `calendar` | dates, renewals, schedules |

## Theme tokens

`spec.theme` (`{name, light, dark}`) declares a look in these words, for light AND
for dark. The vocabulary is closed: an unknown token rejects the manifest (it is
not a want — a colour the kernel cannot place would vanish silently). Every value
is `#rrggbb`: no alpha, no names, no functions. The kernel maps the words onto its
own surfaces and derives what they do not name (its shimmer, the dark console
frame from the dark mode's values, the selection); a theme never reaches fonts,
layout, status colours or the terminal palette.

| token | required | what it paints |
|---|---|---|
| `background` | yes | the page |
| `panel` | yes | raised surfaces: the sidebar, cards, the selected row |
| `text` | yes | body text |
| `text-2` | yes | secondary text |
| `text-3` | yes | hints and timestamps |
| `border` | yes | hairlines between things |
| `accent` | yes | links, counts, what is live, solid buttons |
| `on-accent` | yes | the label on a solid accent button |
| `accent-soft` | no | the tint behind what is selected — absent, the kernel derives it: `accent` at 12% over the page |

**The contrast rule** (WCAG 2.x ratios; conformance §12), in each mode:

| pair | minimum |
|---|---|
| `text` on `background`, `text` on `panel` | 7:1 |
| `text-2` on `background`, `text-2` on `panel` | 4.5:1 |
| `accent` on `background`, `accent` on `panel` | 4.5:1 |
| `on-accent` on `accent` | 4.5:1 |
| `text-3` on `background` | 3:1 |

## Archetypes

Archetypes are page shapes; slots are placements.

| Archetype | Semantics | Status in v0 |
|---|---|---|
| `record` | the detail of ONE record: fields in voice, actions, anchors (and the hubs strip once it exists) | derived, free for every kind — not declared |
| `list` | table/cards + facets + fold; a text search on the same line; optional (21-11, System): `first: {when}` — what goes first, the mirror of fold — and `groupBy: <dimension>` — a field, `agent`, `folder`, `project` or `state` —; `fold.label` (21-11) — what the folded records are, in a few words; `label` (21-11, System 0.3.0) — the view's name on its silo's page, one line of at most 40 characters: a silo with several `list` views over different kinds shows a switch between them by these names (the first is the default) | **v0** (support, plans, system) |
| `board` | kanban over the declared states; `groupBy: state`, `swimBy: parent` | **v0** (plans/task) |
| `timeline` | a time feed | annex — enters with the first silo that needs it |
| `tree` | roots = the ends with no outgoing edge, children by the named relation (`relation`); each node = the hub's entity with its live line; the edge editor lives on the silo's page | **v0** (hierarchy) |
| `credentials` | masked key-value | annex — enters with `sensitive` |
| `files` | a document browser | annex |

**`list`, in detail (21-11).** The order: what is folded goes last; with
`groupBy`, the groups that hold some `first` record come first, then by their
most recent record, and the group with no value goes LAST, named («No
conversation»: `No` + the field's `label`); inside a group, `first` first and
then the most recent. The group's value breaks every tie, so a group is
contiguous across pages; its count is over the whole matching set (a page that
shows part of it says so: «4 of 7»). The search (`q` on the records route)
asks every term to appear, case-insensitively, in the identity, in a cell the
view shows or in the group; it is an explicit request — like a filter, it turns
fold off — and the count line is still the server's («3 of 24 match»). One
filter line: search, facets, count. The fold line says how many and WHAT they
are: with `fold.label` (optional, one line, ≤ 60 characters) «55 ended or
another user's · Show»; without it, «55 more · Show». With `groupBy`, the
heading of a group whose value is a reference the web can open (a conversation
that exists, an agent, a project) IS the door — the same target as its cell; a
group with no target (a deleted conversation, «No conversation») stays text.

Each archetype is built ONCE by the kernel. When a hand-built page is moved onto
an archetype, the gate is a side-by-side comparison with the hand-built page: if
the generated one is worse, the archetype goes back to the workshop, not the silo.

## Actions

The v0 verbs — the ones the reference manifests use.

| Verb | What it does | Contract |
|---|---|---|
| `set-field` | the owner transitions listed fields (`fields.<n>.writableBy: owner`) | write discipline of the standard («Writing»): CAS on curated sources; **overlay** on sync sources (seals the base value, retires when the source reaches it, contradiction → Needs you); auditable through `updatedBy` + the journal |
| `append-item` | add a child to an `appendOnly` sub-kind | declared `writeMerge` (union by keys + order) |
| `move-item` | move a child between parents | FIXED semantics of the verb: destination before source (a crash ⇒ a visible duplicate, not a loss), idempotent retry; the parent's computed fields are recalculated |
| `ensure-record` | ensure ONE reserved record (`id`) of a top-level kind in a project folder the source reads (plans: the project's list `plans/tasks.plan.json`) | born from `seed` when missing, exclusive write — never overwrites one that exists. With `rotate`, once a month the children that match `when` (except those a staying child names through `keepReferencedBy`) are written to `into` (`{{month}}` = the closed month; union by id, never overwritten) BEFORE they leave; their ids go to `retired` and are never reused; `stamp` keeps the month. With `undated: "old"`, inside that `when` a `since(…)` with no recorded transition counts as old. `retired` never shrinks: the kernel rebuilds it as the union of the ids in the `into` archives that already exist; if a child is both live and in an archive, the live one wins (and on the next rotation its copy replaces the archived one). The kernel MAY also rotate in a sweep of its own (once per location and day), only over a record that already exists — the sweep never creates it. Owner only |
| `claim` | take ONE task: add an id to the `link` collection of the `subKind` (an identity collection — plans: `conversations`) and apply `set` (`{status: in_progress}`) in the SAME write — except in the states of `keep` (plans: `[blocked]`), where the claim links without touching the state | FIXED semantics of the verb: `link` is a collection of the `subKind`; adding the id is idempotent (already listed ⇒ not duplicated) and `set` applies all the same; only fields with declared states in `set`; `by` ⊂ {`owner`, `task-owner`} — `task-owner` = the agent that `roles.task.owner` names in that record (requires the role). If that id's thread had been released, the same write appends `{session, released: false}` to the releases collection |
| `release` | release ONE conversation from a task: append a mark `{session, released: true, at, by}` to the `link` collection (= `roles.task.releases`) | FIXED semantics of the verb: only appends, never rewrites or deletes a mark; the last mark of each thread, by position, decides (no marks or `released: false` ⇒ current; `true` ⇒ past); idempotent only against the last mark of its thread. Without `dispose`, it does not change the task's state. With `dispose: {field, from, default, allowed}` the SAME write as the mark sets `field` to the requested state (one of `allowed`) or, when none is requested, to `default` — only if the task is in `from` at write time **and** the released thread was the last current one; if another current thread remains, or the task is in another state, the state is untouched and the response says `kept: <state>`; a mark that already existed (`written: false`) does not touch it either (`kept` + `already: released`); a requested state outside `allowed` ⇒ 400. `field` is the `subKind`'s state field; `from`, `default` and `allowed` are declared states. `set` stays forbidden on release. `by` ⊂ {`owner`, `task-owner`} |
| `agent-record-write` | the producer changes its own records through the API with its bearer | derived from location; never someone else's records |
| `ack` | a persistent «seen» | the needs-you acknowledgement pattern |
| `open` | navigate to the entity/anchor | |
| `message-agent` | a message to the producer, optionally from `templates` | every templated message carries provenance («composed from record X via silo Y»); it never passes through the owner's prose |
| `kernel-verb` | the owner asks the KERNEL for a mutation of its own records: `{verb: kernel-verb, name, kind, when?}` (21-11, a v0 addition — System 0.2.0) | only over a `kernel` source; `name` from an ENUMERATED, closed catalog (below, «Kernel-verbs») that the kernel kind admits (`verbs` in its entry); `kind` the manifest's kind that presents it; `when` optional, a predicate over the record (when the page offers the door). A name the kernel does not know rejects the manifest. Always an owner gesture — an agent acts from its own shell; the kernel re-checks its guard over live data at the gesture and the answer says in words what happened; the event goes to the record's story |

Over a `kernel` source, only `open`, `ack` and the `kernel-verb`s its kind
admits: kernel data is never written by a silo verb.

Annex / later: `re-anchor` (an owner gesture), `hand-off`, `create-automation`;
more names in the `kernel-verb` catalog (the meta-silo's Install/Uninstall).

## Kernel-verbs — a closed catalog

A `kernel-verb` is a mutation by the kernel, declared and visible as such: the
silo NAMES it, the kernel does it (there is no code in the manifest). The
catalog is **enumerated and closed** — «a kernel source» is not enough of a
guard: each name enters with its step, its kind and its guard, and names are
only added (like the slots). Each one is admitted by the kernel kind in its
entry (`verbs`); its **guard** is a boolean field the kernel writes on every
record of the kind — whether the verb applies to THAT record now (the page
hides the door when it is false) — and that the kernel checks again at the
gesture over live data, whatever the page said. Every kernel-verb is the
owner's: an agent bearer never runs one. The install/update dialog says it as
its own strong permission («a new kernel-verb: … — lets Silos …»). Each name
brings two words for its door from the catalog: the door's («Stop») and the one
shown while the kernel works («Stopping…», 21-11) — the page shows it from the
click until the answer and the re-read records, never a mute door.

| Name | Kind | Guard | Door | What it does |
|---|---|---|---|---|
| `stop-process` | `process` | `stoppable` | Stop · Stopping… | re-reads the live process table; the root must still be the same process (pid AND start — a reused pid is a stranger, never signalled); gathers the tree as it is NOW (root and descendants, as a scan folds it; no engines, no other roots); SIGTERM to all, a short grace (up to ~5 s, awaited without blocking and ended as soon as the whole tree is gone — liveness re-read every ~100 ms), SIGKILL to the survivors (each re-verified by its start); the record is `exited` at once with `stoppedAt`, `stoppedBy: owner` and `why` «stopped by you». Answers: stopped N · was already gone · K did not exit. Never this server's tree (`origin: silos`), never another user's process (`origin: other-user`) |
| `remove-worktree` | `worktree` | `removable` | Remove · Removing… | re-reads the live facts: still a linked worktree of a project Silos knows (never the main checkout), not locked, nothing of it missing from the default branch (`ahead − landed = 0`), no tracked change, no process inside (the process table read afresh), its conversation not running — any of them moved ⇒ refused in words, nothing touched. Then: a `git bundle` of the branch into Silos' trash when it landed only by patch; every file git does not track (untracked AND ignored — a gitignored plan or `.env` is data too) MOVED into the same trash folder (`trash/worktrees/<moment>-<name>/`, emptied by the trash's own 30-day purge); `git worktree remove` (never `--force`); the branch deleted — `-d` when it is an ancestor of the default branch, `-D` only after its bundle. Never the stash. The record is `removed` with `removedAt`, `removedBy` and `why`. The SAME path is the one Silos takes by itself (below, `worktree`) |
| `start-instance` | `instance` | `startable` | Start · Starting… | brings an instance to life with the steps the owner approved — the ONLY way one starts (approving a silo installs and starts nothing). From `absent` or `retired`: when the target bills, says its cost words and waits for the owner's yes; resolves the release (over data that is still there, the one it last ran; else the newest of the line); carries out the target's steps — on a machine `install`, `add` (each package laid in its data directory, made now or the one left), then `run` over it; on a container platform the `image` with its `env` over its volume — and asks `health` within the window. From `stopped` or `failed`: the installed release again, never an upgrade. `running` when it answers; if not, what was started is stopped and the record is `failed`, `why` naming the step that failed with the tail of its output (secret values masked). Refused in words, nothing touched: a required secret the Vault does not hold, a runtime that cannot be had, steps on record that are not the ones approved |
| `open-instance` | `instance` | `openable` | Open · Opening… | re-reads the instance's health and answers with what to open. It changes nothing — a door, not a mutation: the kernel is asked because only it knows whether the instance answers NOW; one that does not is said so instead of opened. What the page does with the answer is the kernel's: an instance with a `door` (below, «Targets», the door) is shown INSIDE a page of the kernel's — the kernel's own navigation around, the app in a frame — and so opens from wherever the kernel itself is reached; any other opens its `url` in a new tab. A `this-machine` instance without a door opens from the kernel's own machine only: asked from anywhere else, the answer says so and opens nothing |
| `stop-instance` | `instance` | `stoppable` | Stop · Stopping… | stops what `run` started, the way its target stops things (`this-machine`: the instance's own process group, verified by pid AND start — SIGTERM, a short grace, SIGKILL to the survivors). The record is `stopped` and STAYS so — across kernel restarts, upstream releases and the `auto` switch — until the owner starts it; its install, its data and (where the target keeps one) its address stay, and what it holds on the kernel's own address stays its own — answered as not running |
| `upgrade-instance` | `instance` | `upgradable` | Upgrade · Upgrading… | moves the instance to `availableVersion`: re-reads upstream (the release must still be there, inside the line); puts the new release in place the way its form does — on a machine, installed BESIDE the one running, the old stopped and the new started; on a container platform, the SAME image deployed again with the new `{version}` — over the SAME data and address; asks `health`. Healthy: `running` at the new release, the old kept as `previousVersion` (one, never more). Not healthy within the window: the previous release is put back over the same data — `lastUpgrade: rolled-back`, `failedVersion` set (the switch never tries that release again by itself), a Needs you row, and one message to the silo's keepers (below, `instance`). If the previous one does not come back either: `failed`, said so. The SAME path is the one the kernel takes by itself when the instance's switch is `auto` |
| `rollback-instance` | `instance` | `revertible` | Roll back · Rolling back… | returns to `previousVersion` over the same data, health-checked like any start. The RELEASE comes back, the data does not: it stays as the newer release left it. The instance is then `pinned` there (the switch would undo it otherwise) and has no previous version until its next upgrade. The SAME path the kernel takes after an upgrade that did not come up |
| `retire-instance` | `instance` | `retirable` | Retire · Retiring… | takes the instance down for good. When its target keeps billing for what stays, it says so first and waits for the owner's yes («its volume stays on Railway, which keeps billing its storage until you delete it there»). Then: stops it, removes its installed releases (`this-machine`: into the trash) and gives back what the target lent it (its port, its address) — not what it holds on the kernel's own address, which is its silo's for as long as the silo is installed. **Never its data**: the data directory or volume stays where it is; the record is `retired` and says where (`data`) and what the target keeps billing for it. The SAME path the kernel takes when the silo is uninstalled, or an update drops the app or the target — said in that dialog. A later `start-instance` resumes the record over that data |
| `signin-instance` | `instance` | `signable` | Sign in · Opening… | hands the owner, ONCE, the sign-in link the app printed — the capture of its `signin` step (below, «Steps»): the instance's own address followed by the match, never another origin — and forgets it; the page opens it where it shows the app: its frame, or a new tab. The capture lives in the kernel's memory alone: never in a record, an event, the journal or a log, and the event of this gesture says that the owner signed in, not with what. Dropped when used, 10 minutes after the app printed it, or when the instance stops; with none left, a `signin` step that declares `mint` has the kernel make a fresh one there and then (never held: it goes into the answer alone); without it the answer says so and how to get another (start the instance again) |

The seven of `instance` (25-12) are the first kernel-verbs through which the
kernel RUNS something a manifest declared. What they run is the instance's
steps as the owner approved them (below, «Steps») and nothing else: a verb
re-checks that the steps on record are the approved ones before it executes
any. A manifest with `spec.apps` MUST declare at least `stop-instance` and
`retire-instance` — what a silo can have started, its owner can always stop
and take down — and `signin-instance` exactly when one of its targets declares
a `signin` step (`conformance.md` §14).

## Field types

| Type | Shape | Notes |
|---|---|---|
| `string` | string | `empty`, `oneOf`, `max` |
| `number` | a finite JSON number | e.g. a usage window's `percent`: comparable with numeric literals; never summable (`sum` is `money` only); the cell says it as is — unless it declares `unit` (21-11): then it says it with the unit and at most one decimal («41.5 %», «1,240 MB»); right-aligned |
| `email` | a normalizable string (`trim-lowercase`) | future basis of the `party` role (annex) |
| `url` | string | |
| `timestamp` | ISO; `granularity: day` accepted | the envelope's `at` |
| `money` | `{amount: number, currency}` **already normalized** | parsing localized strings («71,00») is the PRODUCER's job; aggregatable with `sum`, currencies never mixed |
| `boolean` | bool | |
| `actor` | an agent id or a human name | soft resolution: if it matches an agent id, it anchors; otherwise it is a person. Enables `is human` |
| `path` | a path relative to the project | |
| `attachment` | a path to a document | confined like the globs; opens in the existing viewer |
| `refs(<sub-kind>)` | sibling ids | `withinParent: true`; enables `all(refs, …)` / `any(refs, …)` |
| `object` | a JSON object | preserved as is and read only by a role (the wait `{owner, action, asked?, options?}` of the `task` role); never a column, never compared |

**A field's presentation** (21-11, voice only): `label` — the words the column
header and the record page use for it («memory», «started»; a view's `at` is
said with the label of the field the envelope maps it to); `unit` — only on a
`number`: the unit of its cell. A `unit` on any other type does not validate.
Neither changes what is compared, filtered or aggregated.

## Envelope roles

**`due`** — the record's future; it feeds predicates (`due < now + 7d`) and the
Horizon strip (annex). Optional `word`: the word the row uses for that future when
it is not a due date — «resets» for a usage window («… · resets Nov 1, 05:00
UTC»); absent = «due». Voice only. `party` stays in the annex (claiming it from
names instead of normalized addresses would fabricate false joins).

**`task`** — a kind or sub-kind declares `roles.task: {owner, dependsOn,
waitingOn?, nextCheckAt?, conversations?}`: which fields are the owner, the
dependencies, the wait `{owner, action, asked?, options?}`, the next check and
the conversations.

- The wait is read from the raw object: `owner` (who), `action` (what is needed),
  `asked` (a string: the question in words — the Needs you row says it as its main
  text, «Finance asks: …») and `options` (a list of 1 to 4 strings of up to 40
  characters when the answer is a choice). An `asked` or `options` outside that
  shape is ignored and never invalidates the record; they are not fields of the
  task and do not enter the field dictionary.
- The kernel then computes, **on request** (never written, like `since()`), five
  names readable in predicates: `waiting` (waits on someone, or a `nextCheckAt`
  still to come), `gate` (an open task of an agent depends directly on this one),
  `stalled`, `stalledCause` and `stalledBy`.
- The stall rule: every open task has a KEPT next step — a live conversation, a
  wake on its way, a human owner with nothing open below (a person's task on
  open dependencies is walked like any other), a healthy chain of blockers, a
  wait with an owner, or a next check. The ten causes: `unowned`,
  `blocked-on-nothing`, `blocker-missing`, `blocker-cycle`, `blocker-parked`,
  `blocker-cancelled`, `owner-cannot-run`, `review-without-reviewer`,
  `in-progress-nothing-live`, `owner-outside-project` (its owner is an agent
  that does not work in the task's project — nobody moves it until the owner
  gives it to an agent of that project); `stalledBy` names the FIRST stalled task of the
  chain, not the one at the top. A dependency on a task the plan's file holds
  but cannot be read is no stall (the reader says it).
- The values of `stalledCause` are computed by the kernel, never declared by a
  manifest: they are not catalog entries and may change within v0 (no
  reference manifest names one) without a new `apiVersion`.
- Live facts are injected: `isLive(session)` and `wakes(agent)` (now · beat ·
  never); without them nothing is live and nobody wakes.
- It reads the states by their standard names (pending, in_progress, in_review,
  blocked, done, cancelled); only `done` resolves a dependency.
- The walk has no depth cap and is linear (each task looked at once); a cycle is
  its own cause (`blocker-cycle`), never a silence.
- **The owner's note that reopens** (Silos semantics of `roles.task`, spec
  2026-11-21 D17): an `append-item` by the owner into the task's notes — the
  appendOnly sub-kind of the task the owner may append to whose words are a
  `text` (the kernel's `noteOf`) — on a task whose `owner` is an agent in play,
  that is closed (`done`, `cancelled`) or `blocked` with nothing holding it but
  Silos' own `unstick …` wait, reopens it IN THE SAME WRITE: the `unstick` wait
  goes, and the state becomes `blocked` while a dependency not done, a wait or a
  next check ahead still holds it, else `pending`. Only when the manifest lets
  the owner set the state field. Never a person's task, an archived agent's or
  nobody's; never a note starting `Dropped:` nor one an owner's verb that closes
  writes. The same write is never swallowed by the two-minute dedupe of
  append-item. A manifest declares nothing for it.

## Nested sub-kinds

A sub-kind MAY declare its own — the `notes[]` and `conversations[]` of a task —
**two levels at most** (record → child → grandchild; a third does not validate).
They are read, lifted (`lift`), evaluated, journaled and accept `append-item` just
like direct children; a grandchild's key is
`<record>/<collection>/<child>/<collection>/<id>` (`folder:/w/plan/tasks/t4/notes/0`).
An unreadable grandchild does not bring its child down: the record names it in its
remarks.

## Kernel kinds — `kernel-kinds/v0`

What a `kernel` source can present: data the kernel ALREADY has, without reading
anyone's files (`source: {type: kernel, root: kernel, kind: <kind>}`). Each later
built-in feature that moves onto the standard extends it with its reference
manifest. Rules:

- **Versioned like the slots**: entries (kinds, fields, states) are **only
  added**; renaming or retiring one is a major version of the standard. The
  catalog's version travels with `apiVersion` (`silo-standard/v0` ⇒
  `kernel-kinds/v0`).
- **Unprefixed, reserved names**: `process` belongs to the kernel; a silo's kinds are
  always qualified (`<silo>/process` is the PRESENTATION a silo declares over the
  kernel kind `process`).
- **The kernel writes, the silo presents**: the manifest declares the states'
  labels, identity, views and slots; the states, fields, types and envelope are
  the catalog's (the validator requires it, `conformance.md` §5). Over kernel data
  a v0 silo may only `open`, `ack` and declare the `kernel-verb`s the kind admits
  (`verbs` in its entry; a closed catalog, above) — the mutations are the
  kernel's, never the silo's.
- **Producer `kernel`**: `producer.role: kernel` — no agent to bind, no
  instructions to inject, no sync. A reserved value: only a kernel source carries
  it. The exception is declared by the kind: `binds: producers` (`task-wake`,
  below) — the kernel writes ABOUT bound agents, and the silo names their role.
  `instance` (below) declares it too, for agents the kernel ASKS: the keepers
  of an app.
- **The `platform` anchor**: platform data — the record belongs to no agent,
  folder or conversation. It is the DECLARED absence of a hub: it has no hub page,
  its Needs you row has no agent, and the project page does not list it; only a
  kernel source sustains it.
- **Derived convention `kernel:<kind>`**: the transition journal of kernel data
  lives in `conventions/kernel%3A<kind>/` — a space no `files` source can derive
  (their roots are agent-state and project), so it needs no list of reserved
  names.
- **The dialog's words**: a kernel source has no paths to list; the catalog says
  what each kind reads in plain words, and the install dialog quotes it as is.
- **Several kernel kinds, one silo** (21-11, System 0.3.0): one kernel source
  feeds the silo's one kind, whatever its name (`task-wake` is presented as
  `wake`); a silo with SEVERAL kernel sources — the same question asked of two
  kinds (System: processes and worktrees, «what conversations left on this
  machine») — names each of its kinds like the kernel kind it presents, and
  that name is the link (no other field). Every kind fed by exactly one
  source, otherwise the manifest is refused in words. A kind written about
  bound agents (`binds: producers`) still stands alone. Files and kernel data
  never feed one silo.

### `task-wake` — a wake of task mode

One record each time an event of a plan task calls its owner bound to task mode —
its blockers done, its subtasks done, an owner's note, its `nextCheckAt` due. It
waits (`queued`) while the owner's conversation is in a turn or held by a console;
it arrives (`delivered`) when the turn starts; it is superseded (`superseded`)
when the task moved on before it arrived. Reads: *its wakes: each time Silos woke
an agent on a task, and why*.

**`binds: producers`**: the kernel writes these records ABOUT the agents the
operator binds to the producer role of the silo that presents them. That silo
names an agent role (never `kernel` or `any-agent`), MAY carry
`producer.instructions` — the protocol those agents receive at start, through the
same channel as any producer — and never `sync`; its brief names no record paths:
the bound agents write nothing in it. A kind without `binds` follows the rule
above (producer `kernel`, nobody to bind).

| State | Terminal | When |
|---|---|---|
| `queued` | no | fired; waits for the turn (in progress, console open, no-progress brake, daily cap) |
| `delivered` | **yes** | its turn started in the task's conversation |
| `superseded` | **yes** | the task closed, changed owner, or the agent left the mode before it arrived |

| Field | Type | Notes |
|---|---|---|
| `id` | string | **envelope `id`**: `<agent>~<plan>~<task>~<reason>~<n>` |
| `state` | state | **envelope `state`** |
| `at` | timestamp | **envelope `at`**: when it fired |
| `updatedBy` | actor | **envelope `updatedBy`**: always `kernel` |
| `agent` | string | the bound agent it wakes |
| `task` | string | the task's record key in the plans silo |
| `ref` | string | `plan#task`, as it is said |
| `title` | string | the task's title when it fired |
| `reason` | string | `unblocked` · `children-done` · `owner-note` · `next-check` |
| `says` | string | the reason in plain words |
| `deliveredAt` | timestamp, optional | when its turn started |
| `session` | string, optional | the conversation it reached |
| `held` | string, optional | why it waits, in plain words |

### `execution` — an SDD execution, hung from its task

One record per SDD ledger (`.superpowers/sdd/<plan>/progress.md`, the one the
subagent-driven-development skill writes) that the kernel already reads — the copy
a conversation's ledger left in `<dataDir>/executions/<folder>/<session>.json`
(it survives the worktree) or a LIVE ledger in the checkouts of a managed folder
that no copy names (ledgers with no conversation that name the same document are
one execution: the most recent one speaks and names the others in
`otherLedgers`/`otherLedgersSay`). It runs (`running`) and fixes (`fixing`: a task
in a fix round) while something runs it; it stops (`stopped`: unfinished and
nothing runs it) and finishes (`done`: every counted task complete,
`done ≥ total > 0`). Reads: *the SDD ledgers your agents' conversations wrote —
read-only*.

**Parent `task`** (annex, «`task` anchor»): the kernel resolves the plan task it
hangs from and writes it in `task` — the task whose `conversations[]` holds the
session that wrote the ledger, otherwise the task whose `source` names the same
document (same main checkout, same path inside). Nothing more: no titles, no
guessing. A manifest over this kind MAY declare the anchor `{hub: task, from:
parent}`; over any other kind the validator refuses it. An execution with no task
is listed all the same.

| State | Terminal | When |
|---|---|---|
| `running` | no | tasks remain incomplete and something runs it: its conversation works, or the ledger was written within the live window |
| `fixing` | no | in addition, a task is in a fix round (`Task N: fix round R`) |
| `stopped` | no | tasks remain incomplete and nothing runs it |
| `done` | **yes** | every counted task is complete (`done ≥ total > 0`) |

| Field | Type | Notes |
|---|---|---|
| `id` | string | **envelope `id`**: `<folder>~<session>` (a conversation's copy) or `ledger~<ledger path, every non-alphanumeric → ->` (a live ledger with no known conversation) |
| `state` | state | **envelope `state`** |
| `updatedAt` | timestamp | **envelope `at`**: the ledger's last write |
| `updatedBy` | actor | **envelope `updatedBy`**: always `kernel` |
| `title` | string | the document's title (its first `# `), else the ledger's, else its folder's name |
| `done` | number | complete tasks (the ones the document names, when there is a document) |
| `total` | number | the document's tasks; with no document, the ones the ledger names |
| `totalFrom` | string | `document` · `ledger` — where `total` comes from |
| `gone` | boolean | the ledger no longer exists (worktree removed): the kernel's copy speaks |
| `ledger` | string | the ledger's path |
| `session` | string, optional | the conversation that wrote it |
| `folder` | string, optional | that conversation's folder, as the index names it |
| `agent` | string, optional | that conversation's agent |
| `project` | string, optional | the main checkout where the document lives |
| `doc` | string, optional | the document, inside its main checkout |
| `fixingTask` | number, optional | the first task in a fix round (while not `done`) |
| `round` | number, optional | its round |
| `task` | string, optional | **parent**: its task's record key in the plans silo |
| `taskRef` | string, optional | that task as it is said: `plan#task` |
| `edge` | string, optional | `conversation` · `document` — which edge hung it |
| `otherLedgers` | number, optional | ledgers with no conversation of the same document folded into this one |
| `otherLedgersSay` | string, optional | those ledgers and how far each got |

### `process` — a process a conversation left on the machine

(`reference/system.silo.json`, the recommended System silo; engine
`server/src/silos/processes.ts`, process table `proc-table.ts`.) A process is an
**indicator**, not a case — a test worker that lives 2 s is nothing to look at.
The case is a **process tree root** that either
carries a conversation's session id in its environment and has been seen alive
across scans for at least 60 s, or listens on a TCP port (recorded at once,
whether or not it comes from a conversation; one owned by another user, whose
process cannot be read, is a record that says so plainly: its port and no
command). Reads: *the processes your conversations started on this machine
and the ports they listen on*.

- **Attribution**: every process a conversation starts inherits its session id
  in the environment and keeps it when orphaned (reparented to init) — Silos'
  `SILOS_SESSION_ID` and the variables each engine declares it sets itself
  (`Harness.traits.sessionEnvKeys`; neutral code names no engine). No other
  name is read from the environment.
- **The engine is not a record**: the engine's process (the binary of a
  registered harness) IS the conversation; it is neither a record nor folded
  into one. A live engine above the root, or one carrying its session, says the
  conversation is running.
- **Roots**: among the processes with a session (engines excluded), a root is
  one whose parent carries no session; a shell wrapper (`sh -c …`) that only
  waits on one child yields the root to that child, repeatedly. Descendants
  fold into the root (`processes`, cpu and memory summed, ports unioned); a
  listener inside a conversation's tree belongs to that conversation.
- **Command redacted** before it is stored or served: the value after every
  flag or assignment whose name says token/secret/password/passwd/key/auth/credential
  (`--flag v`, `--flag=v`, `KEY=v`, also inside an `sh -c` script), a URL's
  userinfo and every long opaque blob → `[redacted]`; ≤ 200 characters; a
  script that prepares the shell and does `eval '<cmd>'` is said by `<cmd>`.
- **Stopping is the kernel's**: over this kind a v0 silo `open`s/`ack`s and
  declares the `kernel-verb` `stop-process` (21-11, an owner gesture — see
  «Kernel-verbs»). Its guard `stoppable` is written by the kernel on every
  record: `running` or `left`, readable (with pid and start), owned by this
  server's user, and not Silos' own tree. A stopped record says `stoppedAt`,
  `stoppedBy` and `why` «stopped by you».
- **Quiet end** (`quiet`, the only new thing in the catalog — PROPOSAL 21-11,
  pending the owner): `exited` is terminal but is not work done — Done today
  and the digest never list it (without this, every build or server that ends
  would be «done today — npm run dev exited» beside the pulse). The journal and
  the record's story count it all the same. The only other quiet end is
  `worktree`'s `removed` (below).

| State | Terminal | When |
|---|---|---|
| `running` | no | its conversation runs now (a turn, a live console of its thread, a live holder, a live engine in the table), or it belongs to no conversation |
| `left` | no | alive, and nothing of its conversation runs any more (closed, asleep or deleted) — label «left running» |
| `exited` | **yes** | a complete scan no longer finds that pid with that start; kept 24 h, then pruned; quiet end: never in Done today |

| Field | Type | Notes |
|---|---|---|
| `id` | string | **envelope `id`**: `<pid>-<start in ticks>` (a reused pid is another record); an unreadable listener: `port-<port>-<uid>` |
| `state` | state | **envelope `state`** |
| `startedAt` | timestamp | **envelope `at`**: when it started (an unreadable listener: when Silos first saw it) |
| `updatedBy` | actor | **envelope `updatedBy`**: always `kernel` |
| `command` | string | its command line, REDACTED |
| `origin` | string | `conversation` · `silos` (this server's tree — even if a conversation's shell started it: Silos is never something «left») · `machine` (this user's, outside any conversation) · `other-user` (another user's listener: its process cannot be read; 21-11, formerly `machine`) |
| `pid` | number, optional | absent on a listener whose process cannot be read |
| `cpu` | number, optional | % of one core, averaged over the last two scans (absent with a single scan or once `exited`) |
| `memoryMb` | number, optional | resident memory of the tree |
| `processes` | number, optional | processes folded into the record: the root and its descendants |
| `ports` | string, optional | the TCP ports the tree listens on: `4391, 5193` |
| `cwd` | string, optional | the root's working directory |
| `session` | string, optional | the conversation it comes from (its current session: the thread's tip after a `/clear`) |
| `folder` | string, optional | that conversation's folder, as the index names it |
| `agent` | string, optional | that conversation's agent |
| `conversation` | string, optional | its title as Silos shows it, or literally «a deleted conversation (4c440473)» — never an invented title |
| `why` | string, optional | in plain words — `left`: «its conversation was deleted» · «its conversation is not running»; `exited` by an owner's stop: «stopped by you» |
| `exitedAt` | timestamp, optional | when a scan found it gone (or the stop saw it go) |
| `stoppable` | boolean, optional | the guard of `stop-process`, written by the kernel on every record (derived from facts: it moves only with them) |
| `stoppedAt` | timestamp, optional | when the owner stopped it |
| `stoppedBy` | string, optional | who stopped it: `owner` |

The indicators (`cpu`, `memoryMb`, `processes`) move on every scan (every
30 s) and never count as a change: no journal, no notice to the kernel, no
record write — only a fact (record, state, ports, conversation) is one. What
is SERVED is at most one scan old: a read of the records asked for after a scan
reads the silo again once (no journal line — the indicators are not facts —,
at most one read per scan however often the page asks). `cpu` needs two scans:
before that it is absent, never 0.

### `worktree` — a git worktree a conversation left on the machine

(`reference/system.silo.json`, the recommended System silo's second view; engine
`server/src/silos/worktrees.ts`.) Three things create worktrees — an engine's
subagent isolation, conversations that follow a «feature = worktree + branch»
workflow, people by hand — and nothing closed them: on the machine that asked
for this kind, 45 had piled up. The case is one **linked worktree** of a
project folder Silos knows (the main checkouts of the agents' territories)
that is a git main checkout — `git worktree list`; the main checkout is never
a record, nor a prunable entry. Reads: *the git worktrees of your projects,
what of each is not in its default branch, and the conversation that made it*.

- **Measured against the default branch**: `origin/HEAD`'s branch when the
  repo has it locally, else the main checkout's branch, else `main`/`master`.
  `ahead` counts its commits (merges aside — a merge brings nothing of its
  own) not reachable from it; `landed`, those patch-equivalent to a commit of
  it (`git cherry`): a branch whose commits were cherry-picked is NOT unmerged
  work.
- **Attribution**: the sessions the engines place in it
  (`HarnessReader.worktreeSessions` — a transcript the engine moved there when
  its conversation entered the worktree; a child session spawned into it,
  counted for the session that spawned it), and conversations whose working
  directory is inside; else a process inside that carries a session id; else
  none («No conversation»). Liveness is the ONE rule the `process` kind reads
  (a turn, a live console of its thread, a live holder).
- **Processes inside**: read from the table the `process` kind already scans
  (`ProcessRecords.inside`) — `/proc` is never scanned twice; a removal reads
  it afresh at the gesture.
- **Silos closes the merged ones**: on its tick (every 60 s), a worktree that
  is `merged`, `removable`, and idle for **6 h** (`WORKTREE_IDLE_CLOSE_MS`) —
  from the latest of its last commit, the birth of its `.git` file and the
  last time Silos saw it in use or changing (HEAD or `git status` moved; kept
  in the kind's own store) — is removed by the SAME path as `remove-worktree`,
  `removedBy: silos`, `why` «removed by Silos — merged and idle for 6 h». An
  `unmerged` worktree is NEVER removed by Silos, whatever its age. Always on
  (the System silo has no owner setting of its own); `SILOS_NO_WORKTREE_SCAN=1`
  turns the whole scan off (isolated test servers).
- **Quiet end**: `removed` is terminal and quiet, like `exited` — never Done today.

| State | Terminal | When |
|---|---|---|
| `in-use` | no | a live process works inside it, or its conversation runs — wins over the other two; label «in use» |
| `merged` | no | nothing of it is missing from the default branch (`ahead − landed = 0`) and no tracked file changed |
| `unmerged` | no | it holds commits or tracked changes the default branch does not have (or its default branch can't be told) |
| `removed` | **yes** | removed — by the owner, by Silos, or found gone (`git worktree list` no longer names it: removed outside Silos); kept 24 h, then pruned; quiet end |

| Field | Type | Notes |
|---|---|---|
| `id` | string | **envelope `id`**: `wt-<hash of its real path and the birth of its .git file>` (a worktree re-created at the same path is another record) |
| `state` | state | **envelope `state`** |
| `lastCommitAt` | timestamp | **envelope `at`**: its HEAD's commit time |
| `updatedBy` | actor | **envelope `updatedBy`**: always `kernel` |
| `path` | string | its folder, relative to its project when inside it (`.claude/worktrees/x`), else absolute |
| `dir` | string | the same, absolute (its real path) |
| `project` | string | the main checkout it belongs to — also the `project` facet |
| `branch` | string, optional | its branch (absent: a detached HEAD) |
| `base` | string, optional | the default branch it is measured against |
| `ahead` | number | its commits, merges aside, not reachable from the default branch |
| `landed` | number | of those, the ones patch-equivalent to a commit of the default branch |
| `changes` | number | tracked files modified or staged |
| `leftovers` | number | untracked entries (`git status ??`) — they go to the trash on removal (ignored files too, uncounted) |
| `processes` | number | live processes whose working directory is inside it |
| `session` | string, optional | the conversation that made or works it (its current session) |
| `folder` | string, optional | that conversation's folder, as the index names it |
| `agent` | string, optional | that conversation's agent |
| `conversation` | string, optional | its title as Silos shows it, or literally «a deleted conversation (4c440473)» |
| `why` | string, optional | the state (and the guard) in plain words: «its 3 commits landed in main by patch (cherry-picked)» · «2 commits not in main, 1 tracked file changed» · «removed by you» |
| `removable` | boolean, optional | the guard of `remove-worktree`, written by the kernel on every record: `merged`, not locked, the machine's processes readable |
| `removedAt` | timestamp, optional | when it was removed (or found gone) |
| `removedBy` | string, optional | `owner` · `silos`; absent: removed outside Silos |
| `trash` | string, optional | the trash folder its leftovers and its branch's bundle went to |

### `instance` — an app the kernel keeps alive somewhere

(`reference/roam.silo.json`, 25-12.) One record per app a silo declares
(`spec.apps`), on the target the app is born on — `this-machine`, where the
kernel itself runs, when the app declares it; else the one target it declares
— from the moment the silo is approved, before anything runs: the app is
`absent` there, and its record is the door where it comes to life
(`start-instance`). A further declared target has a record only once the
owner places the app there (below). The kernel writes every field; what it
runs is the app's steps on that target (below, «Steps» and «Targets») as the
owner approved them. Reads: *the apps this silo
has Silos install and keep alive — where each runs, the version it is on,
whether it answers, and what its upstream has published since*.

- **Scoped to its silo**: an instance exists FOR the silo whose app it runs. A
  silo over `instance` reads the instances of its own `spec.apps` and no other
  silo's; its derived convention is `kernel:instance~<silo>`, so two apps
  silos never read the same records and the coexistence gesture
  (`conformance.md` §4) does not arise between them. At most one instance per
  app and target.
- **One instance by default, where the kernel runs** (25-12, Roam 0.2.0): the
  kernel knows where it runs — a computer, a server, a container on a
  platform — and that is where an app runs: `this-machine` is that place,
  whatever it is, so an app follows its kernel. Every other declared target
  is an OFFER, never an instance the kernel makes by itself: the instance's
  page names it («Also run it on Railway»), and the owner taking it
  publishes one more record there, `absent`, which starts like any other.
  That placement is the operator's — kept in the operator's store, never
  declared by a manifest, never an agent's — and is taken back the same way
  while its record is `absent`.
- **Through the kernel's own door**: an instance whose steps declare `door`
  answers on the kernel's OWN address — at the addresses the steps declare,
  its page inside a page of the kernel's (below, «Targets», the door) — and
  `door` says so on the record. Nothing is set up for it and nothing about
  it is the operator's to choose: no host name, no port, no certificate. It
  follows the kernel wherever the kernel is reached. What it holds there it
  holds while its silo is installed, running or not.
- **`binds: producers` — the keepers**: the silo names an agent role (never
  `kernel` or `any-agent`), MAY carry `producer.instructions`, never `sync`.
  The agents the operator binds to it — none is allowed — are the app's
  keepers: they run NO step, hold no verb over an instance and write nothing
  in it. When a step fails — an upgrade that was rolled back, a start that did
  not come up, an instance the kernel gave up restarting — the kernel sends
  each keeper ONE message: the steps as they ran, the outcome of each, and the
  tail of the output with secret values masked. A keeper answers in words, for
  the owner to act on; to change the steps it drafts a new version of the
  silo, which goes to approval like any other.
- **Its Needs you rows are the kernel's**: «Roam 1.12.0 available · Upgrade»
  (switch `manual`), «Roam's upgrade to 1.12.0 did not come up — back on
  1.11.0» and «Roam is not answering» are composed by the kernel, the same row
  for every versioned thing (`silo-standard-v0.md`, «Versions and the upgrade
  switch»). A manifest over `instance` declares no `needs-you` entry
  (`conformance.md` §14): it would say twice what the kernel already says.
- **The switch is the operator's**: `upgrades` says how the instance follows
  its upstream — `manual` (a newer release raises a row and waits for
  the owner), `auto` (born so when the app is newly added: the kernel takes
  `upgrade-instance`'s path by itself, from `running` only) or `pinned` (stays on its release: no upgrade, no row;
  `availableVersion` still says what exists). It is kept in the operator's
  store and changed on the instance's page, never declared by a manifest.
- **Upstream**: the kernel asks the app's upstream for its newest stable
  release inside the declared `line` — an anonymous read, at the kernel's own
  cadence, silent on failure (`checkedAt` says when it last answered).
  `availableVersion` is present only while that release is newer than the one
  installed.
- **Supervised**: the kernel keeps asking `health` at its own cadence. An
  instance whose process ended is started again — the same release, the same
  data — with a growing wait; one that does not answer is `unhealthy` while
  the kernel still tries, and `failed` once it has given up: it then waits for
  the owner. A `stopped` instance is never started by the kernel.
- **Quiet ends**: `absent` and `retired` are terminal and quiet — an instance
  never feeds Done today. A `retired` record is kept, never pruned, while its
  data exists: it is what says where that data is.

| State | Terminal | When |
|---|---|---|
| `absent` | **yes** | declared, never started on this target — or retired, and its data since gone: nothing installed, nothing running, no data; label «not installed»; quiet |
| `starting` | no | the kernel is installing or starting it; it has not answered healthy yet |
| `running` | no | started, and its last health check answered |
| `unhealthy` | no | started, but not answering, or its process keeps ending; the kernel is still trying |
| `upgrading` | no | an upgrade or a rollback is in progress |
| `stopped` | no | stopped by the owner; its install, data and address kept; stays so until `start-instance` |
| `failed` | no | an install, a start or a rollback did not come up and the kernel stopped trying; `why` names the step; it waits for the owner |
| `retired` | **yes** | taken down for good — by the owner, by an uninstall, or by an update that dropped it; its data stays where `data` says; quiet end; `start-instance` resumes it |

| Field | Type | Notes |
|---|---|---|
| `id` | string | **envelope `id`**: `<silo>~<app>~<target>` |
| `state` | state | **envelope `state`** |
| `changedAt` | timestamp | **envelope `at`**: when its state last changed |
| `updatedBy` | actor | **envelope `updatedBy`**: always `kernel` |
| `app` | string | the app's `id` in the manifest |
| `name` | string | the app's `name` — how the record is said |
| `target` | string | the target's name in the catalog (`this-machine`, `railway`) — also the `target` facet |
| `where` | string | the target in plain words, as it is for THIS kernel: «this machine» · «next to Silos, on Railway» (a kernel that runs in a container there) · «Railway» (a service of its own) |
| `url` | string, optional | the address the app itself listens at: loopback on `this-machine` — where the kernel's own machine opens it without the kernel —, the platform's on `railway`; absent until the target has given one. An instance with a door is opened through the kernel instead (`door`) |
| `door` | boolean, optional | it answers on the kernel's own address — at the addresses its steps declare, its page inside a page of the kernel's (`this-machine`, an app with a `door` step) — and opens from wherever the kernel is reached; absent: it opens at its `url` |
| `version` | string, optional | the release installed — running, or the one it last ran; absent while `absent` |
| `availableVersion` | string, optional | its upstream's newest stable release inside the line, only while newer than `version` |
| `previousVersion` | string, optional | the release `rollback-instance` returns to: the one before the last upgrade, its install kept; absent after a rollback |
| `upgrades` | string | the operator's switch: `manual` · `auto` · `pinned` |
| `health` | string | `ok` · `failing` · `unknown` (never asked, or not running) |
| `healthAt` | timestamp, optional | when it last answered healthy |
| `checkedAt` | timestamp, optional | when its upstream last answered the kernel's question |
| `upgradedAt` | timestamp, optional | when the release it is on was put in place: its first start, an upgrade or a rollback |
| `lastUpgrade` | string, optional | how the last upgrade attempt ended: `ok` · `rolled-back` · `failed` |
| `failedVersion` | string, optional | a release whose upgrade did not come up here; the `auto` switch never tries it again |
| `why` | string, optional | the state (and the guards) in plain words: «1.12.0 did not answer within 2m — back on 1.11.0» · «stopped by you» · «add RAILWAY_TOKEN to the Vault to start it» · «Silos now uses /icons/ itself: Roam no longer answers there» · what its target bills for |
| `stage` | string, optional | while `starting` or `upgrading`, what the kernel is doing: `download` (the release's files, fetched by the kernel) or `install` (put in place by npm) · `start` · `health` (waiting for it to answer) |
| `stageDone` | number, optional | with `download`: the bytes fetched so far — only where the upstream lists its files' sizes |
| `stageTotal` | number, optional | …of the bytes they are |
| `data` | string, optional | where its data is kept, in words the owner can act on: a folder of this machine, a volume by its name on a platform; absent while there is none |
| `openable` | boolean, optional | the guard of `open-instance`: `running` or `unhealthy`, with a `url` or a door |
| `startable` | boolean, optional | the guard of `start-instance`: `absent`, `stopped`, `failed` or `retired`, its target still declared, the target's credential and every declared secret in the Vault |
| `stoppable` | boolean, optional | the guard of `stop-instance`: `starting`, `running` or `unhealthy` |
| `upgradable` | boolean, optional | the guard of `upgrade-instance`: `running` or `unhealthy`, with an `availableVersion` |
| `revertible` | boolean, optional | the guard of `rollback-instance`: `running`, `unhealthy` or `failed`, with a `previousVersion` whose install is still there |
| `retirable` | boolean, optional | the guard of `retire-instance`: any state but `absent`, `upgrading` and `retired` |
| `signable` | boolean, optional | the guard of `signin-instance`: a sign-in link the app printed is waiting — for at most 10 minutes — or its steps declare how to make one (`signin.mint`) and it is `running` or `unhealthy`; the link itself is never a field |

## Parts of Silos — the app that runs nothing

`apps[].part` `{path, holds?}`: the kernel serves the app itself at `path` (a
path of Silos' own, one segment), and `holds` says in a few words what is
inside. No steps, targets, upstream, secrets or instance. Restrictive and
closed to Silos' own shipped manifests (`conformance.md` §14). Its one member
is `reference/console.silo.json`.

`spec.apps` (25-12; `reference/roam.silo.json`, and `reference/orca.silo.json`
for an app released on GitHub that starts coding engines). A manifest carries **no free
code**: what it can make the kernel run is steps from this closed catalog,
declared per target, that the kernel executes itself and the owner sees
literally at approval — every step as written, placeholders included. The
producers run none of them. Steps are **only added**, and a step, a key or a
placeholder this kernel does not know refuses the silo (restrictive: below,
«Schema field classes») — a step is never skipped.

**Two forms, by the kind of target.** A target that runs a process on a
machine takes the **package form**: `install` and `run`. A target that runs a
container takes the **image form**: `image` and `env`. `port`, `health` and
`data` are declared in both, in the shape each needs; `signin` is optional in
both; the package form MAY also declare `add` (further packages laid in the
app's data), `providers` (it is given the operator's keyed providers — 25-12,
Roam 0.4.0), `engines` (it may start the kernel's coding engines, on the
account the operator picks — 27-12, Orca 0.1.0), `home` (its home is a folder
of its own inside its data) and `projects` (the operator's project folders,
linked there), `machines` (the machines the app says it works on, read and
shown — all three 28-12, Orca 0.5.0) and `door` (the app answers on the kernel's own address and is
shown inside the kernel — 25-12, Roam 0.2.0); the app declares its `secrets`
once. Which form a target takes is the catalog's (below, «Targets»), never
the author's. v0's app is one long-lived HTTP service on one port with one
place for its data; another shape enters with the reference manifest that
needs it.

| Step | Form | Declared as | What the kernel does | Never |
|---|---|---|---|---|
| `install` | package | `{ npm: "{upstream}@{version}", node: "26.15.1" }` | fetches the app's own upstream package at the exact release it resolved, with its dependencies, into a place that belongs to the instance alone — one per release, so the one before stays for rollback; checks that the package itself provides the `run` command; provides the runtime: Node of the declared major, at the declared release or newer | another package, a range or a tag (`npm` is a const); a registry other than the public one; a package lifecycle script — install scripts are OFF, so the only code of the app that runs is the `run` step's; the machine's own Node replaced |
| `install` (release) | package, for `upstream.github` | `{ release: { "linux-x64": [{ asset: "app-{version}-x64.tar.gz", take: "app-{version}", into: "server" }] }, bins: { appd: "server/main.js" }, node: "26.15.1" }` (27-12, Orca 0.1.0) | for an app its publisher releases as files on GitHub: per platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`), fetches the NAMED files of the exact release — `.tar.gz`/`.tgz`, or a `.deb` that is opened as an archive — checks each against the sha256 GitHub publishes for it, and lays `take` (one folder of the archive; absent: all of it) as the folder `into` of the release's own place, `{release}`. `bins` names the scripts of it that `run` and `signin.mint` may start — the kernel runs each with its own Node (`node`, as above) | running anything of the archive to lay it (a `.deb` is never installed: no maintainer script, no file outside the instance's place); a file GitHub publishes no checksum for, or that does not match it; a platform that is not named (the instance does not start there, and says so); a `take` or a script that leads out of its archive or release; a binary of the release started directly — the kernel starts Node, and the script it was told |
| `add` | package, optional | `[{ bundled: "roam/door", into: "plugins/door" }]` · `[{ npm: "example-plugin@1.2.0", into: "plugins/example" }]` | before `run`: makes that folder of the instance's data hold exactly the files of that package at exactly that release, from ONE of two closed sources — `bundled`, a package the kernel itself ships (read from the kernel's own install, reviewed as the kernel's own code, moving only with the kernel's release; a name it does not ship refuses the silo), or `npm`, fetched once from the public registry, the package ALONE — and put back at any start that finds the folder changed: what an app loads from its own folder (a plugin, a theme). Named whole and shown as written at approval: code its publisher wrote, which the manifest names and never carries. It lays only where nothing is, or over what it laid itself; a folder laid for an entry the approved steps no longer carry goes to the kernel's trash | a range, a tag or another registry; a dependency installed, a lifecycle script run, a bin of it started (the one process is still `run`'s); a place outside `{data}`; a folder the kernel did not lay replaced — that start fails and says which; a reference that moves without a new version of the silo — and so without approval |
| `run` | package | `{ command, args: [] }` | starts ONE process: the package's own bin `command`, its argv exactly `args` with the placeholders resolved, each one element; working directory and `HOME` = `{data}` (with `home`, `HOME` is a folder of it); the environment is only what the kernel hands it — a minimal base: `PATH` (the runtime's bin, then the system's), `HOME`, the locale and time zone the kernel runs with (`LANG`, `LC_ALL`, `TZ`), and on a machine `XDG_RUNTIME_DIR` (below, «Targets», `this-machine`) — and the declared secrets; its output goes to a capped log, secret values masked before they touch disk | a shell, a second command, a path as `command`, another package's bin; the kernel's own environment (its tokens never reach an app); an argument that names a place outside `{data}` |
| `image` | image | `"ghcr.io/example/app:1.2.0"` | has the target run that image: a public one, named whole — registry, path and tag — and pulled anonymously. It is the same image for every release of the app: the release reaches it as `{version}` in `env`, so an upgrade or a rollback is that image started again with another value | a bare name or the tag `latest`; a registry credential; a build recipe, or a command of the manifest's inside it (the image's own entrypoint is all that runs); a reference that moves without a new version of the silo — and so without approval |
| `env` | image | `{ APP_VERSION: "{version}", APP_MODE: "literal" }` | sets those variables on the container, beside the secrets it delivers and `PORT`, which the kernel sets to the declared port. Each value is EXACTLY one placeholder — `{version}`, `{host}`, `{port}`, `{data}` — or a short literal (`[A-Za-z0-9._:/-]`, at most 64 characters), shown as written at approval; one value MUST be `{version}` | a value that mixes text and a placeholder, or holds a space, a quote or a `$`; a name that is a declared secret's, a target's credential, or one the kernel or the target owns (`PORT`, `SILOS_…`, `RAILWAY_…`) |
| `port` | both | package: `"http"` · image: the container's port, a number (`8080`) | package: assigns ONE TCP port where the app serves HTTP, hands it as `{port}` and keeps it the instance's for its whole life. Image: routes the instance's address to that port of the container | package: a port the manifest chooses; on `this-machine`, a listener beyond loopback (verified after every start: below, «Targets»). Both: a second port published |
| `health` | both | `{ http: "/path", within: "2m" }` | GETs that path on the instance's own address — on `this-machine` its loopback one, and for an app with a `door` the way the door asks (below, «Targets»), so an app that refuses the door fails its start, not its first visitor; an answer below 400 is healthy. Asked after every start, upgrade and rollback until it answers or `within` runs out (optional — seconds or minutes; the kernel's default is 60 s): then that start has failed. From then on, at the kernel's cadence | another host; a body, a header of the manifest's or a secret in the request |
| `data` | both | package: `"keep"` · image: `{ mount: "/data" }` | gives the instance ONE place for its data, `{data}`, the same one through restart, upgrade, rollback, stop and retire. Package: a directory the target places — the process's working directory and, without `home`, its `HOME`. Image: one volume, mounted at that path of the container | deleting it — no step and no verb of v0 deletes an instance's data; package: a path of the manifest's |
| `signin` | both, optional | `{ from: "output", match: "/sign-in/#\\S+" }` · package, optionally: `mint: { command, args: [] }` | for an app whose first sign-in is a ONE-USE link it prints: after every start, reads the app's output — the process's on a machine, the deployment's log on a platform — as plain text, line by line, and keeps the FIRST match in memory alone. The owner gets it once, through `signin-instance` («Sign in»): the instance's own address followed by the match — for an app with a `door`, the kernel's own address, opened in its frame; a match that is not at one of the app's addresses there is dropped. Dropped when used, after 10 minutes, or when the instance stops. `mint` (package only — 25-12, Roam 0.3.0): when the owner asks and none waits, runs that command of the SAME installed release beside the live app — runtime, environment, `{data}`, placeholders and argument rules those of `run` — to its end within 20 s, and hands the first match of its output at once, holding it nowhere | `mint` run by itself, for an agent, or against an app that does not answer; its output in a log, a record or the words of a failure; another origin than the instance's own (`match` is a path: it begins with `/`); the match in a record, an event, the journal or a log — the kernel's copy of the output masks it like a secret; a backreference or a lookaround in `match`; unbounded work (lines are cut, a match has a time budget) |
| `providers` | package, optional | `{ format: "pi-models", into: "app/models.json" }` | before every start, writes in that file of the instance's data the KEYED providers the operator holds in the kernel — each one's address, the models its own listing gave and a reference to its key — in one of a closed list of formats (`pi-models`: the `models.json` of the Pi family). Each key goes alone to a private file (0600) in the kernel's own corner of the data, `{data}/.silos`, and the file says where to read it. An entry is named by an identifier a person can read — the provider's label reduced to letters and digits, then a mark derived from its stable id: two providers with one label stay two entries, another list of models or other neighbours never changes the name, and a renamed provider is a new entry for the app. No model or provider is preferred by name; where the app would otherwise pick a default by an order of its own, the kernel states one by position — the first model of the operator's first provider given (`pi-models`: in `pi.json`, in the same folder, whose value the app takes up only when it changes, so a choice made in the app stands until then; a `pi.json` the kernel did not write is left, and no default is stated). A provider with no key, or whose models are not known yet, is left out; with none to give the file is not there. A change of the operator's reaches the app at its next start. The dialog says what is given and that what the app spends there is not in the kernel's usage | an engine's own login, subscription or credentials file, or a key kept for one engine's own catalogue; which providers, named by the manifest; a key in the file, a record, an event, a log or the dialog; a file the kernel did not write, or that was changed since, replaced — it stays, and the instance's page says so |
| `engines` | package, optional | `["claude-code"]` (27-12, Orca 0.1.0) | for an app that drives coding agents: each engine named that this kernel runs and the machine has installed is found by the app under its own command name, at the head of the app's `PATH` — a launcher the kernel writes there, which becomes the engine's OWN binary, unmodified, with the arguments as given. What it runs on is the OPERATOR's, picked on the instance's page among what the kernel holds — an account, the machine's own login included, or a keyed model provider the engine can use — and read at EACH launch of the engine from a private file (0600) in the kernel's own corner of the data, `{data}/.silos`: another choice reaches the next launch, the app is not started again, and an agent already running keeps the one it has. The app's own environment carries none of it. For an account the file holds what points the engine at that account's place and nothing else; for a keyed provider, the provider's address, the models of its own that stand for the engine's (the main one the operator's pick from the provider's list, its first until then) and its KEY, which the app can read (said where it is picked, masked in the app's log, gone from the data at retire). An engine that reads its account from a file gets it as files (28-12): private ones the kernel keeps beside the choice, written again at every pick and every start and gone with it, the key alone in one of them and in no process's environment. A launch where the app already set an account of its own is left alone. An account whose login ended says so where it is picked. None picked: no file, and the engine is signed in to nothing but what the app's own data holds. The operator's git identity file is handed read as `GIT_CONFIG_GLOBAL`. The approval says, in these words, that what the app runs there uses that account's plan, that the app can change that account's settings, and that the kernel's limits on agents do not reach inside the app | an account or a provider named by the manifest; an account's credential copied, exported or handed — the engine reads its own login; a key handed without the operator picking that provider for that app; any login given without the operator picking it for that app; the choice's file executed, or read as anything but names and values; a patched or a second copy of the engine; an engine this kernel does not run (left out, never an error: the app starts without it) |
| `home` | package, optional | `"apart"` (28-12, Orca 0.5.0) | the process's `HOME` is `{data}/home`, a private folder (0700) the kernel makes, instead of `{data}`; the working directory, `{data}` and the kernel's own corner of it stay as they are. For an app that shows its home to a person — a folder browser that starts there: what `run` has it keep in `{data}` (databases, keys, sockets) is not what they find. Not declared: `HOME` = `{data}` | another value, or a place of the manifest's; what an instance keeps in its old home moved when an update adds or drops the step — the update's line says so |
| `projects` | package, optional; needs `home` | `{ into: "projects" }` (28-12, Orca 0.5.0) | makes that folder of the app's home hold one symbolic link per project folder the operator has in the kernel — folders that nest are ONE project, its outermost; an archived agent's is none — named after the folder, `app-2` when that name is taken; a project keeps its name while it stays. Laid before every start, and again while the app runs when the projects change. The kernel lays links alone, only where nothing is, keeps the list of what it laid in its own corner of the data, and takes away only those: a project that is gone, a step that is dropped, a retire. The approval says that the app is shown them, that what it does in them is its own doing and that the kernel's limits on agents do not reach it there. When the folder cannot take them the app starts all the same and its page says so | a project named by the manifest; a project copied; a file, a folder or a link it did not lay touched or written over; a link laid through one that leads out of the instance's data; a folder that holds the operator's home or the kernel's data |
| `machines` | package, optional | `{ command: "app", args: ["host", "list", "--json"], list: "result.hosts", name: "name", kind: "kind", state: "status", here: { at: "kind", is: "local" } }` (28-12, Orca 0.5.0) | for an app that works on more machines than the one it runs on: runs that ONE command of the installed release beside the running app, as `signin.mint` is run, to its end within 10 s, and reads its standard output as JSON. `list` says where the list is (absent: the output is the list), `name`, `kind` and `state` where each entry's words are — names of members joined by dots, nothing else: no index, no pattern, no format named after an app. `here` tells the entry that is the machine the app runs on, which the kernel already names, and leaves it out. Read when the kernel first finds the app running and then when the owner looks at the apps, never more than once a minute per instance, held in memory alone; a reading that fails (another exit code than 0, no JSON, no list there, more than 64 KB) leaves the last good one. What it takes is text: one line, 80 characters at most, 100 entries at most; what is not text is left out. The owner sees the names; the state only while the app runs | a placeholder in `args`; a machine added, removed or reached by the kernel; the command run while the app is stopped, being changed or not answering, or inside a request that waits for it; an engine laid for it; a word of the output drawn as markup or as a link, or handed to an agent |
| `door` | package, optional | `{ prefixes: ["/app/"], paths: ["/app.css"], page: "/app/" }` | makes the app answer on the kernel's OWN address — the same origin, with no port, host name or certificate to set up — and shows its page inside a page of the kernel's (below, «Targets», the door). `prefixes`: every address that begins with one is the app's; `paths`: those exact addresses are; each written whole and shown as written at approval (at least one of the two). `page`: where the app's page is — one of its own addresses, or `/`: the root stays the kernel's and is the app's for the kernel's frame alone (the frame rule). The kernel forwards what arrives there to the app's port — HTTP and WebSocket, under the app's own loopback name, saying in `X-Forwarded-Host` and `X-Forwarded-Proto` where the request came to — and makes its own origin the only one that may frame what the app answers | the root claimed, or an address the kernel uses or another installed app holds; a pattern, a query or an encoded character in one; a host name, a port or a certificate for the app; the kernel's sign-in in front of the app, or a credential of the kernel's handed to it; a second app whose page is the root; any change to what the app answers beyond who may frame it and how far its workers reach |
| `secrets` | per app | `["NAME", { name: "OTHER", optional: true }]` | reads each named entry of the Vault when it starts the instance — among the entries the owner keeps for the whole install, never one scoped to an agent or a folder. A name that is a declared target's credential («Targets») is used against that target and nowhere else; every other name reaches the app as the environment variable of the same name. A bare name is required: missing ⇒ nothing starts, and `why` names it — a target's credential only on an instance of that target, so an offer nobody took holds nothing up. An `optional` one that is missing is left out: the instance starts without it, and its page says which | a value in the manifest; a name not listed, or listed twice; a target's credential handed to an app, made optional, or listed by an app that does not declare that target; a secret in a record, a log or a message |

**Placeholders** — a fixed set, single braces, resolved by the kernel from the
instance (they are not record templates, `{{field}}`, which read a record).
Any other brace does not validate. Where `run.args` is allowed, so is
`signin.mint.args`.

| Placeholder | Resolves to | Allowed in |
|---|---|---|
| `{upstream}` | the app's upstream package (`upstream.npm`) | `install.npm` |
| `{release}` | the place of the installed release (27-12; `install.release` alone): the folders its `into` named are under it | `run.args` |
| `{origin}` | the address the owner asked from — scheme, host and port, no trailing slash: the kernel's own address as their browser has it (27-12) | `signin.mint.args` alone |
| `{version}` | the exact release being installed or run | `install.npm`, `install.release` (`asset`, `take`), `run.args`, `env` |
| `{port}` | the port the app serves on: the one the target assigned (package), the one declared (image) | `run.args`, `env` |
| `{data}` | where the instance's data is, as its process sees it: its data directory (package), the mount (image) | `run.args`, `env` |
| `{url}` | the address the instance answers at, as the owner opens it: scheme, host and — when it is not the scheme's own — port; no trailing slash | `run.args` |
| `{host}` | that address's host name alone | `run.args`, `env` |

**No path of the manifest's on a machine**: on `this-machine` the app shares
the machine with the owner's files, so the package form names no place —
`{data}` is the only way to write an absolute one. An argument that begins a
path at `/`, `~`, `\` or a drive letter — at its start or after `=`, `:` or
`,` — or that holds a `..` segment does not validate; so neither does a
literal URL (`{url}` and `{host}` say the instance's own address). A relative
path is relative to `{data}`, the working directory — `add`'s `into` is one,
of plain segments. `door`'s addresses are not places on the machine: they are
addresses of the kernel's own that the app answers at. Inside a container a
path names a place of the container itself, so the image form's `env`
literals and `data.mount` may hold one.

**`run.env`** (27-12, Orca 0.1.0; optional): variables set on the process and
on `signin.mint`'s, beside what the kernel hands. Each value is EXACTLY one
placeholder — `{version}`, `{host}`, `{port}`, `{data}` — or a short literal
(`[A-Za-z0-9._:/-]`, at most 64 characters), shown as written at approval. A
name the kernel sets itself (`PATH`, `HOME`, the locale, `PORT`…), one that
changes how a program is started (`NODE_*`, `LD_*`, `npm_*`) or a declared
secret's does not validate.

**Upstream and its line**: `upstream.npm` names where the app's releases come
from — the public npm registry, stable releases only — or `upstream.github`
(27-12: `owner/repo`) the GitHub repository whose published releases are —
tags `v1.2.3` or `1.2.3`, never a draft or a pre-release, asked anonymously;
it takes the release form of `install`. `upstream.line`
(optional: a major, «1», or a major.minor, «1.11») is the release line these
steps were written for: the kernel installs and upgrades inside it only. A
release outside it reaches an instance through a new version of the silo —
which is a change under `spec.apps`, so it goes to approval. In the image form
the kernel does not install the release: it hands it to the image as
`{version}`, and putting it in place is the image's own work.

Annex: a second port, an upstream that is neither npm nor GitHub, a release
file that is not a tarball or a `.deb`, an account for an engine on a
container target, an app that is not an HTTP service, an image named by digest, a data
snapshot before an upgrade, a verb that deletes a retired instance's data, the
a second app whose page is
the root, an app asked under the name the request came to, a keyed
provider for an engine that reads one only from a file it and the app also
write (Codex: `config.toml`).

## Targets — where an app runs

A closed catalog the KERNEL implements: a manifest names targets
(`apps[].targets`), never describes one. Targets are **only added** (annex: a
machine reached over ssh, other platforms); one this kernel does not implement
refuses the silo. Each entry says the form its steps take, how they are
carried out there, the credential it needs — a name of the Vault FIXED by the
catalog, used by the kernel against the target alone, never handed to an app —
and the words the owner reads before the first start.

**Where the kernel runs, and elsewhere** (25-12, Roam 0.2.0). One entry is
the kernel's own place: `this-machine`, the machine the kernel itself runs
on. An app that declares it is BORN there — its one instance, from approval
on. Every other entry is *elsewhere*: for an app that also declares
`this-machine` it is an offer the owner takes on the instance's page, never
an instance the kernel makes by itself; an app that declares one target and
not `this-machine` is born on that one. Which comes first is the catalog's,
never the author's: a manifest has no field for it. (With v0's two targets
an app that declares several always declares `this-machine`; a third target
enters with its own answer for one that does not.)

| Target | Form | Placed | The app runs as | Credential | Address | Said before the first start |
|---|---|---|---|---|---|---|
| `this-machine` | package | by default: an app that declares it is born here | a process of the OS user the kernel runs as, on the machine the kernel ITSELF runs on — a computer, a server, a container on a platform — supervised by the kernel (in Silos, by its resident scheduler) | none | `http://127.0.0.1:<port>` — loopback only; with a `door`, the kernel's own address | «it runs where Silos runs, as the user Silos runs as: it can reach what Silos can reach» · without `door`: «it opens from that machine only» · with `add`: «it loads a package its publisher wrote, named above: Silos lays it and has not read it» · with `door`: «it answers at Silos' own address, at the addresses above, and opens inside Silos» · «Silos' sign-in is NOT in front of those addresses: whoever reaches Silos reaches it there, and its own sign-in is all that stands in front of it» · «it is trusted as much as Silos itself — the same address in your browser, the same machine, the same user: its pages can do there whatever Silos' own can. To keep an app apart, run it on a target of its own» |
| `railway` | image | when the owner asks, for an app born on `this-machine`; by default only for an app that declares no other target | one service with one volume, running the image the manifest names, on the Railway account `RAILWAY_TOKEN` belongs to | `RAILWAY_TOKEN` | the public `https` address the platform gives the service | «Railway bills the owner of RAILWAY_TOKEN for this service and its volume» · «its address is public: the app's own sign-in is all that stands in front of it» · «it runs an image its publisher wrote: Silos starts it and has not read it» |

### `this-machine`

- **Where the kernel runs**: «this machine» is the kernel's word, not the
  reader's — the machine the kernel itself runs on, whatever it is: the
  owner's computer, a server, a container on a hosting platform. The steps
  are carried out the same way in each; what differs is said in the record's
  `where` («this machine» · «next to Silos, on Railway»). The name stays
  `this-machine` in every place: entries are only added, and it is the
  kernel's «this».
- **install**: into the instance's own folder under the kernel's data
  directory, one folder per release. The runtime is a Node the kernel provides
  for the instance — one already on the machine that satisfies the step, or a
  copy of its own; the machine's Node is never replaced or upgraded. When the
  package or the runtime cannot be had, nothing starts and the record says
  what is missing.
- **add**: a `bundled` package is read from the kernel's own install, never
  fetched; an `npm` one is fetched like `install`'s — the public registry,
  scripts off — but alone and once, kept beside the releases, and its files
  are laid in the named folder of the data directory before `run`, with no
  write for any other user. The kernel keeps a note of what it laid: a start
  that finds the folder changed lays it again, and a folder it did not lay
  is never written over.
- **providers**: written after `add` and before `run`. The kernel keeps the
  hash of the file it wrote, outside the data: a file it did not write, or
  one changed since, is not touched — nor are the keys. At retire, and when
  the approved steps no longer declare it, the kernel removes its file and
  every key: they are copies, and the data that stays holds none. While the
  app runs, its code and whatever it runs can read the keys — the target is
  not a sandbox (below).
- **run**: one process in its own process group, not a child that ends with
  the kernel: it survives a kernel restart, and the kernel takes it back by
  pid AND start (a reused pid is a stranger — the rule of `process`) or, when
  it is gone, starts it again. `stop-instance` signals that group and nothing
  else.
- **port**: a free loopback port the kernel picks and keeps for the instance.
  **Loopback only, verified**: after every start the kernel reads what the
  instance's processes really listen on; a listener beyond loopback fails the
  start — the process is stopped, the record is `failed` and says which
  address it opened.
- **Without a door it opens from this machine only**: its address is
  loopback, and its page says so to an owner who reads it from anywhere else
  — in a container, to every owner. A door is how it opens from wherever the
  kernel does (below, «The door»).
- **health**: asked over loopback, at the app's own port. An app with a
  `door` is asked the way the door asks — under its own loopback name, with
  the forwarded headers of a request that came to the kernel's own loopback
  address — so one that refuses the door fails its start, not its first
  visitor.
- **signin**: read from the process's output; the kernel's capped log of that
  output masks the match before it touches disk.
- **signin.mint**: the app is asked `health` first, and the command runs only
  when it answers; one at a time per instance. It gets its own process group,
  killed when it ends, after 20 s, or before the instance is stopped or
  upgraded; exit code 0 and a match make a link, anything else is said in
  words («did not end within 20 seconds», «printed none») without its output.
  The limit: a command that would start the app when it finds none running
  (Roam's does) could still do so if the app ended in that same moment — a
  process the kernel would not know. On `railway` there is no `mint`: the
  kernel has no way to run a command inside the container.
- **machines**: the same process rules as `signin.mint` — `health` first, a
  group of its own, killed at 10 s and before a stop or an upgrade —, with the
  environment of `run` but no engine laid and an exit code of 0 required. Its
  standard error is not read. On `railway` there is none.
- **data**: a directory of the instance under the kernel's data directory,
  mode 0700, outside every release folder and every agent's territory.
- **runtime directory**: a short private directory of the instance's own
  (mode 0700, the kernel's OS user's, under the system's temporary folder,
  named from a hash of the instance — a few dozen characters), handed as
  `XDG_RUNTIME_DIR`: where an app puts its sockets and other runtime files,
  whose paths the system caps (a Unix socket's at 108 bytes) — a cap a deep
  `{data}` would break. Made before the first start, the same one across
  restarts; at retire it goes to the kernel's trash when it holds anything,
  and is removed when empty. Never `{data}`: nothing of it needs to survive.
- **stop reaches what left the group** (27-12, Orca 0.3.0): an app may
  start a process that leaves its process group and outlives it — a daemon
  of its own, and whatever that daemon runs. After the group is stopped, and
  before every start, the kernel stops every process of its own OS user
  that runs with the instance's data directory, or the home inside it
  (`home`), as `HOME` — the one mark the
  kernel gave this instance and nothing else — the same way: SIGTERM, a
  short grace, SIGKILL; each checked again at the moment it is signalled.
  So «what it can start, you can always stop» holds for them, and a start
  never inherits the environment of an earlier one.
- **retire**: the release folders go to the kernel's trash and the port is
  released; the data directory stays.
- **The limit, said aloud**: this target is not a sandbox. The app runs as
  the kernel's OS user and can read and write what that user can. What the
  kernel guarantees is what IT runs — the steps — not what the app's own code
  does once started.

#### The door — on the kernel's own address, inside the kernel's page

(25-12, Roam 0.2.0; measured against Roam 1.11.0 — `conformance.md`,
«Reference measurement».) The kernel has ONE address: its own listener,
bound to loopback, under whatever name the tunnel or the platform in front
of it gives it. An app whose steps declare `door` is reached at that SAME
address — for a browser, the same origin — and nowhere else: the kernel
opens no port for it and asks for no host name, certificate or route, and
the app keeps listening on loopback alone. So an app opens wherever its
kernel does — a laptop, a server, a container on a platform — with nothing
to set up.

- **What it holds, written whole**: `prefixes` — every address that begins
  with one (`/app/`: it begins and ends with a slash) — and `paths` — exact
  addresses (`/app.css`, the address of a socket). Segments are plain —
  letters, digits, `.`, `_`, `~`, `-`, never a leading dot — with no
  pattern, no query and no encoded character, and the root is never one of
  them. They are what the approval dialog lists and — with its page, below
  — all of the kernel's address that the app ever answers at.
- **Or one mount** (27-12, Orca 0.1.0): `mount` — ONE prefix, instead of
  `prefixes` and `paths` — for an app written to own its whole origin, whose
  pages name their files relatively. Everything under it is the app's, and
  the app is asked WITHOUT it: `/app/x?y` reaches it as `/x?y`, with
  `X-Forwarded-Prefix: /app` saying where it is mounted, and a redirect it
  answers to an address of its own (`Location: /next`) goes back under the
  mount. Its own root is therefore never the kernel's root; the page is an
  address under the mount.
- **Matched as written**: a request is the app's when its path — as it
  arrived: nothing decoded, no case folded, the query left out — begins with
  one of its prefixes or IS one of its paths, whoever asks: a page, a
  script, a program, a WebSocket upgrade. Every other request is the
  kernel's own, as before.
- **Never the kernel's, never two apps'**: an address under a first segment
  the kernel uses for itself — its API, its sockets, the pages and files of
  its interface — does not validate; nor does one that overlaps what
  another installed app holds (the same address, or one inside the other):
  the second silo is not installed, and its dialog names the address, the
  app that holds it and the two ways out — uninstall that silo, or run this
  app on a target of its own. A silo holds its addresses while it is
  installed, whatever its instance's state. The kernel's own always win: a
  kernel that comes to use an address an installed app holds stops serving
  it for the app, and the instance says so (`why`).
- **The page, and the frame rule**: `page` is the address of the app's page.
  Under one of its own addresses it needs no rule: the kernel shows it in a
  frame, and it opens in a tab of its own as well. An app written to own
  its whole origin has its page at the ROOT, which is the kernel's home.
  For it (`page: "/"`) the kernel answers a `GET` of the root — whatever its
  query — with the app's page when, and only when, the browser marks the
  request as a frame's navigation (`Sec-Fetch-Dest: iframe` — a header no
  page's script can set). Asked any other way — a tab, a typed address, a
  link from elsewhere, a script, a program — the root is the kernel's, as
  ever. One address is then two things: the kernel's home as a page of its
  own, the app's page inside the kernel's frame; and what the app does
  inside the frame — a link, a reload, `/?view=…` — stays with the app.
- **What the frame rule costs**: (i) ONE installed app has its page at the
  root — a second is refused like a taken address: nothing in a request
  tells two frames apart. (ii) Such an app has no page outside the kernel's
  frame: its root in a new tab is the kernel's home, and a link of the
  app's that leaves the frame lands there. It is used by whoever can open
  the kernel's page; anyone else reaches only the addresses it holds.
  (iii) A browser that sends no `Sec-Fetch-Dest` gets the kernel's own
  answer for the frame, which no frame may show: the app does not open
  there. (iv) What the app's page asks for at an address it does not hold
  is the kernel's answer — a file of the kernel's of the same name, or
  nothing. An app that can live under a prefix of its own has none of
  these limits.
- **Asked under its own loopback name, told where the request came to**: the
  kernel forwards to the app's port on loopback — method, path, query, body
  and headers as they came, but for this: `Host` is the app's own loopback
  name and port; `X-Forwarded-Host` and `X-Forwarded-Proto` say the host and
  the scheme the request came to the KERNEL under; any other `Forwarded` or
  `X-Forwarded-…` header the request arrived with is dropped — only the
  kernel's word reaches the app —; and what signs a request in to the
  kernel (its cookies, its token header) is removed. So an app needs no list
  of names to admit and is told nothing at its start: it learns request by
  request, from the kernel alone, the address its page is seen under — a
  loopback one over `http`, a public one over `https` — and builds its links
  and its content policy from that. A WebSocket upgrade is forwarded the
  same way, then passed through untouched. The answer goes back as the app
  gave it, but for the two things below.
- **The kernel's sign-in stands in front, from outside its machine**
  (27-12; before, it did not): a request that reaches the kernel from
  another machine opens an app's addresses only from a browser the owner
  signed in to the kernel. The owner's page asks for a **pass** before it
  shows the app — a cookie of the kernel's origin (HttpOnly, SameSite=Strict,
  Secure over https, seven days, signed with a key derived from the owner's
  static credential: rotating that ends every pass)
  that a frame's own requests and sockets carry; it opens the apps' doors
  and nothing of the kernel's API, and the kernel's own credentials are
  still never forwarded. Without it the kernel answers one line, 401, and
  the app is not asked. From the kernel's own machine nothing stands in
  front: the app's port is reachable there anyway. **The operator may open
  an instance to anyone** on its page («Reached by») — for an app's own
  guests or its phone app — and then the app's own sign-in is all that
  stands in front of it. Never the manifest's to say. The approval dialog
  says both.
- **Framed by the kernel alone**: from every answer of the app the kernel
  removes `X-Frame-Options` and any `frame-ancestors` directive of its
  `Content-Security-Policy`, and sets `frame-ancestors 'self'` — its own
  origin and no other. An app that forbade every frame is then framed by
  the kernel alone; one that allowed any is narrowed to the kernel alone.
  Nothing else of the app's content policy is touched. The kernel's own
  pages are never shown in a frame: they say so themselves
  (`frame-ancestors 'none'`).
- **Workers stay inside**: a service worker answers for every page under its
  scope — the kernel's own, if it reached them — and it outlives the app
  that registered it. So the kernel serves a worker's script for an app
  (`Sec-Fetch-Dest: serviceworker`) only from under one of its prefixes,
  never from one of its `paths`, and removes `Service-Worker-Allowed` from
  what the app answers: an app's worker controls the app's own prefixes at
  most, never a page of the kernel's. And a worker of the kernel's own
  answers nothing in an app's place: a request for an app's address, or a
  frame's navigation, goes to the network.
- **No isolation, said aloud**: one origin is one trust. In the browser the
  app's pages ARE pages of the kernel's address: they can read what the
  kernel's page keeps there — the owner's session included — ask the kernel
  as the owner who is signed in, and they share its storage, where nothing
  keeps the two sets of keys apart. The frame is where the app is shown,
  not a wall around it. On the machine the app already runs as the kernel's
  user. Installing an app beside the kernel is trusting it as much as the
  kernel itself; an app to be kept apart runs on a target of its own, where
  it has an address — and an origin — of its own.
- **Not running**: at the addresses of an instance that is not running, and
  for the frame's root of one whose page it is, the kernel answers that it
  is not running (503) — one plain line to a request a page made, and to a
  person opening the address a bare page of the kernel's that says so and
  links to where the app is started. Never a page that could pass for the
  app's.
- **From the machine itself, as before**: the app still listens at its
  loopback address (`url`), and the kernel's own machine can open it there
  without the kernel — for a browser another origin, with a sign-in of its
  own.

### `railway`

Contract level: the entry fixes what the owner is promised; how the platform's
API is driven is the kernel's, and its details are confirmed by the first real
deployment.

- **Placed only when the owner asks**: an app that also declares
  `this-machine` has no record here until the owner takes the offer on its
  instance's page («Also run it on Railway»). The kernel never puts a second
  copy of an app anywhere by itself.
- **No door**: the instance has an address — and an origin — of its own, and
  the kernel is not in front of it: it opens in a tab of its own, never in
  the kernel's frame. That distance is the isolation this catalog offers.
- **Credential**: `RAILWAY_TOKEN` — every call to the platform carries it; it
  is never set on the service, written in a record or printed in a log.
- **image**: the platform pulls the image the manifest names, anonymously, and
  runs it as the service — its own entrypoint, no command of the manifest's.
  The kernel builds nothing.
- **env**: the service's variables are the declared values, the delivered
  secrets and `PORT` (the declared port) — the kernel sets nothing else. What
  the platform injects by itself (`RAILWAY_…`) is the platform's.
- **port**: the declared port of the container; the platform's edge ends TLS
  and forwards to it.
- **address**: the public address the platform gives the service. `{host}` is
  known before the first start, so the image can be told its own public name.
- **health**: asked by the kernel at the public address.
- **signin**: read from the deployment's log, through the platform's API. The
  platform keeps that log and the kernel cannot mask it there — which is why
  the step is for one-use links alone.
- **data**: one volume, mounted at `data.mount`.
- **supervision**: the platform restarts the service; the kernel observes it
  and keeps the record.
- **upgrade and rollback**: the same image deployed again with another
  `{version}`, over the same volume and address. What that value makes the
  image do — fetch the release, migrate its data — is the image's.
- **stop**: no deployment runs; the service, its volume and its address stay,
  and the volume keeps being billed.
- **retire**: the service goes off the air and gives up its address. **The
  volume stays**, with whatever the platform needs kept for it to survive: the
  retire dialog says, before the owner's yes, that Railway keeps billing its
  storage until the owner deletes it there, and the record keeps saying it.

## Conduct slots

`spec.conduct[]`: `{slot, texts: {<point>: "…"}, measured?}` — METHOD text a silo
supplies where the kernel already composes what an agent reads: how to behave,
never how the API works. The kernel keeps the frame (a wake's first line, «This
turn is unattended…», the briefing's heading, the decisions note), every fact and
recipe of its API, the heartbeat prompt and everything enforced by a refusal —
that floor is not replaceable. A silo with only `producer.role` and `conduct` is
valid.

| Slot | In plain words | Carrier points (cap, characters) | Reaches | Comes with |
|---|---|---|---|---|
| `task-turn` | what an agent is told when a turn is about one task | `wake` — after the kernel's «This turn is unattended…» (800) · `disposition` — the turn's last line (300) · the silo's own `producer.instructions`, its protocol (2,200, measured as the brief renders it: summary, «Protocol:», one «- » line per rule) | the agents Silos wakes on their tasks | Task mode |
| `tasks` | how an agent not woken by Silos leaves a task | `disposition` (300) · `reference`, a file read on demand (2,000) | every agent of a project with Plans | Plans |
| `review` | what a reviewer is told with a review ask | `ask-row` — the review ask in its inbox (200) | the agent asked to review | Plans |

- **A unit replaces its slot whole.** No per-sentence overrides, no `overrides`
  field and no `type` field: the slot is the type. A silo that fills `task-turn`
  is what this standard calls a *mode*.
- **One unit per slot and agent.** The operator keeps an order per slot (its
  `operator.json`, beside `slotsOff`) and a `conductOff` list per silo. The unit in
  force for an agent is the first silo in that order that is active, has the slot
  on and counts the agent among its producers (the binding; `any-agent` counts
  every agent in play; an archived agent reads none). A builtin has no rank of its
  own: it is first only because nothing was approved ahead of it.
- **A clash is the owner's pick, at approval**: when another active silo fills the
  slot, the approval says «use these» or «keep the one in force» (the default
  shown is keep); without the pick it answers 409. Nothing is last-wins.
  Uninstalling gives the slot back to the next silo in the order.
- **Kept to judgment**: no URL, no `$VARIABLE`, no fenced command (conformance
  §13).
- **`measured`** is the author's record of how the words were compared, bound to
  them by `texts`: `sha256:` + the hex digest of the JSON array of `[point, text]`
  pairs in point-name order. A record of other words does not validate; the
  dialog shows it as the author's claim, or «not measured». It holds what the
  words were compared `against`, the `cell`, the `model`, a `source` in words
  and `scenarios` (`{id, n, control, treatment}`, `controlN` when the control
  side ran a different number) — or, with no scenarios, `unmeasured`: why they
  never were. A `task-turn` unit may add `protocol`, the same record for its
  `producer.instructions` as the brief renders them (hashed as the one point
  `protocol`). Silos' own units always carry one (a test holds it; `unmeasured`
  only for words that predate the rule).
- **Words Silos reads**: `task-turn` texts (with the protocol) that never name
  `asked` or `evidence`, and `tasks` texts that never name `evidence`, leave that
  part of the product empty — the approval says what stops showing.

Skills are not a carrier: a silo never ships, installs or switches a skill; text
that should load on demand is a `reference` point. Slots no shipped manifest uses
(`planning`, `code`, `heartbeat`) are proposed in the annex.

## Urgencies

- `blocking` — NEVER folds; requires a dispatchable condition; a whole kind that is
  unconditionally blocking does not validate; raising urgency is an operator
  gesture.
- `due` — carries a date or predicate; the per-silo budget folds it.
- `routine` — arrives folded per silo when it piles up.

(`audience: owner | producer-agent` — in the schema; granted by the operator.)

## Schema field classes (evolution)

Every `spec` field in v0 is **additive** — a kernel that does not understand it
loads what it understands and lists the rest as `wants` — except the members of
the **restrictive** class (unknown ⇒ the install is REFUSED with a reason —
must-understand):

| Member | Since | Why it cannot be a want |
|---|---|---|
| `spec.apps`, and every key, step, target and placeholder under it | 25-12 | it is what the kernel EXECUTES: a kernel that understood half of it would run half of it. A silo with apps is installed whole or not at all, and inside `spec.apps` nothing is additive — a later catalog's step or target refuses the silo on a kernel that does not have it, whatever its name |

A kernel published before a member existed cannot know it by name, so each
member also rests on a rule every kernel already applies: a silo with apps MUST
read the kernel kind `instance`, and a kernel kind this kernel does not publish
was always an error, never a want (`conformance.md` §3). Additions UNDER a
member are restrictive too: the steps `add` and `door` (25-12, Roam 0.2.0)
refuse the silo on a kernel from before them, and so do `signin.mint`
(25-12, Roam 0.3.0), `providers` (Roam 0.4.0) and — 27-12, Orca 0.1.0 —
`upstream.github`, `install.release`, `run.env`, `engines`, `door.mount` and
the placeholders `{release}` and `{origin}`, and — 28-12, Orca 0.5.0 —
`home`, `projects` and `machines`. The next planned member is
`sensitive` (annex).

# Silo Standard — Annex v0.x (proposed, outside the frozen schema)

**Rule:** the v0 schema freezes only what the reference manifests exercise
(«entries are only added»). Everything already designed that no reference manifest
has proven yet is published here as PROPOSED, each piece with the condition that
brings it in. A piece moves from the annex into the schema when that condition is
met and a reference manifest exercises it — never before. The annex is a signal of
demand, not debt: it is exactly the role of `wants`, at the scale of the standard.

## Proposed

| Piece | What it is | Enters with |
|---|---|---|
| Hubs strip | the co-anchoring of other silos on every record/hub page — «installing your second silo improves the first» | when two live silos truly co-anchor (share a hub with records on both sides) |
| `party` role | a normalized counterparty (email/domain) as a join key in the hubs strip and ⌘K | when a producer supplies normalized addresses; joining on names alone would fabricate false joins (two different «Acme») |
| `builtin` meta-silo (+ its `kernel-verb`s Install/Uninstall) | the kernel's settings for silos as a silo itself; Install/Uninstall as declared verbs | the meta-silo. `kernel-verb` itself ENTERED the schema 21-11 with its first name, `stop-process` over the kind `process` (`reference/system.silo.json` 0.2.0, approved by the owner): `{verb: kernel-verb, name, kind, when?}`, a closed catalog in `catalogs.md` «Kernel-verbs», a boolean guard the kernel writes, an owner gesture |
| `re-anchor` | re-attribute a record to another conversation/folder by an owner gesture | after `kernel-verb` |
| `mention` slot + `hand-off` + derived read of the anchor | @record in the composer; the owner's gesture anchors AND derives API read access for the conversation's agent; the composer inserts the envelope as a quote with provenance; `sensitive` always excluded | the first real case |
| `proposal` | a dispatch proposed by the producer, a DERIVED row (verb + literal diff + enum/template params), «proposed by X · approved by owner»; over sync sources the kernel composes it | the first sync producer that needs it live |
| Automation templates | pre-filled recipes over the kernel's scheduler, opt-in per template in the install dialog | the first sync producer that needs it |
| Horizon strip | the mirror of Done today: what is coming across all silos, composed from the `due` role | its UI step (the reference manifests that carry `due` — invoices, documents — already allow the kernel to compute it) |
| `sensitive: true` | **the next member of the RESTRICTIVE class** (the first, `spec.apps`, entered 25-12): values never returned whole by the API, the `credentials` archetype, a universal deny, a tombstone after uninstall | a credentials vault moved onto the standard |
| Archetypes `timeline` / `credentials` / `files` | the remaining page shapes | the first silo that needs each |
| Bridge silos + kind extension | nominated joins; extending `task` | later |
| `column-block` slot | a block in a conversation's context column, bounded to its radius | the first real case |
| Standalone `silo-check` | validator + text preview + conformance outside the host repository (`npx silo-check my.silo.json ./samples/`) | publishing the standard as a package; the decoupling is respected already (`conformance.md`) |
| Role packs | the role as a copyable unit: `role.json` + skills (materialized as engine skills, never records) + the silos it produces + automation templates + secrets by name; template ≠ instance, knowledge age (`verified`/`reviewEvery`), a lockfile that never overwrites what the agent touched | its proof: a role exported and installed on a clean host with zero hand edits |
| Distros | `distro.json` = role packs + placements | after role packs |
| Evidence at approval | an `evidence` field role (paths or URLs of files/records the owner can read) on a `needs-you`/`proposal` row: the row and the dialog show it, and approving writes to the silo's journal who, when and the hash of each piece of evidence seen — approving a filing is not a button | the first real case (e.g. a periodic filing with its draft and the comparison with the previous period) |
| Conduct slots `planning`, `code`, `heartbeat` | more carrier points for `spec.conduct`: how an agent splits work above one sitting, how it writes code, what a heartbeat turn decides. The heartbeat prompt itself stays the kernel's floor | a shipped manifest that fills one, with a carrier the kernel composes (a text no wake or start reads has nothing to replace) |
| `measured` required for third parties | a validator error for conduct without a record | a benchmark that is not only six coding tasks — today a silo for other work would have to stage a run to pass (Silos' own units are held to it by a test) |
| A registry of silos | where a third-party silo's new versions come from, so that its upgrade switch has an upstream to ask (v0: only the silos the kernel ships have one — the kernel's own release) | the first silo distributed outside the kernel's release |
| More app targets | `ssh` (a machine the owner reaches with a key from the Vault), other hosting platforms — each a catalog entry the kernel implements, with its credential and its cost words | the first app that needs one, run there once by hand first |
| More app steps and shapes | a literal environment for `run` (and a secret under another variable name), a second port, an app that is not an HTTP service, an upstream that is not npm (a release page, an image's own tags), an image named by digest instead of a tag, an added package pinned by its hash, an app asked under the name the request came to (the `Host` passed on as it came) instead of forwarded headers, a frame for an instance on a target of its own | the reference manifest of an app that cannot be declared without it |
| The kernel's own sign-in in front of an app's door | a field of the `door` step: the kernel authenticates the visitor before it forwards, for an app with no sign-in of its own. In v0 an app's addresses on the kernel's own are reached without the kernel's sign-in | the first app worth opening from elsewhere that cannot protect itself |
| A second app whose page is the root | a marker that tells the kernel which app a frame belongs to. v0 has none — a request does not say which frame sent it — so one installed app has its page at the root of the kernel's frame | the second app that can only live at the root of its origin |
| A host name of its own for an app beside the kernel | an origin apart for an app that still runs where the kernel runs: a name the operator gives it on the kernel's own listener. Set aside 25-12 for the door: it needs a name, a certificate and a route set up outside the kernel, and it does not keep apart an app that runs as the kernel's user | an app that must not share the kernel's origin and cannot run on a target of its own |
| Data snapshot before an upgrade | a copy of the data directory that a rollback restores, so that the DATA comes back with the release | the first upgrade a rollback could not undo |
| `discard-instance-data` | an owner-only kernel-verb that deletes a retired instance's data, behind a typed confirmation — `retire` never does, and says what the target keeps billing for | the first retired instance whose data the owner wants gone (a platform keeps billing a volume) |

## Already in the schema

These pieces were proposed here and have entered v0; their rules are in
`catalogs.md` and `conformance.md`. They are listed so that references to «the
annex» keep resolving.

| Piece | Where it is now |
|---|---|
| `kernel` source + the kernel-kinds catalog | `source.root/type: kernel` + `source.kind`, the `platform` anchor, the `number` type, `roles.due.word`; `catalogs.md`, «Kernel kinds» |
| `audience: owner \| producer-agent` | routine rows go to the producer's inbox with escalation; granted by the OPERATOR; the producer's own closings are counted («Finance closed 3 on its own»); `conformance.md` §7 |
| Edge-only silos, the `tree` archetype, the `lens` slot | `spec.relations`, `catalogs.md`, «Relations», «Archetypes», «Slots» |
| `any` aggregator | the shape of `all`; `expressions.md`, layer 2 |
| **`task` anchor** (`{hub: task, from: parent}`) | a kernel record hangs from a TASK of the plans silo: the kernel resolves the task (literal edges: the conversation that wrote it is in the task's `conversations[]`, otherwise the task's `source` names the same document) and writes it in the field the catalog declares as the kind's parent; the manifest only presents it. Valid only over a kernel kind with `parent: {hub: task}` in the catalog; from a location or over files, refused (`conformance.md` §5). It is not a hub with a page of its own: the door is the task's page. First kind: `execution` (`catalogs.md`) |
| A door to a `this-machine` instance from another machine | entered 25-12 with `reference/roam.silo.json` 0.2.0, as the `door` step: the app answers at the kernel's OWN address — the addresses it declares forwarded to its loopback port, its page inside a page of the kernel's — with nothing to set up. Not the door first proposed here: the kernel's sign-in is NOT in front of it, the app's own is (the kernel's, above, is still proposed), and it is no wall — the app shares the kernel's origin; `catalogs.md`, «Steps» and «Targets» |

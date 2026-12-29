# Silo Standard v0 — Validation and conformance

Two contracts: what the **validator** checks on submission (and on every update),
and what the **conformance suite** proves about a kernel that claims to implement
the standard. The `silo-check` CLI (`npm run silo-check`) prints the same thing as
the validator's text preview — if the validator could not run outside the kernel,
the kernel would have slipped in a dependency it must not have.

The check numbers below (§1–§14) are stable: validator messages and other
documents cite them.

## The validator (on submission and on update; also for `draft`)

The checks run in this order; every error is given in plain words with its
position.

1. **Schema**: the manifest validates against `silo.schema.json`. An unknown
   ADDITIVE field ⇒ what is understood is loaded and the rest stays in `wants`
   (status). An unknown RESTRICTIVE field ⇒ the install is REFUSED with a reason
   (must-understand). The class has one member, `spec.apps` (§14): a kernel
   that does not run apps refuses the silo, and UNDER `spec.apps` every unknown
   is restrictive whatever its name — a key, a step, a target or a placeholder
   this kernel does not know refuses the install; it is never a want.
2. **Ids and charsets**: a silo id is `[a-z0-9-]` and not reserved (the kernel's
   words, and approved silos — also after uninstall); record ids follow the kind's
   charset.
3. **Source confinement**: every glob resolves strictly inside its `root` class —
   realpath, no `..`, no symlink escape, regular files only, size caps. A glob
   over the root of a project does not validate. Legacy conventions outside the
   `silos/` prefix are a CLOSED LIST of the kernel, never a manifest field.
   **`kernel` source**: there is no glob to confine — the named `kind` MUST exist
   in THIS kernel's kernel-kinds catalog; one it does not publish is **an error,
   not a want** (the additive rule speaks of fields; an unknown catalog value
   leaves the silo with nothing to read — the same reading as an unknown
   archetype). A kernel source stands alone (never next to a `files` source: both
   would feed the same kind) — one per silo, or several (21-11) each feeding the
   kind named like the kernel kind it presents, every kind fed by exactly one —,
   and its `producer.role` is `kernel`
   with no `instructions` and no `sync`; the role `kernel` is carried only by a
   kernel source.
4. **Convention**: derived from the canonical root of each source (one per
   source) and written in `status` — for a kernel source, `kernel:<kind>`. An
   intersection with an active silo is not an error: it is the **coexistence
   gesture** (the dialog offers a reversible takeover — the old silo's slots AND
   instructions suspended — or a separate view). The kernel kind `instance` is
   scoped to its silo (`kernel:instance~<silo>`): two silos with apps never
   intersect over it.
5. **A complete envelope per kind**: id/identity/state/at/anchors mapped
   (updatedBy may be declared absent); anchors the source's location can sustain
   (a kind in agent-state does not anchor to a folder; the `platform` anchor is
   sustained only by a kernel source, and a kernel source sustains only
   `platform` — except the parent anchor `{hub: task, from: parent}`, valid only
   over a kernel kind the catalog declares with parent `task`, e.g. `execution`);
   states with complete labels and at least one `terminal`. Over a kernel source
   the manifest's kind **matches the published kind**: the same states (not one
   fewer, not one more) with the same terminals, only catalog fields with their
   type, `id`/`state`/`updatedBy` on the catalog's fields, `at` and the `due` role
   on the catalog's timestamps, and never `id.from: filename` (a kernel record has
   no file).
6. **Expressions**: every predicate parses against the grammar (`expressions.md`)
   and references only declared fields of the kind (or `parent.`); aggregators
   only in `computed` and `pulse`. Over a kernel source the actions of every
   needs-you entry are only `open` and `ack`, and those of `spec.actions` also
   the `kernel-verb`s the kernel kind admits: `name` from the closed catalog
   (`catalogs.md` «Kernel-verbs» — an unknown name is rejected), admitted by
   the kind, `kind` the kind that presents it and `when` (if any) a valid
   predicate over it. A `kernel-verb` on a file silo does not validate. Kernel
   data is never written by a silo verb.
7. **Needs-you**: every entry carries a dispatchable `clears`; an unconditional
   `blocking` does not validate; with `audience: producer-agent`, the condition
   MUST be clearable by the producer (an `agent-record-write` action on the kind,
   or a sync source — the sync IS its write channel) and the entry cannot be
   `blocking` (what blocks is the owner's by definition).
   A non-blocking entry is cleared by whoever writes some field of its `clears`:
   the owner (`set-field`), the producer (`agent-record-write` or its sync) or the
   kernel; if nobody can, it does not validate («nobody can clear this item»).
   Over a kernel source the KERNEL writes every field: a `clears` condition over
   them is cleared by its engine (a window resets) without anybody's gesture;
   `blocking` still requires something the owner can write (there is nothing: it
   does not validate), and `producer-agent` has no producer to go to (it does not
   validate, with the usual reason).
8. **Sync + ownerWritable** ⇒ a mechanical precondition: the declared producer
   holds a bearer (its territory fence enabled); the dialog lists it («requires the
   token of the agent bound to finance — off today»).
9. **Examples**: 1–3 per kind, mandatory, and ALL of them parse with the manifest
   itself (they produce a valid envelope, or the submission fails naming the
   field). On an UPDATE, the previous version's examples MUST still parse or
   declare aliases — and the diff says «N records on disk stop parsing» (dry-run)
   and lists any LOOSENING of fence/authorization on its own line. With
   `spec.apps`, every difference under it is a line of its own too, in the
   owner's words: «run, on this machine: + --verbose» · «on Railway, the
   image: …:0.1.0 → …:0.2.0» · «a new variable on Railway: APP_MODE = fast» ·
   «a new target: Railway» · «a new secret: OPENAI_API_KEY — handed to the
   app» · «releases: line 1 → line 2» · «Roam on Railway will be retired — its
   data stays» · «a package laid in its data, on this machine:
   example-plugin@1.2.0 → plugins/example» · «Roam will answer at Silos' own
   address, without Silos' sign-in in front: /app/ and everything under it,
   /app.css» · «one more address of Silos' own for Roam: /icons/ and
   everything under it» · «Roam's page moves to the root of Silos' frame» ·
   «Roam will stop answering at /app/». So is every change to the words
   agents read
   (`producer.instructions`; the texts of `spec.conduct`, §13). A diff that
   holds a loosening line, an apps line or a words line is never auto-applied
   (§14, the floor).
   The dialog also says the update in plain sentences, each derived from the
   two manifests and classified widening, narrowing or neutral: under
   `spec.apps`, whatever an app is given, can reach, runs or downloads (the
   loosenings of fence/authorization in the same list). A step, or a key of a
   step or of an app, that the comparison does not know counts as widening
   when it differs — added, changed or removed. The dialog claims that nothing
   widens only when no sentence does. An approval is bound to both manifests.
10. **Dry-run with authorization**: with a bearer, only over locations that bearer
    can already read on disk (the rest is painted with examples); the full dry-run
    runs as the owner at approval. The text preview prints the exact pulse
    sentence, the exact needs-you row and the list row. The data of a kernel
    source is platform data: only the owner's dry-run reads it («from N records
    Silos holds»); a bearer sees the examples. The dialog's consequences, with no
    paths to list, say in the catalog's words what kernel data the silo reads and
    how many records the kernel holds now.
11. **A norm that cannot be mechanized, said anyway**: examples are synthetic —
    never personal data (the suite cannot prove it; the standard requires it).
12. **A theme's contrast** (only when `spec.theme` is declared; added 21-11 after
    §11, so the earlier numbers keep their meaning): the shape is check 1's — the
    closed token vocabulary (`catalogs.md`, «Theme tokens»; an unknown token is an
    error, never a want), `#rrggbb` values, both modes; then every pair of the
    contrast rule is measured in light and in dark, and each one under its minimum
    is an error that names the mode, the pair, the ratio measured (floored to two
    decimals) and the minimum: «in dark, text-3 on background measures 2.41:1 —
    the rule asks at least 3:1». A manifest with a failing pair is rejected. The
    kernel re-checks the theme of a manifest it reads off disk and offers none
    that fails. On an update the diff says whether the look appears, changes its
    colours, is renamed or goes.
13. **Conduct** (only when `spec.conduct` is declared; added after §12, so the
    earlier numbers keep their meaning): every unit names a slot of the conduct
    catalog (`catalogs.md`, «Conduct slots»; an unknown slot is an error, never a
    want — a text the kernel cannot place would vanish silently), fills it once,
    and writes only the points that slot declares; each text is under its cap,
    and the error names the point, the length and the cap: «the wake text is 912
    characters — the cap is 800». A silo filling `task-turn` keeps its
    `producer.instructions` under the protocol's cap. Every text keeps to
    judgment: no URL, no `$VARIABLE`, no fenced command. A `measured` record whose
    `texts` hash is not the hash of the unit's own texts does not validate, nor a
    `measured.protocol` that is not of the silo's own protocol or sits on a slot
    with no protocol. On an
    update the diff lists each slot and point whose text changes, appears or goes.
    This is also where the coexistence gesture of §4 is real for conduct: a second
    silo filling a slot is never last-wins — the owner picks at approval.
14. **Apps** (only when `spec.apps` is declared; added 25-12 after §13, so the
    earlier numbers keep their meaning). The shape is check 1's, and
    restrictive: nothing under `spec.apps` is ever a want.
    - **A part of Silos is Silos' alone**: a manifest with an app that has a
      `part` key, or one that takes the id of a shipped silo of that form, is
      valid only when it equals the manifest Silos ships under its id; any
      other is refused (and refused at submission whoever submits it, the
      shipped text included: it is installed at boot, never through the door).
      The form is `{id, name, part: {path, holds?}}` with no other key, the
      only thing its `spec` declares, and it needs no `instance` source.
      The rest of this check is about installed apps.
    - **Closed vocabulary**: every target is one of the targets catalog that
      THIS kernel implements, and its steps take the FORM the catalog gives
      that target (`catalogs.md`, «Steps», «Targets») — the package form on a
      machine, the image form on a container platform — with exactly that
      form's steps and keys, all the required ones declared: «railway takes an
      image: there is no step `install` there». `install.npm` is the literal
      `{upstream}@{version}`; `run.command` is a bare bin name — no path, no
      space, no shell; the package form's `port` is `http` and its `data` is
      `keep`; the image form's `port` is a number and its `data` a `mount`.
      `add` and `door` are the package form's alone («railway takes an image:
      there is no step `door` there»). An unknown step, key, target or value
      is an error that names it.
    - **Added packages, named whole**: every `add` entry names ONE source —
      `bundled`, a package THIS kernel ships («roam/door»: one it does not
      ship does not validate), or `npm`, a package of the public registry at
      an EXACT stable release («example-plugin@1.2.0» — no range, no tag) —
      and a place inside the instance's data: a relative
      path of plain segments, none hidden, no `..`, nothing absolute. No two
      entries share a place or lay one inside another; at most 8.
    - **The door's addresses, closed**: every `door.prefixes` entry begins
      and ends with a slash; every `door.paths` entry begins with one and
      does not end with one; both are of plain segments (`[A-Za-z0-9._~-]`,
      none beginning with a dot) and hold no brace; at least one of the two
      lists is declared, and none of their entries is the root. None lies
      under a first segment THIS kernel uses for itself, and none is a file
      of its own («/api/ is Silos' own: an app cannot answer there»). None
      overlaps another of the same manifest — a path under one of its own
      prefixes, a prefix inside another («/x/app/ is already under /x/»).
      None overlaps what an app of another INSTALLED silo holds — the same
      address, or one inside the other — and the error names the address,
      that app and the two ways out («/x/ already belongs to Roam (silo
      roam): two apps cannot answer at one address of this Silos — uninstall
      that silo, or run this app on a target of its own»). `door.page` is
      the root or one of the app's own addresses: one of its `paths`, or
      under one of its `prefixes`. When it is the root, no app of another
      installed silo has its page there («Roam (silo roam) already has its
      page at the root of Silos' frame: only one installed app can»). An
      update is checked against every installed silo but the one it
      replaces, and each of these is checked again at the owner's approval:
      what is installed may have changed since the submission. A manifest
      has no key for a host name, a port or a certificate — nor one that
      says where an app is born, or that places it on a second target.
    - **The image, named whole**: `image` is a registry host, a path and a tag
      — never a bare name, never `latest`. Every `env` value is EXACTLY one of
      `{version}`, `{host}`, `{port}`, `{data}` or a literal of
      `[A-Za-z0-9._:/-]` no longer than 64 characters, and one of them is
      `{version}` («no variable carries {version}: the image could not be told
      which release to run»). An `env` name is not a declared secret's, nor a
      target's credential, nor one the kernel or the target owns (`PORT`,
      `SILOS_…`, `RAILWAY_…`).
    - **Placeholders from the fixed set**: in `run.args`, a brace that is not
      `{version}`, `{port}`, `{data}`, `{url}` or `{host}` does not validate —
      nor one that is not `{upstream}` or `{version}` in `install.npm` — and
      the error names the argument and the brace. A record template
      (`{{field}}`) is not a placeholder.
    - **Secrets by name only**: `secrets` holds names of the Vault
      (`[A-Z][A-Z0-9_]*`), never a value, each listed once — bare (required) or
      as `{name, optional: true}` — and it is the complete list: the kernel
      reads no other entry for the app. The credential the catalog fixes for a
      declared target MUST be listed, bare («railway needs RAILWAY_TOKEN in
      secrets»); a target's credential listed by an app that does not declare
      that target does not validate (it would reach the app as an environment
      variable), nor one made optional, nor any name the kernel or a target
      owns. Whether the Vault holds a name is not checked here: it is a guard
      of the start — and a target's credential is asked only of an instance
      on that target, so an offer nobody took holds nothing up.
    - **Confinement of data**: on a machine a manifest names no place. `{data}`
      is the only absolute path the package form can write: an argument that
      begins a path at `/`, `~`, `\` or a drive letter (at its start or after
      `=`, `:` or `,`), or that holds a `..` segment, does not validate — nor
      does a literal URL. `add`'s `into` is confined the same way: it is
      relative to `{data}` and cannot leave it. `health.http` is a path on
      the instance's own address in both forms: no scheme, no host, no query,
      no `..`. The image form's `data.mount` is one absolute path of the
      container, with no `..`.
      What the kernel resolves is confined in turn: `{data}` on a machine is a
      directory of the instance that the target places, never inside an
      agent's territory, a project or a release folder.
    - **The operator's providers**: `providers` belongs to the package form and
      is exactly `{format, into}`: a format this kernel writes, and a relative
      path of plain segments inside `{data}` — nothing absolute, no `.` or
      `..`, not under `.silos` (the kernel's own) and sharing no place with an
      entry of `add`. A manifest that names a provider, an address or a key
      there does not validate.
    - **A home apart, and the operator's projects** (28-12, Orca 0.5.0):
      `home` and `projects` belong to the package form. `home` is the literal
      `apart`; with it no entry of `add`, nor `providers.into`, is `home`
      itself. `projects` needs it («declare home: "apart" too») and is exactly
      `{into}`: a relative path of plain segments inside the app's home, none
      hidden, no `..`, nothing absolute, sharing no place with `add` or
      `providers`. A manifest that names a project there does not validate.
    - **The machines an app says it has** (28-12, Orca 0.5.0): `machines`
      belongs to the package form and is `{command, args?, list?, name, kind?,
      state?, here?}`: `command` and `args` under the rules of `run`, with NO
      placeholder; `list`, `name`, `kind`, `state` and `here.at` each 1 to 8
      member names (letters, digits, `_`, `-`) joined by dots; `here` exactly
      `{at, is}`, `is` a text of 1 to 64 characters. Any other key does not
      validate.
    - **A sign-in link, bounded**: `signin.from` is `output`; `signin.match`
      compiles as a regular expression, begins with a literal `/` and holds no
      backreference and no lookaround. A target with a `signin` step needs the
      kernel-verb `signin-instance` among `spec.actions`, and that verb needs
      such a step on some target — a capture with no door, or a door with
      nothing to hand, does not validate. `signin.mint` belongs to the package
      form alone and is `{command, args?}` under the rules of `run`: the bare
      name of a bin, the fixed placeholders, no place but `{data}`; any other
      key does not validate. It is under `spec.apps`, so adding, changing or
      dropping it is a line of the diff and waits for the owner (the floor).
    - **The instance source**: the silo reads the kernel kind `instance` as its
      only source (§3: a kernel that does not publish it refuses the silo),
      with an agent role as producer — never `kernel` or `any-agent`, never
      `sync`; app ids are unique in the silo; `upstream.line`, when declared,
      is a major or a major.minor.
    - **What is started can be stopped**: `spec.actions` declares at least the
      kernel-verbs `stop-instance` and `retire-instance`; no `needs-you` entry
      is declared over `instance` (its rows are the kernel's).
    - **The upgrade floor** (on an update): the diff carries one line per
      difference under `spec.apps` and per change to the words agents read
      (§9). A new version with such a line, or with any loosening line, is
      never applied by the silo's upgrade switch: it lands `pending` and waits
      for the owner, `auto` or not — a silo the kernel ships included (25-12:
      until now those arrived with the kernel's release whatever their diff).
      An update whose new steps do not validate changes nothing — the
      installed version and its instances stay as they are.

## The conformance suite

Published with the standard. It runs against a kernel with the reference
manifests installed and their examples as fixtures, plus generic test manifests
for what no shipped silo exercises (a sync producer with an owner overlay, a
project-anchored source; kernel sources are exercised over the kernel kind
`process`, its records held by a fake kernel source):

- **Envelope**: every fixture produces a valid envelope; every deliberately broken
  fixture (customerEmail removed, an invalid status) produces the EXACT error with
  the field named — a generalized explanation is testable, not aspirational.
- **Tolerance**: the `lift`s (a loose threadId → a synthesized thread with EMPTY,
  not invented, fields; a note string → a minimal note) and the aliases (`opened`,
  `thread_id`, the conditional alias of `customer`) produce exactly what the
  manifest declares.
- **Terminal derivations**: the pulse counts only live records; the observed
  transition to terminal (journal) feeds Done today; «arrived closed» ≠ «was
  closed»; the first observation is a baseline and floods nothing.
- **Journal**: `since(state)` from the observed transition; `removed` when a file
  disappears; a rebuild is said aloud.
- **Overlay** (sync source): seals the base value; retires when the source
  catches up; a contradiction ⇒ a conflict in Needs you; an orphan ⇒ a freshness
  term; per field; survives uninstall (pinned to the convention).
- **Writing**: `set-field` re-reads + merges + replaces atomically with CAS;
  `append-item` respects `writeMerge`; `move-item` writes the destination before
  the source and a retry does not duplicate.
- **Data honesty**: counts over the complete set; server-side pagination;
  truncation said («showing 200 of 614»); freshness on every slot once `cadence`
  is exceeded, collapsed into one term when there are several.
- **Uninstall**: removes views/slots/instructions/derived fence; NEVER records,
  overlay or journal; live producers listed; records that keep growing ⇒ a Home
  term.
- **Install**: every third-party submission lands `pending`; activation only by
  the owner's click; install/update/uninstall are visible events.
- **Looks**: every reference manifest validates; a theme-only manifest installs
  with no producer, sources or kinds; a bad value, an unknown token, a missing
  mode and each pair under its minimum are rejected with their figures; the
  descriptor carries a theme only while its silo is active; the dialog says the
  look and draws its colours; an update says what happens to the look.
- **Kernel source**: a kernel record produces a valid envelope anchored to the
  platform (no agent or folder); one the manifest cannot read is listed with its
  reason; installing with live records is a baseline (it does not flood Done
  today); a move the kernel writes clears the Needs you row; a quiet end is never
  Done today; uninstalling keeps the records and the journal.
- **Apps** (over a fake machine target and a fake container target that
  record what they are asked to run, and a fake upstream): approving a silo
  with apps runs nothing and publishes ONE `absent` record per app — on the
  machine target when the app declares it, else on its one target; a second
  target gets a record only by the owner's placement — never by the kernel,
  a manifest or an agent's bearer — and loses it when the placement is taken
  back while `absent`; `start-instance` carries out the target's steps in
  order with the placeholders resolved — argv element for element on the
  machine, variable for variable on the container — in an environment that
  holds the declared secrets and none of the kernel's own; each `add`
  package is laid before `run`, its folder holding exactly the package's
  files, and a folder the kernel did not lay is never replaced — that start
  fails; a missing required secret starts nothing, a missing optional one
  starts without it; a target's
  credential never reaches the app, a record or the log; a start that does
  not answer within its window is stopped and `failed` with the step named;
  an upgrade on the container target changes the value of `{version}` and
  nothing else — the image is the one approved; an upgrade that does not
  answer is rolled back to the previous release over the same data, raises
  its row and messages the keepers once, and `auto` does not try that release
  again; a `stopped` instance is neither started nor upgraded by the kernel;
  `pinned` raises no row; retire and uninstall leave the data directory byte
  for byte; a manifest with an unknown step, target or placeholder, or with
  the wrong form for its target, is refused whole, never loaded with a want;
  an update that changes a step, the image, a variable, a secret or a word
  agents read waits for approval under `auto`, and one with none of the
  floor's lines is applied; on the machine target, a process that listens
  beyond loopback fails its start.
- **The door** (over the fake machine target, with an app that answers what
  it was asked, and a second manifest): a manifest that claims the root, an
  address under a first segment the kernel uses, a file of the kernel's own,
  a pattern, a query or an encoded character is refused with the address
  named; so is one whose address overlaps an installed app's — the first
  silo untouched, the refusal naming its app and both ways out — and one
  whose page is the root while another installed app's is; a request whose
  path begins with a prefix of the instance or is one of its paths reaches
  the app's loopback port — an HTTP request and a WebSocket upgrade alike,
  from a page or from a program — with its method, path, query and body as
  they came, `Host` the app's own loopback name and port,
  `X-Forwarded-Host` and `X-Forwarded-Proto` the host and the scheme it came
  to the kernel under, and no other forwarded header however many it
  arrived with; a path that differs by case, by an encoded character or by
  one character short of a prefix reaches the kernel, not the app; no
  cookie and no token header of the kernel's reaches the app, and at an
  app's address a request without the kernel's sign-in is forwarded all the
  same; every address the app does not hold is answered by the kernel as
  before; at the addresses of an instance that is not running the answer is
  503 in one line; an address the kernel itself comes to use is served by
  the kernel, and the instance says so; health of an app with a door is
  asked with the forwarded headers, and an app that refuses them fails its
  start; the kernel opens no listener for any of it; uninstalling the silo
  frees its addresses, retiring its instance does not.
- **The frame** (the same app, its page at the root, answering
  `X-Frame-Options: DENY` and a content policy that holds `frame-ancestors
  'none'` among other directives): a `GET` of the root marked
  `Sec-Fetch-Dest: iframe` is answered by the app, whatever its query; the
  same request marked `document` or `empty`, or not marked — and any other
  method — is answered by the kernel's own page; every answer of the app
  leaves with no `X-Frame-Options` and a `frame-ancestors` that is `'self'`
  and nothing else, its other directives byte for byte, and one that sent
  neither leaves with that `frame-ancestors` and nothing more; no answer of
  the kernel's own is changed, and the kernel's own page answers
  `frame-ancestors 'none'`; a worker's script (`Sec-Fetch-Dest:
  serviceworker`) is served from under a prefix of the app's and refused at
  one of its paths, and no answer of the app carries
  `Service-Worker-Allowed`; with the app not running the frame's root
  answers 503, never the kernel's page.
- **Providers** (an app given the operator's): the file holds every keyed
  provider and no other kind; no key is in it, nor in a record, an event, the
  log or the dialog; each key is in a file of mode 0600; an entry keeps its
  name when the operator's label or models change; where the app would pick a
  default of its own, the first model of the first provider is stated; a foreign or changed
  file is left byte for byte and the record says so; after a retire no key is
  left in the data.
- **Sign-in** (an app that prints a link): the first match after a start
  becomes the door, on the instance's own address — the kernel's own, in its
  frame, for an app with a `door`; `signin-instance` answers
  with it once and never again; the link appears in no record, event, journal
  or log of the kernel, and is gone after 10 minutes or a stop; a match that
  would leave the instance's origin — or, with a `door`, the app's own
  addresses — is dropped; an agent's bearer never gets it. With `signin.mint`
  and none waiting, each ask of the owner's runs the declared command once
  and answers with ITS link, held and written nowhere; a command that fails,
  prints none or outlasts its time answers in words, with none of its output;
  an app that does not answer is never asked. Without `mint`, a second ask is
  refused as before.

- **Machines** (an app that declares them): the command runs only beside a
  running app that answers, at most once a minute however often the owner
  looks, and no request waits for it; an output that is not JSON, holds no
  list where the step says or is too long changes nothing; an entry's words
  arrive as one bounded line of text and a value that is not text does not; a
  stop cuts a reading in flight; an agent's bearer never gets the list.

## Reference measurement

The reference manifests were first measured against real records of a working
installation (every record producing a valid envelope or an explained failure,
with the same reasons the pre-standard code gave). That dataset is private, so the
measurement is kept as private design history, not as a check an outside kernel
can rerun; the reproducible fixtures are the manifests' own `examples`.

`reference/roam.silo.json` (25-12) is measured differently, because its subject
is not records on a disk but a program. What was run before it was written, by
hand, in a container: release 1.11.0 of its upstream, with the command its
`this-machine` target declares, and the image source its `railway` target
names. Its `this-machine` target then ran under a kernel (25-12, Silos, in
an isolated install: its own data directory, root and HOME), from the
manifest as it stands: approving it published one `absent` instance per
target and ran nothing; `start-instance` found no Node of the step's release
on the machine, fetched 26.15.1 and checked it against its SHASUMS256,
installed `@earendil-works/pi-roam` 1.11.0 (the newest stable of line `1`)
with install scripts off into its own release folder, and started ONE process
— argv exactly `server --dir <data>/roam --port <port>`, an environment of
`PATH`, `HOME`, `LANG` and `XDG_RUNTIME_DIR` alone (no secret declared that
day), the runtime directory 0700 — that answered its health within the
window and listened on 127.0.0.1 only; `open-instance` refused a request
through the tunnel and answered the address to one from the machine;
`signin-instance` handed the link once and refused a second ask, and the
link's token appeared in no store, record, event or log of the kernel (the
output log held the masked line); `stop-instance` left neither the app nor
its output pump. In a run before it, with the same steps from a local copy,
the kernel's restart took the live process back by pid and start, and
`retire-instance` moved the releases to the trash and left the data byte for
byte. The versions path ran the same day under the same kernel, over a
test-bench app (`example-hello`, three releases, the third never answering)
served by a local registry stub, the steps' own `install`/`run`/`health`: the
upstream was asked once and not again within the day; a newer release raised
the `manual` row; `upgrade-instance` installed it beside the running one and
came up on it over the same data; `rollback-instance` returned the previous
release and pinned it; under `auto`, the broken release was installed,
did not answer, and the previous one was put back with `failedVersion` and its
row, and the next day's check did not try it again. A day passing was made by
moving `checkedAt` back by hand. The `railway` target ran the same day under
a kernel in an isolated install against a local stand-in for Railway's
GraphQL API (the mutations and queries the kernel calls, their input shapes
checked against Railway's own schema by introspection, read-only) that ran
each deployment as a container of the image built from `apps/roam/`, behind
a TLS edge at `https://localhost`: from the manifest as it stands,
`start-instance` made the project, service, volume at `/data`, domain and
variables (`ROAM_VERSION`, `ROAM_PUBLIC_HOST`, `ROAM_PRINT_LINK`, `PORT` —
never `RAILWAY_TOKEN`) and came up healthy at its address; `signin-instance`
handed the link the deployment's log printed, once; a kernel restart took the
running deployment back; `upgrade-instance` deployed the next release over
the same volume; `rollback-instance` deployed the previous one and pinned it;
an upgrade to a release that does not install crashed and the previous one
was deployed again with `failedVersion`; stop and start again reused every
id; `retire-instance` gave up the domain and kept the volume. The token
appeared in no store, record, event or log of the kernel. What has not run
yet: the `railway` target on Railway itself, by its first real deployment;
Roam's own upgrade, which needs a release after 1.11.0 (the bench's next
release was 1.11.0 re-tagged by a registry stub). The
image it names,
`ghcr.io/cheapestinference/silos-roam:0.1.0`, is **not published yet**: its
source is in this repository (`apps/roam/`) and it is published with the
release that first runs it. Until those have happened the manifest is a
declaration, and this page says so.

Version 0.2.0 of that manifest (25-12) moves Roam to where the kernel runs
and behind the kernel's own door: one instance by default, and the steps
`add` and `door` on `this-machine` (the runs above are of 0.1.0, under which
the kernel published one record per declared target). Its door was measured
before it was written, without a kernel: release 1.11.0 started by the
`this-machine` command in a container with no network, and beside it a
stand-in of some two hundred lines that does what «Targets» says a kernel
does — the declared addresses forwarded to the app's loopback port, the
frame rule, the framing headers replaced — driven by a real browser
(Chromium), once at a loopback address over plain `http` and once at a
public name over `https`.

What it showed. Roam serves more than its three prefixes: its socket at
`/chord`, `/tokens.css`, its fonts under `/fonts/elanor/` and its icons under
`/icons/`. With those declared and its page by the frame rule it works whole
inside the frame: the sign-in link opened in the frame signs the owner in,
the socket connects, its home renders, and a link, a reload or the
browser's Back inside the frame (`/?app=…`) stays with Roam, while the same
address in a tab of its own — typed, opened by Roam in a new window, or the
whole tab moved to it — is the kernel's home. Roam refuses a request that carries a forwarded header
unless a plugin of its own vouches for it: with one of some thirty lines
that does, found in `plugins/` of the directory `--dir` names, it takes the
address from `X-Forwarded-Host` and `X-Forwarded-Proto`, names that origin
in its content policy and — by itself — as the only one that may frame it;
without it every forwarded request is refused (403), which a health check
asked the same way catches at the start. Asked the other way — the `Host`
passed on as it came, a plugin listing the names — it works under a public
name over `https` and NOT under a loopback name over `http` (it takes every
listed name for `https`, and its own content policy then blocks its
scripts), and it is not framed at all unless the kernel replaces its
framing headers (`X-Frame-Options: DENY`, `frame-ancestors 'none'`).
Three addresses Roam serves are left out because a kernel has its own
there — `/sw.js`, `/manifest.webmanifest`, `/apple-touch-icon.png`: inside
the frame its page registers whatever worker the kernel serves at `/sw.js`,
over the whole address, so its offline start and its home-screen install do
not come through the door. Its older prefix `/_p4/`, which only desktop apps
from before a rename ask, is left out too. It keeps its sign-in and its
settings in the browser's storage under the kernel's address, beside the
kernel's own, and sets no cookie.

The `add` step names that plugin as a package Silos ships with itself
(`bundled: "roam/door"`, `apps/roam/door/` in this repository), never one
fetched from a registry.

Then Silos itself (25-12, the `launcher` branch): an isolated Silos —
its own data directory, root, `HOME` and port — approved Roam 0.2.0,
published ONE record (this machine; Railway an offer on its page), started
it (the release the line resolved, 1.12.0, on a Node 26 it fetched), laid the
plugin from its own install, and asked health through the door's headers.
Through Silos' own listener: Roam's addresses answered without Silos'
sign-in, the frame's root answered Roam's page with `frame-ancestors 'self'`,
the root asked any other way was Silos' home with `frame-ancestors 'none'`,
and Silos' API stayed behind its sign-in. Driven by Chromium, Silos' page
for Roam opened the one-use link in its frame: the owner was signed in, the
socket at `/chord` connected and Roam's home rendered inside Silos; a reload
inside the frame and a reload of Silos' page both stayed on Roam, and `/` in a
tab of its own was Silos. Asked with a tunnel's headers (`CF-Connecting-IP`,
`X-Forwarded-Proto: https`, a public `Host`), Roam built its links and its
content policy for `https://` and `wss://` at that name.

Version 0.3.0 (25-12) adds `signin.mint`: `pi-roam start --dir {data}/roam`.
Against release 1.12.0 with its server running, that command prints one line
with a fresh owner link and ends in some 0.2 s, code 0, starting nothing;
each link signs in once, for 10 minutes, and making one voids the one before.
An isolated Silos started it and was asked to sign in three times: the link
printed at the start, then two made on demand; each opened through Silos' own
listener (200), signed the owner in (200) and was refused a second time (403),
and none was found in any file under Silos' data directory or in its output.

Version 0.4.0 (25-12) adds `providers`. Roam started with `--dir <path>` reads
`<path>/models.json` and no other file of that name in the user's home. An
isolated Silos holding one provider — a local stand-in for a gateway, with a
made-up key — started Roam 1.12.0: `pi-roam config check` said the entry was
applied, Roam listed the provider by its label with its two models and took
one as its default, and a message typed in its page (Chromium) was answered
through the stand-in, which saw the right key. The label changed in Silos
showed at the next start; the key was in its own file and in no other of the
instance's, and after a retire in none. No real gateway was asked.

A later kernel (26-12, same manifest) names entries by the provider's id and
states the default by position (27-12: the name also carries the label, so it
reads in the app). Three stand-in providers on one address, two
models each, over data the previous kernel had laid: Roam's picker listed the
six, each was picked in its page inside Silos and answered with its own
provider's key, and a new session opened on the first model of the first
provider; a default picked in Roam was still there after a restart. Roam shows
the entry's key, not the operator's label.

What has NOT run: no browser but Chromium was driven; the public name was
asked with headers only, not through a real tunnel and certificate; the
`npm` form of `add` has run only against a test double; no placement on
Railway was started from the offer.

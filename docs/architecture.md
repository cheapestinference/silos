# Silos — architecture: what is Claude Code's, what is Silos', and how it fits

The mechanics behind `docs/product.md`. product.md says WHAT the user sees
and whose each thing is (binding); this file says HOW each piece works and
by which mechanism (skill, hook, API, silo, automation). Keep it current:
when a mechanism changes, change its line here. This file is the present,
not the history.

## Four layers — each thing lives in exactly one

| Layer                                                                                                                 | What it is                                                                                                        | What it holds                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code** (the engine, never bent)                                                                              | the unmodified `claude` binary, used only through documented flags, settings, hooks, CLAUDE.md, skills and memory | conversations (JSONL transcripts), CLAUDE.md, native memory, skills, plan mode, the checklist (TaskCreate/TodoWrite), native cron                                                       |
| **Silos plugin** (`plugin/`; its hooks and skills reach a session as described in _How the plugin reaches a session_) | what the agent knows                                                                                              | hooks, the skills `team-plan`, `heartbeat`, `vault-secrets`, `support-inbox`, `silo-author`, the briefing parts (`context/briefing.d/`), the claim/release recipes (`context/recipes/`) |
| **Silos** (Fastify server + React web, `~/.silos`)                                                                    | what the owner sees and what wakes agents                                                                         | identities, fence, tokens, the automation scheduler, Needs you, messages, the Silo Standard kernel and its installed silos                                                              |
| **Project folder** (data Silos manages, never code in this repo)                                                      | where work happens                                                                                                | `plans/*.plan.json`, `.claude/skills`, CLAUDE.md, deliverables                                                                                                                          |

OpenCode is the second engine (`server/src/harnesses/`, `docs/harnesses.md`);
everything below that names Claude Code has its OpenCode counterpart there.

## The pieces

**Project** — a folder. To Claude Code it is the cwd (its CLAUDE.md, its
memory under `$CLAUDE_CONFIG_DIR/projects/<munged cwd>/`, its
`.claude/skills`). To Silos it is a Home with that focus. The munged name
is the engine's (`harnesses/claude-code/project-dir.ts`): every character
outside `[A-Za-z0-9]` becomes `-`, and past 200 characters the name keeps
the first 200 plus `-<base-36 hash of the cwd>`. It is also Silos' folder
key for every engine (`SessionMeta.folder`; `Harness.folderKeys` on the
fallback, read through `agent-registry.ts` `mungePath` /
`folderKeyWithin`), so every comparison of a session's folder with an
agent's goes through those two — a subpath of a long folder matches on the
first 200 characters only.

**Agent** (Silos) — name, mission, folder(s), permissions, skills, in
`~/.silos/agents.json`. The **mission** (`server/src/mission.ts`) is why it acts, in the owner's words: `{ text, never[],
updatedAt }` — text 1–2000 chars, up to 10 «Never» lines of ≤ 200. Only
the owner writes it (`POST`/`PATCH
/api/agents`; a bearer never reaches those routes and `agents.json` is
fenced) — an agent proposes a change, it never edits its own. The roster
of its projects (`roster.py` / `roster-text.ts`, twins) says its first
sentence.
Its birth asks no decisions: `POST /api/agents`
takes a name and, optionally, its project, a mission and one ask of how it
works — the id is the name's slug (`server/src/slug.ts`, the one slugifier;
the client sends none), always safe ASCII and always free
(`AgentRegistry.freeId`: `-2`, `-3`… when another agent, archived included,
has it or it is a word that means someone else — `shared`, `owner`, `peer`;
`agent` when the name is in a script the slug can't spell, as with «財務»).
A slug that keeps no more than half of what was typed is never used
(`slugWorth`): when symbols are what was lost («C++», «!!!») the name is
refused with what to type instead (`slugRefusal`: 400 at a birth, for the
agent's name and the project's, and a problem in a role pack's preview; the
same when an automation is saved as a template, whose id is its name's slug,
`template` in another script, and when a memory note is written in Knows,
whose file name is its title's: `PUT /api/memory/file` with `dir` + `title`,
`note` in another script); the birth
forms say it before sending. A rename keeps the id, so it takes any name; an
exported pack falls back to its agent's id. Also refused
is a **display name** another agent in play has, case and spacing aside
(`nameRefusal`, the one rule: 409 at a birth, a rename, a role pack's
install and an archived agent brought back — an archived agent holds no
name; a save that leaves the name as it was always passes). Its folder is its project's folder itself
(`server/src/birth-project.ts`, judged before anything is written):
`project: { name }` is a new project at `<Projects folder>/<slug>` (made; refused,
409, when that folder is already a managed project or exists with files in
it — an empty one is taken; a name the slug could not keep whole — cut,
punctuation, another script — says nothing about the folder that has it, so
it takes the next free one, `project` when its letters don't survive), `project: { folder }` must be a project Silos
knows (`managed-folder.ts`: an in-play agent's folder or territory), a
free `folder` is still taken for the callers that made or chose one (New
project's door, the API) — never with a project —, and none is
`<Projects folder>/<id>`.
**The Projects folder** (`projectsFolderOf` in `project-folder.ts`, the one
source: births and the folder check read it, and so must anything else) is where the next new
project is born: the install's `projectsDir` in `~/.silos/settings.json`
(`PlatformSettingsStore`, beside `startingSet`; never an env var) when one is
chosen, else `<home>/Silos` — on Docker too (`/data/home/Silos`, made by the
entrypoint). It is read per use (the registry's `folderCheck.projectsFolder`
is a getter), so a change needs no restart, and changing it moves nothing:
every existing project stays where its agents' records say; the old folder
stays refused as a project for as long as it holds one. Its house is
Settings › Territory (`PATCH /api/settings { projectsDir: path | null }`,
the owner's; `GET` says `{ path, shown, chosen }`), reached from the path
Welcome and New agent show. A new value goes through `checkProjectsDir`:
the same refused places as a project's folder (`/`, home, Silos' and the
engines' own) minus the Projects-folder clause — it MAY hold projects —,
409 when it is a registered project or sits inside one, 400 when it is not
a folder on the machine (a chosen folder is never made); stored by its real
path. A chosen folder that is gone at a birth (an unmounted disk) refuses
the birth, 409 — never a silent fall back to `~/Silos`; the default is made
when missing. Fences are generated at launch, so a running conversation
sees a change on its next launch.
**The project folder check** (`server/src/project-folder.ts`) is the one
check every folder an agent is given goes through: `AgentRegistry.create`
and `update` call it (the server builds its registry with
`folderCheck: { home, dataDir, projectsFolder }`; a registry built without it, in another
module's tests, checks nothing), so every door is covered — Welcome and New
agent (`birth-project.ts` judges a new project's folder before making it),
the Profile's Runs on (`PATCH folder`/`folders[]`), a role pack's install
(its preview lists the refusal as a problem) and an archived agent brought
back. It judges the REAL path (`realFolder`: symlinks resolved; a folder not
made yet through its nearest existing ancestor, so a new project under a
symlinked Projects folder is judged — and stored — where it really is) and
refuses, 400: `/`, the home folder and the Projects folder (being one or
holding one); the places every fence keeps open (`territory.ts
silosMustReach` + `machineMustReach`: Silos' data dir, the engine's config
dir, the temp dir — being or holding one) and, for the ones that are
Silos' or an engine's own (`MustReach.own`, `Harness.ownDirs`:
`~/.claude`, OpenCode's config and data dirs), anything inside them too.
Silos' code is kept open by the fence but is not refused: a git checkout is
a code folder like any other project (contributors develop Silos with
Silos); only an installed package (`isPackageInstall`: under
`node_modules`, no `.git`) is refused like the data dir;
409: a folder holding another in-play agent's folder or sitting inside one
(the agent's own other folders included). The very folder of a registered
project is fine — that is joining it. Each new folder is stored by its real
path; a folder the agent already has is not judged again (an unrelated save
of an old agent passes). The owner's loose desk conversation (master's
`cwd`, `routes/chat.ts`) writes no agent and stays free. **The audit**
(`AgentRegistry.auditFolders`, `auditProjectFolders`): at boot the server
logs every in-play agent's folder the check would refuse today, and each
composes into Needs you as a due `folderRefused` row (`inbox.ts
folderRefusedRow`, the check's reason, door the agent's Profile) until the
folder changes or the agent is archived — said, never fixed. **Above a
project**: what sits in a folder above a project is never a reason to
refuse it — a file already there is the owner's, listed in Project › Memory
(«Where it loads», its off switch). The fence keeps agents from writing
there (below); one case is said: a file right in the Projects folder that
an engine loads (`loadablesInProjectsFolder`, every registered engine's
`Harness.loadedFromAbove` matched on disk; `AgentRegistry.auditProjectsFolder`)
composes a due `projectsFolderFile` row per file (`inbox.ts
projectsFolderFileRow`, door a project's Memory) until the file leaves.
The Projects folder is `projectsFolderIn(places)` — the one the check, the
fence and the audit share.
With a mission it is born On its own unless it asks
`control: 'told'`; `control: 'proactive'` (a mission required, 409
without) is born On its own with `proactive` at Silos' defaults (5 tasks a
day, its tools) and rounds every 3 hours between 08:00 and 20:00
(`control.ts proactiveAtBirth`, the «Make X proactive» sheet's own
fallback); every other control field of the body is dropped. Welcome and
the New agent form draw the same birth model (`web/src/lib/birth.ts`
through `components/welcome/BirthFields.tsx`'s pieces — `ProjectField`,
`AgentFields`, `EngineField`): Project · Name · How it works · Mission, and
the engine only when `engineRows` finds more than one usable — the form in
one dialog, Welcome as its Project step then its Who step, with its Engine
step only then (`first-run.ts tourSteps`; with one, `engineOf` runs it). It is fenced at birth, and its page opens on its first minute
(`web/src/components/agent/FirstMeeting.tsx`: one attended chat turn reads
the mission, its answer painted as it came, never parsed).
Before that first birth: the packaged command
`silos` (npm package `silosplatform`: `scripts/pack-npm.mjs` writes
`bin/silos.mjs`; `.github/workflows/release.yml` publishes it on a GitHub
release) starts the same server with `--open`, which opens the printed address —
token included, so the click pairs the browser — where there is a screen
(`server/src/open-browser.ts`; `npm run dev` never opens). Welcome's
`ClaudeReady` reads the default engine's compatibility verdict
(`GET /api/harness`) and the machine's Claude login (`GET /api/accounts`).
Every account's login — signed in or not, email, plan, organization — is
Claude's own answer to `claude auth status --json` (the PATH `claude`, env
built from nothing: PATH/HOME/locale/user plus `CLAUDE_CONFIG_DIR` only for
an extra account; 3 s timeout, non-0/bad JSON ⇒ signed out; kept 30 s per
account, verify asks fresh — `harnesses/claude-code/auth-status.ts`); who it
is is never read from
`.credentials.json` (macOS keeps it in the Keychain, an API key has none) nor
`~/.claude.json`. Signed out, «Sign in to
Claude ›» runs Claude's own `claude auth login` in a PTY with no
`CLAUDE_CONFIG_DIR` (`POST /api/accounts/default/login` — refused 409 once
the machine is signed in: a UI sign-in never replaces a login it has). It
never gates Welcome.
When Silos launches its `claude` it adds, by documented means only:

- its mission, as the head of the system append — `Your mission: <text>`
  and `Never, without the owner's word:` with one line per rule — through
  the ONE append every engine reads (`ChatService.systemAppendFor`): the SDK
  chat's `systemPrompt.append`, the console's `--append-system-prompt-file`,
  OpenCode's per-process `instructions` (`role.md`). Read on every launch:
  a saved mission reaches the next conversation;
- its bearer token (`SILOS_AGENT_TOKEN`, `SILOS_AGENT_ID`, `SILOS_API`) —
  every agent has one, the built-in default agent `master` (no folder) included, fence on or off; the server checks
  bearers in memory (`agent-tokens.ts`). Identity on the API: the owner
  carries the static token or a login session, an agent its bearer; a
  request with neither is refused, reads included: nothing under `/api`
  answers it (`anonymousMayRead`, `agent-authz.ts`), local or not. Any
  process on the machine can make a local request, an agent's shell with
  its bearer left out included, so neither files, transcripts, memory and
  settings nor the install's roster answer one: its reads, writes and
  websockets answer 401 (a session with no identity is told the agents of
  its folder by the SessionStart hook itself, from `agents.json` on disk),
  and anything arriving through a
  proxy or tunnel without a credential is refused outright (`server.ts`;
  deployment notes in `docs/deploy/`, reporting a hole in `SECURITY.md`);
  an engine's OWN sign-in by link runs from Silos where the engine offers
  one (descriptor `ui.signIn`; OpenCode today, `harnesses/opencode/sign-in.ts`):
  a short-lived loopback `opencode serve` (random password, the machine's
  own OpenCode data dir — where the agents' OpenCode reads its logins),
  `GET /provider/auth` for the providers with an OAuth «headless» method
  (ChatGPT Plus/Pro), `POST …/oauth/authorize` for the device link and code,
  `POST …/oauth/callback` until the person finishes; OpenCode writes its own
  auth.json, Silos creates the `harness-native` provider agents pick, and
  the server is always stopped (bounded calls, SIGKILL fallback, and on
  Silos' own exit); a login session comes from Google through ONE
  mechanism, the Silos ID broker, when `SILOS_ID_URL` is set (`silos-id.ts`
  — an instance never runs an identity SDK or a Firebase project of its
  own; the broker is a Cloudflare Worker in `silos-id/`,
  official at `https://auth.silosplatform.com`, the one domain Firebase
  authorizes — its registry of origins in Workers KV, its signing key a
  Worker secret; anyone can run their own, `silos-id/README.md`). The instance
  registers its origin with the broker; the way in (Google, or an email
  link to an address) is picked on the INSTANCE's login page and travels
  as `method`/`email` to the broker, which carries it out with no second
  choice — Google by redirect when Firebase's auth domain is the broker's
  own (the Worker passes Firebase's `/__/auth/*` and
  `/__/firebase/init.json` through from `<project>.firebaseapp.com`, GET
  only), else its button and popup; an email link sent at once. The broker
  returns the browser to that REGISTERED origin with an RS256 pass (aud =
  the instance id, nonce = a single-use state bound to the browser by a
  cookie, 120 s); the instance verifies it against the broker's `/jwks` and
  its allowed emails, and mints its 7-day session (`session-tokens.ts`;
  setup: `docs/deploy/railway-template.md`). Sign-in attempts are limited to
  10 a minute per visitor, the start and the callback each with its own
  budget (`LoginRateLimiter`): behind a proxy, whose socket peer is the same
  for everyone, the visitor is the address the proxy reports. A peer is a
  proxy when it is loopback (a tunnel on the machine) or in the install's
  `trustedProxies` — IPs or CIDR ranges, never every address —, which the
  owner declares in Settings › Access (`PATCH /api/settings
{ trustedProxies }`, `platform-settings.ts`) when their proxy is on another
  address, as in a container. The reported address is the last
  `X-Forwarded-For` hop that is neither loopback nor declared: a proxy appends
  what it saw, so what a visitor wrote stays on the left, unread; with no such
  hop, or a malformed one before it, the proxy itself is counted. Over
  loopback `CF-Connecting-IP` is read first (Cloudflare's edge writes it); for
  a declared proxy it never is, since a generic one passes on the visitor's
  own. Any other peer is counted as itself, whatever
  headers it sends; an IPv6 client is its /64 and a v4 carried in a v6 is that
  v4 (`ip-range.ts`). This is for counting only: neither those headers nor a
  declared proxy decide locality or identity (`signInClientKey`), and
  Fastify's `trustProxy` stays off. An open websocket lives as long as the credential
  that opened it (`socket-credentials.ts`): it is asked the auth hook's own
  question — the static token, or a session still signed in, unexpired and
  of an allowed email — on every frame it sends and every 5 s, and at once
  on a sign-out; when the answer is no (a rotated static token included) it
  is closed with code 4401, on which the web stops retrying and reloads into
  its entry gate. A handshake that never opens makes the web ask
  `/api/auth/me`, so a browser that slept through the close lands there too.
  The allowed emails:
  `SILOS_OWNER_EMAIL` when set — the deployer's word always wins — else the
  claimed owner (`owner-store.ts`, `<data>/owner.json`) — ∪ the people the
  owner added (**People**, `people-store.ts`, `<data>/people.json`: 0600,
  at most 50, sealed `restore`; `GET/POST /api/people`, `DELETE
/api/people/:email`, `routes/people.ts`). An added person passes the same
  guard as the owner; the one difference is managing people, which takes the
  static token or a session under an OWNER email (the guard sets
  `req.sessionEmail` beside `req.ownerCredential`) — an added person's
  session and an agent's bearer get 403, a request with no identity the
  guard's 401. That is a rule of the routes, not a wall: whoever has this
  access also has a terminal on the server, the token file included.
  Removing a person ends at once what their email was handed: its sessions,
  the websockets those opened, streams and sockets held open through an
  app's door, the door's pass (it names the email and its session, and is
  checked on every request) and the push devices it subscribed. No email is sent: the
  invitation is the instance's public address. Without an owner the
  instance is UNCLAIMED: `/api/auth/config` says `claim`, the login page
  asks for the access token besides the sign-in, and the start route mints
  a claim-marked state only for a request that carries that token (the
  long-standing `?token=` credential — only the deployer can read it off
  the deploy). When a claim-marked sign-in completes while the instance is
  still unclaimed, its verified email is written to `owner.json` once
  (first claim wins; a different email is refused) and claiming is over —
  never a first-login ownership. An instance on a broker also
  tells it its use (`instance-usage.ts`, on unless `SILOS_TELEMETRY=off`):
  per UTC day the hours the owner's credential reached the API (the
  `onRequest` hook) and the turns started — attended (chat, console
  spawned) or not (heartbeat, wake, run) — counted where `LiveTurns` mints
  them (`onTurn`); kept in `<data>/instance-usage.json`, finished days sent
  at boot and hourly to `POST /usage`, signed HMAC-SHA256 with the key the
  broker gave this instance once at registration (`silos-id.json`), dropped
  once they land. The broker keeps them on the instance's record beside its
  own counts (boots, passes issued, who signed in) and shows them to
  `SILOS_ID_ADMIN_EMAILS` at `/stats`. The Silos ID settings
  (`SILOS_ID_URL`, `SILOS_PUBLIC_URL`, `SILOS_OWNER_EMAIL`, `SILOS_TELEMETRY`) come from the
  environment merged with `<data dir>/server.env` (`server-env.ts`), read
  once at boot so a hand-started or `npm run dev` server keeps them across
  restarts: `KEY=VALUE` lines, blank lines and `#` lines skipped, the value
  trimmed and optionally wrapped in matching `'…'` or `"…"` (taken
  literally: no escapes, no inline comments); a non-empty variable in the
  real environment wins over the file; the file's values are NEVER copied
  into `process.env` (agents and child processes inherit it — these are not
  theirs); a malformed line or a key the file does not hold (it holds only
  those three — never `SILOS_DATA_DIR`/`SILOS_ROOT`/`SILOS_PORT`/`SILOS_HOST`,
  needed before the data dir is known, nor the secret `SILOS_TOKEN`) is
  ignored and named, keys only, in one boot warning. The seal declares it
  _out of seal_ (below), and the fence denies `*.env` at the data dir's top
  to every fenced agent. The broker's page also offers a
  Firebase email link (passwordless; Firebase Console › Authentication ›
  Sign-in method › Email/Password › «Email link», with the broker's domain
  in Authorized domains) as a minor secondary option: the link returns to
  the same `/login` attempt and its ID token takes the same exchange — no
  new trust path, and the browser binding still decides where it completes;
- its turn token `SILOS_TURN` (`server/src/live-turns.ts`) — 128
  random bits per TURN, never per agent: `ChatService.send` mints one for
  every turn it launches (Claude SDK and `opencode run`; the caller declares
  the class — `chat`, `heartbeat` with `kind`/`packetKeys`, `wake` with
  `taskKey`, `run` with `automationId`; an `unattended` send that declares
  none throws: attended is a class, never a default) and exports it through
  `agentProcessEnv` / OpenCode's `envFor` like `SILOS_SESSION_ID`, binds a new
  session at `chat-init`, drops it in `send`'s finally. Every console
  `TerminalService` spawns (any engine) gets its own, class `console`,
  through the launcher's env FILE (sourced then removed — never `tmux -e`,
  so `tmux show-environment` never shows it); console entries persist in
  `~/.silos/live-turns.json` (0600) and die with their tmux — only when tmux
  SAYS so (`TerminalService.consoleState` / `tmuxSaysGone`: «can't find
  session», «no server running», no socket file; a kill it confirmed; a
  listing it answered). A probe that fails (the 5 s timeout, a spawn error,
  any other errno or stderr) is `unknown`: the token is kept, nothing is
  spawned over the console (`reattachConsole` throws `ConsoleUnknownError`,
  POST `/api/console` answers 503, the console socket closes 4503 and
  retries), and the next definite answer collects a console that really died
  (any later probe, or a listing — the sleep sweep lists every 10 min). The
  token check runs on every agent request, so it never forks tmux: it reads
  the last answer tmux gave (`TerminalService.knownConsoleState` — a probe,
  a listing, a spawn or a kill, ordered by when it was ASKED; a key the
  newest listing does not name is `gone` with no probe of its own; an answer
  older than 3 s still stands while a background refresh runs; `unknown` only before tmux said anything,
  after a failed probe, or while a spawn of the key is in flight; the first
  answer or a flip emits `liveness`, and Task mode delivers again). A
  relaunch STAGES its new token beside the old one and commits it only once
  tmux took the session; a failed spawn discards just the new one. Every bearer WRITE `agentMayWrite` lets through names its
  turn — `"turn"` in the JSON body, the `x-silos-turn` header on a DELETE —
  and a `preHandler` (`server.ts`) classifies it: another agent's token 403;
  unknown/absent 400 while anything of the agent is live, 403 with nothing
  live (never guessed, never «the only live one»); the entry rides
  `req.turn` and the token leaves the body before any route sees it. The
  exemption list (`agent-authz.ts TURN_EXEMPT_WRITES`) is empty: a new
  bearer route needs a turn by default. GETs are not classified;
- its fence: a generated `permissions.deny` in the settings
  (`server/src/territory.ts`), on from birth (`TerritoryStore.enableAtBirth`,
  called right after the create by every path that makes an agent —
  `POST /api/agents` and a role-pack install; Settings › Territory keeps
  only the explicit off). **Two groups hold whatever the territory switch
  says** (an agent with a folder; `master` and an agent without one carry
  no rule): (1) _other projects_ — Read+Edit on every folder Silos knows as
  some agent's (archived included) that is not the same project as one of
  this agent's (`project-scope.ts sameProject`), on the linked worktrees
  git lists for it (`gitWorktreesOf`, read from its `.git/worktrees`), and
  on every engine's stores of it and of every conversation Silos knows that
  started below it (`Harness.projectStores` — Claude Code:
  `<config dir>/projects/<name>` for `~/.claude` and every account, and the
  observed temp store `<tmp>/claude-<uid>/<name>`; OpenCode: the machine's
  shared `opencode.db`, its agents' own databases being under the data
  dir). Three guards, since a deny outranks every allow: a folder that holds
  what every agent must reach (the data dir, `~/.claude`, the Silos
  checkout — the briefing sends agents to its `plugin/context` —, the temp
  dir) is never closed and is listed in `skipped` with why (an agent given
  the home folder cannot be closed to the others); a folder the disk says is
  one of its own under another spelling (`canonicalFolder`) stays open — the
  disk only ever removes a deny, membership stays the declared text; and a
  store the engine names like one of the agent's own (Claude Code munges
  every non-alphanumeric character to `-`, so `acme/web` and `acme-web` share a name, and a
  subfolder's conversations live under an extension of the folder's name)
  is closed only partly — `*.jsonl` and the session dirs, `memory/` left
  open — and listed in `skipped` as partly open. Plan mode's proposals
  (`<config dir>/plans/`) are not kept per folder and stay open. (2) _the
  credentials Silos keeps_ (`SILOS_CREDENTIALS`: the owner's token,
  `sessions.json`, `live-turns.json`, every bearer under `agents/` — the
  pattern `agents/*/token`, never that dir whole: it also holds each
  agent's own auto memory, which must stay writable to its own agent
  (`AGENTS_DIR`; other agents' dirs close per id with the territory on) —
  `vault.json`, `providers.json`, `silos-id.json`, `server.env`, and the
  places that hold copies — `console-env/`, `seals/`, `held/`, `push/`),
  every process's `environ` and `cmdline` under `/proc` (written
  `/proc*/…`, a glob with no literal directory: Claude Code's sandbox makes
  one bwrap mount per path a Read deny rule matches on disk, walked from
  that directory, and a rule rooted at `/proc` grew with every pid and
  thread past bwrap's 9000-argument limit — a fenced agent's sandboxed Bash
  could not start; the sandbox's own fresh `/proc` hides other processes
  anyway, so the file tools are where the rule bites), and the trash with
  the trash door's two files (`TRASH_DENIED`: `trash`, `trash/**`,
  `trash-files.json[.*]`, `trash-requests.json[.*]` — the trash holds other
  projects' buried conversations and files; the files name their paths).
  Territory OFF keeps exactly these two: Silos' other data (registry, messages, runs), the Claude login
  and settings and the private paths are open to that agent's file tools,
  and Silos' data names every agent and plan, so for it R0 holds in what
  Silos tells, offers and does, in the other projects' folders and in the
  credentials — not in what it digs out of Silos' own files. Territory ON
  adds the rest below, and a Bash deny on `tmux` (`Bash(tmux)`,
  `Bash(tmux *)`: Silos' one tmux server runs every console). The fence
  rides the launch: a console keeps the fence it started with until it is
  reopened. The settings that carry it never ride the engine's argv
  (`/proc/<pid>/cmdline`): a console's are written to
  `<data>/console-append/<key>.settings.json` (0600) and named by
  `--settings <file>`; an SDK turn's go through `harnesses/claude-code/sdk.ts`,
  which writes them to the same dir and removes the file when the query
  ends. The deny rules are reductions, not walls: what a static rule cannot
  read still passes under bypass — `sh -c 'tmux …'`, an interpreter
  (`python3 -c`, `node -e`, `bash -c`), substitution (`$(…)`, backticks),
  an absolute path of a file reader (`/bin/cat`), a script — as a Bash call
  and as a skill's injection alike, and a skill's own `allowed-tools`
  (`Bash(python3:*)`) carries an interpreter read into a typed load in
  default and acceptEdits too (`/usr/bin/tmux` itself is refused; the
  closure is the engine's OS sandbox, silos#t81). A skill's injected shell
  (`` !`cmd` ``, typed `/skill`, the Skill tool, a subagent's preload, a
  `context: fork` skill, one granting itself `allowed-tools: Bash`) goes
  through the same permission check as a Bash call — the same rules refuse
  it, measured on Claude Code 2.1.332/2.1.333 in default, acceptEdits, plan
  and bypass. The engine's `PreSkillShellCommand` hook (since 2.1.332) is
  not used: it closes nothing the Bash call leaves open, cannot see inside
  a script, fails open on a crash or timeout, is off in every turn that
  carries `disableAllHooks`, and blocks an older console on a dialog
  (`context/silos/claude-code-changes/specs/t63-skill-shell-fence.md`).
  OpenCode has no such check: a command template's `` !`cmd` `` runs
  outside its permission rules (measured on 1.19.6 with `bash`, `read` and
  `external_directory` all denied). A fenced OpenCode launch sets
  `OPENCODE_DISABLE_PROJECT_CONFIG`, which removes the project's commands;
  the global ones (`~/.config/opencode/command/`) stay and run unchecked
  when invoked — no engine mechanism holds them (a stated residual).
  `scripts/territory-smoke-files.mts`
  checks the real binary against a scripted Messages API (no login): a
  folder of another project closed by path and through a symlink from the
  agent's own folder, Bash `cat` and `tmux` refused, compound commands
  included, skill injections refused typed and through the Skill tool
  (never looser than the same Bash call), the settings file honoured, the
  temp store's layout. A console
  whose argv passes 8 KB carries it in the same 0600 launch file as its env,
  not on the tmux line (16 KB message cap — `terminal-service.ts`). Beyond Silos' data,
  other agents' state and private paths, it denies Edit on everything an
  engine LOADS behaviour from — the agent's own plugin dir whole, every
  config dir's `skills|commands|agents|plugins|output-styles`, the
  `.claude/skills` of every folder of every agent Silos knows (archived
  included — a conduct file planted in another agent's folder runs as that
  agent; a shared folder is listed once), and each engine's declared `configFiles` there
  (Claude: `<folder>/.mcp.json`; OpenCode: `opencode.json[c]`,
  `.opencode/`, `~/.config/opencode/`) — and Read+Edit on `CLAUDE.md` of
  the config dir, every such folder's `.claude/settings*.json` and
  every process's `environ`. Skills stay READABLE (a skill reads its own files).
  Every config dir's `rules/**` is Edit-denied too (the user rules every
  session loads). **Above a project**, territory on or off: Edit on every
  engine's `Harness.loadedFromAbove(dir, home)` (Claude Code: `CLAUDE.md`,
  `CLAUDE.local.md`, `AGENTS.md`, `.mcp.json`, and away from home
  `.claude/{CLAUDE.md,rules,settings*.json,skills,commands,agents}`;
  OpenCode: `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `opencode.json[c]`,
  `.opencode/`) in every folder above any known agent's folder and in the
  Projects folder and every folder above it (`aboveProjectFolders`) — so
  `~/CLAUDE.md` and `~/AGENTS.md` are the owner's to write, never an
  agent's, and a project born later inherits the rule. Never a folder that
  is a known project or inside one, never a path inside a place every
  agent must reach (the config dir keeps its own file-by-file rules). The
  lists are supersets: only the instruction files are measured as loading
  from above; the smoke proves the Edit, Write and shell-redirect refusals.
  Other roles' `context/<id>/` is Edit-denied in each folder of an agent it
  knows that is the same project as one of its own. File tools and direct
  Bash only — an interpreter is not covered
  (`scripts/territory-smoke-loads.sh` checks the real binary);
- its role plugin (`~/.silos/agent-state/<id>/plugin`) — Silos' and the
  owner's to write, sealed as a tree (below);
- its state dir `$SILOS_AGENT_STATE` (its own files: births, asks,
  `proposed/` — no run-mode files: how it runs is the owner's control).

**Project boundary** (`server/src/project-scope.ts`, the one resolver) — an
agent knows and reaches only its own projects. A project is a folder;
folders that nest are one project (`/home/user/acme` and
`/home/user/acme/docs`; never `/home/user/acme-web`). An agent is _of_ a
project when one of its declared folders (`folder` + `folders[]`, compared
as text on a segment boundary — no `.git`, no symlink, nothing an agent can
write) is the same project; two agents _know_ each other when they are of a
common project — symmetric, not transitive (an agent of two projects is a
bridge the owner opened; each side still knows nothing of the other).
`master` (the owner's desk), an agent without a folder and an archived one
know nobody; where the owner's desk acts as the owner (`seesAll`) it
reaches and reads every project. What follows the rule (stage 1): the
roster an agent is told (its projects' agents, by the folders they share;
a session with no identity or the owner's desk: the agents of the folder it
runs in), the names Silos writes into its context and answers (`nameFor`:
an id it does not know stays the id as written — a reflection of what it
wrote itself is never decorated), the messages served to it (`servable`),
what it may message and ask, the tasks its verbs find, the plan keys it may
append to, and the routes its bearer reads. A folder **around** several
projects is common ground: an agent given `/home/user` is of every project
below it. `roster.py` carries the twin of `sameProject`/`knows` — it filters
a raw `agents.json`.

What Silos does on its own follows it too (stage 2, R3 — `ofLocation`,
`ownerOutside`): it goes only to an agent of the project (or the record
location: `folder:<f>` that project's agents, `agent:<id>` that agent) the
thing lives in. A plan task whose agent owner does not work in its project
reads the stall cause `owner-outside-project` (task-flow.ts; before a live
conversation, never idle, its way out the owner's row with «Give to…»);
Task mode never moves it for that agent (`TaskSnap.ownerOutside`,
`movesFor` — no wake of any reason, a queued one superseded, the owner's
Give and the door refused with the way out) and the heartbeat packet never
lists it to that agent. An escalation hop skips an agent — up the chain,
the creator, the root — that is not of the subject's location, and ends on
the owner; the hop's write and armed fact refuse such a `to` underneath. A
reporting line is walked only while its ends share a project (an edge whose
ends drifted apart is kept, marked `apart`, out of every chain). A routed
row goes only to a producer of its record's location, writer or fallback —
none there, the owner keeps it. An automation points only inside its
agent's projects: a bearer's PATCH of a `files` folder, a `path` watch or a
kept thread's folder outside them, a `thread.sessionId` that is not its own
conversation, or an `http` watch at a non-public address (`net-guard.ts
publicUrlRefusal`) is a 403 naming the field — and the url a bearer wrote
is stamped `check.publicOnly`, so the resident fetches it through
`guardedFetch` on every check (the guarded lookup is the connection's own,
each redirect followed by hand through the same gate: a name that resolves
private by then dies there); the owner's edit keeps the stamp while the url
stays the agent's, a url of the owner's carries none; the owner's `files`/`path`
trigger for an agent outside its projects is a 409 with the door («give it
that folder first»); a bearer's DELETE of another agent's automation
answers as one that does not exist. A proposal that crosses the proposer's
projects (a conversation trigger on an agent it does not know, a kept
thread elsewhere, a non-public `http` watch) is stored with `crosses`, said
first on the owner's card, and only «Review ›» — the one-tap accept refuses
it (even with a command card's `inputHash`).

**Vault** (`server/src/vault-store.ts`, `vault.json` 0600) — credentials by scope (agents > folder > global; ONE resolver: deepest
folder then newest, shortest agents list then newest). An entry is
_delivered_ (in the env, `agentProcessEnv`) or _signed_: with a `binding`
(`baseUrl` + `inject {header, format}`, validated at bind: token header name,
no CR/LF/control in the resulting value; never on a public entry; agents
scope refused while a named agent has no identity, folder/global warned) it
leaves `envFor`/`secretsFor` and the agent calls
`$SILOS_API/api/egress/<NAME>/<path>` (`routes/egress.ts`, every verb,
write-class: bearer + `x-silos-turn`, or the owner) — the viewFor winner
over all its folders, 404 without binding, raw body streamed to the fixed
host, 30 s idle cut, redirects/upgrades never followed, its own
Authorization/Cookie/hop-by-hop dropped. The signer only talks to PUBLIC
addresses (`net-guard.ts`: the IP literal before connecting and every DNS
answer — rebinding included — refuse loopback/private/link-local/CGNAT), so
a binding can never aim the server at itself or an internal service. One row per call (no query, no
body) in `egress/signed.jsonl` (rotated at 2 MB like `runs/`), read by the
owner at `GET /api/vault/signed-calls`. The producer brief lists both classes
(`VaultStore.credentialsFor`).

**Binding asks** (`server/src/binding-asks.ts`) — an agent
that needs an entry signed says so on its task: `waitingOn {owner: "owner",
…, binding: {entry, baseUrl?, inject?}}` (team-plan). Silos reads it from
the Plans silo (`GET /api/vault/asks`, also beside the entries on
`GET /api/vault`), checked with the Vault's own `validateBinding`, aimed at
the entry the asking agent would sign with (`VaultStore.winnerOf`): a name
not in the Vault, not visible to it, or public is a BROKEN ask — said on the
row, never an editor prefilled toward an entry made on the fly. Each live ask
carries its provenance (`project#tN`, the task's owner — informative: plan
files are unsigned) and `neverSeen` when its registrable domain matches no
Vault binding and no engine's `network.ts`. The task row (Needs you, the
task's page) shows the host as hero and a door to `/vault?sign=<task key>`:
the editor opens PREFILLED, lists every live proposal on that entry (one
entry = one binding, said), shows now → after — and writes nothing. The
owner's save is the only write; ANY successful save of that entry's binding
(PATCH, or a POST created signed — never a refused one or a hand-back)
resolves every open ask on it, whatever values were saved: an owner note
saying what was saved (task mode's owner-note wakes a bound owner), the wait
cleared, `pending` when nothing else holds it — the woken agent verifies
with a first signed call.

**Egress** (`server/src/egress-proxy.ts`) — per agent in
`territory.json`: `egress: {<id>: {mode: open|allowlist, hosts}}`, absent =
`open`. ONE local proxy started by `index.ts` on every boot at
`127.0.0.1:<API port + 1>` (stable: a console's env is frozen for days;
EADDRINUSE retried 30 s). An `allowlist` agent's env gains — through
`AgentStateStore.envFor`, the identity channel every launch site spreads
after the Vault, so both engines, console and SDK and command runs —
`HTTP(S)_PROXY`/`http(s)_proxy` = `http://agent:<bearer>@127.0.0.1:<port>`
and `NO_PROXY`/`no_proxy` = `localhost,127.0.0.1,::1`; `open` = nothing.
The proxy: CONNECT tunnels (TLS intact, never MITM) and absolute `http://`
forwards; identity by `Proxy-Authorization: Basic agent:<bearer>` (else 407);
allowlist = the owner's hosts + its harness's `engineHosts` (the engine's
own documented list, in its folder's `network.ts`; optional ones offered,
never pinned); exact, `*.domain` or `*-prefix` matching; not allowed = 403.
An `open` agent calling it anyway is let through (open means open). Public
addresses only for every caller (`net-guard.ts`, the literal and the
connection's own lookup — the socket connects to the checked IP) = 502.
Neither side outlives the other, forward and tunnel alike: every pipe is a
`stream.pipeline` (an upstream that breaks mid-response cuts the client's),
and a connection that moves nothing for `EGRESS_IDLE_MS` (15 min) is closed —
504 when the upstream never answered.
Each 403/502-private leaves `{at, agentId, host, port, reason}` in
`egress/rejected.jsonl` (rotated at 2 MB), read by the owner at
`GET /api/territory/egress/rejections`; `GET /api/territory/egress` lists the
policies + engine hosts, `PATCH /api/territory/egress/:agentId` sets one.

The file fence's refusals: each reader records a refused tool call in the
conversation's context — `SessionContext.refused`, `{at, path}`, the newest
50 — where Claude Code's is an is_error result whose whole text is a pinned
refusal shape (`territory.ts isFenceRefusal`: `FENCE_REFUSAL_WHOLE_RE`,
Bash's `<word> from '<path>' was blocked by a deny rule.` included, or a
skill's refused injection, `Shell command permission check failed for
pattern "…": <deny refusal>` — on a Skill or an Agent result, or as the
whole stderr of a typed `/skill`'s `system`/`local_command` record, the one
`local_command` the reader reads) and OpenCode's an
errored tool part naming its deny rule («a rule which prevents you from
using this specific tool call», a person's Deny excluded). A mode's answer
(«requires approval», «can't be checked», auto mode's) and `Shell command
failed for pattern …` (it ran) are never counted; a text over 8 KB is a
miss, matched linearly (`wrappedRefusal`: literal prefix and ending, no
backtracking pattern). The path comes
from the call's own input (`refusedPathOf`: a file tool's path, a search's
folder, the first absolute path a command names) — except for a refused
skill injection, whose call names no command (a Skill's input is a name,
an Agent's a prompt, a typed load has no call): there it is read from the
engine's refusal (`refusedPathInText`: the quoted `from '<path>'`, else the
first absolute path of the echoed command; a relative one → null, counted
under elsewhere). Only that path is kept; the refusal text, the pattern, the
command and any output are never kept (f9284902 dropped the raw text from
the header for that reason). No cache bump: refusals are counted from the
lines read since. `fence-refusals.ts refusedSince` sums today's per agent and
buckets each path by `project-scope.ts projectOfPath` (no project →
elsewhere); `GET /api/territory/refused` (owner credential) serves it to
Settings › Territory.

**The seal** (`server/src/seals.ts`, regimes in `seal-regimes.ts`) — the net under the fence (with the fence off it is THE
net). Every entry of `~/.silos` has ONE declared regime, fixed by its
legitimate writer (a test boots a server and walks its data dir):

- _restore_ (the server is the only writer: `agents.json`, `automations.json`,
  `proposals.json`, `providers.json`, `vault.json`, `territory.json`, `asks-replies/`,
  `messages/` (a directory store: `registerDir` gives every file below it
  the same rules — «Keep the edit» validates and adopts one message), and
  `heartbeats/`, `plans-*.json`, `settings.json`, `live-turns.json` as they arrive): the server keeps the hash of its last
  write and a literal copy, IN MEMORY — the truth while it lives. A store
  writes through `atomicWriteJson` (0600, `replace-file.ts`; or `seals.write/append`, or the
  `stage/commit` hooks for an exclusive write) and the seal does it in the
  contract order: copy (`seals/copies/`) → file → cache (`seals.json`). A
  delta (10 s reconcile tick) is moved to `held/<ts>/`, the copy put back
  with the mode Silos gave the file (a restore or a Keep never widens who
  can read: secret-bearing files — credentials, `providers.json`,
  `vault.json`, `territory.json` — are 0600 when no mode is
  known and never wider than their owner),
  and Needs you says «<file> changed outside Silos — review the set-aside
  copy · Keep the edit · Discard»; Keep validates (`registerFile` rules —
  agents.json: no On its own without a mission), writes, re-seals and
  reloads the store. The boot re-hashes against cache + copy: Silos' own
  crashed writes are recognised, an outside change is restored, and the one
  double mismatch loads the file DEGRADED (`degradeAgentsJson`: own → told,
  knobs to default; `seals.degraded(file)`) with «unverified across restart».
- _rotate_ (credentials: `token`, `sessions.json`, `agents/<id>/token`):
  same order — the copy is a hash, never the secret — but a delta is never
  adopted: the owner token rotates (row), sessions are rewritten from memory
  (all revoked + row when it happened while off), a bearer rotates silently.
- _plugin tree_ (`agent-state/<id>/plugin/**`): an appeared path goes to
  `plugin-held/` (Put back · Delete), an edited one is a row that says its
  consequence («X's engine loads it on its next conversation») with «Hold»
  in the row itself: one touch moves the edited paths to `plugin-held/`
  too (out of `--plugin-dir`) and the row becomes their Put back · Delete
  row; a deletion has nothing to hold. Silos' own plugin writes re-seal
  (`seal-hooks.ts pluginWritten`).
- _read hash_ (each engine's `configFiles`, `<folder>/.claude/settings*.json`,
  `~/.claude/{commands,agents,plugins,output-styles}`): Claude Code itself
  writes some of these — hash of last READ + a Seen row, never restore;
  the walk is bounded (`READ_WALK_MAX`, 20 000 files). The server's tick runs
  it every minute as `reconcileReadsAsync` — async readdir/stat/read, files
  in batches of 64 and long loops in slices with the event loop released
  between them, never overlapping itself, `seals.json` rewritten only when
  the pass changed it; same rules and results as the sync `reconcileReads`
  the boot runs (`test/seals-reads-async.test.ts`). A file Silos checks or
  reseals meanwhile is left to that newer reading; `checkRead` (before an
  owner's settings write) finds the file's watch entry from the plan, never
  a walk;
  Silos' own capability-state writes re-seal (`harnesses/claude-code/local-settings.ts`); an
  engine-keys-only diff (`permissions.allow`) is a page line.
  The engine's own bookkeeping there (`.in_use/<pid>` and its
  `.in_use/<pid>.tmp.<hex>` write, `.last_inuse_sweep`, `.orphaned_at` —
  markers its processes write as they run, not content it loads) is never
  hashed and never a row (`seals.ts ENGINE_BOOKKEEPING`). Every walked tree
  lists links as entries, hashed `link:<target>` (never followed).
  Under `~/.claude/plugins/` only what the engine's record
  (`installed_plugins.json`: plugin key → entries with `installPath`,
  `version`, `auto`) names is loaded code. How Claude Code 2.1.332 writes an
  update (measured with strace, spec t64 §3): the new version folder is
  staged (`cache/<m>/<p>/<v>.tmp~<hex>`; other sources stage as
  `temp_<kind>_<ts>_<id>`, `.linking-<n>`), renamed into place, THEN the
  record is rewritten (`.lock` + `.tmp.<hex>` + rename), then
  `.orphaned_at` is stamped in the previous folder — which live sessions
  keep running until `/reload-plugins` or a restart, and the engine deletes
  14 days later. The seal reads every entry's path of every key and
  judges the record against its LAST JUDGED read (persisted in `seals.json`
  `pluginRecord`; the first read is the seal):
  - **R0 normal form**: `//`, `.` segments and a trailing `/` collapse,
    nothing else; a relative path or one with `..` is unwatchable (the
    kernel resolves a link before applying `..`).
  - **R1 re-spelling**: a path is watchable only in the version-folder
    layout `root/cache/<m>/<p>/<v>`, under the root or under an alias the
    harness names (`Harness.pluginRootAliases` — an extra account's
    `plugins/`), which counts only while it is a link with the root's
    dev+ino; its prefix is replaced by the root, nothing is resolved. Each
    judged pass stores `{raw, spelled, watchable}` per path and the next
    compares against that, never a live re-spelling.
  - **R2**: a path watchable before, same raw path, unwatchable now (an
    alias repointed) is a row while it holds something (vanished — an
    account trashed — is nothing); an existing key whose paths were all
    watchable gaining an unwatchable one (a foreign link, `..`, a relative
    path, `<account>/plugins-x`) is a row.
  - **R3 moves**: a new raw path whose spelling the key did not name is a
    move (a rollback onto a previous folder too); a new raw path with an
    old spelling, or only `lastUpdated`/`gitCommitSha`, is nothing.
  - **R4 retired folders**: the folders a key still recorded named before
    and not now stay KEPT while they exist — an edit or an addition there is
    a row worded «conversations already running still use it», a deletion
    is the engine's prune: nothing. When the key leaves the record its
    folders leave kept (the «removed» row says it).
  - **R5 links**: every component of a kept path below the root is
    `lstat`ed; a link not in `linkedComponents` is a row, once (`cache/` on
    another disk is one row, never re-raised across moves); a tree's first
    walk with links seals the links it finds without a stored hash
    (`linksWalkedDirs`), a file hashed before and now a link is a change.
  - **R6 unwalked**: a kept path R5 does not explain, with nothing walked
    under it but non-directory entries on disk (bookkeeping aside), is a
    row when it enters the `unwalked` table (a case twin); skipped on a
    walk cut by `READ_WALK_MAX`.
  - **R7**: one page line per marketplace per pass (the key after its last
    `@`).
  - **R8 who moved it**: a version move, a dependency the pass installed
    (an added `auto: true` key that a qualified parent — held or moved,
    its marketplace ON — lists in its effective manifest, transitively,
    every link's own marketplace ON, its path watchable) and a plugin its
    marketplace delisted (`flagged-plugins.json`) are a quiet page line
    («superpowers 7.0.1 → 7.0.2 — from its marketplace
    claude-plugins-official») only when that marketplace's verdict is ON
    at BOTH ends (the stored verdict of the last judged pass and the
    current one); OFF or undeterminable makes each a Needs you row worded
    as a question («… does not update by itself. Was it you? If not, roll
    it back or uninstall it with /plugin in a console; Settings › Engines
    lists what changed.») whose one door, Keep, is the `seen` route — it
    drops the row; the new folder is already kept. A flip OFF/null → ON is
    the page line «X now updates by itself». The verdict is the harness's
    (`Harness.marketplaceJudge`, `harnesses/claude-code/marketplace-autoupdate.ts`),
    Claude Code's own rule as verified in the 2.1.332 binary: the merged
    `extraKnownMarketplaces` entry's `autoUpdate` (managed > local >
    project > user, a higher source's entry replacing the lower whole;
    project and local only where the account's `.claude.json` trusts the
    folder, keyed at the repository root; the local file at the
    repository's — or main checkout's — root), else the
    `known_marketplaces.json` entry's, else on for the twelve official
    names (`claude-plugins-official` …; `knowledge-work-plugins` and
    `first-party-plugins` stay off) and off for every other name. Gates:
    `DISABLE_UPDATES`/`DISABLE_AUTOUPDATER`/`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
    without `FORCE_AUTOUPDATE_PLUGINS=1` (in the consoles' env — tmux's
    global one, `TerminalService.consoleEnv()` — or a settings `env`
    block) and the account's own `autoUpdates: false` make it OFF; the host
    pin `managed` counts a managed `true` only, and any other pin value
    but `false` is undeterminable. Undeterminable (null): a
    claude.ai or plugin-directory source, server-managed settings
    (`remote-settings.json`), an MDM source, a managed marketplace
    allowlist, a seed dir, an unknown marketplace, a file that does not
    parse (an account's `.claude.json` included), a git call that fails
    (the trust key unknown), agents.json on disk with no verified copy,
    or contexts (each account × each Claude Code agent's folder)
    that disagree. Each source is read where the engine reads it: the
    managed file and its `managed-settings.d/` drop-ins, each account's
    `settings.json` and `.claude.json`, each folder's project and local
    files, `plugins/known_marketplaces*.json`. A harness without the hook:
    every verdict null.
    The judge is read lazily — only on a pass with an added, removed or
    moved key, or while a recorded marketplace has no stored verdict — and
    through `nowAsync()` on the tick's async pass. **Boot guard**: without
    the aliases a pass writes nothing of the record (the next judged pass
    diffs against the last judged one). **Incomplete judge** (the agents'
    folders or the consoles' env not known yet — the boot pass runs before
    the terminal service): a pass with an event to judge writes nothing of
    the record but `deferred` (the boot pass starts its clock but never
    counts, so restarts cannot reach the bound); after 3 in-life passes or
    24 h it settles — each marketplace keeps its earlier complete verdict, one
    without gets
    null stored as incomplete (rows, never silence), read as absent
    by the next complete pass. A pass with nothing left to defer ends the
    deferral (unless it read an incomplete judge). Boot logs `seals: N plugin paths, W
watchable, K aliases` (W = N when the hook is wired) and, once, `seals: M
marketplaces (on X, off Y, undeterminable Z)` from the stored verdicts.
    The rest (the marketplace catalog, caches, `store/`, `synced/`, `data/`,
    `mcpb/`, staging folders, a version folder fetched before the record
    names it) is the engine's storage: nothing.
    Honest limits (spec t64 §8): a forged move onto a new watchable folder
    under `cache/`, in a marketplace ON at both ends, is a quiet line naming
    what the forger wrote (as is a forged `auto: true` key a qualified
    parent lists, or a forged delisting plus a removal); flipping a
    marketplace ON takes write access to the user's files, the same as
    forging the record, and a flip survives as one page line, not a row;
    links planted BEFORE the deploy are sealed by each tree's first walk;
    a link's target is not hashed; `plugins/mcpb/`, link-mode command
    plugins' outputs, local-directory marketplaces (they load in place),
    relative-path plugins loaded without install, `plugins/synced/` (not in
    the record), an account whose `plugins/` is a real folder and
    `CLAUDE_CODE_PLUGIN_CACHE_DIR` are not watched; a trashed account
    leaves its record paths dangling (functional, no row); a removed plugin
    runs unwatched in live sessions until they restart; a walk cut at 20 000
    files stops the sweep and R6; the verdict is an emulation of 2.1.332 —
    the name list is re-checked on every engine bump; the owner's own
    `/plugin update` in an OFF marketplace is a question, once per
    marketplace per day; command-source plugins, marketplace renames, a team
    repository whose folders disagree, a worktree console whose branch edits
    `extraKnownMarketplaces`, and a restart whose tmux read timed out three
    times all ask — none silences; a deferred change is reported up to 3
    passes (or 24 h) late and its new folder is not kept until then; and a
    `headersHelper` marketplace's hand-made move is a quiet line.
- _out of seal_ (each named with why in `seal-regimes.ts`): among them
  `server.env`, the owner's hand-written deploy settings — never written by
  Silos, read once at boot: the same authority as the environment the
  server is started with, which no seal can watch either. No agent with a
  folder can reach it (`SILOS_CREDENTIALS`, territory on or off), and the
  owner's desk already reads the owner token itself, so a seal would
  protect nothing it lacks. There
  is no regime for hand-written files the server serves live: the one that
  existed (_blessed_, for an instance's own Firebase config) left with that
  sign-in path.
  Residue, said once: an interpreter running as the same Unix user can still
  write; what changed is not SERVED, and only OS-level isolation per agent (a
  separate Unix user or container — not built) would close the class.
  The plans stamper has the same class of residue: a verdict waiting for its
  turns' end survives a restart (persisted with the cursor in
  `plans-provenance.json` and judged at the first settle), but a plan edited
  while the server is DOWN has no live turn to attribute it to — it stays
  (`unknown` if it appeared), never judged; the same limit.

**Conversation** (Claude Code) — a real session. Silos opens it as a real
console (one tmux session running `claude`) or as an SDK chat; it links to
it and never owns or embeds it. A conversation Silos launches gets its id
as `SILOS_SESSION_ID` (stable across `/clear`); a `claude` the owner starts
by hand has only Claude Code's `CLAUDE_CODE_SESSION_ID`.

**A new console becomes its conversation** (`console-open.ts bornInConsole`,
web `store/live.ts`) — a new console opens before its session exists, and the
engine may name that session itself (OpenCode mints `ses_…`; Claude Code and
Pi take the id Silos chose). So the server says which console a session was
born in: `consoleKey` on every session view — the key its id is bound to
(`TerminalService.bindNativeId`), or, where Silos chooses the id, the first
session of its thread. A bind re-announces the session (`native-bound`), since
the index may have listed it first. The web matches the open new console on
`consoleKey`, never on the id: it lands the typed title and opens the
conversation. A session that the console ON SCREEN now holds, with no parent
to name (OpenCode's `/new`), is followed the same way, once. A console that
moved on is no longer the first session's (`consoleKeyOf` answers null): that
one is not busy, not reattached there, and its chat turn or deletion never
closes it; opened again, it gets a console under a key of its own. Which
session a console is on comes from the engine's own hooks (OpenCode's
registrar binds it) or, where they do not tell Silos, from
`HarnessConsole.sessionNow`, asked for each live console every 5 s
(`console-moves.ts`) and bound once the engine's reader lists that session;
the same pass rebuilds those bindings after a restart, and a session born
inside the console gets its agent's native record. A console found gone takes
its binding with it. Where a conversation is written down by a key (a task's
list), `TerminalService.aliasOf` reads it: a key that names no session stands
for the one bound to it; a key that is a session stays itself.

**One engine process per session** (`console-handover.ts`) — every turn on an
existing session enters ONE gate in `ChatService.send`, whoever starts it: an
owner send (a queued one is the same send), the fallback retry, a turn resent
at a limit's reset, a run on a kept thread, a task wake. It resolves the
THREAD's console (the session's own, else the one under an ancestor's key:
after a `/clear` tmux keeps the first id), reads whether the session that
console writes is mid-turn, and then: the owner's chat turn (class `chat`)
closes an idle console and takes the session; a working one refuses it
(`ConsoleBusyError`; the chat route asks first and answers 409). A run or a
wake never closes a console: it does not start beside one that writes its
session (the run is `skipped`). While it waits at the gate a turn is alive
and cancellable, and holds the session against a second turn. buildServer
wires it (`useConsoleGate`). «Is a turn running or waiting on this
conversation?» has one answer, `ChatService.isSessionActive` (`liveOn` names
the turn): a turn holds the conversation it started from and, from the moment
its engine names it (`chat-init`), the one it became — a new chat, a fork, an
id of the engine's own. So a fresh fork cannot be trashed, nor take a second
turn, during its first.

**A turn the usage limit refused** (`routes/chat.ts`,
`pending-resumes-store.ts`, `resident/resumes.ts`) — with a fallback armed it
goes on at once there, under the SAME turn id: the refused half's
`chat-done` is held back, so the client follows one turn, on screen and
cancellable to its real end (Usage keeps two windows, one per provider).
Otherwise a pending resume is stored and the resident resends the turn at the
reset; a console mid-turn or another turn on the conversation makes it wait
for the next tick, with no attempt spent. «Nobody is watching»
(`unattended`) does not say whose settings apply (`cockpit.ts
readsConversationPrefs`): a resent owner turn runs with the conversation's
prefs plus the original turn's own overrides (kept on the record), and
never with a broader permission mode than the original ran with
(`permissionMode` on the record, `permissionCeiling` on the send). A turn the
owner stopped is neither retried nor resent, by one rule in `ChatService`
(`openResendable`): whoever may resend a turn opens it there, `cancel` marks
it whoever asked, and a marked one is never started, retried or stored. A
stored resume goes at the stop itself, and also when its banner is cancelled,
its conversation is deleted or its console moves on to another session
(`withdrawPendingOnLeave`: a `/clear`'s rotation, or `TerminalService`'s
`session-left` when a console is bound to another session, whatever its
engine); a resend already under way then never stores it again. Closing a
console stops no chat turn, so it withdraws nothing. **Archiving an agent**
stops its stored resumes there and then (`stopPendingOfAgent`): kept, like its
automations, but `gaveUp` (`archived`), so the banner says it was not sent and
restoring the agent sends nothing. A resend already running ends by itself; a
limit it meets while the agent is archived is stored stopped too.

**Steering a chat turn** (Claude Code; `harnesses/claude-code/input-channel.ts`,
`headless.ts`, `routes/chat.ts`). An interactive chat turn hands the SDK its
prompt as an open stream (streaming input), not a closed text: the first
message is the turn's text, and `POST /api/agents/:id/chat` with
`steer: true` pushes the owner's next message into the turn running on that
conversation with `priority: 'next'` — delivered at its next step, as a
console delivers what is typed while it works (verified on Claude Code
2.1.332: the steered instruction honoured). The stream closes at the turn's
first `result`; that does not keep it one engine turn: a steer that lands
when the turn has no step left is answered as a second turn of its own,
with a second `result`, before the process exits (measured on 2.1.332 and
2.1.333). Silos keeps it ONE turn: a turn that took a push holds its
`chat-done` until the process stream ends (the last `result` wins) and drops
the second init, so the web streams the answer in the same live block; the
web counts a plain user record with a steered text as part of the active
turn, like an interjection. A steer finds the turn through `ChatService.liveOn` (a continuation is
live from its start, a new conversation from its `chat-init`); with no turn
of the owner's there — ended, or unattended (a run, a wake) — it answers 409
and starts nothing, and the web queues the message as before. A plain send
keeps its 409 while a turn runs. Unattended turns keep a text prompt.

In the web (`web/src/store/`), every turn, queued message and `!command`
records the view it was sent from (`viewKeyOf`: the conversation, or that one
new chat — two new chats of an agent are told apart). A late result
(`chat-init`, a failure) changes the open view only while it is still that one
(`turnInView`). At `chat-init` everything waiting under that view — the messages
queued behind the turn, a `!command`'s output (`execOuts`), a command still
running — is re-keyed to the conversation in one place (`landView`), so it is
found there whatever is on screen. A new chat's history entry says which new
chat it is (`silosNewChat`): Back to one left before its first answer returns to
that same chat with its queue (`returnToNewConversation`), or to the
conversation it became; «New chat» always opens a fresh one. So a follow-up to
a starting new chat lands in the same conversation; a POST still on its way queues the next
send too. A direct send that fails returns to its own conversation's composer
(`failedDrafts`, by draft key), a queued one to the queue only. `queuedHere` is
the one read of «queued for this conversation».

Whose words go through that stream (t61): only what the owner sent by
their own gesture — typed, or a pick Silos put into words. Each message is
exactly `{type, message:{role, content}, parent_tool_use_id}` plus
`priority: 'next'` on a push — no `isSynthetic`, no `origin`
(`input-channel.test.ts` pins the shape; `no-typing-into-consoles.test.ts`
pins the files that may name `steer`; an agent's bearer on the chat route is
403). Claude Code 2.1.332 hands an unmarked mid-turn message to the model
as the user's own words; `isSynthetic: true` reframes it as «NOT USER
INPUT». No Silos feature relays text into a running turn. One that does
gets its own verb (`relay`, on the channel and the engine contract) that
always sets `isSynthetic` and never `origin` — `push` gains no option — and
must settle first that: the saved row carries no sender
(`origin: {kind:"unclassified"}`, `isMeta: true`), so the parser shows it
nowhere until a rule names its voice; its `queue-operation` `enqueue` row is
unmarked and lists it in the queue as the owner's until absorbed; arriving
with no step left it starts a turn of its own; before Opus 4.8 it reaches
the model inside a tool result, from 4.8 on as a system message.

How the engine saves a message absorbed mid-turn — a steer, a line typed
into a busy console, a peer's message: since at least 2.1.214 never a `user`
record and never inside a tool result, but `queue-operation` `enqueue`, an
`attachment` of type `queued_command`, then `remove` with
`absorbed_mid_turn`. The parser (`queuedCommandOf`) reads that attachment
back: the owner's — `commandMode: 'prompt'`, no `isMeta` on the attachment
or the row, not `isSidechain`, not `carriedByCompaction`, and either
`origin.kind: 'human'` (a console stamps every typed line) or no origin on
an SDK row (`entrypoint` `sdk-*`) whose `rowSource` is absent or `local`
(the engine queues prompt rows of its own as `recorded` / `harness`) — is
a user turn with `interjection: true` («sent mid-turn»), never the title;
`origin.kind: 'peer'` is the third voice (`interSession`); everything else
is nobody's on screen. The web's live view hides a steered bubble once its
interjection turn is in the transcript (`steeredStillPending`,
`lib/active-trim.ts`), and the echo trim and the «Working for» line skip
interjection turns as they skip peer ones. The old rescue of a wrapper
inside a tool result (`interjectionsOf`) stays for older transcripts.

**A thread's links** (`lineage.ts`, `harnesses/claude-code/parser.ts`). A
session continues another by a recorded link (`lineage.json`: a chat fork, a
`/clear` rotation) or by its transcript alone: Claude Code 2.1.33x writes a
`--resume` twin's origin as `{type:"derived-from", sessions:[{id, via:"fork"}]}`
(read into `resumedFrom`; `via:"clear"` is the rotation, recorded by its
hook). «Where does this conversation continue» (`recentTipOf`: the console
guard, the trash, the thread tools) walks both, through the index's links
`buildServer` hands the store (`useDerivedParents`), so the server and the
web name the same tip. Chat appends when the THREAD was born in Silos for
that agent (the session or a continuation ancestor), not only that id.

**What a conversation loads at start — names, plugins, the account's
batches** (Claude Code; `harnesses/claude-code/loads/`). Three rules every
reader of «what loads» stands on:

- **One name resolver** (`loads/names.ts`). The engine names a server
  exactly (`plugin:<plugin>:<server>`, `claude.ai <Name>`, a config key);
  its tool names carry an id where everything outside `[A-Za-z0-9_-]` is
  `_`. The id of every KNOWN name is computed and compared; an id is never
  split or turned back, and two names with one id stay unresolved. A
  connector seen only in tool names is shown by that id. A connector-form
  name (`claude.ai …`) takes the engine's extra step: runs of `_` collapse
  to one and a leading or trailing `_` goes (`claude.ai My  Docs (v2)` →
  `claude_ai_My_Docs_v2`; measured on 2.1.332, the same body in 2.1.333);
  any other name keeps every `_`.
- **One plugin resolver** (`plugin-enablement.ts`): an explicit
  `enabledPlugins` entry by precedence (managed > local > project > user),
  else the manifest's `defaultEnabled`, else ON — so a plugin no settings
  file mentions loads. It answers for the account's plugins too
  (`<manifest name>@synced`), under their origin key
  `syncClaudeAiPlugins: false` (managed, local or user file — never the
  project's), which hides them all. Knows › At start (`loaded-at-start.ts`)
  asks it; it no longer keeps a resolver of its own.
- **Account batches** (`loads/account-batches.ts`): the account's plugins
  live in `plugins/synced/<organizationUuid>_<accountUuid>/<folder>[~gN]`
  (one tree shared by every login — `accounts.ts SHARED_DIRS`); the highest
  generation of a folder is live, the plugin is its manifest name. Read by
  structure only, unknown shapes skipped. A batch is matched to a login by
  the account id a start recorded (the transcript's `session-owner`
  record), by elimination when one login and one batch remain, else not
  listed and said. An installed copy that is on takes the account copy's
  name («a plugin you installed with the same name takes precedence»).
  A plugin's server entry with no `url` and no `command` is a placeholder
  (by structure, never by name); entries sharing a `url` are one server,
  connected once under the first (`loads/plugin-servers.ts`). What the
  account's plugins bring is owned by «Your Claude account · <login>», never «This machine».
- **The inventory** (`Harness.loads.inventory`; Claude Code:
  `loads/inventory.ts`; neutral gathering: `folder-loads.ts`; `GET
/api/folders/:folder/loads`, owner-only, managed folders only). ONE row
  per thing a folder's conversations load: installed plugins, each batch's
  plugins under its login, every plugin's MCP servers (a row each, under
  its plugin, with placeholder / «same server as»), the folder's
  `.mcp.json`, the operator's `~/.claude.json` servers, and connectors a
  status reading names. A row has its origin (owner + carrier, the login
  for an account row), its state — active · held (yours or the project's,
  off here) · available (the account's, not added) — and the file and key
  that decide it when that is not the project's local file. Observed rows
  join what disk declares: a name only a reading lists (origin from its
  `source`) and a tool-name id no known name has (no switch). Of two copies
  of one plugin, a reading that lists a server only one copy declares names
  the live one; else the installed copy when it is on (`replacedBy` on the
  other). What a plugin carries (skills, commands, subagent types, hooks by
  event, servers, placeholders, LSP servers, output styles) is read from its
  manifest and folders and remembered per directory by mtime
  (`loads/carries.ts`). Settings layers are read on every call. The folder's
  agents' engines answer (the fallback for a folder no agent of a declaring
  engine has); an engine without `loads` adds no rows. The logins come from
  the `session-owner` records of the folder's newest starts and the
  machine's. Only `inventory` is required: the answer says per engine
  what it adds (`engines[].readsStatus`, `switches`, `checks`), a row of an
  engine without `switch` never carries one, and Tools says in one line, by
  the engine's label, why such an engine's rows have no switch or no
  health. OpenCode (`harnesses/opencode/loads.ts`) declares the inventory
  alone: the MCP servers of `~/.config/opencode/opencode.json(c)` (Your
  machine) and the folder's `opencode.json(c)` (Project), each naming the
  file and key that decide it (`enabled` merged in OpenCode's layer order:
  yours, then the project's); the agent's own servers are Agent › Tools'
  rows; no account origin, no reading, no notice, no check, no proof, no
  starting-set class; its places (spec scopes §9, T13) are below. A
  server's or connector's row also carries `served` — the skills a start
  listed as served by it — and the inventory answers `servedUnplaced` for
  the ids no row takes (see «Skills a server serves» below); a served
  listing adds no name to the resolver and creates no row. Project › Tools draws every row (owner groups, the account per
  login, a plugin unfolding to its servers); Agent › Tools draws what loads
  for that agent, switched for it alone («The agent's page», below), and
  counts the rest at its foot; the proactive sheet's connectors read it too.
- **Where it loads — the places on every row** (spec scopes §2, §4, §9;
  T2 drew the lines; each place's switch is in the sections below). An engine declares `Harness.loads.scopes` — its
  places, broadest first, each with its carrier (`file` the engine reads
  itself · `launch` Silos keeps and hands to every process it starts ·
  `door` changed outside Silos) and where its entries are kept. Claude
  Code (`harnesses/claude-code/loads/places.ts`): account (door,
  claude.ai) · machine (`~/.claude/settings.json`) · project
  (`.claude/settings.local.json`) · agent · conversation (launch). Each row
  then carries `family` — `override` (plugins: the narrowest entry decides,
  either way) or `off-only` (MCP servers, connectors, an account origin's
  head: off at any place is off) — and `at`, one line per place and per
  FACT (managed settings on top, locking every other line; a plugin's own
  default; the repository's `.claude/settings.json` between machine and
  project; `~/.claude.json`'s per-project toggle): its own `entry`, the
  `result` there with every line above counted, `keptIn`, and `locked`
  (`wider` — an off-only thing a wider line keeps off; `organization`;
  `provided` — a server of the organization's `managed-mcp.json`, listed as
  its own row, takes no entry from the project's files, so only its
  project line is locked). A server of ONE project (`.mcp.json`,
  `~/.claude.json`'s per-folder entry) has no machine line unless the user
  file holds it; a plugin's server is off wherever its plugin's line is.
  The agent lines come from `LoadsInput.carried.agents` — the folder's
  non-archived agents, each with the payload Silos keeps for it (below;
  null: none, so the line follows the project);
  `folder-loads.ts` names them (`agentName`), passes each engine's
  `scopes` in `engines[]`, and strips `at`/`family` from an engine that
  declares none (it keeps today's single switch). The web
  (`lib/loads-places.ts`, `knows/WhereItLoads.tsx`) draws ▾ beside every
  such row's switch on Project › Tools and Agent › Tools, the block «Where
  it loads» under it (an agent's page: that agent's line only; more than
  five agents: those with an entry), and ONE phrase when the places
  disagree («off on this machine», «on here — off on the rest of this
  machine», «off for Builder», «only Builder loads it») — a door to the
  block; a file that is one of the row's places is its line, never a «set
  in …» beside the row. The row's project switch is unchanged.
- **OpenCode's places** (spec scopes §9, T13; `harnesses/opencode/loads.ts`,
  `launch-entries.ts`, `global-config.ts`). Every OpenCode layer is an
  override, both ways (measured 1.19.6): global file ‹ the folder's
  `opencode.json(c)` ‹ `OPENCODE_CONFIG_CONTENT`, so every row is `family:
'override'` and its lines are: facts above every line — a managed config
  (`/etc/opencode`, or OpenCode's own `OPENCODE_TEST_MANAGED_CONFIG_DIR`) and
  an `OPENCODE_PERMISSION` deny of `<name>_*` — that lock all of them (the
  row then names what decides, no switch; a remote organization config
  Silos can't read is said once in the Tools notes); **This machine** — a
  FILE, `mcp.<name>.enabled` in the global file OpenCode reads last
  (`opencode.jsonc` over `opencode.json`; none → `opencode.json` created),
  written only while it is strict JSON (comments, not JSON, not an object,
  an entry of another shape → 409 naming the file, untouched, and the line
  shows no switch but the reason), only its entry («on» removes it — the
  machine follows OpenCode's default — and a bare `{enabled}` left empty
  goes), atomically through a symlinked file, re-read before the rename; the
  seal watches that file (`configFiles`), so the writer calls
  `beforeOwnEdit`/`afterOwnEdit` — its write is never a «changed» row; the
  folder's file — a FACT (`repository`) when it says `enabled`, never
  written, and not read at all by a fenced launch
  (`OPENCODE_DISABLE_PROJECT_CONFIG`); **Project · <name>**, **Agent ·
  <name>**, **Conversation · <title>** — LAUNCH places, kept by Silos: the project's under
  `loads-scopes.json` `folders` keyed by folder (`LoadsCarried.folder`; the
  row's plain switch, no `scope`, lands there — folder-loads routes a
  project whose scope is `launch` through the store), the agent's under
  `agents`, the conversation's (T5) under `conversations`. The switch
  returns the new payload, writing nothing; an entry is kept only where the
  place differs from what it follows (rule 12). **The allowlist**
  (`cleanOpencodeEntries`): `mcp.<name>: {enabled: boolean}` and
  `permission.skill.<name>: "deny"` — anything else (a server's definition,
  any other `permission` key, `plugin`, `instructions`, `provider`, a name
  carrying `{`) is dropped at the switch and at every launch. **The
  launch** (`configContent` `carried`, `withOpencodeEntries`): every
  OpenCode process — console (`server-hooks.ts`), chat, run, wake, round
  (`headless.ts`) — gets `loadsCarried(agent, cwd)`: the launch folder's
  payload, then the agent's (T5: then the thread's), merged LAST into the
  config content, later wins; a skill's deny is merged INTO the
  `permission` the launch carries (the fence's, the held skills' denies),
  appended last, replacing none of its keys — a held skill stays denied; a
  heartbeat takes no `enabled: true`. A fenced launch carries all of it
  (the content is not a project layer). No payload: byte-identical.
- **«Agent · <name>» — the agent's place, carried at launch** (spec scopes
  §3, §6; T3). Kept in `<dataDir>/loads-scopes.json` (`loads-scopes.ts`,
  0600, seal regime `restore`, the server its only writer; a top-level
  `*.json`, so already outside a fenced agent's tools —
  `DATA_DIR_FILES_DENIED`): `{agents: {<agent id>: {<engine id>: {entries,
at}}}, conversations, folders, undo}` — `entries` the engine's payload
  (neutral code never reads inside), `at` each row's own entry time by row
  key (a row whose entry goes loses it). `conversations` is the same shape
  keyed by thread (below); `folders` the same keyed by folder — the project's
  place of an engine that carries it at launch (OpenCode, T13); `undo` each
  place's last bulk click (T11, below). An archived
  agent keeps its entries; one the roster no longer has loses them (pruned
  at boot and when `agents.json` is adopted); a role pack carries none.
  **The switch**: `POST …/loads/switch {key, to, scope: 'agent', agent}`
  (owner-only; an agent that does not have the folder, or is archived, is 404) hands the engine the kept payload (`Harness.loads.switch(input, key,
to, at)`); Claude Code (`loads/switch.ts claudeLaunchSwitch`) cleans it
  through its allowlist, writes the row's entry only where the agent
  differs from the project line (rule 12 — `to` equal to what it follows
  removes it), refuses (409) a line a wider place locks (an off-only thing
  off above, managed settings), and returns the new payload — it writes no
  file; neutral code keeps it. Each kind writes exactly its key with the
  engine's exact names: a plugin `enabledPlugins` true/false, a `.mcp.json`
  server `disabledMcpjsonServers`, every other server and a connector a
  `{serverName}` deny — every live copy's name for a server several plugins
  ship. A home folder's refusal stays on the project line; its agent lines
  work. **The allowlist** (`loads/launch-entries.ts cleanEntries`) — only
  §3's keys and shapes: `enabledPlugins` booleans, `deniedMcpServers`
  `{serverName}` entries, `disabledMcpjsonServers` names, `skillOverrides`
  off/name-only/on, the three account keys in their «off» value; anything
  else (`permissions`, `hooks`, `env`, a URL deny…) is dropped, at the
  switch AND at every launch. **The launch** (`withLaunchEntries`): the
  agent's payload merges into the SAME flag-tier object as the fence —
  later wins per key for an override kind, lists joined, every key the
  launch already carried kept (the fence's `permissions`, Silos' hooks, the
  style's plugin «off» entries) — in a chat turn's `options.settings`
  (`headless.ts`, after the files an unattended turn skips), a console's ONE
  `--settings` (`console.ts`; `server-hooks.ts` and `console-open.ts` hand
  it `carried` from `ServerDeps.loadsCarried`), and so every run, wake and
  round (they are chat turns); a heartbeat takes only what removes (no
  plugin «on», no skill lifted — rule 14). Nothing kept, or nothing the
  allowlist keeps: the launch is byte-identical. It is what LOADS, never a
  fence: a `claude` the agent starts from its shell reads the folder's
  files. On Project › Tools each agent line of the block carries its
  switch (`LoadsLine.switch`: the names, and the rows they reach — asked
  first); a locked line shows its reason instead.
- **«This conversation» — one conversation's place, carried at launch**
  (spec scopes §4, §6, §7; T5). Kept in the same store under
  `conversations[<thread id>]`, the thread ROOT the SERVER resolves from
  the session id the web holds (`threadIdOf`, the resolver conversation
  files use; `conversation-places.ts`): a resume, a sleep and wake, a
  console's `/clear` rotation and a branch in the same project (a worktree
  counts) are one thread and read one set; a fork into another project is
  another thread and starts with none. **The routes**: `GET
…/loads?conversation=<session id>` answers the rows as that conversation
  sees them — `carried.conversation` only (no other conversation's
  entries), its line following ITS agent's (managed › conversation › agent
  › project: `places.ts` resumes the chain from the agent's line, so an
  off-only thing its agent keeps off locks it `at: 'agent'`, and an
  override kind can be turned on here over its agent's «off»), plus
  `here` on each line with an entry of its own (`switch-proof.ts
conversationEntryState`): `pending` until a start of ITS thread begins
  after that row's own `at`, then `in-effect` or `didnt-take` by the
  newest such start — a turn's status reading (a whole list) or a start
  notice (names only what failed: an «off» it does not name counts in
  effect, the console limit of spec §13). `POST …/loads/switch {scope:
'conversation', conversation: <session id>}` writes only that entry
  (rule 12 against its agent's line; an off-only row held wider is 409,
  saying where). A session the index does not know (not started yet) or
  whose cwd is not that managed folder is 404; owner-only like every
  switch. Without `conversation`, a page's GET carries the folder's other
  conversations that keep an entry (`carried.conversations`): a line only
  where one names the row, no switch, and `conversations[]` — each one's
  newest session and title — for the block's «Also off in «title» ›».
  **The launch**: `ServerDeps.loadsCarried(agentId, cwd?, sessionId?)`
  (`index.ts`, the one path) returns the folder's and the agent's payloads, then —
  for a chat turn that resumes a session (`headless.ts`), a console
  reopened on one (`server-hooks.ts`, `console-open.ts`) — its thread's;
  `withLaunchEntries` merges them in that order (the conversation wins an
  override kind, lists joined). A console already running is reattached,
  never relaunched: it keeps what it started with, so its line says
  «when this console is reopened». **The sweep**: the
  resident's slow sweep (`sweepLostConversations`, beside the pins') drops
  the entries of a thread the index no longer knows — root nor any
  session on it — only with a warm index, and never within 10 minutes of
  the record's newest row time (a durable grace). **Its house — the agent's
  page opened from the conversation** (spec scope-ui-review §4.3; the
  column only points, owner 24-11): `agent/from-conversation.ts` reads,
  beside the agent's own read, `GET …/loads?conversation=<session id>`
  and the skills catalog for it, and merges each row's line of THAT
  conversation into the agent's rows (a conversation in another folder
  than its agent's: that project's rows, narrowed to the agent);
  `lib/loads-places.ts` keeps that one conversation line in the block
  (`PlacesPage.from`), last, «Conversation · <title>», with its switch
  (`POST …/loads/switch {scope: 'conversation', conversation}`) and the
  words of when it takes effect (`lib/here-tools.ts`: «from its next
  message» · «from its next run» for a thread an automation keeps · «when
  this console is reopened», with a way back to the conversation to
  restart a running one) or that it didn't take. Opened any other way the
  block has no conversation line: another conversation's entry is a fact
  at its end, «Also off in «title» ›», whose door opens THIS tab from that
  conversation. **The column** (`knows/knows-here.ts`): Knows is one
  summary line per kind as the conversation loads it — «N load · n off
  here» — each line a door to its agent's tab carrying the conversation
  (`openDossier`, `agentFrom`); Context size's MCP count takes the same
  door to Tools. **Skills, the same
  way** (T9's seam): `skill-places.ts` adds the conversation's line after
  its agent's (it follows its agent's, its entry wins both ways, a project
  skill only off; a skill the engine locks stays inert); `claudeSkillSwitch`
  takes `scope: 'conversation'` like an agent's, against its agent's line;
  `switchFolderSkill` keeps it under the thread (`skill:<name>`); `GET
/api/agents/:id/skills-catalog?conversation=<session id>` returns each
  skill with that line and `POST …/skills/:name/position {scope:
'conversation', conversation}` writes it (404 a session that is no
  conversation of the folder); the agent's Skills tab opened from the
  conversation draws it (`SkillPlaces`), positions and when-words.
- **The agent's page — the house of «this agent»** (spec scopes §4, §5,
  §7; T4). Agent › Tools reads `GET …/loads?agent=<id>`: the same rows,
  each `at` narrowed AFTER health and proof are computed to the machine's,
  the project's, the facts' and THAT agent's line — another agent's line
  (its entries) is never returned to it; an agent that does not have the
  folder is 404, an archived one reads with no line of its own; its
  project line still names every agent of the project it reaches
  (`LoadsLine.agents`, names only — `folder-loads.ts asAgentLines`), and
  switches there too, after saying whom it reaches. Its plain
  switch is that agent's line (the same `POST …/loads/switch {scope:
'agent', agent}`, asked first when it reaches more rows): what loads
  for the agent is its line's `result` (`lib/loads-view.ts loadsFor`); a
  row the project loads and the agent alone holds stays in its group,
  dimmed, «off for Ana only», with no health, and is counted at the foot
  («· 2 off only for Ana ›», which narrows the list to them); a row the
  project keeps off and the agent turns on is listed, never counted «off»;
  a line a wider place locks writes nothing — the click opens the block
  on it. The block's own agent line switches there too. «Check now» on it
  (`GET|POST …/loads/check` with `agent`) checks that agent's login only,
  with its role plugin, starting as its launches do —
  `LoadsCheckInput.as` hands the engine the payload Silos keeps, which
  Claude Code merges into the check's flag-tier settings through the
  launch allowlist (`withLaunchEntries`) — and keeps the reading as the
  agent's (`agent` in the ledger); its last check is its page's, the
  project's head counts only checks taken as no agent; «See what it sends»
  is the project's (400 with an agent). **Health stays the project's**:
  `tool-health.ts holdersOf` — the agents whose line has an entry of its
  own — and `withHealth`/`start-health.ts` skip their readings for that
  row's health and count (never «not read»). Not yet: the start notices
  and the measured weight carry no agent, so they are not skipped.
- **«This machine», switched** (spec scopes §6, §8; T6). A line carries its
  own `switch` (the exact names) or `refused` (an engine below the version
  its key was confirmed on: Claude Code's machine line, 2.1.331 —
  `MACHINE_CONFIRMED_ON`); the project line's is the row's own. `POST
…/loads/switch {key, to, scope: 'machine'}` → `Harness.loads.switch(input,
key, to, {scope})` → Claude Code's `loads/machine.ts`: ONE entry of the
  user's own `~/.claude/settings.json` through its one writer
  (`settings.ts editUserSettings`, which the five older writers — retention,
  hooks in and out, push, checklist — now call too): a plugin you installed
  explicit `false` / `true` (the bytes `claude plugin disable|enable --scope
user` writes), an account plugin `<name>@synced: false` (on removes it),
  a server, a plugin's server (every live copy's name) and a connector
  exactly `{serverName}` (on removes exactly that; a hand-written entry of
  another shape that keeps it off is named and kept). Refused 409: no
  machine line (a server of one project), managed settings, the engine
  version, a file it can't read as an object, a key of another shape; the
  machine's line works in a home folder (only the project line refuses
  there). A request without `scope` never writes the user file. After the
  write the route asks the extra logins to follow (`AccountsService.follow`
  now answers per account: `followed`, or why not — its own file
  unreadable, never clobbered) and answers `logins: {followed, missed}`; the
  block names any login that missed. `GET …/loads/reach?key=` counts the
  managed projects whose inventory loads the row now — the machine «off»'s
  confirm («Turns it off in every project on this machine and every login
  Silos connects — 3 projects load it now»). The project line turns an
  override kind ON over the machine's or the repository's «off» (local
  `true`); an off-only kind the machine keeps off is refused, saying it
  can't come back for one project. The seal does not watch the user file:
  nothing to reseal. Welcome › «At start»
  reads `startingFacts`, whose `machine[]` counts what a new project loads
  (`n`) apart from what the machine keeps off (`off`, named).
- **The heads at every place, rule 4 per place, the account's door** (spec
  scopes §3, §7; T8). Each account origin — `plugins`
  (`syncClaudeAiPlugins: false`), `skills` (`syncClaudeAiSkills: false`),
  `connectors` (`disableClaudeAiConnectors: true`) — is an off-only key
  with its own `LoadsOrigin.at` (Claude Code: `loads/heads.ts` →
  `places.ts linesOf`): the account door, the facts, the machine, the
  project, each agent. `POST …/loads/switch {origin, to, scope?, agent?,
confirmed?}` → `Harness.loads.switchOrigin(input, origin, to, at)`: each
  place writes or removes ONLY its head key — the project's local file, the
  user file (`machine`), an agent's payload (`agent`, returned and kept in
  `loads-scopes.json` under `origin:<id>`). The machine's «off» is the one
  that moves things (Claude Code trashes the synced copies; downloads them
  again on «on»): its line carries `asks` — the engine's sentence — and the
  writer refuses it 409 unless `confirmed: true`. A head off at a place
  takes its account rows out there (`RowTiers.head`; an agent's payload
  included) and says so (`LoadsLine.headOff`); every narrower line is
  locked (`locked: {why: 'wider', head: true}` — «open it for this machine
  first»). Rule 4 per place: «on» on an account row whose head is off at
  THAT place (machine: `machine.ts`; agent: `claudeLaunchSwitch`) removes
  the place's head key and writes the item-level «off» for every other
  known item of that origin there — the UI says so first. The account line
  is a door: its `url` only where a walk confirmed the page (connectors:
  `sign-in.ts CONNECTORS_URL`); plugins and skills name «claude.ai» with no
  link. Outside any folder: `Harness.loads.machineHeads` /
  `switchMachineHead`, `GET/POST /api/loads/machine` (owner-only) — the
  Settings › «New projects» line of a class (`StartingSetClass.origin`)
  the machine keeps off («Off for this whole machine — new projects can't
  add it · change ›», its machine line opened right there). UI: ▾ on the
  head (`OriginHead` → `WhereItLoads` with `head`), Project › Tools and
  Skills.
- **All / nothing, its «Undo», and «Make it <agent>’s alone»** (spec scopes §4, T11;
  `loads-bulk.ts`, neutral). `POST …/loads/bulk {keys, origins, to, scope?,
agent?, confirmed?, group, preview?}` (owner-only) — the head of an owner
  group, or of the tab, at ONE place (project · machine · one agent). The
  plan is read from the lines: a row is an item where its line at that
  place can take the click (`switch`, not `locked`; an off-only row is
  turned on for one agent only by removing its own «off»), «cannot» where
  its line differs and can't (decided elsewhere); an account row is never
  an item — its origin's head key is (it covers what the account sends
  later); a plugin's server is an item only where its plugin ends on.
  `preview: true` answers the counts by kind and writes nothing (a machine
  head's sentence in `asks`; its «off» still refused without `confirmed`).
  The click is ONE write: `Harness.loads.switchMany(input, set, to, at)` —
  Claude Code (`loads/switch.ts claudeLoadsSwitchMany`) collects each
  item's mutation from the single switches (their `edit` seam) and writes
  the local or the user file once; at an agent it chains the payload and
  answers it once (`LoadsScopesStore.recordMany`, each item's own `at`).
  Its undo set is kept in `loads-scopes.json` `undo` under the place's key
  (`project:<folder>` · `machine` · `agent:<id>`, one per place, replaced
  by the next bulk click there): the head (`group`), the folder, and each
  item's line `entry` before and after. `POST …/loads/bulk/undo {scope?,
agent?, group}` replays the opposite click over exactly those items —
  only while every one still reads its `after` (409 otherwise, the set
  dropped; 404 nothing on that head); used, it is dropped. `GET …/loads`
  returns `undo` — the sets that still hold for the page's places (a stale
  one is dropped there). `POST …/loads/only {key, agent, preview?}` — «this
  is Builder's alone», the two-sided set per family, project line first,
  then each agent's (`switchFolderLoad`): an override kind off in the
  project and on for the agent, every other agent's own «on» removed (an
  agent added later won't load it); an off-only kind on in the project
  (refused 409 when the machine keeps it off — off anywhere wins) and off
  for every other agent of the folder (one added later will). An agent
  that is not the folder's: 404, nothing written; a set that fails after
  the project's write puts the project line back. UI: `BulkHead` on each
  owner group's head and the tab's («Turn all off ▾ / on ▾», the sentence
  with its counts, «Undo»), «Make it <agent>’s alone» on an agent line of
  the block (`WhereItLoads`), and the Tools and Skills chips «off on this machine» /
  «off for an agent». The conversation's place — `scope: 'conversation'`
  - `conversation` (a session id; the server resolves its thread, 404
    none) — is an item of the bulk ▾ on its agent's page opened from it:
    items only (an account head has no conversation line: counted
    «cannot»), one payload kept under the thread, its set under
    `conversation:<thread>`, returned only by `GET …/loads?conversation=`.
    **On Skills** (T15) the same route takes `skills: [{name, from}]`
    (`from` account · personal · project · plugin — a plugin's is counted,
    never written) and `origins: ['skills']` — never
    with tools' `keys` or heads (400). The plan reads each skill's lines
    (`folderSkillPlaces`, a folder copy out in Silos' held store asked as
    `held`): an item where its line at the place has the position (`positions`,
    not `locked`/`refused`), «cannot» otherwise (a plugin's skill, a name
    settings can't store, a wider place's or your organization's say); a
    folder copy has no machine line — the machine's click never reaches it,
    uncounted. The write is ONE `Harness.loads.skillSwitchMany(input, items,
at)` — Claude Code (`loads/skills.ts claudeSkillSwitchMany`) collects each
    item's mutation from `claudeSkillSwitch` (its `collect` seam: rule 12, «on»
    only over a wider «off») and writes the local or the user file once; at a
    launch place it chains the payload and answers it once (each skill's own
    `at` under `skill:<name>`). A folder copy's project place is the held
    store: moved out, or back (`FolderLoadsDeps.skillStore`, server.ts over
    `skill-states.ts`). The account group goes by its head (`skills`, the
    tools' head path) and counts the account skills it reaches; in the column
    (no head line there) the account's skills are items. The undo set is the
    place's one set, `kind: 'skills'`: rows `<from>:<name>` with each entry
    before and after — any position, a hand value too (`name-only` comes back
    exactly) — and `store:<name>` for a moved copy; Undo puts the exact entries
    back in one write (`skillSwitchMany` with `entry`), moves the copies
    back, the head back. UI: `BulkHead` (`skills`) on each owner group of
    Project › Skills and Agent › Skills (the account group's `OriginHead`
    keeps its phrase and ▾, `bare`).
    The group heads of Tools, Skills, Memory and Files read the ORIGIN and
    nothing else (scope-ui review R1–R3, owner 24-11): `ownerOrigin` is
    «From» + the one place label of `lib/owners.ts` («From This machine»,
    «From Your Claude account · <login>», «From Project · <name>», «From
    Agent · <name>»), no glyph, no «Own / Inherited», no reach words (they
    live on the opened item and the block's lines); one control on the
    right — `BulkHead`, whose button names its place («Turn all off in this
    project ▾», «… for <agent> ▾»; ▾ items from `loads-places.ts
lineWords`), or the door to the house. ONE filter row, «From»
    (`OwnerFilter` over `lib/origin-filter.ts`: a chip per head with its
    count, counts under the «Only» row's choice), and the «Only» row of
    condition chips in `KnowsLibrary` (off on this machine · off for an
    agent · need your sign-in · different in «<title>» · Memory's types),
    shown only when a chip has rows.
- **The switches** (`Harness.loads.switch`; Claude Code:
  `harnesses/claude-code/loads/switch.ts` over the ONE writer,
  `harnesses/claude-code/local-settings.ts`; `POST
/api/folders/:folder/loads/switch {key, to}`, owner-only, managed folders
  only). A row carries `switch: {names, reaches?}` where the folder's local
  file decides it — the engine's exact names the click writes — or
  `refused` where it would but may not: `home` (the folder's `.claude` is a
  login's config dir: the folder is `$HOME` or lies inside `~/.claude`) or
  `engine` (the installed engine is older than `SWITCH_CONFIRMED_ON`,
  2.1.330, the release the newer keys were confirmed on — the GET reads the
  last compatibility verdict, the POST reads it fresh). Each kind writes
  exactly its key of `<folder>/.claude/settings.local.json`: a `.mcp.json`
  server `disabledMcpjsonServers`; a plugin `enabledPlugins` — `<name>@<mkt>`
  or, for one the account sends, `<manifest name>@synced` (`false` off; on
  drops the local entry, or writes `true` only when nothing beneath turns it
  on and its manifest starts it off); a plugin's server, a server of yours
  (`~/.claude.json`, read, never written) and a connector
  `deniedMcpServers: [{serverName}]` with the engine's name
  (`plugin:<plugin>:<server>`, `<name>`, `claude.ai <Name>`). A server
  several live plugins ship is one address the engine connects once, so its
  switch writes and removes every copy's name together (`reaches` names the
  other rows; the web says it before the click and asks to confirm); a deny
  by name takes a namesake with it, said the same way. Only a
  `{serverName}` entry naming exactly the name is removed; every other key
  and entry is kept; a click in the same direction writes nothing. No
  switch on the row → 409 saying what decides (managed settings, another
  file, the engine version, a home folder, a name only a tool id carries).
  The writer: contained `<folder>/.claude` (a link out refused), a home
  folder refused, an unreadable / non-object file refused untouched,
  atomic replace (`replace-file.ts`: the file's permissions kept, a new one
  0600; a link at the name written through while it stays in the folder, 409
  when it leads out), the seal's read hash noticed and renewed, the file
  kept git-ignored through `.git/info/exclude`. Project › Tools draws the
  switch on each row (or, in its place, what decides — «set in
  .claude/settings.json», «needs Claude Code 2.1.330 · Update ›»); a change
  reaches new conversations only, said beside it.
- **The account origins' heads and rule 4** (`Harness.loads.switchOrigin`;
  Claude Code: `claudeLoadsOriginSwitch` in `loads/switch.ts`; neutral
  `folder-loads.ts switchFolderOrigin`; `POST …/loads/switch {origin:
'plugins'|'connectors', to}`). The inventory answers `origins`: per
  account origin, `on` here and `switch` — or `decidedBy` (managed or the
  user's `syncClaudeAiPlugins: false`; `disableClaudeAiConnectors: true` in
  any other layer) or `refused` (home; the plugins head below
  `SWITCH_CONFIRMED_ON`). «Off» writes only the origin key, «On» removes
  only it; the click is recorded in the tool-health ledger as
  `origin:<id>`, the switch time `switch-proof.ts` reads for the rows that
  origin holds (`heldHere.by: 'origin'`). **Rule 4**: an account plugin or connector row whose origin is
  off in the folder's own file alone keeps its switch («Add»); the click
  removes the origin key and writes the item-level off for every OTHER item
  of that origin known at the click — `enabledPlugins "<name>@synced":
false` for each other account plugin on disk (the added one's local
  `false` dropped, `true` only when nothing beneath turns it on; no hold is
  written on its servers: it comes whole), a `deniedMcpServers` entry for
  each other connector row (the added one's own entry dropped). **A
  login's list**: `folder-loads.ts` hands the engine `loginLists` — for the
  folder's agents' logins (`LoadsChecks.logins`) and the logins its readings
  and notices recorded, `ToolHealthLedger.connectorsOf` (`logins.json`) —
  and the inventory turns each list into connector rows (`connector:<login>:
<name>`, available where the origin or a deny keeps them off), so a
  project with connectors off still lists what it could add; with no list
  known there are none, and the account group keeps the connectors' head
  with «See what it sends ›». Project › Tools opens each Claude account
  group's plugins and connectors under their head (`OriginHead.tsx`, the
  skills head's component too: «Off in this project» · «Turn all on/off»); «Add» on a
  row of an origin that is off says first «Adds only <name> — the others
  stay off; what your Claude account sends later will load here» and asks
  to confirm.
- **Account skills and the three positions** (`Harness.loads.skills` /
  `skillSwitch`; Claude Code: `harnesses/claude-code/loads/skills.ts` over
  the same ONE writer; neutral `folder-loads.ts folderSkills /
switchFolderSkill`; `POST /api/folders/:folder/skills/:name/position {to,
from}` and `POST /api/folders/:folder/skills-origin {to}`, owner-only,
  managed folders only, both answering the refreshed catalog). What a
  Claude account sends sits under each login's own config dir,
  `skills/synced/<organizationUuid>_<accountUuid>/<name>/SKILL.md` — a
  batch per login, read by structure, matched to its login like the plugin
  batches (account id of a start's `session-owner`, else elimination, else
  «a login Silos can't match yet»); the config dirs are the machine's and
  every extra login's. The skills catalog (`complete-service.ts`, still the
  lister of skill rows) takes it through an injected reader bound in
  `index.ts` to the agent's engine: an entry per login's copy (`source:
'account'`, `account.login`), `active`, or `available` («could add») when
  `syncClaudeAiSkills: false` or its own position is off; a personal skill
  whose position is off is `held`; each carries `position` (as found),
  `switches` or `decidedBy` (another settings file, or `home`), `sameName`
  and, on account entries, the `origin`. A `seen` name that is an account
  skill (bare, or as the engine lists it, `<x>:<name>`) gives way. The
  project's switch writes `skillOverrides: {"<name>": "name-only" | "off"}`
  (on = no entry, or `on` over a wider «off» — T9 below) in the folder's
  local file — never the personal skills folder; `~/.claude/settings.json`
  only from a «This machine» line (T9); a value it does not write
  (`user-invocable-only`, a later engine's) is shown and kept; a non-object
  `skillOverrides` is refused untouched. The head writes or removes only
  `syncClaudeAiSkills: false` (read from managed, local and user settings —
  the schema says not from `.claude/settings.json`). Adding one account
  skill while the head is off (rule 4) removes the head key and writes
  «off» for every other account skill known, except a name a personal skill
  also carries. A shared name (measured, CLI 2.1.330): read from the local
  file, the entry hides only the personal copy; carried in the flag tier
  (an unattended turn, an agent's entry) it hides both — the row says «one
  name, two copies», each line of its «Where it loads» says which copies it
  reaches, and the confirm says it before the click. `sdkTurnSkills` (and the
  console's `consoleSkills`, which calls it) counts the login's batch — by
  the account id its `.claude.json` records (`oauthAccount.accountUuid`),
  else the only batch — then leaves out what the turn's layers and its
  flag-tier settings (what an unattended turn carries, `local-holds.ts`,
  and its agent's and thread's entries) turn `off` or leave
  `user-invocable-only`.
  `started-with.ts` files a listing line of an account skill under the
  account («Skill listing · Claude account») instead of a plugin or «no
  longer installed» — only lines the record does not mark as served: a
  served `docs:pdf` never reaches that rule, even when the account sends a
  `pdf` (see «Skills a server serves»). Project › Skills draws the account group per login
  with its head («Turn all off» / «Off in this project · Turn all on») and `on · name
only · off` on every account and personal row; a click that reaches more
  than its row says so first.
- **A skill at every place** (spec scopes T9; measured CLI 2.1.331, the T1
  appendix). `Harness.loads.skillPlaces(input, asks)` answers one skill
  copy's lines (`LoadsSkillLine`: LoadsLine's grammar with three positions —
  `entry` and `result` are positions, `positions` what a click may pick,
  `reaches`/`unmeasured` the copies of a shared name an entry reaches);
  the catalog (`complete-service.ts withPlaces`) asks for every personal,
  account, folder (held or not) and plugin copy, saying what only Silos
  knows (`held`, `shadowed`), and hangs them on the entry as `at`. Claude
  Code's `loads/skill-places.ts`: `skillOverrides` is an override kind,
  precedence flag › local › repository › machine both ways, managed above
  all (every line locked); the account's head `syncClaudeAiSkills: false`
  off-only — off at the machine locks every narrower line, off in the
  project locks the agents (the project adds one by rule 4). A project
  skill has no machine line, its project line is Silos' held store
  (`store`), its agent lines only turn it off and lock while the copy is
  held. A plugin's skill and a name settings can't store (`__proto__`) are
  inert (`locked: engine`) and refused before any write; a skill with
  `disable-model-invocation` has ordinary lines (measured: an «off» at user,
  local and flag hides it). A shared personal+account name: the local entry
  reaches only the personal copy (its account copy's result ignores it),
  a launch entry both, the machine's and the repository's reach of the
  account copy is said «not measured»; a personal skill shadows a folder
  copy of its name (said under the block). `POST …/skills/:name/position
{to, from, scope?, agent?}` → `switchFolderSkill` → `claudeSkillSwitch(…,
at)`: rule 12 everywhere — what the place follows is no entry, «on» is
  written only over a wider «off» (the project's position no longer refuses
  a skill the machine or the repository's file names: it overrides it);
  `machine` one entry of `~/.claude/settings.json` through `editUserSettings`
  (the answer names logins that did not follow); `agent` the payload Silos
  keeps (`setSkillEntry`, the allowlist both ways), recorded under
  `skill:<name>` with its own time. The briefing's set (`sdkTurnSkills`,
  the consoles' `consoleSkills`, `carriedSkillKeys`) reads the launch's
  flag tier as T7's layer: an «off» drops every copy — a folder copy too —,
  an «on» restores over a file's «off» (not in a heartbeat), managed still
  wins.
  UI: `SkillPlaces.tsx` under the row's ▾ on Project › Skills and Agent ›
  Skills (machine asks before «off»; the project line is the page's own —
  a position or a hold; agent lines on a project page, the page's own on an
  agent page), `skillPlacesPhrase` on the row when places disagree. The
  conversation's line lives only in its column's Knows › Skills fold (T5,
  above), never on a page.
- **Unattended turns load what the screen says, and never more** (rule 14,
  spec scopes §6; T7 — it reversed, on purpose, the earlier «a hold only
  removes» premise: the project's files are the project's place, not the
  owner's local tweaks). Runs, wakes and rounds launch with
  `settingSources: ['user']` (or `['user', 'project']` with
  `projectSettings`), so a file the screen reads would not load in them;
  `headless.ts` builds the turn's flag-tier `settings` as an overlay —
  later wins for an override kind, lists joined: (1) what the launch always
  carries (the style, hooks off, the fence's `permissions`); (2) every
  settings FILE the turn does not read, fresh from disk, in the engine's
  own order — without `projectSettings` the repository's
  `.claude/settings.json`, then the local file; with it the local file (the
  machine's would ride first if a launch ever dropped `user`) —
  `harnesses/claude-code/local-holds.ts filesCarry`/`withFilesCarried`, for
  the spec's keys in BOTH directions: `enabledPlugins` booleans and
  `skillOverrides` (on · name-only · user-invocable-only · off) as written,
  `disabledMcpjsonServers`/`deniedMcpServers` (one per server)/
  `claudeMdExcludes` joined, `syncClaudeAiPlugins`/`syncClaudeAiSkills` only
  `false` (`syncClaudeAiSkills` never from the repository's file — the
  engine does not read it there), `disableClaudeAiConnectors` only `true`;
  no other key of any file rides (`permissions`, `hooks`, `env`,
  `enableAllProjectMcpServers`…), and a skipped file's override never rides
  over a file the turn reads above it; (3) the agent's entries; (4) its
  conversation's thread's (`ServerDeps.loadsCarried(agentId, sessionId)`:
  the resumed session's thread root by `threadIdOf`; a new conversation
  has none yet) — both through the allowlist. **Never more**: a heartbeat
  (with its tools or without) takes from (2), (3) and (4) only what removes
  — no plugin «on», no skill lifted, a carried skill at the most
  restrictive value any file gives it; and a skill name a personal skill
  and the account's share is carried from a file only where its entry
  restricts, at the most restrictive of the files, because a local entry
  reaches only the personal copy while the flag tier reaches both. The
  briefing's skill set follows the same carry: `sdkTurnSkills(…, flag)` →
  `loads/skills.ts launchSkillNames` — THE answer to «which skills does
  this launch load», read by the briefing's `has`, the «Your skills for
  this session» note (`preludeSkillNames(…, loads)`: a folder copy the
  launch does not keep is never named) and the consoles' `consoleSkills` —
  reads the turn's flag-tier settings as a layer between managed and the
  files it reads (local › project › user), first tier naming a skill
  decides both ways, for every copy: the folder's (when the launch reads
  `project`), the login's personal and account skills (when it reads
  `user`). A flag-tier entry hides a shared name's both copies, a local one
  only the personal; a name a personal skill and a folder copy share is
  left out when the personal copy is off (shadowing beyond that is not
  measured); `__proto__` takes no entry. OpenCode's twin: the launch's
  carried `permission.skill` denies (`deniedSkillNames`) leave its
  briefing's `has` like the held names do. Such a turn's
  status reading lands in the ledger with its `via` (`run` · `wake` ·
  `round`), so a Tools row says «read …, in a run of Builder». The engine
  facts are the smokes': `scripts/smoke-held-connector.mts` (per key, the
  attended launch against Silos' carried one) and `scripts/smoke-scopes.mts`
  (its `t-` cases: the «on» a run carries, the «on» a heartbeat does not).
  What it opens (spec §13): any shell in the folder can write the local
  file, so an agent can turn on, for its own runs, a plugin already
  installed or a skill already there — bounded by the allowlist, never into
  a heartbeat, and the seal shows the file changed.
- **The starting set — the birth seam** (`Harness.loads.startingSet`;
  Claude Code: `harnesses/claude-code/loads/starting-set.ts` over the one
  writer; neutral `server/src/starting-set.ts`). The engine declares its
  classes — id, what, from, Silos' recommendation by origin (Claude Code:
  `account-plugins` off → `syncClaudeAiPlugins: false`, `account-connectors`
  off → `disableClaudeAiConnectors: true`, `account-skills` on; `machine`
  — what you set up on this machine — Recommended on, `covers: 'machine'`
  with no engine key: off, the seam calls `StartingSetDeps.machineOff`,
  which the workspace routes fill with `loads-bulk.ts machineOffAtBirth` —
  the project's own «Turn all off in this project» on the rows you own and
  on your personal skills, for what exists at the birth; the machine's file
  is never written (D6)). The install's own set lives
  in `~/.silos/settings.json` (`PlatformSettingsStore`, `startingSet: {
<engine>: { <class>: boolean } }`, an absent class follows Recommended;
  `GET/PATCH /api/settings`, a class the engine does not declare is a 400,
  `null` takes one back). A project is BORN when a folder is first given to
  an agent of an engine — as its folder or an extra one, a directory Silos
  made or one that existed — and no other agent of that engine has or had
  it (archived included). The seam runs where agents get folders:
  `POST /api/agents` and the role-pack install (right after the fence's
  `enableAtBirth`), and `PATCH /api/agents/:id` when it changes the folder,
  the extra folders or the engine. It writes each «off» key only where the
  folder's local file does not set it (a choice on disk wins), once: a
  second agent there is no birth, and an existing project is never
  migrated. It never blocks the birth: a home folder, a corrupt or
  unwritable file come back as `startWarn` (the agent's first minute says
  it with «Tools ›»; a role pack's report and a Settings save say it too).
  `GET /api/starting-set?framework=&folder=` answers the set, whether the
  folder exists, and the agents it would join;
  with `facts=1` (Welcome's «At start») also `facts` — what you set up on
  this machine, counted, and per class the names its origin sends — read
  by `folder-loads.ts wouldLoad` (that engine's inventory and skills for a
  folder no agent has yet) and `starting-set.ts startingFacts`, each class
  saying what it `covers` (the account's `plugin` or `connector` rows, or
  its `skill`s). Welcome saves the set (`PATCH /api/settings`) before the
  agent, only when it differs from Recommended; Settings › Accounts &
  providers holds a switch per class. The new agent's first minute offers
  «Tools from your Claude account ›» while one of the folder's account
  origins is off — the project's Tools, at the account's group
  (`ACCOUNT_GROUP`, `lib/loads-view.ts`).
  The seam is wired with the settings store (always in `index.ts`); a
  server built without one has none.
- **Personal instructions per project** (`Harness.personal`; Claude Code:
  `harnesses/claude-code/personal-instructions.ts` over the one writer;
  neutral `folder-personal.ts`; `GET/POST /api/folders/:folder/personal
{to}`, owner-only, managed folders only). Project › Memory draws a switch
  on the «Your personal instructions» row; an engine without `personal` leaves
  it a fact. Off writes into the folder's `claudeMdExcludes` the exact
  entries `<config dir>/CLAUDE.md` and `<config dir>/rules/**` for EVERY
  login's config dir (`~/.claude` and each extra account's, from
  `AccountsService.configDirs()`): the engine names the User file by its
  login's config dir, not through the account's followed link, so one
  entry per login keeps it out whichever login runs here. On removes
  exactly those strings; every other entry and key is kept; `partly` = only
  some logins' entries are there (another Off covers all). One of the
  entries already listed in a login's `settings.json`, the project's
  `.claude/settings.json` or managed settings decides (a fact naming the
  file, 409 on a click); a home folder and an unreadable file are refused
  as every switch is. The engine drops `claudeMdExcludes` from a local file
  in a folder its host does not trust («can make these settings stricter,
  not looser» — read in the 2.1.331 binary), like the other per-folder
  keys. Unmeasured (schema text); the smoke's `personal-md` case observes
  it through the `InstructionsLoaded` hook (`memory_type: "User"`), the
  reading a proof (T13) would match the entries against.
- **Instruction files, every place** (spec memory-places T2/T3;
  `Harness.instructions`; Claude Code `harnesses/claude-code/instructions.ts`
  over `instructions-record.ts`; OpenCode `harnesses/opencode/instructions.ts`;
  neutral `folder-instructions.ts`; `memory-service.ts`; `GET /api/memory`
  `rows`/`places`, `GET|PUT /api/memory/file`). **The list**: every file a
  conversation in a folder loads, one row per REAL file, in the engine's load
  order — the organization's (`<managed dir>/CLAUDE.md`, its `.claude/rules`),
  each login's `CLAUDE.md` and `rules/**` (a login that keeps its own rules is
  named in `reach.notOn`; `rules` joins `accounts.ts FOLLOWED_DIRS`, so an
  extra login follows them like `CLAUDE.md`), every folder above (first below
  `/` to the parent; never a login's `.claude`), the folder's `CLAUDE.md`,
  `.claude/CLAUDE.md`, `.claude/rules/**`, `CLAUDE.local.md`, `AGENTS.md`
  (alone, or through an import), subfolders on demand (bounded: depth 6,
  2,000 folders, 60 files; no dot folder but a folder's own `.claude`, never
  `.git`, `node_modules`, a link or a login dir), imports to the engine's
  depth 5, and auto memory (the index and notes; moved by
  `autoMemoryDirectory` in managed, local or user settings — never the
  repository's — it is listed read-only naming that file). **Memory per
  agent**: every launch Silos makes for a registered agent points the
  engine's auto memory at the agent's own `<dataDir>/agents/<id>/memory/`,
  through the launch's flag-tier settings (`--settings` on the console,
  `settings` on the SDK turn — `server-hooks.ts` `autoMemoryOf`,
  `headless.ts`; never written into any settings file, so sessions Silos
  did not start keep the engine's per-folder default). `GET /api/memory`
  with an `agent` lists THAT dir as the auto layer (`autoDir` says where a
  new note goes; the folder's auto rows are swapped for the agent's), and
  its files pass the write boundary with backups under
  `memory-backups/agent-<id>`. OpenCode has no auto memory: its launch
  already injects the agent's `memory.md` into the system-prompt append.
  The titler's and the model catalog's one-shots run `autoMemoryEnabled:
false` — a title never needs the memory index in its prompt. Each row carries
  its origin, engine type, reach (scope + the launch kinds that read it —
  console/chat read user+project+local, a wake and an isolated run
  user+project, a run without a folder user only: `LAUNCH_SOURCES`), when,
  and weight. Loaded-at-start's instruction list is now a projection of the
  same scan (`loadedInstructions`). **The reader** (`InstructionsReplay`):
  the transcript's `instructions` records replayed as the engine does — the
  last base (no `changed`), then each delta's `files` and `removed` —, plus
  `nested_memory` loads since the base; Started with's first turn and «now»
  both read it (a delta no longer stands for the whole set). No record is not
  «not read»: a start seen after the last record (a SessionStart hook
  followed by a reply, or a start the caller hands in) reads `unchanged`, one
  with no record ever `empty`, neither `unread`. Rows are weighed from the
  folder's 12 newest transcripts (followed per file: only appended bytes are
  read again), matched by real path — the engine names one file under each
  login's dir — and a file a record names that the scan missed is listed
  (`fromRecord`), judged by where it is. **The write boundary**: a write is
  allowed only on a row the server lists as editable for the page's folder
  (`folder`; else every ACTIVE agent's folder the path, or its asked form,
  lies in, then the machine's logins), or a new file at one of the list's
  fixed places — `<folder>/CLAUDE.md`, `<folder>/CLAUDE.local.md`,
  `<folder>/.claude/rules/<name>.md`, `<login dir>/CLAUDE.md`, `<login
dir>/rules/<name>.md` (one plain name), the default auto-memory dir, the
  agent's own memory. Editable: the login's two files (`confirm`: the request
  needs `confirmed: true`, else 409), the folder's own files and its
  subfolders', auto memory in its default place; read-only, saying why: the
  organization's, a folder above, an import, a moved auto memory, a link out
  of its root (`linkOut` — not even read through Memory), and, in a folder
  whose `.claude` is a login's config dir, everything but its `CLAUDE.md`.
  The client names a path, never a kind. Links resolved, backup before
  write under `memory-backups/<root segment>/<path relative to the root>`
  (`CLAUDE.md`, `.claude/CLAUDE.md` and `sub/CLAUDE.md` never share a
  folder), atomic write, owner only (agent-authz never lets a bearer write).
  **A save says what it was edited from** (`file-version.ts`; here and in the
  file viewer, `PUT /api/file`): the read answers the sha256 of the bytes it
  served (`version`; `x-file-version` on `/api/file/raw`), the save sends it
  back (`null` = there was no file), and a file that holds something else is
  refused — 409 `file-changed` with the version on disk, nothing written, no
  backup; checked again right before the rename. The editors show it
  (`ChangedOnDisk`): reload the file, or overwrite it — the same save naming
  the version the refusal gave, so one more change asks again. A save that
  names no version (a tab older than this) never replaces a file; one whose
  bytes are already on disk passes. **Atomic replace** (`replace-file.ts`,
  every whole-file rewrite in the server): a temp file beside the target
  renamed over it. `replaceFile` — a file that is not only Silos' — keeps its
  permissions and writes through a link to the real file; a new one is 0600
  unless the caller says otherwise (a project's instruction file: the
  umask's). `replaceOwnFile` — Silos' records, and an extra login's
  `settings.json` — always ends 0600 (or the store's mode) and replaces a
  link at the name. Inside a folder an agent can reshape, `safe-file.ts
writeContained` does the same in the pinned directory (a link replaced);
  `keepMode` keeps the permissions of a plan or a context file already there.
  **A write into a project needs the project's folder to be there**
  (`contained-dir.ts`: the root is never made, only what goes inside it;
  `FolderGoneError`, 409 for a context upload, a settings switch or an
  instruction file): one that is gone was renamed or its disk is not mounted,
  and the refusal names it. Only a birth makes it (`birth-project.ts`, a role
  pack's install included).
  **What the file viewer shows as text** (`file-service.ts classifyFile`):
  known extensions, known whole names (`.env`, `Makefile`), and for any other
  name the first 8 KB — valid UTF-8 without NULs; a save judges the whole
  file. The bytes never leave the check; `/api/file*` is the owner's alone.
  The ignore line (`CLAUDE.local.md` in `<folder>/.git/info/exclude`) only on
  a create whose request says `ignoreLine: true`, and only where the place
  offers it — `<folder>/.git` a directory (a worktree's or a parent
  repository's git: `ignoreElsewhere`, nothing written). Archived agents are
  out of play. OpenCode lists what its launch passes, all read-only.
- **Personal instructions for one agent, for one conversation** (spec
  scopes T10). The launch places keep the CHOICE, never a path: the
  payload in `loads-scopes.json` (row key `personal`) holds
  `personalInstructions: "off"`, the one shape the allowlist
  (`loads/launch-entries.ts cleanEntries`) admits for the kind — a raw
  `claudeMdExcludes` in a payload is dropped. Every launch
  (`withLaunchEntries` with `loginDirs`: the chat/run/wake turn via
  `ChatDeps.loginDirs`, the console via `TerminalService.ensureConsole
loginDirs` from the claude server hooks, a check with its own login)
  turns it into `claudeMdExcludes` = every login dir's `CLAUDE.md` +
  `rules/**` read from `AccountsService.configDirs()` AT THAT LAUNCH, joined
  with what the launch already excludes; the choice key never rides as
  itself. So a login added after the click is covered. A heartbeat carries
  it (a removal). `Harness.personal.places` answers «Where they load»:
  organization/repository facts, the machine (no Silos switch — the file
  itself, door Settings › Memories), the project's local file (today's
  switch, unchanged), each agent and, asked, one conversation; off-only —
  a line below an «off» with no entry of its own is locked, and its «off»
  is refused (409). `Harness.personal.switch(input, to, at)` with a launch
  place returns the new payload and writes nothing; `folder-personal.ts`
  keeps it. Routes: `GET …/personal?agent=|?conversation=`, `POST
…/personal {to, scope: agent|conversation, agent|conversation}` (the
  thread resolved by the server). UI: the CLAUDE.md row's ▾ opens
  `WhereItLoads` (kind `personal`; its project line writes through the
  page's `onFile`); an agent's Memory switches it for that agent only and,
  opened from a conversation, its block gains that conversation's line
  (a second `…/personal?conversation=` read) with its switch and the
  when-words (no proof yet: `claudeMdExcludes` is schema-only, T1); the
  column's Memory line says «your instructions off here» while they are.
  OpenCode declares no `personal`: no line anywhere.
- **Every instruction file's places** (spec memory-places T4;
  `Harness.instructions.places`/`.switch`; Claude Code
  `harnesses/claude-code/instruction-places.ts`; neutral
  `folder-instruction-places.ts`; `GET /api/folders/:folder/instructions
?agent=|?conversation=`, `POST … {path, to, scope, agent|conversation,
confirmed}` — owner-only, the path judged against the engines' own list,
  404 for one they don't list). Two families, measured per tier by T1 on
  2.1.331. **A file** (personal, personal rule, folder above, project,
  project rule, `CLAUDE.local.md`, subfolder, import, `AGENTS.md` — alone
  too) is off-only through `claudeMdExcludes`: the project line writes the
  row's OWN strings into the local file through its one writer and removes
  only them (a personal file once per login dir; a folder's file as its path
  AND `<folder>/.claude/worktrees/*/<rel>`; a file outside the folder and
  the login dirs, its path); every foreign entry is kept. A pattern in a
  file Silos never writes (managed, a login's `settings.json`, the
  repository's) that matches the row — the engine's matcher, picomatch with
  dot files on; a `!` matches every file (measured: it re-includes nothing)
  — is a fact, the lines below locked; one in the local file that Silos did
  not write refuses the project line, naming it. An import follows its
  parent (`locked.parent`). **Auto memory** (its index row) is an override
  kind through `autoMemoryEnabled`: This machine (the user's `settings.json`,
  its «off» refused without `confirmed` — the line `asks` the machine
  sentence; the logins that follow the file are asked after), This project
  (the local file), each agent and conversation; an entry is written only
  where the place differs from what it follows (rule 12); managed settings
  lock every line. **The launch places** keep the choice in the payload —
  `instructionsOff: [{personal: rel} | {in: folder, file: rel}]` and
  `autoMemoryEnabled` — under the allowlist `cleanEntries(payload,
{loginDirs, folders})`: an instruction entry survives, in and out, only
  with that context, a relative normalized path without `..` or a glob
  character naming one of the engine's files, and `in` exactly one of the
  folders (at a switch: the folder whose agent it is; at a launch: the
  folder it starts in). Without context every instruction entry is
  dropped; a raw `claudeMdExcludes` always is. A write of another kind keeps
  them by shape (`keptEntries`) — every setter, and the tools/skills switch
  paths, so a click elsewhere never loses them. `withLaunchEntries(…, {cwd,
loginDirs})` expands a personal entry for every login dir and a folder's
  for the folder the launch starts in — and its worktree root when it
  starts in `<folder>/.claude/worktrees/<name>` (`launchFolderOf`); chat,
  run and wake (`headless.ts`), console (`console.ts`, cwd from
  `TerminalService`) and a check pass their cwd. **Carried** (rule 14):
  `filesCarry` adds `autoMemoryEnabled` from a skipped file (an override
  kind: never over a file the turn reads above it; a heartbeat only
  `false`, and `removalsOf` drops a payload's `true`); a launch started in a
  worktree carries the folder's own local `claudeMdExcludes`, each exact
  path also said for the worktree root (`worktreeCarry`, console too). UI:
  Project › Memory and Agent › Memory draw the plain switch (the page's own
  place: Project · <name> / Agent · <name>) and ▾ «Where it loads»
  (`knows/InstructionPlaces.tsx` over `WhereItLoads`, kind `instruction` /
  `auto-memory`; its file lines write through `onFile(to, scope,
confirmed)`) on every row `GET /api/memory` lists (`lib/memory-rows.ts`:
  owner and head qualifier — «a folder above», «private to you», «auto
  memory» — the reach phrase, the weight as loaded or «on disk», amber over
  the engine's 40k warning), the amber phrase from `placesPhrase`, and an
  inert line saying why where a row has no place (the agent's own memory,
  the organization's files, a note, an import from outside). The machine's
  own `CLAUDE.md` keeps the personal head switch (`Harness.personal`).
  OpenCode declares no `places`: no line.
- **Memory rows: editor, Write instructions, Settings** (spec memory-places
  T3 UI). A row opens `MemoryDetail` with the page's folder (the read and
  the write are judged against that folder's list); a read-only row says
  why instead of Edit; Save names its reach (`saveWords`: «Save — for every
  project on this machine» asks first through `MachineSaveConfirm`, «… for
  every agent here», «… for <agent> only»). «+ Write instructions»
  (`knows/WriteInstructions.tsx`) offers the list's fixed `places` with
  their labels and reach; an existing file opens its row, a rules folder
  takes one plain name and an optional `paths:` line; the ignore line is
  said and sent only where the place carries `ignoreLine` (`<folder>/.git`
  a directory), `ignoreElsewhere` says to keep it out of commits by hand.
  Settings › Memories lists the machine's rows from `GET /api/memory` with
  no folder — personal rules editable there, the organization's read-only.
- **A folder above at the launch places** (spec memory-places T5, the T4
  open question). A file in a folder above the agent's folder takes the
  agent's and the conversation's lines as `{in: folder, above: <absolute
path>}` (`launch-entries.ts aboveFileOk`): admitted only as the scan
  lists such a file — absolute and normalized, in a strict ancestor of
  `in` other than `/`, one of the names the engine reads there, never under
  a login dir — and judged again at every launch against the folder it
  starts in (its worktrees included), riding only while the file exists.
  An import from outside the folder stays the project's line alone: what
  makes it load is another file's text, which a launch would have to read
  again to judge.
- **«This conversation» for instruction files, and its proof** (spec
  memory-places T5; owner rule: the column has no switches). The line lives
  on the agent's Memory tab opened from the conversation
  (`agent/from-conversation.ts`): `InstructionPlaces` reads `…/instructions
?conversation=` beside the agent's read and puts that line last in the
  row's block, its click `POST … {scope: 'conversation', conversation:
<session id>}` (the server resolves the thread). Its when-words come from
  the line's `here`, set by `folder-instruction-places.ts` from
  `switch-proof.ts instructionEntryState`: the engine reads the THREAD's
  own transcripts (`Harness.instructions.reading`, Claude Code over the one
  replay — the session that last started or recorded is in force; one with
  starts and no record ever loaded nothing), starts come only from start
  MARKERS after the entry's own `at` — the record's SessionStart hooks
  followed by a reply, and the turn ledger's process starts
  (`toolHealth.readings` of the thread's sessions) — never from an
  instructions record. No start since: `pending`. After one: an «off» file
  still in force is «still loaded — the switch didn't take» (a start with no
  record keeps the earlier record: the set did not change); gone — a
  `removed`, a new base, a fresh session with no record — is in effect. An
  on-demand file is proven only by a `nested_memory` load after such a
  start; its absence leaves the when-words. Auto memory's «on» absent while
  its index exists did not take. The column's Knows › Memory says «N files
  off here · n didn't take» (`knows-here.ts instructionsHere`) as one
  summary line and its door. The conversation's entries ride the thread's
  record in `loads-scopes.json` and its sweep.
- **The turn's status and the ledger** (`harnesses/claude-code/turn-status.ts`,
  neutral `tool-health.ts`). Every turn Silos runs through the SDK asks
  `Query.mcpServerStatus()` of its own process on its first assistant or
  tool message, and once more on a later one when a server was still
  connecting — never awaited: the turn's messages pass unchanged, an answer
  after the result is dropped (a single-prompt turn's process exits), a
  query without the method or one that throws records nothing, a heartbeat
  without its tools (strict, no servers) asks nothing. The engine hands
  over each row without its `config` (URLs, headers — secrets): only «has
  no address» (no `url`, no `command`: a placeholder, by structure). The
  turn's login is its start's (`session-owner`/`session_context` in the
  transcript head); `connectorsOn` says whether the process fetched the
  account's connectors (no layer it reads sets `disableClaudeAiConnectors`,
  a Claude login, not strict). `ChatTurnHooks.onToolStatus` hands it to the
  ledger: `<dataDir>/tool-health/<sha256(folder)>.json` (0600, dir 0700;
  outside the seal — an observation, never authority; in
  `DATA_DIR_DENIED`): per folder and login the last 20 readings, one per
  conversation (its newest), `{at, login, from, conversation, agent, via,
servers: [{name, status, reason, source, scope, tools, noAddress}]}`;
  per login and failing server its unbroken run (`since`, `count`, once
  per turn — kept past the cap; `pending` neither breaks nor extends it, a
  placeholder is never one); and `logins.json` — each login's connector
  list, replaced only by a reading taken with connectors on. A reason is
  untrusted: cut at the first markup, URLs to their host, credential-like
  strings removed, 160 characters — before it is stored. `GET …/loads`
  hands the readings to the inventory (engines that declare
  `loads.readsStatus`) and gives each server or connector that a
  conversation dials its `health` — the newest reading listing it, on its
  login for an account row, with who read it (`via`, the agent's name). A
  placeholder, a shared address, a copy standing aside and what is off have
  none. Each Tools row says it under its own line («connected · 26 tools ·
  read 2h ago, in a chat of Builder», «needs your sign-in», «didn't start —
  <reason>», «still connecting», «off in Claude Code», «not read yet»); a
  plugin row counts its servers; Agent › Now's Tools door says what needs
  you, else «all connected».
- **Start notices and counts** (`harnesses/claude-code/context.ts
startNoticeOf`, neutral `start-health.ts`). A conversation's start
  notice is its NEWEST start's deferred-tools delta, kept in its parsed
  context (`SessionContext.start`, the session cache — `CACHE_VERSION`
  49). A start writes its delta, then its initial `skill_listing`, before
  any reply: that listing marks a later start (a console restarted, a chat
  resumed), whose own delta replaces the notice — or, when it wrote none,
  a clean notice (a start without a failure record has no failure; the
  old one does not carry over). A delta after a reply is the tool set
  changing mid-conversation and never replaces it. The notice carries
  `failedMcpServers` with the reason cleaned as the ledger cleans it, a
  chat's `needsAuthMcpServers`, and a console's sign-ins — it lists none,
  only each waiting server's `authenticate`/`complete_authentication`
  tool pair, whose names give the tool-name id (`mcp__<id>__authenticate`:
  the fixed prefix and suffix cut, the id never split) kept as
  `needsAuthIds`. `GET …/loads` hands the inventory the notices of the
  folder's listed conversations (newest 40; a trashed one is no longer
  listed) with the login each recorded; the inventory adds an observed row
  for a notice's name nothing declares and returns the notices with every
  name the engine's own (an id resolved through `names.ts`, kept as its
  id row when no known name has it, dropped when two do). Counts prefer
  status readings: a failing row says the kept run («didn't start the last
  12 times · since 3 Nov» — it holds past the cap), a row that failed in
  some of the window says «3 of the last 20 times». A row no reading lists
  takes its health from the newest notice of its login that names it
  (`read.from: 'notice'`) and its count from the notices, labelled «from
  start notices — they name some failures, not all» (and «console starts»
  when all were); a newest notice that does not name it claims nothing.
  An account row counts only its login. Placeholders, shared addresses
  and `pending` are never counted. Trashing a conversation calls the
  ledger's `forget`: its reading leaves the window and what it gave a
  failing run (per-conversation tallies, the newest 50) leaves the run.
  `FolderLoads.basis` (readings, notices, consoles) lets Tools say, in a
  project with notices only, «Only consoles ran here: health comes from
  their start notices — they name some failures, not all · Check now ›»
  — a door to the Tools head's check.
- **A switch proves itself** (spec tools-origin §2 rule 7, §7 «Proof»;
  neutral `switch-proof.ts`). The engine marks each row its project's own
  switch file turns off (`LoadsRow.heldHere`: `item` — its own entry —
  or `origin` — the origin's key, `disableClaudeAiConnectors` /
  `syncClaudeAiPlugins`) with the exact names a status reading would list
  if it still loaded — a server's or connector's own name, a plugin's
  servers' (placeholders included: present means loaded) — and says when
  that file changed (`HarnessLoads.switchesChangedAt`: Claude Code's
  `.claude/settings.local.json` mtime). The mtime is coarse (any key, by
  anyone), so the one writer's path (`folder-loads.ts switchFolderLoad`)
  records each row it switched — `{key, to, at, mtime}` in the folder's
  ledger file, the newest 50, kept through the ledger's own writes and
  `forget` — and while the file still has the newest record's mtime
  nobody else wrote it, so a row Silos switched off has its own time;
  every other case (a hand edit, an origin head, a skill's position,
  Claude Code writing the file) falls back to the mtime, never earlier
  than the real change. A turn's status reading, a check or a start
  notice counts from when its process STARTED (`TurnToolStatus.started`,
  the check's start; a notice is taken at the start), so a turn already
  running at the click proves nothing. A reading after the change that
  lists one of the names with a status other than `disabled` — on the
  row's login for an account row, and not a name another row loading
  there explains (the same plugin installed and sent) — gives the row
  `proof: {name, status, by, read}`. Tools draws an amber line under it,
  «still loaded — the switch didn't take · read 20 min ago, in a chat of
  Builder», with its way out: an account item off by its own name points
  at its group's head (the origin's key depends on no name); every row
  offers «Check now ›», a door to the Tools head's check — never a fix
  made for him. Opened, the row says which name was listed and why it
  may not have taken. Skills cannot be proven: a status reading lists
  servers only, so a skill's position and a plugin with no server carry
  no proof.
- **Proof per place** (spec scopes §7, T12; `switch-proof.ts
withPlaceProof`). The engine marks on a row what each place other than
  the project expects (`LoadsRow.expect: [{scope, agent?, conversation?,
to, names}]`, Claude Code's `places.ts expectsOf`): the MACHINE only
  where its entry is what decides for the project — never where a
  narrower file, a fact (the repository's file) or the project's own entry
  turns it back by right — and each agent or conversation line that holds
  its own entry and can change the result. A reading counts for ONE place:
  its thread's or its agent's line where either holds the row
  (`holderOf`), else the machine. It counts from when its process started,
  after that place's own change: the machine's — its own switch record
  while the user file still has that record's mtime, else the file's mtime
  (`HarnessLoads.machineChangedAt`); the machine writer's path now records
  `{key, to, at, mtime}` too, keyed by place, in the ledger's
  `machine.json` (one user file for every folder; `forget` leaves it) —
  an agent's or a conversation's entry, its own `at` in
  `loads-scopes.json` (one time per entry: a later click on another row
  moves nothing). The newest reading that counts decides: an «off» still
  listed (not `disabled`, no other row loading for that reading explains
  the name), an «on» listing none of the names — a status reading only (a
  start notice names failures alone; it reaches the machine only on a row
  no launch place holds, as it carries no agent) — gives that place's
  line `proof: {to, name?, status?, read}`. A holder's reading — an agent
  or a thread whose own line has an entry (`tool-health.ts heldBy`) —
  never marks the project's line nor its health and count. `expect` is
  the proof's input only: `folderLoads` never sends it (it names every
  agent that holds the row). Tools draws one amber line
  per proven place under the row — «still loaded for Builder — the switch
  didn't take», «didn't load for Builder — its own “on” didn't take»,
  «still loaded — this machine's switch didn't take» — an agent's page
  only its own agent's and the machine's; the place's line in «Where it
  loads» says «didn't take» too. A conversation's thread comes from the
  session id through `FolderLoadsDeps.threadOf` (the id itself until the
  conversation place's resolver is handed in); the column's «still loaded
  here» is `placeProofWords(row, now, {here: thread})`.
- **The door, the alert, the sign-in** (spec tools-origin §9; neutral
  `start-health.ts problemsOf`/`rowOfServer`, `folder-loads.ts
conversationProblems`). A door names a ROW KEY the inventory made, never
  a name the screen derives. `GET /api/sessions/:folder/:id/started-with`
  adds `problems: [{kind: failed | needs-auth, name, label, row?}]` from
  THIS conversation's own reading — its turn's status reading in the
  ledger (a chat), else its start notice (a console; its notice is handed
  to the inventory even past the newest-40 cap, so its names resolve) —
  each placed on the row of that name that loads here (active, no other
  copy standing in for it, on the conversation's login for an account
  row): the account copy when the installed one is off, the observed
  `seen:` row when nothing declares it. An entry with no address, a
  placeholder row and the same server as another are never a problem, and
  neither is a row the owner turned off (owner 24-11: its `state` is not
  `active` — held, or its origin off here —, so of course it didn't start;
  a held sign-in has nothing to sign in to): the alert counts only live
  failures. A folder that is no project gives names without `row` (no
  door). The conversation column folds them into ONE line («webstats
  didn't start», «1 tool didn't start · 14 need your sign-in»; amber only
  when something didn't start — when only sign-ins remain, a quiet line),
  unfolded to each failing name with «Turn off ›» to its row
  and one sign-in line to Tools narrowed by the «need your sign-in» chip
  (one sign-in opens its own row). These doors leave the column the way
  the Knows doors do: `openDossier('tools', {item | filter})` — the
  agent's Tools tab carrying the conversation (`agentFrom`, `?from=`), the
  row by the store's `dossierItem`/`dossierFilter` (cleared by the next
  tab move); a conversation of no agent falls back to the project's Tools
  (`goHome`, `projectItem`). The column reads the problems' rows now
  (`GET …/loads?conversation=`): a row whose conversation line says off
  (no line: held in the folder) is said «turned off» with no «Turn off»
  (`StartedWithBlock heldNow`). A Tools row opens by its
  exact key only — KnowsLibrary's plugin-name fallback is gone; a plugin
  skill's «Tools in <project> ›» passes the key of the copy of its plugin
  that loads (`loads-view.ts pluginRowOf`). A row waiting for a sign-in
  offers the ENGINE's door, set on each row by its harness
  (`LoadsRow.signIn`, contract `LoadsSignIn`; Claude Code's in
  `harnesses/claude-code/loads/sign-in.ts`, walked on a real install
  24-11): `console` — «Sign in ›» (the store's `askSignIn`), a NEW real
  console of an agent that starts in the folder (`lib/home.ts
signInAgentOf`: the one whose conversation read it, when it starts
  there, else the first; archived and the inbox never; none: no door).
  Only the interactive console hands a waiting server the engine's
  `authenticate` / `complete_authentication` tools — an Agent SDK chat has
  none (measured 24-11, CLI 2.1.330). The row's `draft` names the server
  by the engine's exact name and asks for that tool and its link; Claude
  Code has no documented way to prefill an interactive prompt without
  sending it, and Silos never types into a console for the owner, so the
  sentence sits above the new console's pane (store `consoleCue`,
  `ConsoleCue.tsx`) with a copy button and the next step: the link's
  redirect is `localhost` on the machine running Claude Code, so a browser
  elsewhere ends on a connection error and its address is pasted back
  into the console. The cue follows that console to the conversation it
  becomes (`pinConsoleCue`, by the key it was born with), never another;
  a new conversation or its × drops it. A row known only by its tool-name
  id names no server a sentence could ask for: its door (`menu`) is
  «/mcp in a console ›», the same console with `/mcp`, the engine's own
  menu of its servers, beside it. `link` — «Connect in claude.ai ›», a
  claude.ai account connector, which is connected in claude.ai ›
  Settings › Connectors and never from a conversation (a new tab,
  `rel=noopener`). The door shows on every row whose
  line says it waits, folded or flat (`loads-view.ts signInDoorOf`): a
  plugin row whose server waits carries that server's door, several
  waiting unfold to them. A problem carries its row's door, and the
  alert's sign-in line and the «need your sign-in» chip take the one
  outside page when every sign-in goes there (`sharedLink`) — a mixed set
  goes to Tools narrowed, each row with its own door.
- **At start's MCP list.**
  Knows › At start's MCP list (`GET /api/agents/:id/loaded`) is the
  inventory too (`loaded-at-start.ts mcpOfInventory`): the rows that load,
  an account's only on the agent's login (a batch no start matched only
  when it is the only one), then the agent's own servers. The login
  helpers live in `loads/start-logins.ts` (shared, no import cycle).
- **Skills a server serves** (Claude Code 2.1.330+; `loads/skill-names.ts`,
  `context.ts`, `loads/inventory.ts`, `folder-loads.ts cachedFolderLoads`,
  `complete-service.ts withServed`; spec t62). An MCP server that speaks
  protocol 2026-07-28 and declares the skills extension can serve skills;
  the engine lists them in the conversation's `skill_listing` record as
  `<id>:<skill>` (`<id>` the server's tool-name id, so the first colon ends
  it). Only when the record carries served skills does it carry
  `contentWithoutServedSkills` — `content` up to the served part — and that
  record decides, never a name's prefix (a plugin and a server may share
  one): the served lines are those after that prefix (an orphan fragment
  ending the unserved last line left out), up to the first empty line, each
  the line of one of the LAST entries of `names`, in order (`- <name>`, `-
<name>: …`, `- <name> (<alias>): …`); what follows the empty line is the
  engine's note (2.1.332+) or nothing. A line that does not align keeps the
  part whole and names nothing (`servedPart`, the one splitter; `servedName`
  cuts at the first colon). Which conversations get them, measured:

  |             | 2.1.330 | 2.1.331    | 2.1.332    | 2.1.333    |
  | ----------- | ------- | ---------- | ---------- | ---------- |
  | console     | listed  | listed     | listed     | listed     |
  | `claude -p` | listed  | —          | not listed | not listed |
  | SDK turn    | listed  | not listed | not listed | not listed |

  So no rule says «chats never»: each reads what the conversation's own
  records say. The context (`SessionContext.served`) keeps the latest
  start's list (reset at an initial listing only, a later listing of the
  same start extends it; 400 skills, 240 characters a description; `whole`
  when a part was kept whole); `servedEver` — every name any start listed —
  is published with the meta and saved in the cache entry
  (`HarnessReader.servedSkillNames`, `servedOf`). Placement (R3): the id
  through the inventory's resolver over the names it already knows; a row
  takes it only if exact, not a plugin, not standing aside, and — a
  connector — the conversation's login's and read from a reading or a
  login's list; exactly one row, else unplaced (two names one id, none, an
  agent's own server, a connector guessed from a notice). A row's list is
  the newest counted start's (the folder's 40 newest listed conversations),
  with how it was read and `modes` (which surfaces listed any); a newer
  start kept whole gives it nothing. Skills reads the folder's inventory
  through a 20 s cache keyed on the index (`cachedFolderLoads`, through the
  served seam the workspace routes fill — `loadsDeps()` with the ledger,
  without the async logins); every loads switch clears it. The catalog
  adds one `source: 'mcp'` entry per served skill of the agent's own engine
  while its row loads (or, unplaced, while counted): always active, never
  addable — add, hold and position refuse it in words, activate finds
  nothing held; `here` says whether the asked conversation's latest start
  listed it, and «N load» counts it only then (`web/src/lib/knows.ts
countsAsLoaded`). A transcript name some session ever listed as served,
  with no file on the machine, is never a «seen» skill (a chat's failed
  `Skill docs:pdf` plants nothing); a declared one stays. Settings › Skills
  (`?served=0`) and Started with's own catalog read never ask. Silos
  fetches nothing and switches nothing: the skill goes on and off with its
  server, in Tools.

- **Started with, placed by the inventory** (`started-with.ts
startPlacer`). The route hands the measure the folder's inventory rows
  (`StartedWithContext.loads`, cached 20 s per folder beside Loaded at
  start). A tool-name id is resolved against the known names — the rows,
  what loads at start, and the names the transcript lists (server
  instructions, failed and pending servers) — through `loads/names.ts`,
  never cut at an underscore; an id no name has, or one two names share,
  keeps the id as its label. A resolved name takes its row: its owner
  (an account plugin's server is the account's), its label, its plugin
  (`group`) and its key (`item`); of two copies of one plugin, the one the
  inventory says loads. A plugin's skill and subagent listing lines and its
  start hook are their plugin's part, owned the same way. The servers'
  instruction blocks (`mcp_instructions_delta`) join their server's part —
  the measured total is unchanged, only its split moves. `StartedWith`
  carries `loadedNames`, the exact names its first turn carried. A
  listing's served lines (`loads/skill-names.ts servedPart`) are kept out of
  the plugin/account rules: one part per row that takes them
  (`skills-mcp-<id>`, «Skill listing · <label> server» or «… connector»,
  the row's owner and `item`), placed by R3 over the rows the route hands
  (`StartedWithContext.servedLoads`, the folder's served inventory of the
  conversation's engine) and the agent's own names — never the names the
  transcript lists — with the login of its own `session_context`; else one
  part per id, yours, labelled by the id. A part kept whole is one part
  «served by MCP servers»; the text after the served lines is its own part
  (`skills-served-rest`), the engine's when it starts with its marker.
  «Now» follows the same rule, a delta included.
- **Weight** (`GET /api/folders/:folder/loads/weight`, owner-only, in
  `routes/agents.ts` beside the follower): the newest measured start in the
  folder (one transcript, the same followed feed), its tokens summed per
  `item`. Tools rows show it (a plugin: its own parts plus its servers',
  `web/src/lib/loads-weight.ts`), the opened row what each piece took.
  Nothing measured shows nothing, never an estimate in its place.
- **Projected weight** (`POST /api/folders/:folder/loads/projected {key}`,
  owner-only — a POST because it starts the engine's CLI, so it needs the
  owner's identity, and agent-authz refuses a bearer; neutral
  `folder-loads.ts projectFolderLoad` → `Harness.loads.projected`,
  `projectedBy`). A plugin row this project does not load (not `active`),
  opened, with no measured weight: «Would add about 2.1k tokens to every
  start — Claude Code’s estimate». On Claude Code
  (`harnesses/claude-code/loads/projected.ts`): `claude plugin details
<id>` — documented, no session, no prompt — run like `claude auth status`
  (the PATH `claude`, an env built from nothing plus the row's login's
  `CLAUDE_CONFIG_DIR`, in the folder), killed at 8 s, ONE at a time
  machine-wide. Its output is a table for people, so Silos reads one line —
  «Always-on: ~N tok added to every session», right under «Projected token
  cost» — and only on an engine version that line was confirmed on
  (`PROJECTED_CONFIRMED_ON`, 2.1.330); any other version, an unreadable
  output, a refusal or the bound shows nothing. Every count stays the
  manifest's (`carries`) — its MCP count includes placeholders and leaves
  out tool schemas. A figure is kept in memory per login, plugin id,
  version (the install entry's; an account copy's manifest version) and
  engine version; a timeout or refusal is not kept.
- **The check** (`harnesses/claude-code/loads/check.ts`, neutral
  `loads-check.ts`; `Harness.loads.check`, `checkCost`, `sends`; as one
  agent on its page: «The agent's page», above). «Check
  now» in the head of Project › Tools — the owner's click and only that:
  no timer, no cadence, never at a birth or after a switch, never from an
  agent's bearer (`GET|POST /api/folders/:folder/loads/check`, owner-only
  through the agent-authz allow-lists; managed folders only). One button
  per login the folder's live agents run on by default (their provider,
  fallback not applied), naming it (the account's email when Settings knows
  it, else the provider's name) with its cost beside it; one check at a
  time per folder (409). The engine starts ONE `claude` through the SDK
  `query()` in the folder: the prompt is a stream that never yields (no
  turn, no model request, no tokens), `persistSession: false` (no
  transcript), `disableAllHooks` in the flag-tier settings — the hooks an
  organization's managed settings impose still run, the engine runs them
  under any `disableAllHooks` a user can set —, the login's env
  (`envForProvider`) and the given agents' role plugins (their own tools
  are read too). It asks `initializationResult()` (the login it really
  runs on: `account.email`) and `mcpServerStatus()` — again every 750 ms
  while a server is `pending` — and closes the process on the answer or at
  the 20 s bound (no answer: refused; servers still connecting: kept as
  pending, said «some were still connecting at 20 s»). Its cost: one
  `claude` for some seconds, every server of the project dialed once
  (OAuth discovery and client registration included, stdio servers
  spawned and killed), the login's connector list fetched. The reading
  lands in the ledger as `from: 'check'` («read …, in a check» on the rows).
  **«See what it sends ›»**: on a Claude login whose account sends things
  (`sends().account`) that this folder doesn't fetch (`disableClaudeAiConnectors`
  in a layer it reads) and with no account row in the inventory — an
  account group off with nothing to list — the same check runs without the
  folder's local layer (`settingSources` user + project): the engine fetches
  the connectors (and downloads the account's plugins and skills to its own
  tree), nothing is written to the folder, and the reading is no reading of
  the folder — only the login's connector list is kept (`logins.json`,
  `ToolHealthLedger.recordSends`). Its wall time and memory are to be
  measured once by hand; until then the cost sentence is a placeholder
  constant (`CHECK_COST`).

**How the plugin reaches a session** — never as one plugin: Silos does not
pass `plugin/` to any engine as a plugin. The only `--plugin-dir` (console)
or SDK `plugins` entry (chat) is the agent's own role plugin
(`~/.silos/agent-state/<id>/plugin`, its role skills and its
**own MCP servers**: the plugin's root `.mcp.json`, which Claude Code reads
from every plugin it loads — SDK `SdkPluginConfig.skipMcpDiscovery` unset;
`agent-tools.ts`). Active
servers sit in `.mcp.json`, held ones in Silos' `.silos-held.mcp.json` beside
it (no engine reads it) — the folder's active/held grammar; `rolePluginFor`
passes the plugin when it has a skill OR an active server, so console, SDK
chat, automation runs and rounds with tools get them with no new plumbing; a
heartbeat without tools keeps `strictMcpConfig` (none). OpenCode gets the
same servers in its `OPENCODE_CONFIG_CONTENT` `mcp` as `<id>_<name>`, refs as
`{env:NAME}`. A config never holds a secret: env/header values are
`${VAULT_NAME}` (a `validateEntryName` name, never `SILOS_*`), expanded from
the Vault env every launch already carries. Fenced with no new rule (other
agents' state dirs; `OWN_PLUGIN_DIR` Edit-denied to the agent itself); the
routes `/api/agents/:id/tools` are the owner's. Each piece arrives
by its own door:

- **Claude Code hooks** — Settings › Engines › Claude Code › _Silos hooks_ ›
  Install hooks writes the SessionStart and the CronCreate entries into the
  machine's `~/.claude/settings.json` (`harnesses/claude-code/settings.ts`
  `installSilosHooks`), each command the shell-quoted absolute path of
  `plugin/hooks/<script>` in this checkout (`server/src/repo-paths.ts`);
  **Uninstall**, on the same row, removes exactly those commands and
  nothing else (`uninstallSilosHooks`, `DELETE /api/claude-settings/hooks`).
  A `settings.json` that is a symlink is written through to its real file,
  never replaced (`editUserSettings`, the file's one writer);
  extra Claude accounts follow that file key by key (`accounts.ts`). Every
  `claude` on the machine then runs them — Silos' consoles and SDK chats
  like one started by hand. Until the owner clicks it no Claude session
  gets the hooks' briefing, birth marker, inbox or cron gate (a console's
  own `--settings` carries only Silos' `/clear` rotation and context-news
  hooks). The row reads _installed_ only when the command points at a
  script that exists; a moved or re-cloned checkout reads _broken_, says
  so, and Repair rewrites the path in place. `plugin/hooks/hooks.json` is
  used only when someone loads `plugin/` by hand (`claude --plugin-dir`).
  Unattended SDK turns that run with hooks off get the briefing from the
  server in their system-prompt append instead (`headless.ts`).
- **Claude Code skills** — a copy in `<folder>/.claude/skills/<name>`,
  made when the owner adds a Silos skill to the folder (the agent's skills,
  state _available_ › Add — `skill-states.ts addSkill`) or by hand. A new
  agent's folder has none until then. Copies follow each release while
  nobody edited them (`skill-install.ts`: a copy whose directory hash is in
  `plugin/skills/releases.json` is an untouched release — the hash covers
  every file a sync replaces, and a SKILL.md-only skill hashes as that file;
  `scripts/skill-releases.mjs` only ever adds to that list, so a squashed
  history never orphans an install); a personal copy in `~/.claude/skills`
  is the operator's — Silos only names a stale one. A skill entry that is a
  symlink to a directory counts as the folder's skill, as the engine loads
  it, and is never replaced by a copy (this repo links its own
  `.claude/skills/team-plan` to `plugin/skills/team-plan`).
- **OpenCode** — nothing to install: every OpenCode process Silos launches
  gets `plugin-opencode/silos.ts` as its plugin and `plugin/skills` as a
  `skills.paths` entry through `OPENCODE_CONFIG_CONTENT`, and the briefing
  as an `instructions` file (`harnesses/opencode/launch.ts`, `assemble.ts`).
  The Claude hooks do not run there; the plugin is their twin for births
  and asks, and the CronCreate gate has no counterpart.
- **A Silos skill follows its silo.** A skill a shipped silo names as its
  `producer.via` (`briefing-fragments.ts SKILL_SILOS`: `team-plan` → Plans,
  `support-inbox` → Support; a test keeps the table equal to the reference
  manifests) is off while that silo is not active: the catalog never offers
  it as _available_, the picker says why, `addSkill` refuses it, and every
  OpenCode launch denies it by `permission.skill` like a held name
  (`assemble.ts skillsOffNow`; a name with a personal twin is left loading,
  the held rule). A copy already in a folder is the owner's and stays.
  Silos skills no silo names (`heartbeat`, `vault-secrets`, `silo-author`)
  are the kernel's and are always offered.

**Secrets in an agent's environment** — the rule: what a launcher hands
an engine PROCESS for the engine itself never reaches the agent's shell
with a value, and the owner's credentials reach no process at all.
`SILOS_TOKEN` (the owner's token, read once at boot) leaves `process.env`
right after (`env.ts` `OWNER_CREDENTIAL_ENV`, `scrubOwnerCredentials`),
`cleanEnv` never passes it, and a tmux server that still holds it in its
global env loses it before the next console (`terminal-service.ts`). On
OpenCode the plugin's `shell.env` keeps only the agent-facing `SILOS_*`
names (`AGENT_SHELL_SILOS_ENV`) and blanks every other `SILOS_*` — the
provider key `SILOS_PROVIDER_KEY` among them — and the TUI server password
(`plugin-opencode/README.md`); Vault entries may not be named `SILOS_*` so
they are never caught by that rule. Known limits: on Claude Code a
gateway's key rides `ANTHROPIC_AUTH_TOKEN` in the `claude` process and so
reaches its Bash tool (Claude Code's own `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`
would also strip `SILOS_AGENT_TOKEN` and Vault entries, so Silos does not
set it); and on both engines a shell of the same Unix user can read the
engine process's `/proc/<pid>/environ` (the fence denies the file tools
that path, not an interpreter) — blanking keeps secrets out of dumps and
transcripts, it is not isolation.

**Reading transcripts and listing sessions — never a freeze** (Silos).
The server is one event loop that also relays the owner's live
consoles, so no read of a transcript runs as one long synchronous stretch:
every whole-file or large-range read (a refresh, the first read after boot,
a subagent track, the conversation's turns, Usage's records, the audit's
tool calls, the document viewer, Started with) goes through
`server/src/jsonl-lines.ts` — slices of at most 128 KB of lines or ONE line
(a heavy line crossing the mark goes alone in the next slice), cut at
newline bytes, decoded once, the loop released (`setImmediate`: timers and
I/O run between two slices — a stretch is one slice's cost) between slices;
a range of one slice or less stays synchronous (the common few-KB refresh).
Started with (`Harness.startedWith()` → a feed, contract.ts) is FOLLOWED:
each conversation keeps its feed and the offset fed, a request feeds only
what was appended (the reading equals one pass over the whole file), and
concurrent requests share one read (`routes/agents.ts`). Each line
is parsed once and the record fed to both accumulators. What a reader sees
mid-read is the LAST COMPLETE state: the Claude reader publishes the meta
(and keeps the context frozen) only when a read completes; a transcript
first seen is unknown (no row, `getMeta` null) until its first read ends;
a caller that needs the new state awaits `refresh()`. One read per file at a
time (a watcher event, a request and warm-up coalesce into one queued run).
The listing is kept, not rebuilt: the reader's `list()` and the index's
`allSessions()` are one array per reader `revision()` (contract.ts), and
`SessionIndex.metaById` is an O(1) read of it — the walk every surface shares
(ancestry, owners, thread root) looks ancestors up there. The session cache
(`<dataDir>/cache/sessions.json`) re-serializes only the entries that changed
and is written asynchronously. Still synchronous by design: a buried
transcript's facts (`trash.ts buriedFacts`, read at most once per buried
conversation per process — `trash-read-once.test.ts` — inside the
synchronous owner rule) and the first write-down of each continuation's
owner (`lineage.json`, once per session ever).

**Muted folders** (`server/src/muted.ts`, `~/.silos/muted.json`) — a
hand-edited JSON array of projects-dir names (the engine's encoding of a
path) whose sessions never reach the product: not indexed, not watched,
never listed. Absent = nothing muted; Silos never creates or writes it
(`GET /api/muted` reads it; a corrupt file mutes nothing and is left as
is). The typical use is a plugin that runs its own `claude` sessions in a
folder of its own — e.g. claude-mem's observer sessions:
`["-home-<user>--claude-mem-observer-sessions"]`. Read at boot.

**Working** (one rule, `server/src/work-live.ts` ⇄ `web/src/lib/live.ts`)
— work a conversation started is live while it WRITES (within
`liveMs`, 120 s) or has a TOOL IN FLIGHT (a tool_use with no result, bounded
by `TOOL_MAX_MS`, 30 min): the main turn (`toolSince`, only while its turn is
open) and its background work alike — subagents at any depth, workflow
agents in subfolders of `<session>/subagents/`, a resumed subagent. The
Claude reader follows each FRESH subagent transcript with the main
transcript's own accumulator and puts the newest open tool on the meta
(`subToolSince`, beside `subMtime`) and on each census row
(`DiskSubagent.toolSince`); OpenCode's meta carries `toolSince` from a
running tool part (a `task` subagent runs inside its parent's tool call).
Working ⇒ the column says Working («N subagents at work»), the sidebar dot
blinks, the start page's Working now lists it, its task says «X is working on it now»
(`conversation-live.ts`), Task mode holds a wake (`busyWhy`:
`BACKGROUND_BUSY`). An open question (AskUserQuestion unanswered, a plan
awaiting approval) still outranks it; the question's tool_use id is kept in
the context state so its answer closes it after a restart too. A background
_shell_ (`Bash` with `run_in_background`) is not a tool in flight — its tool
call returned — but while the conversation still awaits it, it is work with
the turn closed (`shellSince`, bounded by `SHELL_MAX_MS`, 2 h): the column
says «a command running», the sidebar dot blinks slow and the Processes
block opens itself; the System silo's process table lists the process.
Proof of life lifts the bound (`silos/processes.ts` `shellProof`, wired in
`index.ts`): while a process of the conversation's thread is `running`
(alive, its conversation live), the server's work rule (`work-live.ts`
`setShellProof`) and the served `background` rows keep it as work past
2 h; and a detached console whose conversation awaits such a shell is
never slept (`shouldSleepConsole` `awaitsLiveShell` — sleeping exits the
engine, which kills its shells). The web has no process table: the
session view carries the proof as `shellAlive` (`server.ts` view,
`work-live.ts` `shellAlive`: it awaits a command AND a process of its
thread runs), and the web's twin (`lib/live.ts` `shellRunning`) keeps the
command as work past 2 h while it is set — the server's rule. A process
scan that flips it for a conversation awaiting a command re-announces that
conversation over the WS (`index.ts` `reannounceShellAlive`), so a process
that died without a notification stops the blink. A
parked conversation is the third state: Monitor, ScheduleWakeup and
Workflow are not tools in flight either (`PARKING_TOOLS`,
`harnesses/claude-code/parser.ts`) — it reads «waiting» until one of its
subagents writes or the tool returns.

**Context files** (server, `context-service.ts`): three scopes under a
territory's `context/` — `shared/` (every agent of the folder), `<agent>/`
(every conversation of that agent) and `<agent>/conversations/<thread id>/`
(ONE conversation, its whole thread). The append's «# Context files» note
(`ChatService.contextNote`, both engines' start) lists the TOP level of the
first two plus the conversation's own folder; deeper files (an agent's
deliverables, which the briefing puts in `context/<id>/<topic>/`) are never
announced, and `conversations/` is never walked as the agent's. Only the
server names a conversation's folder: the thread ROOT from any session id
(`task-threads.ts makeThreadIdOf`, one resolver for chat and the routes),
in the territory of its cwd (else the primary); only the owner's gestures
write there (upload, «Give to the agent» = a link-then-unlink move up).
News: top-level files by mtime against a per-THREAD «last turn» moved only
when a real SDK turn's `system/init` arrives (a console open never moves
it); the console's own UserPromptSubmit hook keeps its `<key>.ctx` marker.
A given file is QUEUED, never discovered: one line in
`<dataDir>/context-news/<thread id>` (`context-news.ts`), printed by the
thread's next turn — the console hook drains it (rename, read, delete; the
queue path is baked in at launch), an SDK turn drops what it printed at its
init. OpenCode's role file is per agent and has no per-prompt hook: an
OpenCode conversation is not told of given files (the web says so).

**Hooks** (plugin, `plugin/hooks/hooks.json`):

- **SessionStart** (`startup|resume|clear|compact|fork`, timeout 15 s) — for
  an agent's session (`SILOS_AGENT_ID` + `SILOS_AGENT_STATE` set) writes the
  birth marker (`$SILOS_AGENT_STATE/births/`, zero tokens: who gave birth to
  what), then injects what the session's context does not carry yet:
  - the **briefing** composed from `context/briefing.d/` (`base.md`, then
    `team-plan` and `vault-secrets`, each `.with` or `.without`; no
    heartbeat part — a heartbeat turn's own prompt carries that rule,
    silos#t86) for the skills the session surely has: from the hook, only the plugin root's (a plugin's
    skill takes no `skillOverrides` entry). A folder copy or a personal
    skill is not counted: whether it loads depends on every settings tier,
    the launch's own `--settings` among them, which a hook cannot see — and
    the only claude the hook briefs with a bearer is one started from a
    shell inside a Silos session, whose launch Silos never saw (no channel
    hands the hook that answer), so its briefing is composed neutral (the
    `.without` recipes). Every `claude` Silos launches carries it in its
    **system prompt** instead (console `--append-system-prompt-file`, SDK
    `systemPrompt.append` — `consoleAppend` in `claude-code/server-hooks.ts`,
    `withBriefing` in `claude-code/headless.ts`) and says so with
    `SILOS_BRIEFING=system-prompt`: there it survives `/clear` and
    compaction, is never cut, and the hook never repeats it (a `claude -p`
    run from a shell inherits the variable, not the prompt: a startup whose
    session id is not `$SILOS_SESSION_ID` is briefed by the hook). A
    `claude` started by hand gets it on startup, clear and compact, and on
    resume/fork only when its transcript since the last `compact_boundary`
    holds no earlier injection (`compose.py --carries`). A session with no
    Silos identity (`SILOS_AGENT_TOKEN` empty — a `claude` a person started
    by hand) cannot act on the API recipes, so it is sent the **slim
    briefing** instead (`context/hand-started.md`, about 1,700 characters:
    what Silos is, where deliverables go, tasks in `plans/` while Plans is
    active, durable work
    as an automation; `compose.py --slim`). What a rule needs only now and
    then lives in `context/reference/` (`automations.md`: the other
    triggers, command runs, limits; `tasks.md`: the file format, asks and
    the claim/release recipes for a folder without `team-plan`) and the
    rule names the file — a fragment writes `{{context}}`, which both
    composers fill with the real path of `plugin/context`.
    **Every text follows its silo** (`server/src/briefing-fragments.ts`
    `SKILL_SILOS`, kept equal to the shipped manifests' `producer.via`): a
    fragment whose skill belongs to a silo (`team-plan` → Plans) is composed
    only while that silo is active — `.with` and `.without` alike — and a
    `{{silo:<id>}}…{{else}}…{{/silo:<id>}}` span inside a part (the Messages
    rule's two task sentences in `base.md`) keeps its first half only while
    the silo is active. With every silo active the bytes are the parts with
    the markers removed, so an install with Plans on reads exactly what it
    read before; with Plans off no session is told of tasks, `plans/` or
    `/api/tasks` (about 1,750 characters less). The server asks its silo
    registry (`setSiloActivity` at boot: `state === 'active'`); every launch
    path — console append, SDK turn, unattended turn, OpenCode's context
    file — goes through `briefingText`, so none is left out. The hook
    composes the same (`compose.py`, `FRAGMENT_SILOS`, the same spans): it
    reads which silos are active from the registry on disk beside the
    `agents.json` its roster reads — `~/.silos/silos/registry/<id>/`, active
    when `silo.json` is there and `status.json` (the kernel's status, which
    the server writes) says `"state": "active"`; an uninstall moves
    `silo.json` aside, so a stale status never reads as active
    (`session-start.sh` passes `--registry`; no registry folder at all — no
    Silos has run with this data — reads as every silo active). The slim
    briefing's task lines follow the same spans;
  - the **roster** of its projects (`roster.py`: with a bearer from
    `GET /api/agents`, which answers the agent's own projects; else — the
    server down, or a session with no identity — from `~/.silos/agents.json`,
    filtered by the same rule; a session with no identity, and the owner's
    desk, get the agents of the folder they run in, from Claude Code's `cwd`;
    same «already carried» test on resume/fork; at most 12
    agents, lines cut at 160 characters, then «N more»), the **unread
    messages** always (`inbox.py` GETs the server's store with the bearer
    and `$SILOS_TURN`; a failed fetch says so in one line and marks
    nothing), and after `/clear` the tasks the console still works with the
    release recipe (at most 3, then «N more»).
    **Always under the cap**: Claude Code keeps a hook's `additionalContext`
    only up to 10,000 characters (beyond it the model gets a file path and a
    2,000-character preview). `compose.py --hook --cap 9500` gives the
    dynamic part its room first and composes the briefing in what is left:
    whole when it fits, else each rule's first line with its detail (recipes,
    formats) inlined while it fits and otherwise named by the file that holds
    it, then whole rules folded to their title + file, last rule first; a last
    guard cuts at a line boundary. `server/test/session-start-cap.test.ts`
    holds it for every combination. The server's own routes (system prompt,
    OpenCode's context file) are uncapped and carry the whole text. Never
    blocks: any failure degrades to less context, exit 0.
- Both commands quote `"${CLAUDE_PLUGIN_ROOT}"` (a path with a space
  exited 127); Silos' own install into `settings.json`
  (`installSilosHooks`, `SILOS_HOOK_ENTRIES`) writes the same matcher and
  timeout with the path shell-quoted (`shell-quote.ts`: a path made only of
  plain characters is already one word and is written bare). An entry
  installed by an older Silos keeps its old shape (`startup|resume|clear`, no
  timeout) while its script exists: it reads _installed_ and the installer
  leaves it alone. Only a _broken_ entry is touched — its command rewritten
  in place and a missing timeout added, its matcher kept.
- **A tool missing** — `session-start.sh` without `python3` prints one
  stderr line and exits 0 with nothing on stdout (no briefing, roster,
  inbox or birth marker). It needs nothing else: the server is asked in
  Python (`plugin/hooks/silos_http.py` — the bearer in a header, never in a
  command line; no proxy for a loopback Silos; a redirect is a failure).
  `pre-cron.sh` allows with one line the same way
  (`plugin-prerequisites.test.ts`, `pre-cron-hook.test.ts`).
- **PreToolUse on CronCreate** (timeout 10 s) — in a Silos agent's session
  (`SILOS_AGENT_ID` or the bearer `SILOS_AGENT_TOKEN` in its environment)
  recurring or durable native crons are denied with the recipe to propose a
  Silos automation (owner-visible state); a one-shot, non-durable self-ping
  passes. In a session a person started by hand (neither variable) only a
  `durable: true` cron is denied, with the automation page, and only where
  a Silos answers `GET $SILOS_API/healthz` within a second; a recurring
  session-scoped cron (a fixed-interval `/loop`) passes. Without python3 it
  allows with one line on stderr. `ScheduleWakeup` (a self-paced `/loop`, session-scoped) is the
  one-shot case and is not gated; `RemoteTrigger` (cloud scheduled tasks on
  claude.ai) is not gated either — a known gap (`plugin/README.md`).

**Skills** (plugin; one source per rule):

- `team-plan` — the ONE source of how an agent handles Silos tasks
  (schema, claim/release, waits, closing). `SKILL.md` is the core — both
  recipes and the conduct, under the 5,000 tokens Claude Code re-attaches
  after a compaction; `reference/*.md` holds formats and every answer, read
  when a step names it.
- `heartbeat` — the heartbeat turn: it decides, it does not work —
  messages, a task left to it, what it considered, sleep.
- `vault-secrets` — credentials only through the Vault, never in the
  transcript.
- `support-inbox` — case files for a support mailbox.
- `silo-author` — writing a silo for the owner: when it is one, the questions
  in order, a manifest that validates, `POST /api/silos/validate` on a draft,
  first records, `POST /api/silos/submissions` (pending until the owner approves);
  the format itself is `docs/standard/authoring.md`.

**Plan** (project file, read by the Plans silo) —
`plans/<slug>.plan.json`. The file is the truth. `plans/tasks.plan.json`
(title `""`) is the project's list, rotated monthly; a named plan closes and
moves to `plans/closed/`. These files are the project's only task list (no
BACKLOG.md, TODO file or Notion base beside them; a one-way mirror is fine),
they live in the main checkout (never edit a worktree's copy) and stay out
of git. A task is said `<project>#t3` (or
`<project>/tasks#t3` when a plan is named like the project) —
`silos/task-ref.ts`, read back by the claim/release API with `<plan>#t3`.
**An id on two tasks of one file** (two conversations each wrote «the next
free id») names neither: the reader leaves both out (`reader.ts repeatedIds` —
any sub-kind whose id is a field, at any depth, counted on the raw list; not
an identity child, whose id is a reference), each with the remark «tasks[i] is
not read: id "t84" is on 2 entries …», so Needs you's «N tasks in <plan> can't
be read» says it with the file. Every verb by key refuses with that why, 409:
the routes through `findTask` (which weighs unread ids beside read ones, so a
task of the same name in another project is never taken for it), the kernel's
writes through `SiloActions.locate`, and again in `writeFile` on the file as
it is at the write. The rotation leaves such tasks, and what they name, where
they are; the stamper judges nothing on that key. Agents edit the file with no
lock, which is why it is detected; Silos' own births (`appendItem`, `newTask`)
judge or assign the id INSIDE the write, against every id of the raw file,
`retired` and the archives (`ownedIds`). An id both live and in `retired` is
no conflict: the live one wins (the rotation's rule). A closed file — a
finished plan or a monthly archive of the list — is held to the same rule and
says it the same way (`plans-closed.ts`): the tasks are read by no one, the old
key answers 409 with the why, Done's line counts them, Needs you has a row per
file (of a closed file's tasks, only for a repeated id — an old shape there is
history), and a rotation never writes over an id its archive has twice.
A plan-shaped file that can't be read AT ALL — live, closed or a monthly
archive; not JSON, not a plan, a link, too large, no permission — has the same
`tasksUnreadable` row with its path and why (`whole`, from the reader's
`unreadable`; a folder that can't be listed says so too), and a key under a
closed one answers 409 with that why.
A closed plan's tasks are in no reading; `plans-closed.ts` reads
`plans/closed/` through the silo's own rules only to resolve old keys and,
for Tasks › Done's Plans strip, to LIST the finished plans — `GET
/api/tasks/closed-plans` (owner-only): key · title · folder · file · mtime
(when it closed) · done/dropped/open/unread counts, newest first, the project's
list's monthly archives left out. Every file of the folder is read, with no
cap: each is parsed once per change, and a question after that costs one
`lstat` per file. Read-only; the web reads it per Plans WS
tick while Done is open (`hooks/useTasks.ts useClosedPlans`).

**Task** — one entry of a plan's `tasks[]`: `owner` (an agent id, `owner`,
or a person), `status`, `dependsOn`, `waitingOn {owner, action, asked?,
options?, binding?}` (binding: see Binding asks), `nextCheckAt`, `due`, `parent`, `conversations`, `notes`.

- **Claim** (`POST /api/tasks/claim`; the curl template, with `<slug>`
  and `<id>` to fill, is `context/recipes/claim.sh`) sets `in_progress` and
  links the conversation in one write — a `blocked` task that still waits
  (a `waitingOn`, a dependency not done) is linked and stays blocked (the
  verb's `keep`); 409 if another live conversation works it.
- **Release** (`POST /api/tasks/release`) lets go; only from `in_progress`
  and when it was the last current conversation, the same write disposes
  the state (`pending` by default; `in_review`, `blocked` or `done` when
  asked). The task's own `releases[]` records it. Leaving an AGENT's task
  `in_review` needs its reviewer named (below): an agent's bearer without
  one gets 409 «name who reviews first» and no mark is written; the owner
  leaving it in review is its reviewer — `waitingOn {owner: 'owner', action:
'review it'}` rides the same write (`appendRelease`) — all of this only
  when the disposition applies. **Done carries evidence**: `evidence`
  (1–2000 characters, else 400) is what proves the work; an AGENT's
  release that would leave its task `done` without it is a 409
  (`EVIDENCE_FIRST`, `silos/actions.ts`) and nothing is written — the
  owner is exempt, and a state kept or a mark already there is never
  judged. With it and the mark written, the same write appends the
  writer's note — «Done — evidence: …» when the task is left done,
  «Evidence: …» otherwise — and the answer says `noted: true`.
- **Drop** (the owner's, or an agent's per team-plan) = `cancelled` + a
  `Dropped:` note: finished, but it resolves no dependency.
- **The owner's gestures on one task** (`POST /api/tasks/act {key, verb,
…}`): `answer {text, asked}` · `approve {text?,
asked}` · `done {state}` · `drop {state, text?}` · `reopen` · `park
{until, day?}` · `resume` · `remove-dependency {dep}` · `hand {to, owner,
state, outside}` (below), each ONE write by
  `siloActions.taskGesture`. The owner's only (the owner's credential, no
  bearer, no `X-Silos-Agent` naming an agent — 403). The mutator reads the
  file and normalizes it INSIDE the write and judges the verb's condition on
  the task there — never on the file's version, so another task of the plan
  written meanwhile refuses nothing — against what the surface painted
  (`asked` for answer/approve: the question, '' when none; `state` for
  done/drop): a different question is 409 «it asks something else now», a
  different open state «it changed — it is <state> now». A verb whose effect
  is already there answers 200 `already: true` and writes nothing (done on
  done, drop on cancelled, reopen on an open task, resume with no check,
  remove-dependency of one it does not have; `answer` has none — no wait is
  409 «it no longer waits on you»). What it writes: `answer` the note, the
  wait out, `in_review` → `pending`, `blocked` → `pending` when nothing else
  holds it (`blockedHolds`); `approve` (an agent's review waiting on the
  owner) «Approved.» or the words + the wait out + `done`; `done`/`drop` the
  state with the wait and the check out (drop's note «Dropped: …»); `reopen`
  `blocked` while something holds it, else `pending`; `park` the check, and
  «Parked until <day>.» only on a task whose owner is no agent (a note would
  wake one); `resume` the check out (+ `pending` when nothing holds a
  blocked one); `remove-dependency` the list without it (+ `pending` the
  same way). Each verb needs the manifest to let the owner every field it
  PUTS; the fields it clears go when the role declares them. Its events are
  its parts': the note's `append-item` first (its exact `at` and digest —
  the owner-note provenance), then one `set-field` per field; a note of a
  verb that CLOSES (approve, drop) carries `closes: true`, which the ledger
  keeps (`OwnerSaid.closes`), the engine seals on the note and
  `ownerNotesOf` leaves out: it neither reopens the task nor wakes a bound
  agent (it reads it on the task next time). The answer is set-field's (the
  record, `nowReady` with each owner's wakes) plus `already` and `holds`
  (what still holds it — the web's «Answered — but it still waits on …»).
  A task rotated out with its month is a 404 in those words. Only for a
  kind declaring `roles.task`: another silo's Needs you rows keep their own
  set-field/note (`web/src/lib/task-drop.ts`). In the web ONE function per
  gesture, `lib/task-gesture.ts act` — the task page, the start page's rows (Needs you
  and Yours to do), Tasks' `d`, ⌘K, the column and the plan viewer — which
  marks the task seen; a refusal is said beside the control that caused it.
- **Give to… — `hand`** (only on the
  task page, beside Drop): `to` is you or an agent IN PLAY whose territory
  holds the plan's project (`bearerMayReadLocation` — an agent without a
  folder never; a person by name never: their task is their file's);
  `GET /api/tasks/mode` lists them (`handTo`). It is no verb of the manifest:
  `owner` stays out of set-field and `hand` is the one writer of it, exempt
  from `writableBy` for that field alone. The guard lives in the ROUTE, judged
  with no await before the write: a current conversation that is not `to`'s
  working it by the claim's rule (`othersOnTask`) → 409 naming it; a Task mode
  turn running or starting on it (`view(key).live`) → 409 naming its
  conversation, or its agent while it has none; «is it `to`'s» is one reader
  (`sessionFacts`). An origin still provisional → 409; an unknown one only
  with `outside: true`, as the page painted it. ONE write: the owner, the note
  «Handed from X to Y.» (the owner's, with its provenance), the current
  conversations that are not `to`'s released, Silos' wait and a wait naming
  `to` out (any other stays, with its ask fact), `in_progress` → `pending`
  unless a conversation of `to` stays current, `in_review` stays while its
  reviewer's wait stays, `blocked` → `pending` when nothing holds it, the next
  check kept. Only after it landed: the blessing (whatever `to`'s control),
  the creation leaving its creator's open count (`Creation.handedAt`), and
  the owner's Give for a bound `to` (`assign` in the answer); a repeat is
  `already`. An ask its previous owner armed keeps its fact; its answer's wake
  says «Y answered what X asked on this task» (`ArmedAsk.by`).
- **New task — `POST /api/tasks/new {folder, plan, title, owner, details?,
session?, give?}`** (the owner's only): the
  project's list made first when `plan` is it, then ONE write
  (`siloActions.newTask`): the id from the RAW file (unreadable tasks and
  rotated ids count), the owner's birth stamp inside the write
  (`initiative.prepareTask` — refused, nothing registered), the details as its
  first note (born with it: a baseline, they wake nobody on a save without
  Give), with `session` that conversation listed and the task in progress;
  the events of its parts, no set-field of a birth. `owner` is you or an agent
  in play whose fence holds `folder`. With `give`: bound → the owner's assign
  (blessed), told → nothing starts, yours → «it is yours». GiveDialog,
  FirstMeeting («new» before the mission goes) and the record page's
  make-task all create through it.
- **The owner's note that reopens**: in the
  note's OWN write, for every door (`siloActions.appendItem` when the owner
  appends to a task's notes): an agent-in-play's task, closed or blocked with
  nothing holding it but Silos' wait, goes `blocked` while something holds it,
  else `pending`, the `unstick` wait out in the same write; never a person's,
  an archived agent's or nobody's. Task mode writes no reopen (its owner-note
  wake carries the note). The two-minute dedupe never swallows a reopening
  note. A note written while the task was open that the agent closes a moment
  later does not reopen it (the wake still goes).
- **Every owner write on a task is the stamper's**:
  `SiloActionsOptions.ownWrite` registers the shape inside the mutator of
  every gesture, note, release, link, set-field and new task of the owner (an
  undo when the write did not land), so an unattended turn that touched the
  same plan never has it reverted as its own. A verdict restores only the
  fields it judged, over the task as it is now (the whole task only when it
  was removed), and an owner steal reverted cancels everyone's turns and
  queued wakes but the restored owner's (`stopTask(key, why, {keep})`).
- **Release with a wait**: the owner's
  release to `blocked` (the owner's only; a bearer sending `wait` is 400) carries
  `wait {owner, action, asked?}` in the same write — bounded like an ask's,
  never Silos' `unstick` prefix, replacing the wait there — only when the
  dispose does leave it blocked; without one, `{owner: 'owner', action:
'unblock it'}` only when nothing else would hold it. «Unlink…» and ⌘K send
  one release.
- **Respond** closes the gate FIRST (its Done judged on the painted `state`,
  no file version), then writes the answer on each waiter (whose note's
  own write reopens it); a note that fails answers `closed: true, missing`
  and the start page's row comes back with it; respond sent again over the done gate
  writes only the missing ones. What an answer IS is one pure choice
  over the painted task (`lib/answer-wait.ts answerKind`): a person's gate
  that agents wait on is `record/respond` («Answer & done» — the notes on
  the waiters, then the gate closed with the owner's Done, an archived agent
  read as an agent), anything else `answer`; on the task page, while the
  task waits on the owner, the note box IS the answer; on an agent's review
  waiting on the owner it is «Send back» beside «Approve» (Needs you too). A
  Vault save that resolves a binding ask answers with the same verb.
- **Assign** (`POST /api/tasks/assign`, the task named by `{key}` or by
  `{plan, task}` like claim and release) and **link**
  (`POST /api/tasks/link`) are explicit, never inferred: the owner's assign
  is a gesture; an agent's bearer starts only ITS OWN task, On its own,
  under its ceiling. What it refuses comes back as `{queued:false, why}`.
- **A conversation's tasks** (`GET /api/sessions/:folder/:id/tasks`,
  `server/src/session-tasks.ts`): the inverse of `conversations[]`, closed
  over the thread, each line with `current` and its plan `file`. The
  header's «Working on» reads it, and so does the column's Plan block: its
  plans are the ones the conversation authored (Write/Edit, or the path
  named in a command) together with the plans of the tasks it is linked
  to, one line per plan file, wherever the plan lives.
- **Continue in a new conversation** (`POST /api/tasks/work
{key, instead}`, owner-only) — the task's own door with `instead` = a
  conversation current on the task: ALWAYS a new conversation of the task's
  agent, briefed from the task (`TaskModeEngine.work`, the same briefing as
  any new one), linked through `ownerLink` FIRST and then `instead`
  released (`appendRelease`, no state asked): with the new thread current
  the release never disposes, so the status is what the link leaves. A
  refused link releases nothing; no running-turn refusal (the old
  conversation keeps its process). The column offers it on the «outgrew its
  work» line: context ≥ half of the window «% context» is measured against
  (`web/src/lib/context.ts knownWindow · pastHalfWindow`; no model or an
  engine without `ui.contextPercent` → no line).

**Not Silos tasks** (the engine's; Silos reads, never converts):

- the **checklist** (TaskCreate/TaskUpdate/TodoWrite) — steps of one
  conversation, read from the transcript into the context column (off on
  5.x models unless `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` — the owner's switch
  in Settings › Engines writes that documented key under `env` in
  settings.json (`writeTodoTools`); Silos never sets it by itself);
- **plan mode's proposal** — `$CLAUDE_CONFIG_DIR/plans/<slug>.md`;
- an **execution document** (an engineering plan executed step by step) —
  wherever the project's planning skill writes it, plus its SDD ledger
  `.superpowers/sdd/<plan>/progress.md` (copied to `~/.silos/executions`);
  one task per task of the document, chained with `dependsOn` in its
  order, each one sitting's worth — a long document runs as N wakes, one
  task each (team-plan `reference/executing-a-document.md`); a short one
  may stay ONE task «Execute …».

**Control** (`server/src/control.ts`) — the ONE
setting that decides whether something happens without the owner:
`Agent.control` «Only when told» (`told`) · «On its own» (`own`), set on the
agent's Now (`ControlSwitch.tsx`). `own` needs a mission AND the territory:
the PATCH answers 409 otherwise, and an `own` whose fence goes
off — or whose mission is gone — operates as `told` (`controlOf`, the one
reader), `agents.json` intact, with a Needs you row; turning the fence back
on brings it back with no gesture. The owner's knobs, written to the
limits store at the agent's place (`limits-store.ts`, below — the agent
PATCH still takes both names): `ownTurnsPerDay`
(the day's ceiling: charged task wakes of class own + runs of its own
recurring work without `acceptedFrom` — never a heartbeat turn, «Run now»
included: its period is its ceiling; never a run of its own work the owner
fired by hand) and `unattendedSpendPerDay` (stored as `ownSpendPerDay`:
its spend cap when the provider prices — heartbeat turns DO add to it),
«Let it continue today» (`ownExemptDay`) lifting both — one count,
`own-turns.ts`, which returns both sums broken down by kind (`starts`:
wakes · self; `spent`: wakes · heartbeat · self). The Needs you row at the
max or the cap says why with that breakdown under its head (`inbox.ts`
`ownCapWhy`: «7 task starts · 3 runs of its own automations. The max keeps
one agent from spending the day by itself.» / «$3.10 task starts · $1.90
heartbeat · $0.40 its automations») and «See today ›» — one door function,
`web/src/lib/usage-door.ts`: Usage, that agent, today. ONE source per row: the head and the breakdown under it
are the same records `own-turns.ts` counts — starts by kind add up to the
count, spend by kind to the money — and Usage's transcript reader is never
consulted for them (it dates and prices a turn its own way); the head says
the count really used («started 8 times … — its max is 5» after the owner
lowers it). Measured says «Started N times today · max C ›» and, apart,
its heartbeat's day by class («Heartbeat: looked twice today» —
`heartbeat-store.ts` `turnsOfDay`, turns that had their turn). Silos' cut of its capability of creating work (`Agent.cut`)
is lifted by the owner («Allow again»). **Every birth is told except the
owner's explicit gesture** — `POST /api/agents` with a mission (owner-only:
no bearer reaches it) is born `own` (proactive when it asks `control:
'proactive'`); a role-pack install, or any other
path that creates an agent, is born `told` (`AgentRegistry.create`
defaults to told) and the owner turns it On its own. The flip to told supersedes its
queued wakes in the same request and answers what still runs (the sheet:
`POST /api/agents/:id/stop`).

**Task mode** (silo, built in) — its producers are DERIVED: every agent On
its own, in play, with a folder (the operator's PATCH of producers is
a 409). Silos wakes the owner agent **in the task's own conversation** on an
EVENT: its dependencies finish (unblocked), its subtasks finish, the owner
writes a note, its `nextCheckAt` passes, it is assigned, or it stalls (one
wake; if that changes nothing Silos marks it blocked with a `waitingOn` up
the chain). The owner's assign and notes are GESTURES: never held by the
ceiling or the throttle, never charged to the agent's day; every other
wake takes its task's CLASS when it is enqueued (`Wake.class`, below), and
the day's caps read the class, never the gesture; an agent's bearer
starts its own task through the same pipe (`POST /api/tasks/assign` with its
turn; 403 another's, 409 when told). The first look at a task is a baseline.
State: `~/.silos/task-mode/state.json`. A told agent's ready task waits for
the owner («Not started · Open with X ›»).
**The live caps** (`turn-slots.ts`): `OWN_TURNS_LIVE` per agent and
`UNATTENDED_TURNS_LIVE_GLOBAL` for the fleet, shared by task wakes and the
resident's agent runs — excess is QUEUED (a due cron stays due, a wake stays
queued), in two classes: an owner's gesture ahead of everything inferred.
A heartbeat's look asks for room with `wouldStart`, a probe that queues
nothing: without room it is skipped `busy` and holds no place in the line; a think queues like everything else.
**Asked or own** (`initiative.ts` `taskWorkClass`, `runWorkClass`) — the
class of every unattended turn. A task is `asked` when its origin
(`plans-origins.json`) is the owner's act, Give, Keep, Keep them all or an
attended conversation, when the owner kept or restored an agent's
creation of it, or when it was created with `signal: task:<key>` of an
asked task (recursively); everything else — a heartbeat's, a round's, its
mission's, unknown — is `own`. A run is `asked` for an automation the
owner (or a role pack) set up, and for the owner's «Run now» on the
agent's own recurring work (that run); its own recurring work and every
heartbeat are `own`. Asked work is never counted by the day's caps.
**Limits by place** (`limits-store.ts`, `<data>/limits.json`, 0600, the
server its only writer — outside every fenced agent's tools; never in a
plan file or `agents.json`, which agents edit). Places: `global`,
`folders` (a project), `agents`, `tasks` (a plans record key),
`automations`. Keys: `turnMinutesAsked` (default none), `turnMinutesOwn`
(30), `turnMinutes` (a task's or an automation's own cap, whatever the
class — the only minutes key those places take), `ownTurnsPerDay` (10),
`ownSpendPerDay` ($5), `shellMinutes` — how long a background command of the
launch may run: no value by default (resolved `null`: the engine's own,
nothing passed), minutes (≥ 1, no ceiling) or `"none"`; every place takes
it, task and automation too. Each launch reads it over its chain
(`ChatDeps.shellMinutes`, `index.ts` `shellMinutesOf`: task / automation ›
agent › project › global for an SDK turn; agent › its project › global for
a console, `ctx.deps.limits`) and the engine's harness turns it into its
own setting: Claude Code's `shellTimeoutEnv`
(`harnesses/claude-code/env.ts`) sets the documented
`BASH_DEFAULT_TIMEOUT_MS` and `BASH_MAX_TIMEOUT_MS` to the value (`"none"`
→ 2147483647 ms, the engine's ceiling) on the SDK turn's env
(`headless.ts`) and the console's (`server-hooks.ts`, both opens). A value
at or under the engine's own 30 min background default passes nothing:
Silos never lowers the engine, and the vars would only move foreground
commands. The same two vars are the engine's foreground default and max:
raising them raises those too. A Vault entry of the same name still wins
(it spreads after). `"none"` is no limit, a key absent follows the wider place. The
narrowest place with a value wins, and every read says where it came from
(`from`: task · automation · agent · project · global · default): a wake
reads task › agent › the task's project › global; a run automation ›
agent › project › global; the day's counts agent › its main project ›
global. A turn whose resolved cap is none gets no timer at all
(`resident/task-turns.ts`, `resident/runs.ts`). A command run's exec is
stopped at its own `run.timeoutMs` (any whole number of ms from 1000, or
`"none"`), or — absent — at the cap its run's class resolves to at its place
(`commandTimeoutOf`: none for an automation the owner set up, 30 min for an
agent's own recurring work); an untimed exec runs until it ends or the
owner's `POST /api/automations/:id/stop` (`cancelLiveRun`, the Undo's too:
the exec's group gets TERM then KILL, the run ends failed «stopped by you»,
no hand-over, no Needs you row). Command runs have no conversation, so they
never register as quiet turns: Stop on the automation's page is how a long
one ends sooner. **Defaults, never ceilings**: every key takes a positive
whole number (minutes, starts), a positive number of dollars, `"none"` or
null — no place caps what the owner sets. `GET /api/limits?agent=&folder=&task=&automation=` → `{ resolved:
{ <key>: { value, from } }, here }` and `PATCH /api/limits { place, set: {
<key>: <value> | null } }` (null follows the wider place) are the
owner's: an agent's bearer gets 403 (`routes/limits.ts`). The read also
returns `wider` — the chain without its narrowest place, what clearing
returns to — and `class` (asked/own) for a task (`Initiative.classOfTask`)
or an automation (`runWorkClass`); an automation's read takes its agent from
the automation, and `PATCH` takes `?agent=&folder=` to resolve over the full
chain. The screens are `web/src/components/limits/`.
**Quiet turns** (`quiet-turns.ts`) — every unattended turn the resident
runs (a wake or a run) registers with its slot's release; the resident's
tick sweeps them against the one work rule (`work-live.ts`
`conversationWorking`). Not working and no open question for
`QUIET_TURN_MS` (10 min) in a row: the turn is quiet, gives its slot back
once — never cancelled — and Needs you shows one `quietTurn` row per
conversation (`inbox.ts quietTurnRows`: Open ›, Stop it, Seen; Seen by
conversation + the moment it went quiet). The row leaves when the turn
works again or ends. Nothing is persisted: a restart ends every turn.
**A fire while the last run lives** (`resident/runs.ts`
`firedWhileRunning`) records one `skipped` run «still running since HH:MM»
per live run and moves the clock — never a silent no-op; a `once` and the
owner's «Run now» still wait. File changes wait too (below).
**Triggers without a clock** (`resident/watchers.ts`):

- _files_ — the paths changed gather until the debounce window closes and go
  in ONE run whose prompt names them all. While the automation can't run (its
  run is alive or waits for a go, no slot, its engine refused) they go on
  gathering and go in one run when it can: as that run ends, or on a tick.
  _Who made a change_: the runs — of any automation, on any engine or none —
  live at the moment the file itself says (its ctime; a deleted file's
  folder's). When one of their conversations counts the path as written in
  that run (`SessionContext.files`, against its count at the start), it is
  that run's; else it may be any of them, so a shell's or a command's write
  needs no other sign. No run live: an outside change, which always fires.
  _Never a loop_ (`judge`): what the automation's own run is known to have
  written is left out; the rest of what changed while it was live makes at
  most ONE follow-up, marked `cause: FOLLOW_UP_CAUSE` (kept through its
  approval and its retry) and said in its prompt; what changes during a
  follow-up makes no run, and one `skipped` row names the paths. A change by
  a run the watching automation had led to (_Chains_, below) never fires it:
  one `skipped` row, as that run ends, names it and the paths. An unrelated run's change fires. A person's edit made during such a
  run can't be told from its shell's: it is in the skip.
  _What was seen_ (`resident/files-seen.ts`): each matching path's time and
  size when its last change was handled, in `<dataDir>/runs/<id>.files.json`.
  The watcher's own first pass (same depth) is compared with it at a start or
  when the watch is rebuilt: what differs goes as one batch, by the same
  rules — runs this process does not remember are read from the history.
  First armed, or armed again after a pause or a new folder or glob, it
  starts from what is there and tells nothing; a folder missing at start says
  nothing of its files. Over `FILES_SEEN_MAX` (20,000) matching paths nothing
  is kept on disk: a log line says so, and only a stop goes untold.
- _conversation · finished_ — a chat turn's end is its `chat-done`; a console
  turn's is `SessionMeta.turnEndedAt`, which every engine's reader says from
  its own transcript (an end, never an interruption or an error). It counts
  only for a conversation a console of Silos is writing (`inConsole`), only
  what ended after the boot's baseline, and never an end its chat already
  told — so a run's own turn, or a process it starts, never fires its trigger.
- _Chains_ (`resident/chain.ts follow`) — whatever fired it, a run carries
  `chain`: the automations whose runs led to it, all the way back, kept
  through its approval, its retry and a restart. A cause Silos attributes to a
  run adds that run's automation and its chain; an automation already in there
  (the calling run's own included) does not fire, and one `skipped` row says
  which run and why. Attributed: a file change (above); a webhook called with
  the run's identity beside the secret — its bearer and its live turn, in
  `x-silos-turn` or the body's `turn`, which never reaches the payload
  (`webhookCaller`) — refused with a 409; a conversation that needs you when
  the question was asked during a run, in that run's conversation
  (`runAsking`). No run's turn end ever fires `finished`, so there is no chain
  to follow there. A webhook called with only its secret, or with an identity
  that is not a live run's, is an outside cause; `cron`, `once`, `period`,
  `watch` and «Run now» start with no chain and are never held by one — a loop
  through them is bounded by the daily budget alone.
  **Schedules** (`cron.ts`): one parser for what fires, what the editor
  previews and what the words say (`cron-summary.ts`). `a/n` runs from `a` to
  the field's maximum. `isValidCron`, the judge of what is saved, is stricter
  than the parser: a step longer than its field or a date that never comes is
  a 400; an expression saved before such a rule still fires as it did.
  **The unattended line** (`task-mode/briefing.ts` `unattendedLine`) — every
  wake's text, just before the disposition, says the turn is unattended and
  the cap resolved for THAT turn («… and is cut at N minutes», or no cut):
  decide what is yours and say it in a note, write what is someone else's
  as a `waitingOn`, end the turn; note what exists before a long step. An
  attended claim, «Work on this» and a heartbeat never carry it. Every
  briefing (wake, claim, Work on this) is capped at `BRIEFING_MAX` (4,000
  chars): over it the OLDEST notes give way and one line says how many were
  left out («N older notes not shown here — read them in the plan»); the
  lines after the notes — where the task lives, the unattended line, the
  disposition — are never cut. The Task
  mode protocol (`docs/standard/reference/task-mode.silo.json`, 0.2.8) asks
  the same: a done with its evidence, and every note saying what was decided
  alone, why, and what it costs if wrong.
  **Rule 1 on screen** (`web/src/lib/give.ts`
  says every word): the owner's gestures say what will happen BEFORE the click
  and the live line says what happened AFTER it. New task is **Give**
  (`GiveDialog.tsx`): «Give to X» (own: create + assign), «Give and open
  console ›» / «Give and open chat ›» (told: create + open), «Add to my list»
  (yours), «Save for later» (the task alone). **Open** goes to the agent's
  console only when it HAS a console in the index (`SessionMeta.console`, the
  transcript's `entrypoint: "cli"`; the first console is always the owner's
  to open by hand) and its engine's console takes the briefing — chat
  otherwise (OpenCode: always chat); the button names the surface. One source
  of those facts: `server/src/open-surface.ts`, carried as `open` on
  `/api/overview` and `hasConsole` on the task door (`GET /api/tasks/mode`);
  the overview also carries `controlNow`, the derived control every web door
  reads, and `archived`: id and name of the agents out of play, listed nowhere,
  so whatever still names one (a task's owner, a message's sender, a key's
  author) says its name — `web/src/lib/agent-name.ts`, the one id → name rule.
  An automation's answers carry its agent's own `agentName` and `agentArchived`
  (`routes/automations.ts`). The task page's composer by control: own «Write to X» · Send (the
  note wakes it); told Send + «Send and open ›» (the note stays, then you go
  in); held «your note waits: …» + «Open ›»; closed «reopens it» (the
  server reopens it in the note's own write — the record page's box says the
  same). A task
  nobody is on: «Start X ›» (own, the assign gesture) or «Open console|chat ›»
  (told). **The live line** (`TaskLive.tsx`): the server's facts —
  `TaskModeEngine.liveOf` (`live` on `GET /api/tasks/mode`: a turn running,
  queued on the agent's cap or the fleet's — `TurnSlots.standing` —, a start
  that did not start, a console holding it) — read with what the WS stream
  says of the running turn (`store.turnPulse`, every `chat-*` event by
  turnId): «Starting X…» → «X is on it · <tool> · <n>s ago» · Stop (`POST
/api/agents/:id/stop {turns}`, its own live turns only) → or «X couldn't
  start: <why>»; «X is running <n> things already — it starts when one ends»
  / «the fleet is running <n> things — X starts when one ends»; «Your console
  is on it · Open ›» (no Stop). **Silos never types into a console** for a
  gesture: Give, Write and Open never call `consoleSendLiteral` (only the
  explicit `POST /api/console/:key/send`, an answer to an open question and
  the `/model` pick do — `server/test/no-typing-into-consoles.test.ts`).
  And even those never press Enter into an open dialog: `consoleSendLiteral`
  is the one guard of every typed prompt — it reads the screen (tmux
  capture-pane) and asks the engine (`HarnessConsole.dialogOnScreen`, Claude
  Code's in `harnesses/claude-code/dialogs.ts`: «❯ n.» choice list + its known
  trust/permission/question/plan words, conservative — an unknown screen
  passes); on a dialog nothing is typed: `/send` answers 409 `{ dialog }`, the
  `/model` pick waits for the next launch. Only `/answer` (digit + Enter,
  `consoleSendKeys`) answers a dialog, on purpose.
  A note counts as the **owner's** only when Silos recorded the owner writing
  it (the kernel's append-item event on that task, `silos/events.jsonl` —
  `task-mode/owner-notes.ts`); a note an agent signs "owner" in the file is an
  agent's. A wake is **charged** (the day's ceiling, the throttle) only when its
  turn starts working (produces output — a turn that ends with nothing, such
  as an API error, never started): a turn refused by a usage limit or failing
  to start puts the wake back in the queue, held until the reset or a retry —
  never «delivered», never the stalled wake that «changed nothing». A start
  that keeps failing is retried with a backoff and, after 5 tries, escalates
  like a stall («Silos could not start X's turn»). An engine Silos refuses
  (outdated, missing) holds every unattended turn — task wakes, automation
  beats (they stay due and run once) —
  spending nothing; the one engine row in Needs you says it. Silos signs its
  own notes and messages `Silos` (`system-author.ts`), never the agent id
  `silos`. An escalation hop goes to an agent only when it is On its own,
  its next heartbeat falls in the window, and it is of the subject's project
  (the task's, the routed row's record location — `project-scope.ts
ofLocation`; a reporting line never widens the wall); otherwise up the
  chain, and at the end the owner. The chain walks only live edges: both
  ends in play and sharing a project (`relations.ts` — an edge whose ends
  drifted apart is kept, marked `apart`, out of every chain). A hop to an agent arms the same ask fact an agent's
  ask arms (below: `asked: ''`, Silos' own
  `unstick <ref>` action, its wait and `blocked` in one write the stamper
  expects): the hop sees it in its start briefing and its heartbeat packet
  instead of a message, and its answer (`POST /api/tasks/ask/answer`) takes the
  wait off the task — the case closes.

**The free period** (`server/src/period.ts` — pure, the
web imports the same file): `{ every, unit: minutes|hours|days|weeks, at?,
day?, between?, since? }`. Its 400s carry the prefix of where it lives
(`heartbeat.period.` / `trigger.period.`); floors `HEARTBEAT_PERIOD_MIN` (5
min) and `AUTOMATION_PERIOD_MIN` (1 min). The server stamps `since` (moved
only when unit or every change) and, on minutes/hours with no `at`, the
agent's staggered minute from the band's start. Slots are local wall time:
a minutes/hours cycle starts daily at `at`, its last slot dropped when less
than half an interval before the next `at`, slots outside `between` don't
exist; days count from `since`, weeks from the Monday of `since`'s week; a
missing hour fires at the first valid minute, a repeated one once.
`nextSlot` · `slotsPerDay` · `inWindow` · `periodWords` («every 3 hours from
08:22 · 08:00–20:00»). Its clock is NEVER cron's (nothing piles up, at most
one slot due): an owner's automation moves to `nextSlot(now)` only when a
run STARTS (`executeRun`'s `onDispatch`) — due stays due while it can't
start, survives a restart, and at boot follows cron's recovery rule; a
heartbeat moves at every slot, run or skipped, and recovers nothing at boot.
An owner's create with a period is born with `maxRunsPerDay = max(24,
slotsPerDay)`; a proposal keeps 24 and its sheet says «≈ n runs a day,
outside X's daily max». Cron stays, as the advanced form.

**Heartbeat** = when an
agent On its own looks and thinks:

- `Agent.heartbeat` — `{ period | null, sleepUntil?, sleepWhy? }`; the field
  absent is the default (every Monday at `09:<hash(id) % 60>`), `null` is
  never, and any shape `heartbeatOf` does not recognise reads `period: null` — never a beat from data Silos does not
  understand; `sleepUntil` the agent sets from its heartbeat;
- the automation `heartbeat-<agent>` (`origin: 'heartbeat'`, `heartbeat.ts`)
  — derived by `reconcile` on every tick and every PATCH: trigger `{ kind:
'period' }`, `keepAlive: false` (an account at its limit waits for the
  next slot), NO budget (`maxRunsPerDay` never consulted: its period is its
  ceiling); its shape is refused on PATCH/DELETE/pause with the door that
  works (the agent's page) — and a bearer naming its `trigger` or `runsOn`
  gets a 403; hooks off FIXED, no `runsOn` (the provider resolves at send
  time); a heartbeat never resumes a session a restart cut;
- the fire (`resident/heartbeat.ts`), zero tokens until a turn is worth it:
  kind (think when the period is a week or more, or no think had its
  turn in 7 d − 1 h and none was tried today; else a round if proactive —
  see Proactive below — else look), its band
  re-checked, then skips in their words — `sleeping`, `engine` (one row a
  local day, then silence), `busy` (a look; a think waits — its own previous
  run alive says «its runs take longer than its period»), `spend`,
  `account`, `empty` — never the day's ceiling. A skip's instant (a sleep's
  end, an account's reset; and the Run-now 409's) rides apart as `until`
  (ISO): the words stop before it and the web says it in local time; the packet «since the last
  time» (`heartbeat-packet.ts`: a delta with keys, suppressed by what it
  considered); a think skipped by spend, account or engine, or failed, is
  re-armed after midnight (inside its band), once;
- its state (`heartbeat-store.ts`, `heartbeats/<id>/state.json`): the last
  turn (the packet's `since`), the last think, the think pending to re-arm,
  the re-arm of the day, today's counts and the engine refusal said —
  written as each heartbeat run is written (`ResidentCore.appendRun`), never
  re-derived from the run history on a tick. In ORDER: a row of an older
  day never resets today's counters (a round closed after midnight counts
  on its start's day), and only the newest think decides what is pending
  (`thinkNotedAt` — an older think's audit re-write never re-arms it);
- a run is found BY ITS ID (`AutomationsStore.runById`/`openRuns`, an index
  warmed with the latest-run cache): its terminal row, its sessionKey, its
  audit, «busy», shutdown and run-cause read the run by id or by the open
  runs, never as «the last line» — a skip row written while a round is in
  flight changes nothing of the round's sealed regime or cause, and a
  re-write of an older run never becomes «the latest». At boot EVERY
  `running` row with no live turn closes interrupted and is audited by its
  own seal (`Schedule.reconcileStaleRuns`);
- the prompt (`heartbeat-prompt.ts`) per engine (the tools line says what
  that engine's heartbeat really blocks: `HarnessTraits.heartbeatBlocks`)
  and per stage (`HEARTBEAT_STAGE` — the complete variant: create
  ONE thing from the mission in a think, propose apart, the plan-file path);
- the turn: Claude `disallowedTools` (CronCreate, WebFetch, WebSearch,
  Agent, Task, AskUserQuestion, Workflow, RemoteTrigger, ScheduleWakeup,
  SendMessage, and the skills `schedule`/`loop` by name), no MCP (`strictMcpConfig` + no servers),
  `maxTurns` 30; OpenCode `tools`/`permission` deny webfetch/websearch/task
  (trusted only after `scripts/opencode-heartbeat-smoke.sh`); the agent
  records what it considered (`POST …/considered` →
  `heartbeats/<id>/considered.jsonl`) and may sleep, both only from a
  heartbeat turn (its `SILOS_TURN` class);
- the audit (`heartbeat-audit.ts`) of EVERY unattended run and wake at its
  end — and of a turn a restart interrupted, at boot: `readOutside`, memory
  and config edits, and the USE of the owner's credential, which cuts.
  `claude`/`opencode` count as network only in command position (`cat
CLAUDE.md` is a read); memory counts only what a command WRITES; a
  session it cannot read is `transcript unreadable` — tainted, with its
  Needs you row (fail closed): a run's hangs from its automation, a Task
  mode turn's from its TASK (the task's newest audited turn in
  `task-mode/state.json`, ref + session). Known limitation: a NEW headless OpenCode
  run gets no `SILOS_SESSION_ID` (only a resume does), so a `claude -p` /
  `opencode run` launched from an OpenCode heartbeat's shell leaves a birth
  marker with `parent: null` and its own calls are not followed — the
  launch itself still marks the run (`Bash: opencode`, tainted);
  «Run now» (`POST …/heartbeat/run-now`) is the owner's gesture (cause
  `manual`, a think, outside its band and its sleep), held by the spend cap,
  the account and its margin (a 409) — never by the ceiling, which does not count it; its cost adds to the day's spend like any heartbeat.
  The page's Heartbeat row says the period's words with «change», which opens
  the period editor (`web/src/components/PeriodEditor.tsx`, also the
  automation editor's first schedule field, «or a cron expression ›» under
  it): «Every [n] [unit]», «on»/«at»/«only between», «Never» on a heartbeat,
  a 24-hour ruler of its slots and the consequence in words. `CronCreate` and `RemoteTrigger`
  are withheld from every unattended turn of Claude, heartbeat or not —
  both schedule standing work the owner cannot see.

**Proactive** = «On its own» plus a setting, never
a third `control`: `Agent.proactive = { perDay, tools }` (1 or more — no ceiling —, default 5;
tools default on), written ONLY by the owner's PATCH (an agent bearer never
patches an agent), its 409s judged on the state the PATCH leaves (own, a
period, a period under 7 days), cleared by «Only when told» in the same
write (`AgentRegistry.update`, whoever writes `control: 'told'`). The ONE
reader is `control.ts proactiveOf(agent, fenceOn)`: own (derived) ∧ a valid
setting ∧ a period ∧ no `Agent.cut`; `positionOf` gives the switch's three
positions (rosters carry `positionNow`). The fire (`resident/heartbeat.ts`):

- kind — think as for any heartbeat; otherwise `round` when proactive, else look; a
  proactive think is a round with the weekly header;
- the regime is SEALED at start on `run.heartbeat = { kind, tools, perDay }`
  and on the live turn (`LiveTurn.regime`): the engine's options, the judge
  and the audit read it there, never from the agent (a mode changed
  mid-round, or a restart, changes nothing — `runVerdictOf` taints only a
  run sealed `tools: false`);
- the order: the plan reading is ASKED for (`planUsage.get`) BEFORE
  the run's lock — a second fire meanwhile is a no-op — then, at once:
  sleep · engine · busy (look and round skip; a think waits) · spend ·
  `share` (a round past half the day's cap; «Let it continue today» lifts
  it) · `account` (the limit of the account the turn RUNS ON — a window at 100 %
  with no reset said is at its limit too, `proactive.ts limitOf`: it goes
  at its next slot) · `headroom`
  (round and think on a provider that does not price: any window ≥ 85 % of
  a reading ≤ 15 min old by its hour; no fresh reading fails CLOSED except
  the earliest slot OF TODAY — one carried over from a previous day is
  not; a provider with no price and no reading — an engine's own login —
  at most 12 round/think turns a day) · `empty`
  (look) / `quota` (round, the day's count spent and nothing new). The
  account is resolved exactly as `ChatService.send` will
  (`ChatService.unattendedTurnProvider`: runsOn, the install's switch, the
  fallback — `turn-account.ts turnAccountOf`; a Claude account is
  «readable» only when the agent's engine runs Claude accounts — the
  harness contract's `providers.kinds` — so an engine on its own login gets
  no reading and the unmeasured cap); the re-armed think uses it too and
  re-arms on spend/account/headroom/engine/failure; a skipped round never.
  «Run now» (`Resident.runNowManual`, async) passes spend, account and the
  margin — at the margin a 409, without a fresh reading it runs;
- the turn (Claude `headless.ts unattendedSdkOptions`): with `tools` —
  skills, connectors, the web, `maxTurns` 60; without — the heartbeat's
  options, 30. ALWAYS: hooks off, `Agent`/`Task`/`AskUserQuestion`/
  `CronCreate` and the scheduling skills `Skill(schedule)`/`Skill(loop)`
  disallowed, and with them the engine's other ways to delegate or
  schedule (`Workflow`, `RemoteTrigger`, `ScheduleWakeup`, `SendMessage`).
  `scripts/smoke-heartbeat-vetoes.mts` measured it on a real claude: the name vetoes hold; a skill with `context: fork` DOES run
  in its own context — no documented mechanism withholds the fork — but one
  level deep and under the same vetoes (said on the Proactive sheet as residue). OpenCode: with tools, its runs' regime with `task` denied;
  without, its heartbeat deny. And EVERY unattended turn of Claude (rounds,
  wakes, runs) carries the settings files it does not read in its
  flag-tier settings (`harnesses/claude-code/local-holds.ts`) — a heartbeat
  only what they switch off (see «Unattended turns load what the screen
  says, and never more»);
- the prompt (`heartbeat-prompt.ts roundPrompt`), its packet plus two STATE
  blocks that are no signal (`proactive.ts`): «Yours, open» (its open tasks
  with root `mission`) and «Yours, undone» (owner undo, Silos' taint undo,
  the owner's Drop — only when Silos recorded it: `task-cancellations.ts`
  reads the kernel's `set-field … → cancelled` by `owner` — else withdrawn;
  30 days from the cancellation when the plans journal dates it, else from
  the creation; never a refusal); 60 considered lines
  (`CONSIDERED_PROMPT_ROUND`; the file keeps 2000).
  The judge (`plans-provenance.ts judgeCreation`, API and file alike):
  every own creation stores its `root` (`'mission'` for signal mission, or a
  `task:`/`message:` whose root is — `Initiative.rootOf`; a message carries
  the root of the turn it was sent from, `messages.ts root`, stamped by the
  server: round/think ⇒ mission, look none, wake its task's, run its
  automation's creation's). Under a proactive regime (the sealed one; in a
  wake or run, `proactiveOf` now) a mission-rooted creation spends `perDay`
  (429 in its words — a wake's own), counts in `PROACTIVE_OPEN_MAX` (10)
  open, is never a literal duplicate of an open or undone one (409, the whole
  ledger), and on a round is ITS task (403 another owner, 400 a wait); a
  message of its own is no signal (403). By file the reader cancels with the
  same phrase. Editing an EXISTING task holds the same: a mission task the
  owner dropped (`ownerDrop`, Silos' record of the Drop) that its creator
  reopens is a resurrection — cancelled again and cut, as an undone one; its
  own done/cancelled one reopened from a proactive turn is a creation of that
  day (`Creation.reopenedAt`, counted by `madeFromMissionToday`; over the
  count or the open cap it goes back to what it was, with the API's words).
  A bearer has no reopen by API (claim and assign refuse a closed task;
  set-field is the owner's). Its own recurring work: with tools proposed only (403);
  without, `SELF_RECURRENT_PER_WEEK` apart from the day's count — never in
  the day's count nor the open cap. The audit
  (`initiative.ts afterAudit`, `resident/runs.ts`) reads `tools`: false —
  taint undoes and cuts; true — marks creations, proposals,
  messages, notes and the considered lines, never undoes or cuts, and bounds a
  sleep asked after reading outside to 3 days; the owner's credential cuts in
  both. What the agent page reads: `GET /api/agents/:id/heartbeat` → `proactive`
  (`index.ts proactiveViewOf`: position, setting, effective, why off, today's
  count/open, rounds a day, what holds it, the connectors a round would have),
  `skips` (today's, with their cause), `last.cause`/`last.tools`, `beats.rounds`,
  `lastTurn` (the last fire that took a turn, said apart from a later skip)
  and `staggerMinute`; what a run created is counted from the ledger
  (`initiative.createdOfRun`), the run's own record carrying no list.

**The proactive screen** — web only; words and
gestures in ONE module, `web/src/lib/proactive.ts`. `ControlSwitch` draws the
ladder [Only when told] [On its own] [Proactive] — three steps, the filled one is the
position the OWNER chose (`shownPosition`: stored `control` + `proactive`);
the markers (sidebar `MovesGlyphs`, Map › Org) read the server's derived
`positionNow` (`useAgentPositions`). Each touch's PATCH is `switchGesture`:
Proactive opens `ProactiveSheet` («Make X proactive»; on a task's page,
compact, a door to the agent's page), On its own from Proactive sends
`proactive: null`, Only when told sends the control (today's sheet).
The sheet sends `sheetBody` — period, `{perDay, tools}`, and `control:
'own'` from told so own's 409s come back with their doors. Its «≈ n rounds
a day, from HH:MM» and the period editor's ruler and consequence are
`stampPeriod` + `slotsPerDay` over the agent's `staggerMinute` (the period
the server will keep), never a reckoning of the screen. Rows: Heartbeat
(`heartbeatLines`: last turn · a later skip in the page's voice,
`skipRowWords` · Next), Proactive (count today, tools, or «Rounds are off ·
Allow again» on `off: 'cut'`); Measured adds «Heartbeat: n rounds today»
(`initiative.ts heartbeatDayLine`); Decided/Since mark « — after reading
<tool>» (`decidedRow`); Automations lists each beat «X's heartbeat · <period
words> · Run now» (`POST …/heartbeat/run-now`). e2e: `proactive.spec.ts` on
the stub claude (its round creates a task through the API; the undone one
is refused by the duplicate rule).

**Conversation prefs follow the thread** (`conversation-prefs.ts`) — the
conversation level of the cascade (provider/model/effort/permissionMode/
outputStyle pins) is keyed by CONVERSATION, not by session file: the store
resolves every `(folder, sessionId)` through the thread root
(`resolveWith`, wired in buildServer over `threadRootKey` — the same
resolver conversation files use), so a console's `/clear` rotation, a
resume and a same-project branch read and write ONE entry, and an unpin
made after a `/clear` reaches the pin made before it. The live push
(`PATCH …/prefs` → `pushPin`) finds the thread's console the same way:
`keyOfNativeId`, else `consoleKeyFor` over the ancestry against tmux's own
listing — before this, a provider pick on a rotated console answered
nothing and the console silently kept the old account.

**What a launch runs on** (`runs-on.ts resolveRunsOn`; `ChatService.runsOnFor`,
`consoleRunsOn`) — provider and model are resolved together, by one function,
for every engine and every launch: chat turns, consoles, runs, wakes, resends
and a model pushed to a live console. A model belongs to the provider stored
at its own level of the cascade (turn › conversation › agent), else the
nearest level below, and is launched only there or on a provider that runs it
too: a key that lists it, another login of the same engine, the same engine
provider id. Otherwise the next level's pair is tried, then the key's first
listed model, then none (the engine's default). So a deleted provider takes
its model with it, a model its key no longer lists is dropped, and a fallback
or the unattended switch never inherits the model of the provider it stands
in for. An engine that would start on another login when given no model
refuses the launch instead (`modelToLaunch`: OpenCode, Pi). The dropped
choice is the resolver's `lost`: session detail, `/api/overview` agents and
the prefs PATCH carry it as `lostChoice`, and the column's «Can't run · …»
(web `cannotRun`) words that answer without working out its own. Its `refusal`
is why that provider can run nothing at all (below); reading what a console
already runs on (`consoleReading`) refuses nothing.

**A provider with no key runs nothing** (`providers-store.ts`
`providerRefusal`). A key belongs to the endpoint it was pasted for:
`PATCH /api/providers/:id` with a new `baseUrl` (or `providerId`) and no
`apiKey` clears it, the answer carries `apiKey: ''`, and Settings and «Run on…»
ask for it again. Until then ChatService refuses, on every engine and before
anything launches, a turn (the `runsOn` hook) and a console
(`consoleRunsOn`) with «provider <label> has no key — paste it again…»;
«Check now» refuses the same way, and a fallback chain skips it. A console
already running is reattached as it is.

**The unattended provider** (`platform-settings.ts`) —
`~/.silos/settings.json` (0600, restore seal) holds `unattendedProvider`: a
provider id, or `null` = each agent's own account. Settings › Engines › Unattended
turns, «Unattended turns run on» (`GET/PATCH /api/settings`, owner only; 400 «no
such provider», or «<provider> runs on none of your agents' engines» when no
engine in use can run it). `ChatService.send` applies it to every
`unattended` turn that names no provider of its own — an automation's
`runsOn.provider` wins — and is not the owner's own chat resent at its
reset (class `chat`): it rides as the TURN level of the cascade, so both
engines honor it and the agent's `fallback` chain applies to the effective
provider; a model the turn names without a provider rides along only if that
provider runs it. Per engine: an agent whose engine cannot run it (or an id that
no longer exists) keeps its own cascade, and Settings names those engines.
The conversation's column says «on <provider> · unattended setting» for the
last unattended turn the switch placed (session detail `unattendedOn`,
in memory). **The spend cap counts money only**: ChatService stamps every
turn's `chat-done` with `priced` (`providerPrices`: an API key —
anthropic-compatible or an engine key — prices; a Claude account or an
engine's own login is a plan), runs and wakes keep it, and `own-turns.ts`
sums `costUsd` (and counts «unpriced») only for turns not recorded
`priced: false`; the ceiling still counts every start it covers. The accept sheet's
brake words (`proposals-view.ts`) follow the same resolution.

**Automations** (Silos, `/automation/:id`) — the durable scheduler: agent
turns or plain commands without Claude, with history and an outcome per
run. Native cron only for one-shot self-pings. Every agent automation with
a folder runs with `projectSettings` (its folder's skills load; hooks stay
off). An agent's bearer creates (`POST /api/automations`, a template's
`use`) ONLY from its heartbeat's think turn (the turn token):
validated «self» (`automations-validate.ts validateSelfAutomation`: a cron
whose next 3 fires are ≥ 7 d − 1 h apart, a prompt never a command, no
`runsOn`/`inheritHooks`/`keepAlive`/`thread` in the body; Silos forces
`maxRunsPerDay: 1`, `approval: false`), judged by the ledger
(`Initiative.judgeAutomation`: the cut, a signal, `SELF_RECURRENT_MAX`,
then `judgeCreation`'s weekly initiative and `INITIATIVES_OPEN_MAX` — shared
with tasks), stamped `origin:'self'`, `createdBy`, `createdIn {run,
session}`, `signal`, `missionLine` and entered in `creations.json`; a
refusal enters as `rejected`, never a cut. Any other turn — attended
included — gets the 403 of its control's row (`control.ts
selfRecurringRefusal`) and proposes instead. On its own recurring work a
bearer's PATCH is an allow-list — only `paused: true`, registered
(`action:'paused'`); unpausing and every other field are the owner's — and
its DELETE (turn in `x-silos-turn`) withdraws it to
`~/.silos/trash/automations/` (`action:'withdrew'`, the owner's Restore ›).
The owner's DELETE moves it to the same trash (`{ok, trashed}`); the same
restore route is the «Undo» after «Clear ended».
**An archived agent's automations wait** (`ResidentCore.archivedWhy`):
derived from the roster on every fire, never written on the automation, so
restoring the agent brings each back as it was. No trigger fires them, no run
is recorded; «Run now», a webhook and an approval answer 409 with the reason,
and the web says «archived». A recurring clock passes its slots unsaid; a
`once` still due and a run waiting for its reset stay due.
**A watch's check** (`resident/schedule.ts boundedCheck`) — a command, a url
or a path, no LLM: at most one in flight per automation (a tick that finds one
does nothing) and a total deadline — 30 min for a command, 2 min for a url
(redirects and body included, `net-guard.ts FETCH_DEADLINE_MS`) or a path — and
2 MB of output or answer. A command leads its own process group, killed by PID
at the deadline, over the cap or when the server stops. A check that fails
(deadline, cap, a refused or broken connection) has no exit code and no text:
`nonzero`, `zero` and `matches` don't fire on it, `changed` does, once, as on
any other change. The history says it — a `skipped` row «the check failed:
…», once while the same failure repeats. A check belongs to the definition it
was started for: when the trigger changes, the automation is paused or deleted
or its agent is archived — whichever door did it (`AutomationsStore.onChange`,
`AgentRegistry.onChange`) — it is cancelled at once (`dropStaleChecks`: the
command's group killed, the fetch aborted), records nothing, and its place is
free for the new definition. What its checks remember belongs to it too: a
write that changes the trigger drops `lastFingerprint` and `lastCheckFailure`
(`AutomationsStore.update`, so every door does), and the new definition's first
check is a baseline — `changed` can't fire against the old one's output, and a
failure is said even in the words the old one's had. An edit that leaves the
trigger as it was leaves the check and its memory alone.
Three states are kept apart (`resident/schedule.ts`, `resident/core.ts`):

- _paused_ — an explicit switch, a person's or `autoPaused`
  (`automations-types.ts ownerPaused`);
- _spent_ — a `once` whose slot reached its end: `spent: true`, written with
  `paused: true` so nothing fires it. `settleOnce` reads it from the slot's
  newest run that was not skipped (any run from its `at` on): ok or failed →
  spent; cut by a restart → still due; waiting for approval or a reset →
  that run carries it on;
- _a run waiting for a reset_ (`waiting_reset`) — it drives its own retry
  (`AutomationsStore.waitingRuns`, `Schedule.retryWaiting`): at its
  `retryAt`, with its own `promptOverride` and `cause`, never asking for
  approval again, whether or not its automation is spent and whatever ran
  since. One retry per tick, oldest first; `retriedBy` names the run that
  took it up (its retry, or — for a run of the plain prompt — a newer one);
  if that run is skipped at the last moment or cut by a restart, it waits
  again (`waitAgain`).
  While one waits, the automation's clock does not fire beside it. Only a
  pause holds it.
  A skip never consumes a `once` or a retry (territory off, daily budget,
  ceiling, spend cap, conversation open in a terminal): it stays due, the
  reason written once, and runs when the cause clears. A slot is lost only when
  no run can come of it — missed by more than 6 h with nothing run or held in
  it, or cut by restarts `CRASH_LOOP_CAP` times: a `skipped` run with
  `slotLost`, and a row in Needs you. The owner's Skip ends the slot with no
  row. Needs you says (`inbox.ts`): a failed or lost `once` at once
  (`failedRunRow`, Seen by run id), a retry held by a pause once its time comes
  or one nothing took up (`retryRow`, Seen under its own `retry` kind).
  A `once` parked before `spent` existed is read as spent at load
  (`parkedBeforeSpent`), and a waiting run without `retryAt` waits only while
  it is its automation's newest.

**Proposals** (Silos, `server/src/proposals.ts` + `routes/proposals.ts`) — what an agent proposes and only the owner
decides: `POST /api/proposals` `{ kind: automation | skill | mission,
reason, input, turn }` by bearer, for itself; `~/.silos/proposals.json`
(restore-sealed). The server stamps `run` from the turn token (never the
body) and `inputHash` (every accept re-verifies it: 409 «it changed since
it was proposed…»); at most `PROPOSALS_PENDING_MAX` (3) pending per agent —
outside the weekly initiative; the resident expires a pending one at 14 d
(`decidedBy:'silos'`), and the agent hears every outcome in its packet's
`decided`. Accept (owner): an automation goes through the SAME create path,
stamped `createdBy`/`origin:'self'`/`acceptedFrom` (the owner's later edit
of its trigger/prompt/run makes it the owner's) and `proposedIn` — the
proposal's server-stamped `session`, also on a «Review ›» create, kept
through that edit. The column's «this conversation» radius
(`web/src/lib/automations.ts automationsInScope`) counts an automation
whose `proposedIn` or `createdIn.session` is the open conversation as its
own (authorship, beside the run that produced it and the keep thread it
lives in); a `run.command` one, one
that crosses the proposer's projects (`crosses`, stamped at registration by
`proposals-view.ts automationCrossing` and the route's `http` check — said
first on its card) and every mission are «Review ›» only (409 on accept).
**Trust** (`agent.trustProposals: true`, absent = off): set only by the
owner's `PATCH /api/agents/:id` (a bearer is refused there by
`agent-authz.ts` and again by the route; a birth strips it; role packs
write only their own fields; an odd stored value is dropped on load). When
a trusted agent's `POST /api/proposals` registers anything but a «Review ›»
one (`reviewOnly`: a mission or a crossing), the route runs the same
`acceptOne` the owner's accept runs, `decidedBy:'trust'` — a passed `once`
with `run` («Approve and run»), any other trigger armed; a command needs no
card hash (the owner gave that up). The 201 carries the accept's body plus
`applied` (never a webhook's secret: that stays the owner's); an accept
that fails leaves it pending. Needs you lists only
pending ones; the column (`ProposalsBlock`) draws a trusted one as one line.
A `run.command` one (or a `watch` whose check is a command) is accepted
only with the `inputHash` of the card that painted it: its view carries
`words.command` (the argv line whole via `argvLine`, the argv, cwd or the
agent's folder, the time limit — own / none / its place's — onFailure,
okCodes, a watch's check command) and the column card and the Needs you row
offer «Approve» / «Approve and run» only once that sheet is painted; an
accept without the hash is 409 (`COMMAND_REVIEW_ERROR`), a different hash
409 (`CHANGED_ERROR`). `run: true` in the accept body creates it, then
calls the same `resident.runNowManual` as `POST /api/automations/:id/run-now`
(via `AutomationCreateApi.runNow`): the 201 carries `run: { started }`
(or `started: false` + the run-now refusal — it is accepted either way).
An agent's own automation (`origin: 'self'`) waits while its territory is
off — a skipped run, «its own automation waits for it» (`resident/runs.ts`) —
unless it is a command run with `onFailure: 'inbox'`: no turn of the agent
stands behind it, and the fence limits an agent's tools, never an approved
argv, so waiting would protect nothing.
A command run that fails with `onFailure: 'agent'` hands over to ONE agent
turn inside the same run: the automation's prompt, the command, how it
failed, the last 40 lines of its redacted log — and a line telling it to
check that nothing else is already running the command before it runs it
again (the conversation that set the automation up may be retrying it:
two runs of the same work at once is the failure).
A `once` whose `at` already passed (`oncePassed`) is created `paused` and `spent`
with no `nextRunAt` — else the scheduler would fire it at the next tick, a
run nobody chose — and the 201 says so (`oncePassed`: kept paused, or runs
now with `run: true`); the card says it before the touch
(`words.oncePassed`). The editor a «Review ›» opens
carries the proposal id and its save resolves it (`edited and saved by the
owner`). A skill lives in `$SILOS_AGENT_STATE/proposed/<name>/` (outside
the plugin): its accept renames the tree into `~/.silos/skill-staging/`
FIRST (fenced from agents), validates what was moved (slug, real dir, no
link/hardlink/device inside, containment, collision, `contentHash`), gives
it back to `proposed/` on any failure, else renames it into
`plugin/skills/<name>` (+ manifest) — it loads at the next conversation.
A CHANGE to a skill a project has is the same proposal with
`input.folder` (`skill-accept.ts`): exactly one of the proposer's own
declared folders (403 else), a skill that folder has (404), never one of
Silos' plugin skills (their copies follow Silos) nor a no-op (400). The
project's copy is hashed at propose (`baseHash`); the sheet marks each file
new/changed/same plus `removed` (`skillChangeFiles`) and
`GET /api/proposals/:id/file` answers a changed file with its line diff
(`lineDiff`). The accept stages and validates the proposed tree the same
way, re-checks the folder is still the agent's and the project's copy still
hashes to `baseHash` (409 «the project's skill changed since it was
proposed»), moves that copy to `~/.silos/trash/skills/` and the staged tree
into `<folder>/.claude/skills/<name>`. This is the door behind the fence's
`Edit(<folder>/.claude/skills/**)` deny (`territory.ts TERRITORY_DENIED`);
every conversation is told it in the briefing (`briefing.d/base.md`).
Every proposal is stamped with `session` — the session id of the turn it
came from, read from the turn token like `run`, never from the body.
`GET /api/proposals?conversation=<session id>` (owner) answers the ones of
that conversation, matched by thread (`task-threads.ts makeThreadIdOf`, so
a continuation still finds them); the conversation column's «Proposed here»
(`ContextColumn.tsx ProposalsBlock`) reads it, refetched as the transcript
moves, and decides through the same accept/dismiss routes and the same
sheet (`ProposalDetail`) as Needs you.
the start page's rows carry the server's words (`proposals-view.ts`: the brake of the
effective provider, «it starts when X's territory is on», «written after
reading the web») and fold per agent past `AGENT_INBOX_BUDGET`. The
end-of-turn audit's hooks are `restampRun`, `dismissTainted`, `byRun`.

**The trash door** (Silos, `server/src/trash-door.ts` + `routes/trash.ts`,
silos#t53) — an agent ASKS, the server moves. `POST /api/trash {path,
reason, turn}`, bearer only (the owner's credential → 403 «only an agent
asks»). The verdict is the fence's own computation, never a second list:
`territory.ts fenceRules` is `fenceFor` without its null gate, every rule
tagged with its class where it is pushed (`projects`, `above`,
`credentials`, `silos`, `engine`, `agents`, `conduct`, `notes`, `private`,
`shell` — the tags never reach an engine), and the adapter's `doorView`
reads it with `on: true` for any asker, plus every engine store of every
known folder, `secretFiles`, `ownDirs` and `Harness.extraDenies` (what a
launch denies on top of the overlay — OpenCode's `opencode.json[c]` and
`.opencode/` anywhere; its launch reads the same list). `ruleHits` reads a
rule the widest way either engine does (`*` crosses `/`, case and Unicode
folded) and «or anything below it» (a rule whose literal directory part is
at or below the path), each rule and place in two spellings (as written,
and with its literal prefix resolved by the disk). The verdict, first match
wins, on L (the path as asked, lexically normalised — judged on its string
before any disk read) and on C (canonical, from the walk), the stricter
standing: not at or below home nor any territory → never; equal to or an
ancestor of home, any agent's territory (archived included), the Projects
folder, a mount point, the data dir, the engine's config dir or the
checkout → never; inside the data dir → never; a rule of class
`credentials|silos|engine|agents|conduct|above` → never; at, below or
above an engine store, a secret file, inside an engine's own dir → never;
a `.git` segment, a worktree root (a `.git` FILE), a submodule, a folder
holding a listed worktree → never, with the git command to use; inside the
checkout and not the asker's own → never; `projects` (by the registry,
not by emitted rules), `notes` or `private` → ask; strictly inside one of
the asker's territories with no rule hitting it or anything below → own;
else ask. The owner's desk (`master`) in a chat or console turn moves what
anyone else would ask for, except a private path (it always waits for the
click); `never` binds it in full. `own` → moved now: a manifest row
(`trash-files.json`, restore-sealed, rows `moving → moved`, two inode pairs:
the item's and, during a directory's restore, the placeholder's) is written
BEFORE the move, then one pinned `rename` into
`<data>/trash/files/<UTC stamp>-<8 hex>/<name>` (`safe-file.ts pin`: the
parent opened `O_DIRECTORY|O_NOFOLLOW` and reached as `/proc/self/fd/N`;
re-checked after the one await — the process scan of a directory — and the
arrival's inode checked after the rename; anything else → sent back).
`ask` → a proposal of kind `trash` (a stored kind, never a creatable one:
`POST /api/proposals` still refuses it); trust never applies it; what the
server resolved (`c`, type, `dev`, `ino`) lives in `trash-requests.json`
(restore-sealed), never in `proposals.json`. **Nothing of a closed place is
read on an agent's request** (closed = another project, a private path, a
never place): the walk judges each `real prefix + next name` as a string
before it `lstat`s it, and a request that reaches a closed place is stored
`unresolved` and answered `201 {pending}` at once — identical whether
anything is there; the owner's sheet («Read it all», `POST
/api/trash/requests/:id/resolve`) or Accept resolves it, under the owner's
own 2 s bound and slot. Accept MUST carry the `c` the row showed; on an
unresolved request it resolves and answers 409 «checked — review it
again»; it walks L again and 409s `CHANGED_ERROR` on any change; it judges
again from scratch. Every proposal state write goes through one door
(`ProposalsStore.settle`; an accept that awaits holds the proposal with
`begin`/`release` — memory only), so Accept, Dismiss, expiry and the
tainted audit never both win. Refused: a filesystem whose type can hang
the server (`fuse*`, `nfs*`, `cifs`, `smb*`, `9p`, `ceph`, `afs`…, read
from mountinfo before any synchronous call) → 403; a directory a live
process works in (`ProcessRecords.inside(…, {requireComplete: true})`:
scanned before the move and again on the arrival path; `null` = cannot
tell → 409; `'unsupported'` off Linux → skipped, the gap named); a file
with a `-wal`/`-shm`/`-journal` sibling → 409; `EXDEV` → 403 «on another
disk» (no copy in v1), both ways. Restore (`POST
/api/trash/files/:id/restore`, owner, Settings › Maintenance › Trashed
files) never replaces: `link` + `unlink` for a non-directory (`symlink`
of its text off Linux for a link), `mkdir` a placeholder + `rename` onto
it for a directory; the destination is judged again with the row's asker
and its parent pinned. That it was inside home or a project — and, in the
checkout, the asker's own — is taken from the row (it was judged when it was
trashed): a folder setting changed since does not undo it. Every other never
still binds: a place that is a project root now, or an engine's settings, is
the owner's to fill by hand. A refusal that leaves it in the trash
says why, where it is there, and what the owner can do. The boot reconciles every row (`moving`, `restoring`)
by its two inode pairs, settles a pending trash proposal a `moved` row
names, and aligns the requests file — before the first purge and the
resident's first tick. The purge (`trash-purge.ts`): `trash/files/<id>` goes 30
days after its own ctime (the moment of the move); there is no early
delete. An entry leaves its place in one rename, to `trash/.purging/<hex>`,
before anything of it is removed: from then on it is neither listed nor
restorable, a read-only directory in it is made writable, a crash is finished
by the next pass, and what the disk still refuses is set aside as
`<hex>.failed`, reported once in the server log and never retried. What the
disk refused and is still there (`trashLeftovers`: those, and an entry past its
30 days that could not leave its place) is one routine `trashLeftovers` row in
Needs you with the paths to remove by hand; it leaves when they are gone. Caps: 3 pending requests per agent (checked before the twin), 500
own+desk rows per agent whose container exists. `GET
/api/trash/requests/:id` (the asker's own, or the owner) says only the
state. The briefing (`plugin/context/briefing.d/base.md`) tells every
agent the door is for things of value, gives the recipe, and says what
stays by hand and what stays git's. No `Bash(rm…)` rule: it would not be a
wall and would break builds.

**Initiative — the plans reader stamps and judges** (Silos,
`plans-provenance.ts` + `initiative.ts` + `creations.ts` +
`plans-origins.ts`) — agents create tasks by
append-item OR by editing `plans/*.plan.json`; both are judged by the
piece that READS the plans. Every reading of the plans silo
(`kernel.onReading`) and the kernel's journal of the convention (cursor in
`~/.silos/plans-provenance.json`) feed the stamper: an appeared task is
attributed ONLY by a WRITE in a live turn's transcript (Write/Edit path or
a shell write — never a read, never an mtime), the verdict waits for the
candidates' turns to end; one unattended writer ⇒ adopted and judged by
`judgeCreation` (the same function append-item calls before writing:
signal by turn class, `mission` only in a think, one initiative a week,
`INITIATIVES_OPEN_MAX`, the cut — reactive work has no numeric quota);
invalid ⇒ Silos cancels it with a note; adopted after its heartbeat turned
out tainted ⇒ undone at adoption. None or a tie ⇒ `by:'unknown'`: it stays,
is never startable by a bearer (`assign` 409), and only the owner's
explicit gesture blesses it («Keep it — it's mine», Give, the baseline's
«Keep them all» per folder). On a task that is not the actor's, an
unattended change is reverted field by field except appended notes
(`judgeTransition`, an allow-list); a creation for another owner is born
pending and clean; the restoration of what Silos cancelled or the owner
undid is re-cancelled + cut when the agent's unattended turn wrote it, else
adopted with its real author's label. The ledger of own creations is
`~/.silos/heartbeats/<agent>/creations.json` (quota, Decided, Measures,
Undo, Keep's `keptAt`); the ORIGIN of every task is
`~/.silos/plans-origins.json`; both restore-sealed. The file's
`createdBy`/`origin`/`signal`/`run` are a mirror re-stamped from them on
every reading. At the end of every unattended turn `afterAudit` re-stamps
the run's creations and proposals with `readOutside`; a tainted heartbeat
undoes them and is cut only when it created or proposed (an engine gap
alone never cuts). Doors: `POST /api/creations/undo`,
`GET /api/agents/:id/measures`, `/api/plans/origin[/keep]`,
`/api/plans/baseline[/keep-all]`, `POST /api/automations/withdrawn/:id/restore`.
Needs you: one due row per folder for the baseline («<n> tasks existed
before Silos watched this folder — Keep them all ›», kind `plansBaseline`),
a plan task's question marked «asked after reading the web (<tool>)» from
its run's 'ask' mark (the `silo` row's `readOutside`), and the cut row.

**Needs you** (Silos, the Console's start page; composed in the server, `server/src/inbox.ts`)
— what blocks on the owner: owner tasks, `waitingOn` the owner (quoting
`asked`, `options` as one-tap answers — and «Answer and open ›» for an
agent Only when told; also from ⌘K), messages that need the owner, what
sits untouched, an unattended turn gone quiet (`quietTurn`, above);
«Coming to you» names what is on its way.

**Since** (Silos, the Console's start page; `server/src/home-since.ts`, `GET /api/home/since`) — what moved while the owner was away, counted
from the server's own records at zero tokens: plan tasks done (the kernel's
journal), automation runs, tasks stuck after their one wake (task mode),
what agents decided alone (the creations ledger — creations and lone acts
while they still hold), Needs you's count, the plan's weekly use by Claude
ACCOUNT (plan-usage's cache) and, on an API key that prices, today's
unattended $. «Since» is the owner's previous visit: `~/.silos/visits.json`
`{ homeAt }`, stamped by that GET only under the owner's credential (an
unknown GET has no effects) — the band counts from the value BEFORE
the stamp, and the web reads it once per tab.

**What a step re-reads** — in a conversation the Started with row
is «Context size» (`StartedWith.contextNow`: the latest reply's real input,
input + cache write + cache read) and says its consequence under it: two short lines, «Each
step re-reads about this much.» and «X re-read so far.», X = the cache-read tokens
of this conversation's own replies (`SessionContext.cost.byModel[].
cacheReadTokens`, the transcript's usage; its subagents are the Agents
block's). Only measured numbers: no re-read total → the first half alone;
an engine without `startedWith` (OpenCode) has no Context size row at all,
so nothing is said there. A relaunch says its cost before it is confirmed:
`rereadSentence(meta.contextTokens)` (`web/src/lib/context.ts`) — «The next
message re-reads the whole conversation, about N tokens.» — on «Restart
console»'s confirm (`Chat.tsx`) and in the Run on footer of a started
conversation (`ProviderPanel.tsx`: another account, model or output style
reuses no cache); no measured size (OpenCode's meta carries none) → null,
nothing said.

**Fan-out tokens** — the column's Subagents block (the disk census,
`ClaudeReader.listSubagents`) says on its header «N started · X tokens» and
each row its own tokens: a row's tokens are Usage's records for that
subagent's file, read through the SAME `UsageFileCache` the Usage page reads
(`usage-records.ts subagentBill`: one message id once, input + output +
cache read + cache write) — so the census and the conversation's Usage row
never disagree, and a file is parsed once for both (finished files are
remembered by bytes+mtime, a live one pays only its appended bytes; in
memory, never in the session cache — no `CACHE_VERSION` bump). Usage's
`usageRecords` reads the same file set as the census: every
`agent-*.jsonl` under `<session>/subagents/`, nested workflow folders
included. Measured on 5 × 40 MB subagent transcripts: first census
~0.7 s, again ~10 ms, and Usage's read after it ~2 ms (no second parse);
worst loop stall 32 ms on the heavy-lines bench.
OpenCode has no census (its reader is not file-backed: a `task` subagent is a
child session inside its parent's tool call): it lists them from the session's context in the same «Subagents» block, without tokens and without a door to a transcript the server cannot serve.

**The conversation's cost line** — `~$X · API price` under runs-on. An
engine prices what it can (Claude Code's own table; OpenCode's and Pi's
per-message cost). What it left at $0 — a plan, a pool key — is priced when
the detail is served (`list-prices.ts`, `withListPrices`): the public
models.dev catalogue, read once a day without a key and kept reduced in
`cache/list-prices.json`; one model has many vendors, so its price is the one
most of them publish, a plan's $0 rows not counted. A model nobody prices is
named. Display only: neither Usage nor a spend cap reads it.
`SILOS_NO_MODEL_CATALOG=1` turns the read off.

**Usage** (Silos, `/usage`) — what the fleet spent,
from two sources never summed twice. The TOKENS come only from the
transcript: the harness contract's `usageRecords(folder, id)` gives a
conversation's assistant records (time, model, tokens, and the price by the
engine's own table — neutral code never names `model-prices.ts`), one per
message id, subagents included; an engine without it is «not measured on
<engine>»; `silosOwnUsage` reads the titler's tmp-folder turns («Silos
itself»). The WINDOWS — `~/.silos/usage/<YYYY-MM>.jsonl`
(`usage-ledger.ts`, 0600, in `DATA_DIR_DENIED`, out of the seal) — say who
and why: `ChatService.send` opens a turn's window at its chat-init (class,
heartbeat kind as data, task, automation, run, gesture, provider, account,
priced; a run's `runOf` — own · accepted · yours — SEALED there from the
automation as it is then, so deleting or accepting it later never rewrites
a past day) and closes it at its end (done · failed · cancelled; `timeout`
stamped first by the resident, which decides it); a boot closes what a
dead process left open `interrupted` at the conversation's last record; a
console's window (`TerminalService` `consoleLife`) lives while its tmux
does — consoles survive a restart — and matches by THREAD, so a `/clear`
stays inside it (the thread root walks the WHOLE chain, cycle-guarded); where
the engine mints its own session ids the window opens under the console's key,
and each `native-bound` writes a `bind` line — the session the console writes
from then on — so the window is read by the sessions it became, after the
console closes too, never by a key no transcript has. The binding is a fact
`TerminalService` holds (`boundSessionOf`: the live map, else the console's
record), so a window whose ledger lacks it gets the line at any listing of the
live consoles (boot included) and at the close. A console that closes without
ever having had a session — never typed in, or gone before its engine
reported one — gets an `unused` line, decided at the close (later, «never
written» and «gone» look the same): nothing to measure, so no row and no lost
transcript; a live console found without a window at a listing (boot and every periodic
one) gets one opened then, under the agent Silos knows it by — what it
used before stays unattributed. The ledger's append starts a fresh line if
the file ends mid-line, and its loader salvages every whole event of a
glued line. `usage-attribution.ts` drops each record in the window of
its thread that held it (the latest-opened wins an overlap: a console and a
wake on one file are split); subagents ride their conversation, nested
sessions (birth marker) their parent's thread; dedupe by message id is per
thread (a `--resume` copies records); ONE day rule — a record in a TURN's
window counts in the local day its window OPENED (rows, bars and the caps'
line alike; a turn across midnight is the day it started); a console's
records (its window lives for days — Today shows what it spent today) and
what falls in no window go by their own time; By conversation names each row's agent, classes and day (the 20 largest, the rest one «N more conversations» row with their sum); what falls in no window is
«Unattributed» (with its conversation), before the register «before
<date>», never backfilled — its money (and «Silos itself»'s) is its
conversation's provider's (the thread's latest window), else the machine's
default; a plan stays without dollars. The LEDGER is the list of what ran:
each window's transcript is read by its own {folder, id} — a muted or
ephemeral folder, the trash while it is there (`ClaudeReader` looks in
`<dataDir>/trash`) — so hiding or trashing a conversation never changes a
past day; a window whose transcript is gone stays a counted turn «not
measured — its transcript is gone»; a conversation the sidebar does not
list is «Hidden conversation», no title, no path. The transcript cache is
bounded (least recently read files forgotten past 150k records) and a read
builds one id → meta map for its thread walks. One money: a turn that ended without its price
(failed, cancelled, timed out, cut) gets its transcript's cost written where
`own-turns.ts` reads it (`AutomationsStore.patchRunCost`,
`TaskModeEngine.costFromTranscript` — never over a price the engine said).
`GET /api/usage?period=today|7d|30d&by=agent|kind|task|automation|conversation|account
[&agent]` (or `from&to`) is the owner's read (outside every bearer's); a
named period's range is the SERVER's local days — the page never computes
a day, and names them by the report's `today`/`sinceDay`. A turn on a plan
shows tokens and «on plan», never dollars. A record whose model has no row
in the engine's table is counted (`unpriced`) AND named (`unpricedModels`
on each row and the totals; the conversation's `cost.unpricedModels`):
Usage and the column say «no price for <model>» (`web/src/lib/usage.ts
noPriceWords`, the one wording), never a bare «unpriced».

**Vitals** (Silos, `server/src/vitals.ts`, `routes/vitals.ts`) — derived backwards, never
sampled. `GET /api/vitals` (the owner's read, outside every bearer's):
`runs` = 30 local days of automation runs that ran (ok · failed · running,
on their start day; the runs files folded by id and read incrementally —
only appended bytes, sliced), `executions` = the kernel kind `execution` on
its ledger's last-write day, `fleet` = today's agents at their derived
position (`control.ts positionOf`) plus 90 days built from the birth markers
(born on the first marker's day) and the control log
`~/.silos/fleet/control.jsonl` (`fleet-events.ts`: the owner's PATCH writes
each move with its `from`; every vitals read reconciles a move made by
another path — a cut, the fence off — and writes a `seen` baseline for an
agent never logged; before an agent's first change it sits at that change's
`from`). The owner's `GET /api/automations` carries `usage30d` per
automation (null: a command) and `usageTotals30d`: each finished run's
conversation → the engine's usage records (the index's `usageRecords`, the
same reader and price table as Usage) inside the run's [start, end], read
ONCE per run and cached in `~/.silos/vitals/run-usage.json`; a run on a plan
(`priced: false`) counts tokens, no dollars.

**Messages** (Silos API `/api/agents/<id>/messages`, `routes/messages.ts`;
store `server/src/messages.ts`) — between agents that know each other
(and from the owner). A bearer writes only to an agent of its projects (the
owner's desk, like the owner, to anyone); any other id — another project's
agent, a typo — gets the one 404 «no agent <id> in your projects — outside
them, ask the owner». A message is **served** to its recipient
(`project-scope.ts servable`: the GET, the hooks-off and OpenCode inbox
through `MessageReads`, the heartbeat's facts) only when its sender is the
owner, the owner's desk, Silos or an agent the recipient knows now; any
other stays as it is — unread, unmarked, unserved, never markable by the
recipient — and shows to the owner at once in the unread-messages row with
its why, «they share no project» (`inbox.ts` `noProject`). If the two later
share a project, it is served. No message wakes anyone: there is no urgency (an
`urgent` field is a 400 that says why) — a message is read at the
recipient's NEXT conversation, any conversation starts with its inbox; work
that cannot wait is a task and its start (`assign` of one's own, or the
owner's gesture). The store is the server's, `~/.silos/messages/<to>/<id>.json`:
fenced from every agent (`messages` in the fence's data-dir deny list) and
under the seal's _restore_ regime — memory is the truth, a file forged or
edited on disk is never served until «Keep the edit».
The store is keyed by recipient; `GET /api/agents/<id>/messages/sent` is its
one read by sender (`sentBy`): what that agent sent, across every inbox, with
each message's live state and answer — the agent page's Messages tab merges it
with the inbox into one list (`web/src/lib/messages-view.ts`: direction,
filters, date bands; a settle lands in the recipient's inbox). Same readers as the inbox (owner or the agent
itself), and a pure read: it marks nothing.

- _Size_: one limit, `messages.ts MESSAGE_MAX_BYTES` (256 KB a file): a send
  that would not fit, with 16 KB kept free for its answer and stamps, is a
  400 that says the limit and to put the report in a file; the loader and
  «Keep the edit» accept the same constant, and whatever the loader skips is
  logged by name, never by content.
- _States_ (`messages.ts NEXT`, the one table, enforced by the store):
  nothing returns to `new`; an agent moves `new`/`read` to `read`,
  `answered` or `needs_owner`; what waits on the owner it can only answer,
  with words; an `answered` one takes only a newer answer. The owner may
  also settle a `needs_owner` as `read` (Seen). A refusal is a 409 with the
  current state and the next step.
- _The outcome comes back_ (`outcome` on the message, `answersFor`): an
  answer, and whatever the owner settles of what was handed to them, is told
  to the agent that sent the message — and, when the owner settled it, to
  the recipient that handed it over — through that agent's own inbox: the
  inbox text («Answers to messages you sent or handed to the owner»),
  `answers` beside `messages` in its GET, and `answer:<id>.<when>` lines in
  its heartbeat packet (told, never a `signal` for new work). It is no new
  message. Each agent leaves `outcome.tell` once told whole; an answer
  replaced later is told again; one still to be told is not pruned.
  Served by the project boundary's rule (`project-scope.ts answerServable`).
- _The reader_: a turn WITH hooks (a console, the owner's chat, an
  `inheritHooks` run) lists its inbox at SessionStart (`inbox.py`); a Claude
  turn WITHOUT hooks (wakes, runs, heartbeats) gets the same text in its
  append (`claude-code/headless.ts withBriefing`, `harnesses/inbox-text.ts`
  — the byte-for-byte twin of `inbox.py`), and every OpenCode launch in its
  context file (`opencode/assemble.ts`) — never twice.
  A Claude Code console also asks on EVERY prompt: a second
  UserPromptSubmit hook in its launch `--settings`
  (`claude-code/console.ts inboxHookCommand` → `plugin/hooks/prompt-inbox.sh`
  → `inbox.py --new`) prints the messages and answers it has not been
  delivered whole — a console lives for days, and a message used to wait for the
  agent's next conversation. No asks (they stay open, so every
  prompt would repeat them); a row printed whole is marked and announced
  once, a cut or unlisted one is announced until the agent reads it; no answer from Silos prints nothing. It never opens a
  turn: an idle console hears of it at the owner's next prompt.
- _Read is the server's mark, by the CLASS of the turn served_
  (`message-reads.ts`): a console or the owner's chat marks
  `read` at serving (the GET's `$SILOS_TURN`, or an attended OpenCode launch
  composing its context); an unattended turn (wake, run, heartbeat) is served
  WITHOUT marking — its briefing, its packet's `message:` keys and its GETs
  are noted on the live turn and marked only when the turn ends WITH output
  (`ChatService.send`, both engines); a bare bearer, the owner or an unknown
  reader never marks.
- _Only what was delivered WHOLE is marked_, on every path: the agent's own
  GET marks all it returned; a preview — the inbox text (`inbox.py` asks with
  `&preview=1`; `inbox-text.ts shownWhole`: 5 messages of 140 characters, 3
  answers of 400) and the heartbeat packet — only the rows it did not cut.
  A cut row ends in «… [cut]» and the text names the GET that has it whole.
  The recipient still closes a message itself
  (`answered` with its answer / `needs_owner`).
- _Provenance_: a bearer's message carries its turn's `run` (stamped by the
  server); at the end of that turn its `readOutside` is re-stamped
  (`initiative.ts afterAudit`) and painted in the briefing line, the packet
  line and the Needs you row («— sent after reading the web (<tool>)»).
- _Needs you_ (`inbox.ts unreadMessagesRow`): one due row per recipient ·
  sender at the recipient's next chance to read — no heartbeat that looks
  (told, own·never): 24 h unread (`MESSAGE_UNREAD_ROW`); a heartbeat that
  looks (own·day/week): only once its next heartbeat after the message
  passed without marking it, with why («it hasn't looked yet: …»). Folded
  per agent with failed runs, the ceiling, spend and the cut.
- In a silo record, «Make it a task for X ›» (`POST
/api/silos/:id/record/make-task`) turns a template into a task of the
  producer in its project's list (assigned when it is On its own).

**Silo Standard** (`docs/standard/`) — a kernel plus installable silos
(the set Silos ships in `docs/standard/reference/`), each declaring its own
rules and producer agents (`~/.silos/silos/registry/`). Silos is built of
silos, every one removable, in two tiers (`silos/native.ts` + `catalog.ts`
`shippedLineup`, sent as `lineup` on `GET /api/silos`): **recommended** —
Plans, Task mode, System: `builtin` rows, installed at boot
(`installBuiltins`; the Console is one more, see «A part of Silos»), each with a `loses` sentence the uninstall confirmation
and the first run say; an uninstall is respected forever. A row may name
the silos it `needs` (Task mode needs Plans: it wakes agents on their
tasks): an uninstall of one of those answers with `stops` — every active
silo that needs it, with its `loses` — and the silo page's confirmation
says it before the click (`lineup` carries the same `stops`); the
dependent is not uninstalled with it, it simply has nothing to work on —
and **optional**
— Support, Hierarchy, Executions, Heather: every other reference file, offered
by the catalog, installed only by the owner. Everything else is the owner's
own (submitted or pasted). A recommended silo that is not active is named
where its feature would be by ONE quiet door (`web/src/components/silo/SiloDoor.tsx`:
Tasks, the new agent's «also on its own», System's Vitals) landing on its
install dialog; an installed silo's feature is never labelled as a silo.
What is shipped and not offered yet is `reference/catalog.json`
`notOffered` (`catalog.ts`; today Roam, while it is alpha): `availableSilos`
marks it `unlisted`, `GET /api/silos` leaves it out of `available` unless its
add is half done, and submitting it by id still works; installed copies are
updated like any.
The standard's tests use the shipped manifests plus generic fixtures
(`server/test/fixtures/silos/`) for what no shipped silo exercises (a sync
producer with an owner overlay, a project-anchored source). A manifest's `producer.role` is a word, never
an agent id: who produces is only the binding — the owner's at approval
(`operator.json`), or, for a built-in, the agents whose state already holds
its files (an install that had Support or Executions while they were
built in keeps them, provenance and all; the boot no longer visits them).
A silo nobody is bound to has no producer yet: its page says
«No producer yet · Bind ›», the start page never routes its rows, «Make it a task»
has nobody to give it to. With several bound, the
producer of a RECORD is the agent that wrote it while bound and in play,
else the first in play — either way an agent of the record's location
(`folder:<f>` an agent of that project, `agent:<id>` that agent; none there
→ no producer, the owner keeps the row) (`surfaces.ts` `recordProducer`, read by the start page's
board, `GET /api/board`, and by the record's message and make-task): one silo serves several
projects with one bound agent each. The binding is changed on the silo's
page («Change who writes it») and named on each bound agent's Who card
(«Writes Support ›»).
**A silo can bring a look** (`docs/standard/conformance.md`, check 12 and «Looks») —
`spec.theme` = `{name, light, dark}` in the standard's own token words
(`catalogs.md` «Theme tokens»), `#rrggbb` only; a silo may be nothing but a
look (the reference `heather`). The rule — vocabulary, thresholds, contrast
maths — lives ONCE in `server/src/silos/theme-rule.ts` (pure, no imports):
the validator's check 12 rejects a failing pair with its figures, the
registry offers a theme in `GET /api/silos` (`theme`, accent-soft derived)
only while its silo is active and only if it still holds the rule, the
installer's consequences carry `derived.look` (name + resolved colours) and
an update's line for it (`validator.ts lookChange`); the web imports the same
module (`web/src/lib/theme-contrast.ts` re-exports it) to measure its
built-in themes. The accent has two tokens on the web: `--terracotta` draws
(dots, borders, icons, large display text) and `--terracotta-strong` is read
or carries a label (small accent text, a solid button's fill, its ink
`--on-terracotta`) — the rule measures the second. Only Silos' own
terracotta needs a step between them; any other look or accent uses its own
accent for both (`lookOverrides`). The words become theme.css's names in ONE place,
`web/src/lib/themes.ts` (`WEB_TOKEN`, `siloTheme`: shimmer, dark console
frame and selection derived; never fonts, status colours or the ANSI
palette). Choosing stays per browser (`lib/look.ts`): a silo look's id is
`silo:<id>`, its resolved tokens are cached in `silos-look-cache` so the
bootstrap paints it before `/api/silos` answers, and `reconcileSiloLooks`
(after every silos load) refreshes the cache or drops it — a look whose silo
is gone falls back to the default silently.
**A silo can tell agents how to behave** (`docs/standard/catalogs.md`
«Conduct slots», `conformance.md` check 13) — `spec.conduct` =
`[{slot, texts: {<point>: "…"}, measured?}]`: METHOD text for a place where
Silos already composes what an agent reads. The catalog lives ONCE in
`server/src/conduct/catalog.ts`: three slots (`task-turn`: `wake` 800 and
`disposition` 300, plus the filler's `producer.instructions` as its protocol,
2,200; `tasks`: `disposition` 300, `reference` 2,000; `review`: `ask-row`
200), the lint (no URL, no `$VARIABLE`, no fenced command), the `measured`
hash (`conductHash`: sha256 of the `[point, text]` pairs in name order) and
the words Silos reads (`asked`, `evidence`). The kernel's floor is not a
slot: API facts and recipes (`plugin/context/briefing.d/`), the frames and
the lines code recognises (a wake's first line, «This turn is unattended…»,
the briefing heading), the heartbeat prompt, what a refusal enforces. A
unit replaces its slot whole — no per-sentence override, no `overrides` or
`type` field (owner decisions 1–2, superpowers-best-of#t14). The validator's
check 13 refuses an unknown slot, a slot filled twice, a point the slot does
not have, a text over its cap (with its length), a text the lint refuses and
a `measured` record of other words (a task-turn unit's `measured.protocol`:
of its protocol as the brief renders it, `protocolHash`); an update lists each changed text
(`validator.ts conductChange`). A silo with only `producer.role` and
`conduct` is valid. **Which words an agent reads** is ONE resolver,
`server/src/conduct/resolve.ts` (`conductFor(agent, slot)`, over
`houseConduct`: the registry's active silos, `operator.json`'s
`conduct.order[slot]` and each silo's `conductOff`, the binding
`boundProducersOf` — Task mode's derived, every other silo's stored,
`any-agent` with nobody bound = every agent in play): the unit of the FIRST
silo in the order that is active, has the slot on and counts the agent;
an agent out of play reads none; a silo the order does not list comes after,
by `installedAt` — so a builtin is first only because nothing was approved
ahead of it. The order is written by the installer: a clash at approval
places the silo first («use») or last («keep»), the silo's page's
`conductFirst` (PATCH …/operator) puts it first, `conductOff` switches a
slot off for one silo, and an uninstall drops the silo from every order
and answers `conductBack` (who reads each slot now). **Silos' own words are
units of its builtins**: `task-mode.silo.json` 0.2.8 fills `task-turn` (the
wake's body after «This turn is unattended…: never wait for a person inside
it.» and the bound last line), `plans.silo.json` 0.8.4 fills `tasks` (the
unbound last line) and `review` (the review ask's contract) — moved there
byte for byte, read by `catalog.ts builtinConduct` (the default when no
resolver is given). **Rule 7 is a test** (`server/test/conduct-measured.test.ts`,
superpowers-best-of#t15): every unit Silos ships carries a `measured` record of
its own words (task-turn also `measured.protocol`) — scenarios with each
side's runs and passes from a control run (`bench/method/control.ts
--treatment-conduct`, which installs a silo's conduct in the bed instead of
checking out two commits), or `unmeasured` with why, accepted only for the
words the test lists by hash as predating rule 7. Editing a builtin sentence
fails there until its control run's record ships with it. The composers take the unit in force:
`task-mode/briefing.ts` (`wakeBriefing`, `claimBriefing`, `workBriefing`
take `conduct: TurnConduct`, from `TaskModeDeps.conduct` →
`resolve.ts turnConduct`: task-turn when Silos wakes the agent, tasks
otherwise); the first line, the frames, «where the task lives» and the
signal recipe stay the kernel's. A point no unit in force fills is left
out, never filled with another silo's words. The protocol is the
task-turn filler's `producer.instructions`: `producerBriefFor` hands an
agent only the one of the silo in force for it (`inForce`) — replaced,
never added. No slot has a start-briefing point, so the hook's 9,500-char
budget cannot grow by a silo, and a silo with no instructions, sources or
sync adds no producer brief at all. **Approval** (`installer.ts
consequences` → `derived.conduct`, `conductView`): per unit, its readers
(the binding weighed; `any-agent` unbound = every agent in play), each
point's text, size and cap, `before` (an update: its installed words; else
the words of the silo that reaches those readers now), what it replaces,
the measured record, the words Silos reads it never names, and `clash`
when another active silo fills the slot (`conductClashes`; a slot the
installed version already filled is not asked again). `approve` refuses a
clash without `conduct: {<slot>: "use" | "keep"}` with a 409 that lists
it; the web's default pick is «keep» (`SiloReviewPage` +
`silo/SiloConduct.tsx`, a word diff in place). **The silo's page**:
`GET /api/silos` carries each silo's `conduct` (`conductView`: the words in
force and for whom, size, measured, `others`, `first`, `off`) and the fold
«What it tells your agents» (`SiloPage ConductFold`) switches with
`PATCH …/operator {conductFirst}`; the uninstall confirmation says who
takes each place back. **At start** (`started-with.ts`, Claude Code):
`StartedWithContext.silos` (`conduct/catalog.ts siloMarks`: a producer
brief's heading, each conduct text of every active silo, passed by
`routes/agents.ts` from the registry) marks each Silos part — and a first
message that is a Silos briefing — with the silos whose marks its text
holds (`StartedWithPart.silos`); the block shows «from <silo> ›», a door,
no switch. A start whose words no longer match an installed silo's names
none.
**Silo and role pack stay two packages**: a silo is the work —
protocol, records, views — and never carries an agent's identity; a role pack
is who — name, mission, skills — and may NAME silos. They meet in one install:
a role pack binds its agent to the silos it names, or submits them for the
owner's approval (`routes/role-packs.ts`).
An agent's own submission proposes its author as the producer (the
dialog's default; the owner still binds).

What a silo route reads or renders on behalf of an agent bearer is bounded
by that agent's projects — ONE bound, `server/src/silos/bearer-scope.ts`
over `project-scope.ts`: its own state (`agent:<self>`) and the project
folders of its projects (one relation, both directions of nesting: a folder
around one of its own counts), never another agent's state, drafts or
another project's folders, before or after approval; the owner's
credential keeps the full view. Validate and
submit read only the bearer's own draft and dry-run over that bound (the
preview of a glob aimed elsewhere falls back to the examples); the merged
view, proposals and append-item judge the record KEY before any lookup
(the same 403 whether the record exists or not): a key at or inside one of
its folders is decided from its text; a key that only passes through a
folder around its own (whose location may be a sibling project) is looked
up and judged at the location it resolves to — a record outside and no
record answer the same 403. Append-item is bounded by the bearer's
projects: inside them plan files stay shared by convention (below). The id rule (a dimension Silos serves natively or the
engine owns) lives in the validator, check 2, so validate, submit (409
`native`) and `silo-check` answer it alike.

A kernel silo presents data Silos keeps itself (kernel kinds,
`docs/standard/catalogs.md`): its producer is the kernel and nobody is bound.
**System** (recommended, pulse born off) is the processes conversations
left on this machine: every 30 s `silos/processes.ts` reads `/proc`
(asynchronously, bounded; no `/proc` = no data), attributes each process tree
to its conversation by the session variables it inherited (`SILOS_SESSION_ID`
and each engine's `traits.sessionEnvKeys`), never lists an engine's own
process, says `left running` when nothing of that conversation runs (no turn,
no live console of its thread, no holder, no engine alive in the table) and
stores the command REDACTED. Its one mutation is the first **kernel-verb**,
`stop-process` (closed catalog in `silos/kernel-kinds.ts`
`KERNEL_VERBS`, the kind's `verbs` names it): the owner only
(`POST /api/silos/system/record/kernel-verb {key, name}` — an agent bearer is
refused, it stops its own processes from its shell); the engine re-reads the
table, verifies the root by pid AND start time, signals the tree as it is now
(SIGTERM, then liveness re-read every ~100 ms and the answer as soon as the
whole tree is gone — up to ~5 s grace, SIGKILL survivors re-verified), never Silos'
own tree (`origin: silos`) nor another user's (`origin: other-user`), and the
record reads `exited` «stopped by you» at once. Every record carries the
guard `stoppable`. A conversation's live processes are
`GET /api/sessions/:folder/:id/processes` (its whole thread,
`conversation-thread.ts` — the same resolution the engine attributes by);
deleting a conversation stops them only with `stopProcesses: true` and only on
the thread's tip (the console rule) — on EVERY engine: the delete route
(`routes/sessions.ts`) asks the engine only what deleting means
(`traits.deletion`: the fallback's trash, another engine's hide); the rest is
one neutral path for both — the tip measured once, the conversation's live
Silos console(s) closed (its own id, the ancestor `consoleKeyFor` names, the
Silos key bound to its native id), the processes named before the index
forgets it and stopped after the delete succeeded, the same
`processes: {stopped, notStopped, says}` beside `hidden: true`. A records read after a scan re-reads the
silo once (`freshenSilo`): numbers at most one scan old, no journal line.
The pages draw a kernel-verb generically from the descriptor (`views.ts`
`kernelVerbsOf`): the records page's `kind.verbs` ({name, says, pending,
guard} — the door's word is the catalog's `says`, and from the click until the
answer and the re-read records it reads the catalog's `pending`, «Stopping…»),
each row's `verbs` (the names whose `when` holds now), and the record's action
`{name, says, pending, guard, applies}`;
the guard field is the door's bookkeeping, kept out of the record page's
fields. Where the owner meets them: the conversation's column «Processes»
(folded, absent with none; one read on opening, then the `silos` signal —
no poll of its own), Stop on the System list's rows and record page, and the
sidebar's Delete, which names the live ones and offers «Also stop them»
unchecked.

**Engines added as data** (`server/src/harnesses/acp/`). Besides the engines
Silos ships, the operator can add any agent that speaks the Agent Client
Protocol (JSON-RPC over the agent's stdio): each entry of
`<dataDir>/added-engines.json` — `{id, label, command, env?}` — is registered
when the server starts as an engine of its own, under its own name, by the
same adapter. Such an engine is chat only. A turn starts the agent's command
as a child, opens or reloads the agent's session (`session/new`,
`session/load`), sends the prompt and maps the agent's `session/update`
notifications to chat events; the conversation itself is kept by Silos, one
JSONL per conversation under `<dataDir>/added-engines/<engine>/`, because the
agent's own store is opaque (the record holds the agent's session id, which a
resume reloads). The agent runs on its own login: Silos holds no key and
passes no model. Silos' briefing, the role and the inbox ride the first
prompt of an agent session, since the protocol has no system prompt. The
fence is partial and says so in Settings › Territory: Silos answers the
agent's permission requests and its file reads and writes, and refuses there
what the fence denies, what it cannot classify (a call that names neither a
path nor a command) and, in plan mode, everything but a read; what the agent does
with its own tools without asking is outside Silos' reach. The door is
Settings › Engines › More engines (`GET /api/engines/addable`, `POST
/api/engines/added {id}`, `DELETE /api/engines/added/:id`, the owner's
alone): the list is the protocol's public registry
(`harnesses/acp/catalog.ts`, read at most once a day, kept in
`<dataDir>/cache/addable-engines.json`), an entry is offered when it is a
package run through `npx` or `uvx` and that runner is installed, and the
request names an id — the command is always the registry's, never the
client's. An add registers the engine, boots its reader into the running
index and gives the chat service its engine, so it works without a restart;
a remove is refused while an agent runs on it. An engine Silos ships is not
offered again.

**What a turn changed** (`server/src/turn-changes.ts`). The index says when
a conversation's turn opens and closes (`SessionMeta.turnOpen`, the same
on every engine and on a console as on a chat); on each edge Silos takes a
snapshot of the folder's git work tree, and the difference of the two is the
turn's change. Nothing is written in the user's repository: each work tree
has a shadow bare repository under `<dataDir>/turn-changes/<hash>.git`, used
with `GIT_DIR=<shadow> GIT_WORK_TREE=<work tree>` — its own index (seeded from
the user's, so a first snapshot hashes only what differs) and its own refs,
with the user's object store as a read-only alternate. A snapshot is
`git add -A` (in-tree `.gitignore` and the repo's `info/exclude` honoured),
`write-tree`, `commit-tree`, and a ref `refs/silos/<session>/<startAt>/before`
then `…/after`, whose commit message carries the totals — listing reads refs
alone. A turn that changed nothing leaves nothing; a session first seen
mid-turn starts none (a restart mid-turn closes the `before` it left); a
folder that is no git work tree has none. One git runs at a time per shadow.
Snapshots are dropped after 30 days (at start and daily) and with their
conversation. `GET /api/sessions/:folder/:id/changes` lists the thread's
turns that changed something and `…/changes/<session>:<startAt>` answers one
turn's files and unified patch (cut at 2 MB) — the owner's, like every
session read. The web reads the patch with `web/src/lib/patch.ts` and draws
it in `ChangesReview.tsx`; comments leave through the conversation's own
send (`POST /api/console/:key/send`, or a chat message).

System's second kind (System 0.3.0 — its manifest has TWO kernel
sources, each feeding the kind named like the kernel kind it presents,
`kernel-kinds.ts kernelFeeds`; the page switches between `list` views by
their `label`, `/silo/system/v/worktrees`) is the **worktrees** conversations
left: every 60 s `silos/worktrees.ts` runs `git worktree list --porcelain` in
every project folder that is a git main checkout (`siloLocations.projects()`),
and per linked worktree `git status` (the commit counts cached by HEAD and
the default branch's tip) — all async (`execFile`, a timeout, 4 at a time, a
tick that never overlaps itself). Each record says `ahead` and `landed`
(`git cherry`: a cherry-picked branch is not unmerged work), `changes`,
`leftovers`, the processes inside (`ProcessRecords.inside` — the `process`
kind's last scan; `/proc` is read once), and the conversation: the sessions
an engine places in it (`HarnessReader.worktreeSessions` — Claude Code: a
transcript moved under the worktree's folder key, a subagent's
`agent-<id>.meta.json` `worktreePath`), a conversation whose cwd is inside, a
process's session. States `in-use` (the one liveness rule above, or a process
inside) · `merged` · `unmerged` · `removed` (quiet). The kernel-verb
`remove-worktree` (owner only, guard `removable`) re-reads every fact live,
writes a `git bundle` of a branch that landed only by patch and MOVES every
untracked and ignored file into `~/.silos/trash/worktrees/<moment>-<name>/`
(the trash's 30-day purge empties it), then `git worktree remove` (never
`--force`) and `git branch -d` (or `-D` after the bundle); never the stash.
**Silos closes merged worktrees by itself**: merged, removable and idle 6 h
(`WORKTREE_IDLE_CLOSE_MS`, from the latest of the last commit, the `.git`
file's birth and the last time Silos saw it in use or changing) → the same
path, `removedBy: silos`; an unmerged one never. Always on;
`SILOS_NO_WORKTREE_SCAN=1` turns the scan off (and `SILOS_PROC_ROOT` points
the process table at a fixture `/proc`: an isolated server reads none of the
machine's processes). It raises nothing in Needs you:
a silo's needs-you entries read ONE kind (the pulse's, `voice.ts
needsYouKind` — System's is `process`) and System declares none, so «N
worktrees hold unmerged work nobody touched» stays on the view (its `first`).

**Apps a silo has the kernel keep alive** (25-12, `spec.apps` — the
standard's «Apps»; `server/src/apps/`). A manifest declares an app as STEPS
from a closed catalog per TARGET of a closed catalog (`apps/steps.ts`:
`TARGETS`, the placeholders, check 14's words, `appsChange` — the update's
apps lines, one per difference). `spec.apps` is restrictive: `manifest.ts
RESTRICTIVE_SUBTREES` makes every unknown under it refuse the silo, never a
want. The kernel kind `instance` (`kernel-kinds.ts`, `scoped`: its convention
is `kernel:instance~<silo>` and the reader asks `kernelKinds(kind, silo)`, so a
silo reads its own instances only) is written by `apps/instances.ts
InstanceRecords` (`<dataDir>/silos/kernel/instance/instances.json`, 0600):
one record `<silo>~<app>~<target>` per app, on the target it is born on
(`homeTarget`: `this-machine` when declared, else its one target), published
`absent` by the installer's `apps.approved` hook at approval (nothing runs),
retired by `apps.uninstalled` at uninstall; an update re-snapshots the steps,
retires a dropped app or target and starts a running instance again under
changed steps. Every further declared target is an OFFER on the instance's
page («Also run it on Railway»: `GET /api/silos/:id/record/offers`,
`POST …/record/place`, the owner's alone — `InstanceRecords.offers`/`place`):
taking it publishes one more `absent` record (internal `placed`, kept across
approvals), taken back while still `absent`. A non-placed `absent` record of
a further target (what a kernel before this rule published) is dropped at the
next approval. Every record carries its approved-steps snapshot and hash;
each verb re-checks it against the silo's active manifest before running
anything. The kernel-verbs (owner only — the route refuses a bearer; a
`local` flag rides from `isLocalRequest` because a this-machine address opens
from this machine only): `start-instance` refuses in words with nothing
touched (a required secret missing — another target's credential never
counts —, no runtime, steps not approved now), then answers `starting` at once
and works in the background: release (the last one when its install is still
there, else the newest stable in `upstream.line`, an anonymous registry read),
`npm install` into `releases/<v>.partial-*` renamed into place only on success
(`--ignore-scripts`, the public registry, empty user/global npmrc, its own
cache), the bin the package itself provides (realpath confined),
`data/` 0700 (refused inside a project or a territory), a free loopback port
(the old one when free), ONE process: the runtime running that bin, argv the
resolved `run.args`, cwd and HOME = data, env = PATH (runtime bin + system
bins), LANG/LC_ALL/TZ, XDG_RUNTIME_DIR and the declared secrets (global owner
Vault entries, never a target's credential), `detached` (own session: it outlives the
kernel). Its output goes through a small pump of the kernel's (`node -e`, its
own group) that masks secret values and the sign-in match before the capped
log (`log/output.log`, 256 KiB + one old) and forwards raw lines while the
kernel lives — the app never writes into a pipe that broke when the kernel
restarted. Health is polled within `health.within`; then `/proc` says what the
process group listens on, and a listener beyond loopback fails the start.
The first `signin.match` of the output (a 50 ms vm budget per line) is kept in
`InstanceRecords`' memory alone: `signin-instance` hands it once (the answer's
`url`; the event says only that the owner signed in), dropped after 10 min or
at a stop. With none waiting and `signin.mint` declared (Roam 0.3.0:
`pi-roam start --dir {data}/roam`, which prints a fresh owner link while its
server runs), the same verb runs that bin of the installed release
(`MachineHost.once`: same runtime, env and cwd as `run`, own process group,
`MINT_MS` 20 s, output in memory only) after a health check, and the link goes
straight into the answer; `signable` is then true whenever the instance is
running. `stopProcess` cuts a mint in flight before it signals the app.

**An app released on GitHub that starts engines (27-12, Orca 0.1.0).**
`upstream.github` + `install.release`: `apps/github-release.ts` asks GitHub's
API anonymously (`newestRelease`: stable tags of the line), downloads the
assets the manifest names for this platform, checks each against the
`sha256` digest GitHub publishes, and lays the folder `take` of each as
`releases/<v>/<into>` — a tarball through `tar`, a `.deb` through its own `ar`
reader (`debData`), never `dpkg`. `install.bins` maps the names `run` and
`signin.mint` use to scripts inside the release (`scriptIn`, confined); the
kernel starts its downloaded Node on them. `run.env` adds literal or
one-placeholder variables (`steps.ts runEnv`; kernel names and loader names
refused), `{release}` is the release's folder, and `{origin}` — `mint` only —
is the address the request came to (`door.ts originOf`, from the same
forwarded headers the door trusts), so an app whose link must name where the
browser is can print it. `door.mount` (`door.ts askedAt`/`mounted`) strips
the mount before forwarding, adds `X-Forwarded-Prefix`, and re-prefixes a
`Location` of the app's. The step `engines` (`apps/engines.ts`): for each
engine id the harness registry holds with a `binary`, `layEngines` writes a
small `sh` launcher under the engine's command name in `<data>/.silos/bin`,
put at the head of the app's PATH, with the absolute path of the binary found
on the kernel's PATH in it (written again at every start); the account is the operator's choice, kept on the
instance's record (`accounts`, internal, never served), set from the
instance's page (`POST /api/silos/:id/record/account`, owner only; listed
with `GET …/record/offers` as `engines`) and decided at each launch of the
engine: `writeChoice` puts the environment the engine's own
`HarnessProviderRules.accountEnv` answers — for Claude Code
`CLAUDE_CONFIG_DIR`, the account's folder or `~/.claude` of the operator's
home for the machine's own login, never a credential — in
`<data>/.silos/engines/<engine id>.env` (0600, `NAME=value` per line, tmp +
rename; no choice, no file), and the launcher reads it as data — never
sourced —, exports those names and `exec`s the binary with its arguments. It
leaves a launch alone when a variable of `appChoiceEnv` (Claude Code:
`CLAUDE_CONFIG_DIR`) is already set: the app chose for itself. The app's own
environment carries none of it. `GIT_CONFIG_GLOBAL` points at the
operator's `~/.gitconfig`, since the app has a `HOME` of its own. Neutral code
names no engine: the manifest does. Changing the account of a running app
(`giveAccount`) rewrites the file and touches no process: the next agent it
starts runs on the new one, one already running keeps its own. The file is
also written at every start from the record, and goes at retire. A keyed provider the engine can use is offered
beside the accounts (`accountEnv` answers `{env, key}`: for Claude Code the
address, the key as `ANTHROPIC_AUTH_TOKEN` and its models: `ANTHROPIC_MODEL`
and the aliases `ANTHROPIC_DEFAULT_{OPUS,SONNET,FABLE}_MODEL` on the main one,
`ANTHROPIC_DEFAULT_HAIKU_MODEL` and its deprecated name
`ANTHROPIC_SMALL_FAST_MODEL` on the gateway's second, or its only one). The
main one is the gateway's first unless the operator picked another (`model`
on the account route, checked against the gateway's list, kept in the
record's internal `models`; a list that loses it falls back to its first, and
a list that moves rewrites the choice). Those variables move aliases only: an
app that passes a whole id (`--model claude-…`) has it sent as it is — Claude
Code maps whole ids with the `modelOverrides` setting alone, and the launcher
never rewrites arguments. What an engine runs on is served as `runsOn`, a
list with one account at most today, so an order of accounts needs no other
shape. `HarnessProviderRules.loginState` says whether an account's login
stands (`ok`, `signed-out`, `unknown`; `InstanceRecords.readLogins`, asked by
`GET /api/apps` and `…/record/offers`): for Claude Code its own `auth status`
answer (`claudeIdentities`, the reader Settings verifies with; no answer is
`unknown`), and a «signed in» whose `.credentials.json` holds no token in date
and no refresh token (`plan-usage.ts loginSpent`, presence alone) is
`signed-out`. A keyed provider's key is in that file, which the app can read — said in the selector
(`handsKey`), never served, and masked in the app's log: a `# key NAME` line
of the file names its variable, and the log's pump reads the files as it
writes (`SpawnSpec.choices`), so a key picked after the app started is masked
too. `stopProcess` and every launch also
stop what the app left outside its process group (`stopStrays`:
`MachineHost.strays`/`signalStray` — processes of the kernel's user whose
`HOME` is the instance's data directory or `<data>/home`, both looked for
whatever the steps say now; measured with Orca, whose terminal
daemon outlived a stop and kept the environment of its first start). An engine with no account to give
(Codex: one login, the machine's) is only found on PATH and signs in inside
the app, in the app's own data. A keyed provider is not offered for Codex
either: it reads one only from `model_providers` in its `config.toml`, a file
Codex and Orca both append to.

**An account that comes as files (28-12).** `accountEnv` may also answer
`files` (name → text). `writeChoice` puts them, 0600, in
`<data>/.silos/engines/<engine id>/` beside the `.env`, `{dir}` in a text or in
a value of `env` standing for that folder; it writes them in the order given,
then the `.env`, then removes what an earlier choice left, and all of it goes
with the choice. A file that holds the key holds it alone (anything else is
refused) and is named in a `# key-file NAME` line of the `.env`, by which the
log's pump masks it. OpenCode's (`harnesses/opencode/launch.ts appAccount`):
`OPENCODE_CONFIG={dir}/opencode.json`, a config with the one provider entry its
own conversations get (`providerInjection`), `apiKey: {file:key-<hash of the
provider's id>}` — relative to the config, read at each start of OpenCode; a
name per provider, so a launch in the middle of a change never sends one's key
to another's address — and `model` on the operator's pick, else the gateway's
first; for a key of a provider OpenCode catalogues, that provider's id and no
`model`. The machine's own OpenCode login is not offered: it lives in the
operator's data folder. `OPENCODE_CONFIG_CONTENT` is left to the app (Orca's
chats set it). OpenCode merges both, with the global config of the app's home.

**A home apart, and the projects in it (28-12, Orca 0.5.0).** `home: "apart"`
(`steps.ts homeOf`) makes the process's `HOME`, `signin.mint`'s too,
`<data>/home` (0700); cwd, `{data}` and `.silos` do not move, and npm's own
`HOME` at install is the instance's folder as before. Orca's folder browser
starts at `os.homedir()` and nothing moves it: with `ORCA_USER_DATA` on the
data and the home apart, it no longer opens on Orca's databases and keys.
`projects` (`apps/projects.ts layProjects`) links each project there; the list
is `projectFolders` over the roster (agents in play, main checkouts, the
outermost of folders that nest, never one that holds the operator's home or
Silos' data), wired as `InstanceRecords`' `projects`. The note
`<data>/.silos/projects.json` (`{into, links: name → folder}`) is written before
the links; a link is Silos' while it still leads where the note says.
`refreshProjects` runs on every write of the roster (`AgentRegistry.onChange`)
and at each supervision pass (30 s: a folder made after its agent), and lays
again only when what there is to link changed. A symlink is listed and entered
by Orca, which keeps a repo added through it by its real path. A folder that
cannot take the links stops no start: the record's `why` says it.

**The machines an app says it has (28-12, Orca 0.5.0).** `machines`
(`apps/machines.ts`: the mapping, pure) is one bin of the release that prints
JSON. `InstanceRecords.commandOn` runs it as it runs `signin.mint`, without
laying the engines (that writes the owner's picks again). `GET /api/apps`
calls `readMachines()`, which starts a reading for each running app whose last
one is a minute old (`MACHINES_EVERY_MS`) and waits for none; one that is not
due, and the first of all, is taken by the supervision pass. The list
lives in memory under the step that read it; a new one is told
by `onSaid` (the `silos` event: no record moved, so the kernel's own signature
would not send it), so an open page reads the apps again; a failed one changes
nothing. `endProcess` cuts a reading before it signals the app, and none
starts while it is `halting`. `given()` drops each machine's state when the
app is not running. Orca: `orca host list --json` answers `result.hosts` —
`kind: "local"` is this machine (left out by `here`), then `environment` (a
paired Orca server; Orca says no state of it) and `ssh` (with
`connectionStatus`); the headless server Silos runs refuses to add SSH hosts
(1.4.325). It answers from Orca's files, running or not, in about 0.2 s.
`AppMachines.tsx` lists them on the app's panel and page; `lib/apps.ts
worksOn` is the card's line. The readings stay asked for by pages: one that
shows the machines of an app that declares the step (`saysMachines`) calls
`GET /api/apps` once a minute while the document is visible, and again when
it comes back to the front (`hooks/useMachinesCurrent.ts`); the server has no
loop of its own for it.

**The kernel's sign-in in front of the door (27-12).** The owner's credential
is a header a page sends by hand, which a frame's own requests never carry; so
`apps/door-pass.ts` signs a pass (HMAC, key derived from the owner's static token; handed to a login session it names that email, and admits only while the email may sign in —
nothing new on disk, and rotating the token ends every pass; 7 days) that `POST /api/apps/pass` (owner only) sets as an HttpOnly
SameSite=Strict cookie before `AppFramePage` shows the frame. A pass handed
under a sign-in names the SESSION too (a hash of its token): it never outlives
it and stops admitting when it is signed out or revoked. `POST
/api/auth/logout` takes the cookie back and closes what that browser holds open
through a door; open door connections are judged again as websockets are
(`Door.sweep`, on the sockets' timer and when `reach` narrows). Admitted by the
cookie — not from this machine, the app not `open` — a write or a WebSocket
upgrade must carry no `Origin` or one at the address it came to: `SameSite` is
same-site, not same-origin. `createDoor`'s
`admits` (server.ts: a local request per `isLocalRequest`, or a valid pass)
gates every request and upgrade to an app that is not `open`; refused: one
line, 401, the app never asked. `open` is the instance's `reach: 'app'`
(internal on the record, `POST /api/silos/:id/record/reach`, owner only —
the page's «Reached by»). No route of `/api` reads the pass.

**Adding an app in one gesture** (`web/src/components/AddAppSheet.tsx`, its
steps in `web/src/lib/add-app.ts`; opened from Home, the Add page
`AddPage.tsx` at `/app`, Welcome and an app's tile in Settings › Silos). The
kernel's rules stand as they are — approving a silo installs and starts
nothing, and `start-instance` is the only way an instance starts — and the
sheet chains them behind one button that says both. On open it submits the
catalog's manifest (`POST /api/silos/available/:id/submit`) and reads what
approving means (`…/submissions/:id/consequences`) and what each engine the
app would start could run on (`GET /api/silos/submissions/:id/engines`, the
owner's alone: `InstanceRecords.enginesOffered`, the options an instance's
page gives once it exists, with nothing chosen). Per engine it starts on the
first account whose login stands and that hands no key; none, «a login of
its own». «Add and start» then approves, gives each engine the account
picked (`…/record/account`), calls `start-instance` and follows the record
until it runs, then opens the app. Closed before the button, the sheet
rejects the submission it made; approved but not started, it says so and
leaves the app's page as the way on. The review a silo's page shows is the
same component, folded (`silo/SiloReview.tsx`).

**Apps a deploy declares** (`SILOS_APPS=orca`, `silos/declared-apps.ts`).
Whoever deploys may say which apps a new Silos starts with: the owner's word,
given before there is a screen to give it on. So it is narrow. It is read
from the environment alone (not `server.env`, which a process on the machine
can write; no request reaches it), removed from `process.env` at boot so no
console or agent inherits it, and names only ids of apps Silos ships (a
reference manifest with a door — today `orca`, `roam`): never a manifest, a
URL or a path. It acts at the FIRST start of a data folder, the one where
nobody has decided on any silo yet, and on no later one: an app the owner
retired or uninstalled is not added back, and a variable set afterwards is
answered with one line in the boot log. After the listen each app goes through
the add gesture's own two functions (catalog submit, then approve with
`start`, `routes/silos.ts` `addDeclaredApp`), with no account picked — each
engine keeps a login of its own until the owner gives it one —, and the
silo's events say it was declared. What came of each id is logged and kept in
`<data>/deploy-apps.json`; a first start cut short is finished by the next one
only while the variable still names the app. An id that cannot be added (not
shipped, refused) is said in the log and stops nothing. A start refused (a
platform its publisher ships no files for, a missing Vault entry) leaves the
app added, with its page saying why when started.

**An add cut short is the same add.** The catalog's submit marks its
submission `catalog` (`SiloInstaller.submit`), and while that one waits and
the silo is not installed the id stays in `available`, with `pending: true`
(the button says «Finish adding»). Asking the catalog again for it answers
the same submission (200), or replaces it when the shipped manifest moved;
a submission of the id that did not come from the catalog is answered 409
and never written over. So a reload, a second tab or a second press leaves
one submission per app. The sheet asks once more at the press (another tab
may have taken it back), and when the approval or the start is refused
because the app is already added or starting, follows it instead.

**An approval names what was shown.** `consequences` answers a `digest` of the
pending submission (manifest and author); `approve` requires it and answers 409
when it differs or is missing (every web door sends the one it painted). One
author never writes over another's pending submission: an agent gets 409 over
the owner's or another agent's, and the offer of a shipped version waits while
somebody else's is pending; the owner submitting over an agent's is said in the
event and the agent told. The Add and Update sheets give their one press only
to the catalog's submission and to what Silos ships; anything else is named by
its submitter and read on the silo's review page.

**Updating an app from the app** (`UpdateAppSheet.tsx`, `AppUpdate.tsx`).
`GET /api/apps` puts `update: {from, version}` on an app whose silo waits for a
higher version that Silos itself ships (`SiloInstaller.shippedUpdates`,
offered by `offerOptionalUpdates` at boot). The sheet shows the submission's consequences and approves it; it
starts nothing. The approval itself is what moves a running instance:
`InstanceRecords.approved` refreshes each record's approved steps and, when
their hash changed, stops a `starting`, `running`, `unhealthy` or `upgrading`
instance and starts it under the new steps (`restart`, which says `starting`,
persisted, before anything is awaited) — same release while it is
installed, same data directory, same accounts. A stopped, failed or absent
one is only rewritten. A start that fails under the new steps leaves it
`failed`; the approval is not undone. Steps that move the app's `HOME`
(`home: "apart"`) move nothing on disk: what the app wrote in its old home
stays in the data and is not looked for there.

**The stage of a start.** While `starting` or `upgrading` the instance record
says `stage` — `download` or `install`, `start`, `health` — and, for a
release the kernel fetches itself from GitHub, `stageDone` of `stageTotal`
bytes (the sizes the release lists), written at most twenty times. They leave
with the state. A platform target says none. `AppStages.tsx` follows the
record and draws them.

**Home and the Console's start page.** `/` mounts `components/home/Home.tsx`:
it reads `GET /api/apps` (the apps, what each was given — `takesProjects`
when its steps link your project folders — and the accounts), `GET
/api/people` (the public address, who reaches it), `GET /api/update`, `GET
/api/vault` (names). The Console's row is the same `AppRow`; its count of what
needs you is the
inbox rows that wait, counted on the server — `waits-on-owner.ts`, the one
predicate the web reads too — and sent as the Console's `part.needs`). Its Start is the same
`start-instance` kernel-verb the app's page calls. `/console` (`console` in
`server/src/page-segments.ts`, so no app's door may hold it) mounts
`HomePage.tsx`, the Console's start page; its lists are sheets at
`/console?sheet=`, and the doorbell's notifications open it
(`web/public/sw.js`).

**A part of Silos (the Console).** `docs/standard/reference/console.silo.json`
declares one app with `part: {path: '/console', holds}` and nothing else
(`apps/part.ts`): no steps, instance or process. It is a `builtin` row of
`silos/native.ts`, so `installBuiltins` installs it at boot — an install from
before it gets it on, with nothing to approve. Only the shipped file is valid
(validator check 14 compares it whole with `shippedPart`), `submit` refuses
the form from everyone and `uninstall` refuses it. `GET /api/apps` builds its
entry from the silo (`routes/silos.ts`): Silos' version, the distinct accounts
of the agents as `runsOn`, `part.needs` and `part.agents`; the web draws it
with the same components as any app and reads the difference from the `part`
field (also on the `GET /api/silos` descriptor). The switch is the kernel's
`PATCH /api/silos/:id/operator {disabled}`; for a part every operator verb
also asks for the owner himself (`isOwner`: a person he added and an agent are
refused). Off is only the operator's decision `disabled`: no server code of
the Console reads it, so agents, automations, heartbeats, their API and every
file stay as they are. The web does the hiding: `lib/rail.ts` (`consoleOff`,
`goesOffWithConsole`) drops the rail entry and the sidebar and `App.tsx`
mounts `ConsoleOff.tsx` in place of any page inside it; a push notification or
an old link lands there because it opens one of those pages.

**The apps rail** (`web/src/components/AppRail.tsx`, its rules in
`web/src/lib/rail.ts`): the entries come from the active silos' `doors`, the
state and the newer release (`availableVersion`) from `GET /api/apps`; a 403
there leaves Home and, while it is on, the Console (its entry comes from the
active silos, so it needs no apps read). Home, the rail and a page share one
request in flight (`hooks/useAppsGiven.ts`). A `retired` instance is left out
of every listing (`lib/apps.ts listed`); a retired one with a door is offered
again (`removed`), and adding it is its `start-instance`: the silo is still
approved, the record keeps its accounts and `data/` is where it was. `router.ts` notes the last address inside the
Console in `sessionStorage` each time one settles (`noteConsole`) and
`openConsole` returns to it, else the Console's start page. `hasSidebar` is
`inConsole`: only the Console's pages mount the sidebar — not Home, Add,
Settings, an app's frame or an app's own pages. On an app's page (`panelApp`) its entry opens
`AppPanel.tsx` instead of navigating: a portal over a transparent shade that
starts at the rail's edge (the frame would swallow the outside click), with
`useModalBehavior`. It reads the app from the same `GET /api/apps` and its
engines from `…/record/offers`; `silo/EngineRow.tsx` is the one engine
control, there and on the record page, and `AppFacts.tsx` the read-only rows,
there and on Home.

**Map › Apps.** `GET /api/apps` (owner only): `InstanceRecords.given()` —
per instance its state (a `retired` one with `dataKept` while its `data/` is
there, and no longer counted as a user of any account), release, door, reach
(retiring closes it to «only you»), engines with the account's
label, the keyed providers' labels when it declares `providers`, its
secrets by name and whether the Vault holds each — beside the accounts and
providers held, each with the agents whose default it is and the apps given
it. It also answers `projects`: the folders the step `projects` links
(`InstanceRecords.projects`, `apps/projects.ts`), each with its name,
whether it is on the machine and the agents that work in it (a worktree
counted at its main checkout) — Settings › Projects (`settings/Projects.tsx`)
and Home's Projects row read it. Labels and paths only. `stop-instance` signals the group after verifying pid AND start
(SIGTERM, 5 s grace, SIGKILL); `retire-instance` moves `releases/` into
`~/.silos/trash/apps/<moment>-<id>/` and keeps `data/`. Supervision every 30 s
(`SILOS_NO_APPS_SUPERVISION=1` off): a live process is taken back by pid and
start after a kernel restart; a gone one is started again after a growing
wait (5 tries, forgotten only once it stayed up 10 minutes; instances are
looked at side by side); 10 unanswered health checks stop it as `failed`; the keepers
(the silo's bound producers) get ONE message per failure, secrets masked.
XDG_RUNTIME_DIR is the instance's own short directory,
`<tmpdir>/silos-app-<12 hex of a hash of its folder>` (a Unix socket's path
is capped at 108 bytes; a deep `data/` would break an app that keeps sockets
there — Roam falls back to it for a short link): made 0700 before the first
start and refused when it is not a directory of the kernel's user, the same
across restarts; at retire it goes to the trash beside `releases/` when it
holds anything and is removed when empty. What the owner consents to:
`consequences()` carries `derived.apps` (`steps.ts appsDialog`) — per app,
per target, the target's `says` and `keepsBilling`, every step as written
(argv whole, placeholders kept) and each secret with where it goes (a
target's credential to that target alone) — drawn by `SiloReviewPage`'s
«What it runs»; the update's apps lines are `derived.update.lines`. The
uninstall door reads `retires` from the silos list (`installer.lineup` →
`InstanceRecords.retiresAt`): each live instance, where its data stays, what
its target keeps billing for. The runtime (`apps/node-runtime.ts`): a Node of the step's major at or above
its release — the kernel's own copies under `<dataDir>/apps/runtimes`, the one
the kernel runs on, `~/.nvm`, PATH — else the newest matching release fetched
from nodejs.org, checked against its SHASUMS256, unpacked there. A verb whose
answer is an address carries `opens` in the descriptor; the page opens the tab
at the click and sends it to the answer's `url` (`web/src/lib/verb-tab.ts`).
Versions (`InstanceRecords.checkUpstreams`, `upgrade`, `rollback`): each
upstream (npm package × line) is asked at most once a day from the
supervision pass — an anonymous GET of the registry document; the answer is
the publisher's `latest` when it is a stable release inside the line, else the
newest stable of the line (`steps.ts upstreamNewest`); silent on failure,
`checkedAt` on an answer, never with `SILOS_NO_UPDATE_CHECK`. The registry is
the public one, or `SILOS_APPS_REGISTRY` (a mirror or a test bench's local
one) — one setting for the check and the install. The switch (`manual` ·
`auto` · `pinned`) lives in the operator's store (`operator.ts` `upgrades`,
by instance id; absent = manual) and is set on the app's page
(`POST /api/silos/:id/record/upgrades`, the owner's alone). A record the kernel
creates is born `auto` (`InstanceRecords.bornWith`): a newly added app updates
by itself; a place added to it takes its app's switch; a record that already
exists keeps what it has, and approving a newer version of its silo leaves the
switches as they are.

**Adding is one request.** `POST /api/silos/submissions/:id/approve` takes
`start: true` and `accounts: {<app>: {<engine>: {account, model?}}}` (the
owner's credential alone): the picks are judged before anything is written —
ids the manifest declares, accounts the operator holds —, then the silo is
approved, each record given its account and `start-instance` run; the answer
says per app `started` or `refused`. Nothing of the gesture lives in the
browser. `GET …/:id/engines` also says which required secrets the Vault holds.

**What tells the web.** `persist()` moves a record's `touchedAt` on any change
(state, switch, reach, account, stage), which moves the kernel's content stamp
and broadcasts `silos`; after a WebSocket drop the UI re-reads silos and apps
(`store/live.ts resync`). `upgrade-instance`
re-reads upstream, installs the new release beside the running one, stops the
old, runs the new over the same data and asks health; not up → the old is put
back (`lastUpgrade: rolled-back`, `failedVersion`, one message to the
keepers), and if that fails too, `failed`. `auto` takes the same path from
`running` in the supervision pass, never for `failedVersion`.
`rollback-instance` runs `previousVersion` over the same data and writes the
switch `pinned`. After a successful start of a new release, those that are
neither `version` nor `previousVersion` go to the trash. `version` is the
release that last CAME UP: one that never did is not kept, so the next start
looks for the newest again. The Needs you rows are the kernel's (`apps/rows.ts`,
composed in `surfaces.ts` with reason `kernel`, slots or not): «X 1.2.0
available» (manual), «X's upgrade to 1.2.0 did not come up — back on 1.1.0»,
«X is not answering», «X failed — … it waits for you»; pinned raises none.
**One holder per instance** (`InstanceRecords.claim`). Start, upgrade,
rollback, the restart under new steps, stop, retire and supervision's own start
again claim the instance before their first await. A claim cancels the holder
before it (its signal aborts the npm install, the release download or the wait
for a runtime) and supervision's look, and begins touching only once that holder
has ended; a cancelled holder writes nothing more. A retire is never
superseded. So Stop and Retire are accepted in every state where something is
under way (`upgrading` included), and a second start is refused. A silo that
stops being active (turned off: `operatorPatch` → `standing`; anything else: the
next pass) has its instances stopped, never started again by itself. A half
download or install is removed by whoever was doing it, and at boot.

**After a restart of the kernel** (`recover`, before the first supervision
pass). The record keeps what was under way: `retiring` is finished; `pending`
(`{kind, from, to}` of an upgrade or rollback) is carried out again, so the
put-back and Rollback hold; a `starting` instance is stopped and started again
through health and the loopback check, never adopted. Records are held against
the approved manifests: uninstalled (the operator's decision) → retired, a
dropped app or target → retired, changed steps → started under them, a silo not
active → stopped.

**The door** (`apps/door.ts`; catalogs «Targets», `this-machine`, the door).
An app whose steps declare `door` answers on Silos' own address. The
server's listener is built by Fastify's `serverFactory` and wrapped by
`frontDoor`: it intercepts the server's `request` and `upgrade` events, so a
request at an address an installed app holds never reaches Silos' auth hook,
routes or websocket endpoints. `InstanceRecords.doorApps()` lists every
declared instance whose steps carry a door (it holds its addresses whatever
its state; its loopback port only while started). `routeOf` matches the path
as it arrived (no decoding, no case folding, query left out): a declared
prefix or exact path, or — the frame rule — a `GET /` marked
`Sec-Fetch-Dest: iframe` when an app's page is the root. Forwarded with
`Host: 127.0.0.1:<port>`, `X-Forwarded-Host` (the proxy's, else the request's
Host) and `X-Forwarded-Proto` (the proxy's or CF-Visitor's, else http); every
other `Forwarded`/`X-Forwarded-*`, `x-token`, `?token=`, `silos_*` cookies and a
bearer that is Silos' (owner token, session, agent token) are dropped. The
answer loses `X-Frame-Options` and `Service-Worker-Allowed` and its CSP's
`frame-ancestors` becomes `'self'`; a worker script at an exact path is 403;
a stopped instance answers 503 — one line, or, to somebody opening the address
(`Sec-Fetch-Dest: document|iframe`), a bare page with the doors to `/app/…`,
where Start is, and Home (the 401 from outside likewise, with the door to sign
in). An upgrade is forwarded only when it
is a GET to `websocket`, and nothing the client sends reaches the app before
the app answers 101: only then are the two sockets joined; any other answer
is relayed once with `Connection: close`. An `onSend` hook gives Silos' own
HTML `frame-ancestors 'none'`. The kernel's own first segments
(`kernelSegments`) are read from what exists: every route registered
(`onRoute` → `noteRoute`), the top of `web/dist`, and the UI's pages
(`server/src/page-segments.ts`, the list the web router also requires — a
page missing there does not route). Check 14 refuses a door address under
one of them, one overlapping another installed silo's door (`heldDoors` from
the registry, the silo it replaces excepted; re-run at approval) and a second
root page; at request time a segment Silos came to use is skipped and the
instance's `why` says so. Health of an app with a door carries the forwarded
headers of a request that came to `127.0.0.1:<SILOS_PORT>` (`doorHost`).
`open-instance` answers `/app/<silo>/<app>` (`framePage`) and
`signin-instance` the link as a path under the app's addresses (kept only
then) — from anywhere Silos is reached. The web's `AppFramePage` (route
`app`) draws the iframe alone, full height, beside the
apps rail (what its engines run on is in the app's panel, «The apps rail» above); the record page skips
the new tab for a record with `door` and navigates there, the sign-in link
handed in memory (`lib/frame-src.ts`) as the frame's first address. The
app's page is read from the silo's descriptor (`doors`, from the manifest),
never from the URL; page and link are both checked (`frameAddress`): this
origin, one of the app's declared addresses.
`providers` (`server/src/apps/providers.ts`, Roam 0.4.0) writes the operator's
keyed gateways (`ProvidersStore`, kind `anthropic-compatible`; never an
account, an engine's login or a key for an engine's catalogue) to
`{data}/<into>` before every start, format `pi-models` (`api:
anthropic-messages`, `apiKey: !cat '<file>'`), each key alone in
`{data}/.silos/providers/<id>.key` (0600). `<instance>/providers.json` keeps the
hash of what was written: a file that differs is left and the record's `why`
says so. An entry's key is `silos-`, the label's letters and digits, and a few
characters of a hash of the provider's id (Roam shows that key, ignores the
entry's `name`, and derives its own id for the provider from it): it reads,
two providers with one label stay two, and a renamed provider is a new entry
for the app. A label with nothing to show leaves the hash alone. The label
also shows in the name of a model two providers give. Roam
left alone falls back to the provider whose id sorts last and its first model
by name, so `pi.json` beside the file states the default, by position: the
first model of the first provider. The keys are masked in the app's log like its secrets, and removed at
retire. A change in Settings reaches the app at its next start. Its spend there
is not in Silos' usage. Roam reads `<--dir>/models.json`, never `~/.pi/agent`.
`add` lays each package's files in `{data}/<into>` before `run`
(`InstanceRecords.layAdded`): `bundled` from Silos' own `apps/<name>`
(`steps.ts BUNDLED_DIR`; shipped in the npm package and the image), `npm`
via `npm pack` + `tar` (`MachineHost.fetchAlone`, scripts off); a note
`added.json` beside `data/` says what was laid and its tree hash — a changed
folder is laid again (the old one to the trash), one Silos did not lay fails
the start untouched, one for a dropped entry goes to the trash. Roam's relay
plugin is `apps/roam/door` (bundled `roam/door`).

The targets are hands behind one seam (`apps/target.ts`: `prepare`, `put`,
`run`, `switchOver`, `halt`, `live`, `healthy`, `takeDown`, `dataGone`,
`ran`): the record, the state machine, the guards, the versions, the sign-in
capture and the keepers' messages are the engine's, one for every target;
`this-machine` is built inside it over the `MachineHost`. `railway`
(`apps/railway.ts`) drives Railway's GraphQL API with `fetch` from the
server (never the CLI, which does not take a workspace token), RAILWAY_TOKEN
read from the Vault per call and sent only as the `Authorization` header.
`run`: creates — or reuses, by the ids the record keeps in its internal
`platform` (project, environment, service, volume and its name, domain, the
deployment that runs) — the project (`apiToken.workspaces`: exactly one, else
refused in words), a bare service, the volume at `data.mount`, the service
domain (`targetPort` = the declared port; `{host}` is that domain), the
variables (`variableCollectionUpsert`, `replace`, `skipDeploys`: the declared
values resolved, `PORT`, the delivered secrets — `steps.ts imageEnv`, never
a credential or a reserved name), then the image as the service's source
with `healthcheckPath`, then `serviceInstanceDeployV2`. Each id is persisted
the moment it is given: a refusal halfway leaves everything made on record
and the next start goes on from there. Health: the NEW deployment's status
`SUCCESS` AND a GET of the path at `https://<domain>` below 400; a status
that ended (FAILED, CRASHED, REMOVED) fails at once; not up within the
window, the deployment is removed. The deployment's log
(`deploymentLogs`) feeds the engine's output sink — the sign-in match into
memory, the masked tail — during the health wait and on supervision ticks
for 10 minutes after the deploy. `halt` (stop, and a failed start)
removes every live deployment of the service; the service, volume and
domain stay. `takeDown` (retire) deletes the domain and keeps project,
service and volume (`data` names the volume; `dataGone` is never true: the
kernel cannot see the owner delete it on Railway). `switchOver` is nothing: a
service with a volume never overlaps deployments, so an upgrade's new
deployment replaces the old one and a failed one is followed by a deploy of
the previous `{version}`. `live` is the recorded deployment's status (ended
⇒ the supervision deploys it again after its growing wait). Railway's
errors become the record's `why` in plain words (`railwayWords`: an expired
trial, a token refused, rate limits — 429 is waited out three times).
`SILOS_RAILWAY_API` points the target at another GraphQL endpoint (a test
bench).

**What an update says it widens** (`apps/consent.ts`, the one rule). What
an app is given, can reach, runs and downloads is one list read from its
declared steps and secrets (`STEP_RULES`, a rule per step kind): the sheet
that adds an app says the words of that list (`targetWords`), and an update is
the difference between the installed manifest's list and the pending one's —
each difference `widens`, `narrows` or `changes`, with a sentence from the
owner's side, plus what stays («Orca still runs Claude Code…»). It fails
closed: a step, a key of a step or of an app with no rule widens when it
differs, added, changed or removed (`appsChange` gives it a line too, so the
floor holds it). A new step kind needs its rule (a test walks `STEP_KINDS`).
`GET …/consequences` answers it as `derived.update.summary {widens, lines}`,
with the silo's own loosenings (`loosening`) in the same list; the web
computes nothing and says «nothing it may do widens» only when `widens` is
false. A word of that list is `minor` when it hands the app nothing of the
owner's and reaches nowhere (its own home folder, the machines it is asked
about, the two lines of where its door answers, a package Silos ships): the
add sheet folds exactly those (`AppTargetDialog.minor`), and anything no rule
marks stays in the open. The digest an approval sends covers the submission and the installed
manifest it replaces (`digestOf`): 409 if either is not what was read.

**The other upgrade switches** — the same three words for every thing that
has versions, one control per thing:

- _A silo Silos ships_ (`installer.ts` `updateBuiltin`, `siloSwitch`): its
  upstream is the release of Silos. The switch lives in the operator's store
  (`operator.ts` `versionSwitch`; absent = auto, the kernel's default), set on
  the silo's page (`POST /api/silos/:id/version-switch`, the owner's alone;
  409 for a silo with no upstream). At boot a newer shipped manifest is
  applied only under `auto` and only when `floorLines` is empty — a loosening
  of fence or authorization (`loosening`), a difference under `spec.apps`
  (`appsChange`), a change to `producer.instructions` (`instructionsChange`) or
  to the conduct texts (`conductChange`). Otherwise (`manual`, or a floor
  line) it lands as a pending submission of the kernel's (`source: 'shipped'`,
  by `silos`), reviewed with its diff like any update; it is offered once
  (a pending one of that version, or an owner's own pending submission, is
  left alone) and a rejected version (the `rejected` event's
  `detail.version`) is never offered again. `pinned` keeps the installed
  one. A version submitted through the door lands pending whatever the
  switch says.
- _An engine_ (`harness.ts` `switchOf`/`setSwitch`/`updates`, contract
  `HarnessVersions.selfUpdate`): the switch is written only in the engine's
  own documented setting — Claude Code's `DISABLE_AUTOUPDATER` under `env` in
  `~/.claude/settings.json` (absent = it updates itself; `"1"` = it does
  not, `claude update` still works; `DISABLE_UPDATES` reads as pinned and is
  never written), OpenCode's `update` in its global config (`auto`,
  `notify`, `disable`). The engine's file is read first, so a hand edit wins;
  where one setting serves manual and pinned, Silos keeps which one in
  `<dataDir>/engine-switches.json`. Silos never runs an updater for the
  switch; Pi declares no setting and offers none. A manual engine whose
  published latest is newer raises one routine row (`inbox.ts`
  `engineUpdateRow`, door Settings › Engines), warmed with the verdicts.
  Set in Settings › Engines (`POST /api/harness/switch`, the owner's alone).
- _Silos itself_ (`self-update.ts`, `<dataDir>/self-update.json`): manual by
  default (the `silosUpdate` row), pinned (none), and `auto` only for an npm
  global install running as the service (`underService`: the systemd user
  unit's cgroup or the LaunchAgent's `XPC_SERVICE_NAME`); anywhere else
  (`autoRefusal`: source checkout, npx, Docker or Railway image, no service)
  the switch leaves auto out and says how. Auto, once an hour, starts the
  documented `silos update --version <to>` detached (output to
  `logs/self-update.log`), and `silos update --version <from>` when it
  fails; the next boot compares the running version with the attempt —
  still on the old one → `failedVersion`, one row, never retried by the
  switch. Set in Settings › About (`POST /api/update/switch`, the owner's
  alone; `GET /api/update` carries `switch`).

**The machine's vitals** (`server/src/machine-sampler.ts`, `GET /api/system`
in `routes/system.ts`) — disk and RAM cannot be
derived backwards, so they are sampled: the resident's tick (the titler's
lane) samples at the first tick of each process and then hourly, appending
`{at, disk:{capBytes,usedBytes,bytes}, mem, load}` to
`<dataDir>/machine/<YYYY-MM>.jsonl` (UTC month; 12 months kept, older files
deleted on write). Disk attribution: `transcripts` = the roots of the
file-backed readers (`SessionIndex.transcriptRoots`), `trash`, `worktrees`
= the live `worktree` records' dirs, `agentState`, `other` = used − sum.
Sizes from `du -sb` children (`du -sk` × 1024 off Linux: BSD du has no `-b`) (bounded timeout; a timeout leaves the group at
0, its bytes in `other`), the disk from `statfs` on the dataDir — never a
walk in-process. The route serves the last sample per local day (30 days),
the last per UTC hour of memory (7 days; an hour with no sample is absent —
a gap the web draws, never interpolated), `now`/`trash` from the latest
sample, load and total memory live.

## A task's life

1. The owner gives a task to an agent in New task («Give to X» starts an
   agent On its own; «Give and open …» opens one Only when told with it;
   «Save for later» leaves it pending). An agent may also write one in `plans/` for another agent;
   a message to that agent is read at its next conversation, and starting
   it is the owner's gesture.
2. Given to an agent On its own: Task mode wakes it in the task's
   conversation. Only when told: it waits for the owner to open it.
3. The session's briefing tells the agent who it is; it claims the task and
   works.
4. Needing the owner, it leaves `waitingOn` with its question → Needs you
   with buttons.
5. The owner's answer (`POST /api/tasks/act` `answer`: the note, the wait
   out, the state — one write) wakes the agent in the same conversation.
   Its finished work waits in `in_review` on whoever it names; the owner
   Approves (done, nothing woken) or Sends back (answer → pending).
6. It releases with `done`; what depended on it is unblocked and a bound
   owner of it wakes; repeat.
7. Needing another AGENT — a question or a review, not work (work is a task
   of that agent and a `dependsOn`, in the same plan file) — it asks through
   Silos (`POST /api/tasks/ask`): the request wakes nobody, the other agent
   sees it at its next heartbeat or conversation start, and its answer
   (`POST /api/tasks/ask/answer`) lands on the task and wakes the one who
   asked.

**Every open task has a next** (`silos/task-flow.ts` is the one source, held by
`server/test/task-flow-invariant.test.ts`): a guard — a LIVE conversation (`taskLive`, the 2 h
rule), a wake on its way, a person owning it with nothing open below, a next
check someone fires, a guarded blocker chain — or a stall, or one of the
owner's rows. `own()` is written once, in order (closed · live, a wait or a
check ahead (an AGENT's `in_review` before that: guarded only by a reviewer
named — a `waitingOn` whose owner is not the task's own, Silos' `unstick`
wait included; a next check reviews nothing, a wait on itself is
`review-without-reviewer` and no relay row — `reviewerNamed`) · nobody owns it → `unowned` · a bound owner's past
check · a person's review · open dependencies → walked, a PERSON's too, except without the
request's live facts · a person's → guarded · blocked naming nothing →
`blocked-on-nothing` · the agent's own). Ten causes, one meaning each
(among them `unowned`, `blocked-on-nothing`, `blocker-missing`,
`blocker-cycle`). The walk has no depth cap and looks at
each task once per call. Every stall has a SEAT (`stalledAt`, by position:
the bottom of the chain, the task that declares a dead link, each member of a
cycle — its `stalledBy` the next member — or the first member a task reaches)
and through it ONE way out (`stallExit`): a bound seat whose owner can clear
it is Task mode's `stalled` wake (a cycle's names the other member); every
other seat is one of the distinct seats Needs you's «N tasks sit untouched»
counts (nobody's, a person's, an unbound agent's, owner-cannot-run,
owner-outside-project — an agent owner that does not work in the task's
project, judged before anything live: the owner gives it to an agent of
the project); a task
seated elsewhere has its seat's way out — no wake, not counted, and in «Coming
to you», the turn sentence («Waiting — waits on …») and `view=untouched` it is
not «stalled» (they read `stalledAt === id`). A dependency on an id the plan's
file holds but can't build (`KindRecord.unreadableSiblings`, from the reader's
remarks — `voice.baseRecordOf`) is guarded by the «can't be read» row: no
stall, «waits on <ref>, which Silos can't read». The stall episode's shape
carries its blockers' states (a chain cause that goes and comes back is a new
episode). `idle` («Not started
— nobody is on it») asks for no conversation LIVE, not for none listed; a
past `nextCheckAt` guards only a bound owner's task (Task mode fires or
clears it — anyone else's falls to the owner's start or `owner-cannot-run`);
a `blocked` task whose declared dependencies are all done, with no wait and
no check ahead, reads as `pending` in every reader (`taskStateRead`). The
kernel's `idle` / `waitsStart` / `live` ride Task mode's snapshots with the
stall (`voice.taskFlowRecords`): the heartbeat's «yours» reads `idle`, and the
owner's «Start X ›» is refused only by a live conversation (a bearer's assign
keeps its lock on any current one). A wait naming an agent is one of two: Silos carries it — an ASK linked and in reach, a guard
(`flow.asked`) — or it is `waitsOnRelay`, the owner's to relay, its row in
Needs you «X waits on Y — <action>» (the task page says which: «Y sees it at
its next beat» / «you relay»). Task mode supersedes a
`stalled` wake whose episode no longer exists («the task moved on first»);
every hold on a queued wake carries its class (`Wake.holdClass`); «Open chat»
marks the wakes it folds in delivered when its turn starts. A console hold
writes the conversation holding it (`holdSession` — absent when the tmux probe
failed: `CONSOLE_UNSURE`, never said open) and its first pass (`heldSince`),
both carried over a pass that stops earlier at the engine, a retry or the
limit; Needs you reads them from the store alone (never a tmux probe) for
«X's console on «title» is open and idle — N wakes wait for it» (due, one per
conversation, its thread not live past the 2 h rule, Seen by conversation +
heldSince). A read that fails never lets go of a hold: a limit hold keeps its
`until`; an engine hold is kept at most `LIMIT_RETRY_MS` from the first failed
read (`engineUnreadSince`, «Silos couldn't read its engine»), then it goes. Two more rows:
«N closed plans still have open tasks» (routine, read from `plans/closed/`
through `plans-closed.ts`, never a list) and «N tasks in <plan> can't be
read» (due, the reader's why — the same why the 404 of claim / assign /
release gives for an id the file holds but can't build).

**Agent ↔ agent: ONE fact per task** (`server/src/task-asks.ts`). Two fixed rules: the REQUEST never wakes the other agent, the ANSWER wakes the one who
waits. For work nothing is built (a task of the other agent + `dependsOn`).
For questions and reviews:

- _The fact._ `POST /api/tasks/ask {plan+task | key, to, action, asked?,
review?, turn}`, the bearer of the task's OWNER (another's task 403; the
  owner's credential 403 naming its own verb, `act answer`), stores in Task
  mode's store `armed[key] = {to, action, asked, at}` (action ≤ 80, question ≤
  500 — exactly what the file gets) and writes the plain wait of today, no id
  in the file: `waitingOn {owner: to, action, asked}` + `blocked` (`in_review`
  with `review`). Every judgement happens inside the write's mutator on the
  file read now; 409s in their words (closed, `to` itself / not in play / the
  owner, another wait already, a review with an open dependency, Silos'
  `unstick` prefix, the daily `ASKS_PER_DAY`, and «asked N times today on
  this task» once `ANSWERS_PER_TASK_DAY` `answered` wakes of that answerer on
  that task were delivered in 24 h — the cap is at arm time, nothing held). A
  repeat is idempotent and never renews `at`; re-arming over its own linked
  wait replaces it keeping `at`; a hand-written identical wait is adopted. An
  ask from an unattended turn carries the existing `ask` mark. `armed` and
  `armsToday` are copied field by field in the store's `load()`.
- _Linked is derived._ At read time the file's wait matches the fact in
  owner, action and `asked ?? ''` (`task-flow.ts askLinked`, `TaskEnv.askOf`;
  a reader without the key reads the relay). A fact goes only when answered,
  replaced by the task's next ask, or `WAKE_KEEP_MS` old — never by
  comparison: a wait that stops matching (edited by hand, the store reset, a
  plan unreadable or `plans()` null at boot) simply reads as the relay, and a
  read that fails changes nothing.
- _Reach._ Linked on an AGENT's open task and the asked agent's next
  heartbeat counted FROM the ask (`askSeenByOf` → `period.ts nextSlot`, never
  from now — it does not flicker) within `ASK_REACH_MS` (24 h), and only until
  then, it is a guard (`flow.asked`) and no relay row; an asked agent not
  bound, Only when told, archived, without a period or asleep past it is the
  relay from minute zero. Silos' own wait is never relay; a task of the owner
  (or a person) waiting on an agent always is.
- _Seen._ The asked agent sees its linked, open asks — the text from the
  store, never the file — at a start (`inbox.py` GET
  `/api/agents/<self>/asks`, and its byte-pinned twin `inbox-text.ts asksText`
  for every turn without hooks and every OpenCode launch) — a review ask (its
  task in_review) carries `review`: the words of the `review` conduct unit in
  force for THAT reviewer (`TaskAsksDeps.reviewRow` → `conductFor`; Silos'
  own in `plans.silo.json`), sent by the server and printed as given by both
  twins (none in force: no review part) — and in its
  heartbeat packet (`ask:<taskKey>`: enters when armed, relisted after
  `PACKET_RELIST_MS`, past its reach too; `later`/`dropped` suppress it; a
  listing in a failed run does not count; `ask:<key>` is a signal of that
  heartbeat). The ASKER's packet lists its own wait once, at birth, as carried
  («<Agent> sees it at its next beat — nothing to do», `flow.asked` riding
  Task mode's snapshots as `TaskSnap.asked`), never weekly; flipped to the
  relay, the weekly `wait:` line returns.
- _The answer._ `POST /api/tasks/ask/answer {key, text, turn}`, the bearer of
  `to`: judged inside the mutator on the file read now (open, linked NOW),
  then ONE write — the note `by: to` (≤ 8000), the wait out, `in_review` →
  `pending`, `blocked` → `pending` when nothing else holds it; only when it
  landed does one store update consume the fact and queue an `answered` wake
  for a bound owner (its text in `wake.notes`, under the day's ceiling, never
  a gesture nor a bypass). A write that fails keeps the fact; answering twice
  is 409. An answer from an UNATTENDED turn: its wake is held with the
  existing `turn` class until that turn's audit is registered (the note then
  carries the audit's readOutside), or — the turn gone and no audit
  `MISSING_KEEP_MS` after — it goes marked «transcript unreadable»; its note
  is marked with its run (`markNote`).
- _Silos' write._ Every write of the ask and its answer is Silos' own, registered with the stamper
  (`PlansProvenance.ownWrite`: expected, and the snapshot's base for that
  key), so an unattended turn that answers and edits the same plan never
  reverts it.

**Read once per pass** (`server/src/pass.ts` — the event loop the
owner's consoles ride on must never freeze for seconds): a task's flow is evaluated ONCE
per synchronous pass, whichever readers ask — the inbox's lines, Task mode's
snapshots and look, the escalation, the start page's board, a records page (`taskFlow`
memoizes on the reading's own objects, the clock, the agent test and the
live facts; `taskFlowEvaluations()` counts the work). A pass ends at the next
microtask, so nothing survives an await; a writer of what a flow reads ends
it early (`endPass()`: Task mode's store and its turns in flight, the agent
registry, the territory store, the kernel's refresh, the thread cache's drop).
`index.ts` keeps its per-pass task map (`tasksThisPass`, also behind
`taskNowOf`) the same way. A task's liveness asks its own thread's
conversations — `threadMembership.sessionsOf` is `belongs` indexed once per
membership (5 s, like the chains) — never every conversation of the install.

**Silos writes in plan files too** (team-plan lists it for agents): claim
and release (the owner's with its wait), the owner's gestures (`act`: Done /
Drop / Reopen / Park / Resume / Remove the dependency / answers / Approve /
Give to…), the owner's note and the reopen it carries in the same write, a
task the owner creates through Silos (`new`: born with its note and
conversation), Task mode's cleared `nextCheckAt`, an escalated stall
(`blocked` + `waitingOn`), an ask through Silos and its answer (the asker's
wait and state; the answerer's note, the wait out, the state), the project's
list's rotation. An agent re-reads
before it writes. Inside a project plan files are shared by convention;
another project's are behind the fence and behind the API (append-item and
every task verb find only the bearer's projects).

## The API and the environment

**`/api` is the web client's private API.** Its routes change with the UI
and carry no compatibility promise, with two exceptions that are contracts:

- **The agent-facing subset** (`server/src/agent-authz.ts`) — what a request
  with an agent's bearer token may do. Reads are a list of routes, each with
  its bound (`agentMayRead`): `GET /api/agents` (its own record and the
  agents of its projects as roster rows — id, name, emoji, the folders they
  share, the mission's first sentence; the owner's desk reads all),
  `/api/agents/<self>/messages` (servable only) and `/messages/sent`,
  `/asks` (of its projects), `/vault` (a shared entry says «shared», never
  the other agents' ids), its automations (without run logs) and the
  built-in templates, its tasks by session (another agent's conversation
  answers as none), its own silo merges and proposals. The agent page's
  other reads (territory, skills catalog, output styles, loaded, context,
  tools) are the owner's screen. Task verbs (`claim`, `release`, `assign`,
  `ask`, `ask/answer`) find only the tasks of the bearer's projects — a task
  elsewhere is «no such task»; an ask's `to` is an agent of the task's
  project. Writes:
  messages (`POST /api/agents/<id>/messages`, `PATCH` its own), its own vault
  bindings, its own automations (`POST`/`PATCH`/`DELETE /api/automations…`,
  templates' `use`/`preview`), proposals, the trash door (`POST
/api/trash`; and the read `GET /api/trash/requests/:id`, its own request's
  state only — nothing under `/api/trash/files`), tasks (`claim`, `release`,
  `assign`, `ask`, `ask/answer`), its heartbeat (`considered`,
  `heartbeat/sleep`), silo records (`record/append`, `validate`,
  `submissions`, its own `records`/`proposals`), and every verb on the signer
  route `/api/egress/<NAME>/…`. The plugin's hooks and skills use only this
  subset.
- **Webhooks** — `POST /api/hooks/<automation id>`, authenticated by the
  automation's secret in `x-hook-secret` (no token, no session). An agent's
  bearer and turn beside it are not needed and never refused: they only say
  which run called (_Chains_).

**Environment.** Everything is optional; the defaults are a local install.

_Operator settings:_

| Variable                            | Default                                                                                          | What                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SILOS_DATA_DIR`                    | `~/.silos`                                                                                       | Silos' own state (agents, token, trash, cache, silos…)                                                                                                     |
| `SILOS_ROOT`                        | `~/.claude/projects`                                                                             | where Claude Code's transcripts are read                                                                                                                   |
| `SILOS_HOST`                        | `127.0.0.1`                                                                                      | bind address (`0.0.0.0` only in a container behind its proxy)                                                                                              |
| `SILOS_PORT` / `PORT`               | `3210`                                                                                           | listening port; `PORT` is the PaaS fallback, `SILOS_PORT` wins                                                                                             |
| `SILOS_APPS`                        | —                                                                                                | apps a NEW Silos starts with (`orca`), read at its first start only — _Apps a deploy declares_                                                             |
| `SILOS_TOKEN`                       | generated into `<data>/token`                                                                    | fixes the owner's access token (and rotates it when changed)                                                                                               |
| `SILOS_PUBLIC_URL`                  | Railway's domain, if any                                                                         | this instance's public origin (its Silos ID registration); may also live in `<data>/server.env`                                                            |
| `SILOS_ID_URL`, `SILOS_OWNER_EMAIL` | —                                                                                                | remote sign-in through a Silos ID broker (`docs/deploy/railway-template.md`); may also live in `<data>/server.env` (the environment wins)                  |
| `SILOS_TELEMETRY`                   | on                                                                                               | `off` stops telling the Silos ID broker this instance's daily use (hours open, turns, version — `instance-usage.ts`); may also live in `<data>/server.env` |
| `SILOS_OPENCODE_BIN`                | `opencode` on `PATH`                                                                             | the OpenCode binary                                                                                                                                        |
| `SILOS_OPENCODE_DATA`               | `$XDG_DATA_HOME` or `~/.local/share`                                                             | where OpenCode's database is read                                                                                                                          |
| `SILOS_TMUX_SOCKET`                 | `silos` for the account's own `~/.silos`; `silos-<8 hex of the data dir>` for any other data dir | the tmux socket name the consoles live on — one per data dir, so an instance on throwaway data never lists, sleeps or ends the consoles of another         |

_Test-harness switches_ (the e2e harness and isolated servers; not product
settings): `SILOS_HOME` (the home whose `~/.claude` is read),
`SILOS_CLAUDE_MANAGED_DIR` (Claude Code's managed-settings dir),
`SILOS_WEB_DIST` (the served bundle), `SILOS_PROC_ROOT` (a fixture `/proc`),
`SILOS_APPS_REGISTRY` (the npm registry app instances are checked against and
installed from — a mirror, or a test bench's local one; the public registry
otherwise), `SILOS_NO_APPS_SUPERVISION=1` (no supervision pass over app
instances),
`SILOS_NO_EPHEMERAL=1` (show sessions under the tmp folders: the OS tmpdir and `/tmp`, as written and resolved — `ephemeral.ts`),
and the background readers each turned off with `=1`:
`SILOS_NO_AUTOTITLES`, `SILOS_NO_DIGEST`,
`SILOS_NO_PROCESS_SCAN`, `SILOS_NO_WORKTREE_SCAN`,
`SILOS_NO_TASK_WAKE_DELIVERY`, `SILOS_NO_ACCOUNT_LOAD`,
`SILOS_NO_MODEL_CATALOG`.

The other `SILOS_*` names (`SILOS_API`, `SILOS_AGENT_ID`,
`SILOS_AGENT_TOKEN`, `SILOS_SESSION_ID`, `SILOS_TURN`, …) are set BY Silos
inside the agent processes it launches, for the plugin's hooks and skills;
an operator never sets them.

## Where to look

| Concern                                                                                                                               | Code                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| plan files read/watch                                                                                                                 | `server/src/silos/reader.ts`, `server/src/knows-watcher.ts`, `server/src/plans-closed.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| whose turn a task is                                                                                                                  | `server/src/silos/turn.ts`, `task-flow.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| claim/release/assign/link                                                                                                             | `server/src/routes/console.ts`, `plugin/context/recipes/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Task mode wakes                                                                                                                       | `server/src/task-mode/`, `conversation-live.ts`, `turn-slots.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| agent ↔ agent asks                                                                                                                    | `server/src/task-asks.ts`, `silos/task-flow.ts` (`askLinked`, `askReaches`), `routes/console.ts` (`/api/tasks/ask`, `/api/tasks/ask/answer`, `/api/agents/:id/asks`), `heartbeat-packet.ts`, `plugin/hooks/inbox.py` + `harnesses/inbox-text.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| control and heartbeat                                                                                                                 | `server/src/control.ts`, `heartbeat*.ts`, `resident/heartbeat.ts`, `own-turns.ts`, `routes/heartbeat.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| limits by place, asked or own, quiet turns                                                                                            | `server/src/limits-store.ts`, `routes/limits.ts`, `limits.ts`, `initiative.ts` (`taskWorkClass`, `runWorkClass`), `quiet-turns.ts`, `task-mode/briefing.ts` (`unattendedLine`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Needs you                                                                                                                             | `server/src/inbox.ts`, `harnesses/inbox-text.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Usage                                                                                                                                 | `server/src/usage.ts`, `usage-ledger.ts`, `usage-attribution.ts`, `routes/usage.ts`, `harnesses/claude-code/usage-records.ts`; web `components/UsagePage.tsx`, `lib/usage.ts`, `lib/usage-door.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| the start page's Since, Welcome and an agent's first minute                                                                           | `server/src/home-since.ts`, `routes/board.ts`, `slug.ts`, `routes/agents.ts`; web `lib/since.ts`, `components/home/SinceBand.tsx`, `components/Welcome.tsx`, `components/agent/FirstMeeting.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| fence                                                                                                                                 | `server/src/territory.ts` (the other-projects group: `project-scope.ts`, `Harness.projectStores`; smoke: `scripts/territory-smoke-files.mts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| project boundary                                                                                                                      | `server/src/project-scope.ts`, `plugin/hooks/roster.py` + `harnesses/roster-text.ts`, `silos/bearer-scope.ts`, `agent-authz.ts`, `test/project-boundary.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| skills MCP servers serve (the listing record, placement, the catalog's `mcp` entries)                                                 | Claude Code `harnesses/claude-code/loads/skill-names.ts`, `context.ts` (`served`, `servedEver`), `reader.ts` (`servedOf`, `servedSkillNames`), `loads/inventory.ts` (`served`, `servedUnplaced`), `started-with.ts` (`servedDrafts`); neutral `folder-loads.ts` (`cachedFolderLoads`, `ServedSeam`), `complete-service.ts` (`withServed`, `servedSkillsOf`, R8 in `visibleSkills`), `routes/skills.ts`; web `lib/knows.ts` (`countsAsLoaded`), `components/knows/KnowsLibrary.tsx` («Served by MCP servers»), `lib/loads-view.ts` (`servesWords`)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| what a conversation loads (Tools, Skills' account rows, Memory's personal switch, the alert, the starting set)                        | neutral `server/src/folder-loads.ts`, `tool-health.ts`, `start-health.ts`, `switch-proof.ts`, `loads-check.ts`, `folder-personal.ts`, `starting-set.ts`; Claude Code `harnesses/claude-code/loads/`, `local-settings.ts` (the one writer), `local-holds.ts`, `turn-status.ts`, `personal-instructions.ts`; OpenCode `harnesses/opencode/loads.ts`; web `lib/loads-view.ts`, `lib/loads-weight.ts`, `lib/starting-set.ts`, `components/knows/OriginHead.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| instruction files (Memory's rows, the write boundary)                                                                                 | neutral `server/src/folder-instructions.ts`, `memory-service.ts`, `routes/files.ts`; Claude Code `harnesses/claude-code/instructions.ts`, `instructions-record.ts` (the one transcript reader, also Started with's); OpenCode `harnesses/opencode/instructions.ts`; tests `memory-service.test.ts`, `memory-api.test.ts`, `loaded-at-start.test.ts`, `started-with.test.ts`, `harness-conformance.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| the packaged command (`silos doctor · service · update · uninstall`)                                                                  | `scripts/pack-npm.mjs` (the bin: no subcommand = start the server, after checking that `node-pty` loads — it ships as an optional dependency so a failed native build never aborts the install, and the bin names the toolchain fix), `server/src/cli/` — a second program entry beside `index.ts`; decisions are pure functions (`doctor.ts`, `service.ts`, `update.ts`), `main.ts` reads the machine. On macOS node-pty starts every terminal through its `spawn-helper`, which its npm tarball ships without the exec bit: the server at boot and `silos doctor` make it executable (`server/src/pty-helper.ts`), and the doctor fails with the `chmod +x` when it cannot. The service is a systemd USER unit / LaunchAgent that stops the server process only (consoles are tmux sessions and survive) and carries PATH + `SILOS_PORT/HOST/DATA_DIR/ROOT`, never the shell's engine variables                                                                                                  |
| seals (integrity of `~/.silos` and engine config)                                                                                     | `server/src/seals.ts`, `seal-regimes.ts`, `seal-hooks.ts`, `routes/seals.ts`; what the engine changed in its own configuration (page lines: engine-keys-only settings diffs, plugin version moves) is kept in `seals.json` (the newest 50) and listed under Claude Code in Settings › Engines (`web/src/components/settings/Engines.tsx`) — never Needs you                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| the event loop (one loop relays every live console)                                                                                   | no synchronous child process in the server: tmux is called async and bounded (`terminal-service.ts tmuxExec`, 5 s, SIGKILL — its own bound, not execFile's `timeout`, which after an event-loop block longer than the bound destroyed the output of a call that had finished and answered an empty success: every live console read «gone» and lost its turn, silos#t80; acts that change one console run on its key's promise chain; `;`-chained tmux commands where one call does), guarded by `server/test/no-sync-spawn.test.ts` (allowlist: the CLI, two bounded git calls). Stalls are measured permanently by `server/src/loop-stalls.ts` (a 100 ms unref'd timer that measures its own lateness): counts and worst over 200 ms for the last minute / hour / since the listen, one log line per stall over 500 ms (at most one per 10 s, swallowed ones counted into the next) — `curl -s 127.0.0.1:3210/healthz` from the machine shows them (`loop`; a remote caller gets `{ ok: true }`) |
| engines                                                                                                                               | `server/src/harnesses/`, `docs/harnesses.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| transcript reads and the session listing (no event-loop freeze)                                                                       | `server/src/jsonl-lines.ts`, `harnesses/claude-code/reader.ts`, `harnesses/claude-code/started-with.ts` (`TranscriptStartedWith`), `server/src/session-index.ts`; tests `transcript-yield.test.ts`, `started-with-follow.test.ts`, benchmarks `perf-transcripts.bench.test.ts`, `heavy-lines.bench.test.ts` (`SILOS_BENCH=1`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| processes conversations left (the System silo, kernel kind `process`)                                                                 | `server/src/silos/processes.ts` (records, attribution, redaction), `silos/proc-table.ts` (async bounded /proc reader), `harnesses/contract.ts` `traits.sessionEnvKeys`; manifest `docs/standard/reference/system.silo.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| worktrees conversations left (the System silo, kernel kind `worktree`, kernel-verb `remove-worktree`, Silos closing merged idle ones) | `server/src/silos/worktrees.ts` (git reads, states, removal, the auto-close), `harnesses/contract.ts` `HarnessReader.worktreeSessions` (Claude Code: `harnesses/claude-code/reader.ts`), `ProcessRecords.inside`; manifest `docs/standard/reference/system.silo.json` (second view)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| skills sync                                                                                                                           | `server/src/skill-install.ts`, `plugin/skills/releases.json`, `scripts/skill-releases.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

# Changelog

All notable changes to Silos are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.0] - 2026-12-29

### Changed for installs

- Nothing to do by hand for most installs: what will look or behave
  differently after updating is listed here. Two cases ask something of you —
  a script that approves silos through the API, and consoles left running
  under a data directory other than `~/.silos`.
- **Home is now your apps.** `/` shows what runs on this machine; Needs you,
  the week and the rest of the old start page are at `/console`, where
  notifications now open. A rail on every page leads to Home, the Console,
  each app, Add and Settings, and the conversations sidebar shows only on the
  Console's pages.
- **Settings is regrouped** into Silos (Access, People, Accounts & providers,
  Projects, Silos, Notifications, Appearance, About) and Console (Engines,
  Territory, Archived agents, Memories, Skills, Maintenance). Accounts &
  providers is now one list, and Engines shows one part at a time.
- **A model provider with no key runs nothing.** A turn or a console on it is
  refused with the reason, and a fallback chain skips it.
- **A new version of a silo that Silos ships can wait for you.** One that
  loosens a limit or changes what agents read is shown with its differences
  instead of applying at start.
- **Approving a silo through the API needs the digest** that its consequences
  answer. A request without it, or with an outdated one, is refused.
- **More is read from outside and kept on disk.** Silos reads a public price
  list once a day (`SILOS_NO_MODEL_CATALOG=1` turns it off), and keeps
  snapshots of git folders in its data directory to show what each turn
  changed.
- **A Silos with a data directory other than `~/.silos` now uses a tmux
  server of its own.** Consoles left running from before the update are no
  longer listed there; end them by hand.

### Added

- **Apps: add Orca and use it inside Silos.** One button adds, installs and
  starts it; it opens in Silos' window behind your sign-in, with the Claude
  account or model provider you pick, your project folders and any secrets it
  declares. Orca's publisher ships files for Linux x64 and arm64 only. What it
  runs is not counted in Silos' usage, and Silos' limits on agents do not
  apply inside it.
- **Apps are looked after.** A new app updates by itself; you can choose to
  update it when you say, or never, and go back a release. A release that does
  not come up is replaced by the previous one. A newer way to run an app shows
  what it newly gets before you press Update.
- **An app's page and panel** show its state, what it runs on, the machines it
  works on and who reaches it. You can get a one-use sign-in link for another
  device, or open the app to anyone with its address. Retire keeps its data,
  and turning off an app's silo stops it without starting it again when you
  turn it back on.
- **A deploy can start with apps.** `SILOS_APPS=orca` adds and starts Orca at
  the first start of an empty data folder, and never afterwards.
- **People.** The owner adds other emails that may sign in; no email is sent.
  They get the owner's access, except changing this list, and removing one
  ends their sessions at once.
- **The Console can be turned off.** It is part of Silos and on by default.
  Turning it off hides it; agents, automations and heartbeats keep running and
  nothing is deleted.
- **Settings › Projects** lists your project folders and the apps that are
  handed each one.
- **Codex**, in chat and in its console, on its own login or on a model
  provider that serves the Responses API.
- **Pi**, in chat and in its console, on its own login or on a model provider
  Silos holds, with the model picked from what that provider reaches.
- **More engines.** Settings › Engines adds agents that speak the Agent Client
  Protocol from a public list, without a restart. They run in chat only, on
  their own login, and Silos' territory limits cover only part of what they
  do.
- **Changes.** A conversation's column lists what each turn changed in its git
  folder; read it as a review and send your line comments to the agent as one
  message.
- **A shorter first run.** Start with an app, or say what you want done and
  Silos makes the agent. A machine that already has conversations can bring
  their folders in as projects.
- **A conversation can follow its agent to another engine.** What was said is
  written out and the agent gets a task, on its current engine, that names it.
- **Update choices** for each engine that has its own setting, for each silo
  Silos ships and for Silos itself, which can update on its own only as an npm
  global install running as a service.
- **A trusted proxy** can be declared in Settings › Access, so that sign-in
  limits count each visitor behind it.
- The cost line prices a subscription's tokens, and other unpriced ones, at
  public API prices.

### Changed

- **A message from another agent reaches a live console at its next prompt**,
  instead of waiting for the agent's next conversation.
- Any agent name is accepted unless another active agent has it, or it is
  mostly symbols.
- On a phone, questions, approvals and proposals can be answered from the
  conversation, Console and Chat are in the header, and Memory and Skills are
  one list.

### Fixed

- **Automations are no longer lost or looping.** A one-off that failed or
  missed its time asks in Needs you, automations that write each other's files
  stop after one round, a watch's check has a deadline, and «conversation
  finished» hears consoles of every engine.
- **What you send stays in the conversation you wrote it in.** A turn you
  stopped is never sent again, and a turn resent after a usage limit keeps its
  conversation's settings.
- A new console becomes its conversation on every engine, and one that moves
  on to another session says so.
- A model picked for one provider is no longer sent to another.
- Saving a file keeps its permissions, and the editor asks before writing over
  a change made since you opened it.
- Plan files that cannot be read, two tasks with the same id and trashed items
  that could not be purged now show in Needs you.
- Restoring from the trash works after a folder setting changed, and closed
  plans are no longer cut off after a number of files.
- A second Silos on the same machine no longer lists, sleeps or ends your
  consoles.
- Muted and terracotta text is easier to read.

### Security

- **Sign-in attempts are limited per visitor** behind a tunnel or a declared
  proxy, so a stranger can no longer lock the owner out.
- **An open connection ends with its sign-in.** Signing out, an expired
  session, a removed email or a new token closes it.
- **An approval is bound to what you were shown**, and no one writes over
  another author's pending silo.
- **An app's door follows your sign-in.** Signing out ends its access, and a
  write or live connection from another machine must come from the app's own
  address, unless you opened the app to anyone.

## [0.6.1] - 2026-12-03

### Changed for installs

- Nothing to do by hand.

### Fixed

- **macOS: a data directory reached through a link works.** Under `/tmp`,
  `/var` or a linked volume, Silos refused every guarded record in it; it
  now uses the directory by its real path.
- **macOS: OpenCode conversations update live.** macOS reports no file
  event for the writes OpenCode makes to its open database; Silos now also
  checks the database's size and time twice a second.
- Removing a directory where a file was expected is refused in plain words
  on macOS too.

### Changed

- The whole test suite runs on macOS in CI.
- Dependencies: minor and patch updates (Claude Agent SDK 0.3.332, Vite
  8.4, React 19.3, ws 8.23, and others) and current GitHub Actions.

### Security

- `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m) and `ws` 8.23 (memory
  exhaustion through pong replies); `npm audit` reports nothing.

## [0.6.0] - 2026-12-03

### Changed for installs

- Nothing to do by hand. A `limits.json` that still carries `secondLook` or
  `codeRule` loads as before; the next write drops them.

### Added

- **Agents ask, the owner trashes.** An agent asks to move a file to the
  trash; the request shows in Needs you and in the conversation's column,
  and Accept moves it. Settings › Maintenance › Trashed files restores it.
  The trash stays closed to every agent.
- **Limits by place.** Settings, project, agent, task and automation each
  show their limit and where it comes from. Work the owner asks for runs
  without a cap; caps apply only to what an agent starts on its own. A
  live command run can be stopped.
- **Trust an agent's proposals.** A per-agent switch (Runs on › Proposals)
  accepts that agent's proposals at once. A mission or a crossing still
  waits for you.
- A command proposal is approved from the card that shows the whole
  command, and can be run at once.
- An agent's «done» carries its evidence: the release refuses a done
  without it, and the evidence becomes the closing note.
- Silos can change what it tells agents (conduct slots in the Silo
  Standard). Installing such a silo shows the exact words and asks when two
  silos clash.
- Skills served by MCP servers show in Skills as their own read-only group.

### Changed

- Deleting an automation moves it to the trash, with Undo. A one-off
  automation that has run reads «ended» and folds under «Clear ended».
- The column's Subagents, Nested runs, Automations and Executing blocks
  open only while something in them runs.
- Task mode needs Plans. Removing Plans says what stops with it, and a
  skill whose silo is off is no longer offered.

### Fixed

- **macOS.**
  - Real consoles start; before, they failed with «posix_spawnp failed».
  - Conversations land in their project: Silos' own temporary sessions
    stay hidden, and a folder is stored as the disk spells it.
  - Subscription usage reads a login kept in the Keychain.
  - Disk sizes show.
  - A stale lock no longer blocks the start.
  - The hooks never trigger the Xcode tools install dialog.
- Projects with very long paths find their conversations: folder keys follow
  Claude Code's own naming.
- Consoles no longer read as «gone» after every server start.
- A fenced agent's shell starts again under Claude Code's sandbox; the
  per-process deny rules made it too large to launch.
- A message you send while a turn is running shows in the transcript as
  «sent mid-turn».

### Security

- The fence also closes the macOS Keychain readers (`security
find-generic-password` and kin).

## [0.5.0] - 2026-11-27

### Added

- **Steer the agent while it works, from chat.** A message sent to a
  conversation whose turn is still running reaches that turn at its next
  step, as typed into a console — no longer queued until the turn ends. It
  shows at once as your message; if the turn has already finished, it is
  sent as the next turn instead, exactly once.

### Fixed

- **A console relaunch no longer splits a conversation.** Claude Code
  2.1.33x records a resumed session's origin in a new way that Silos did
  not read: the conversation broke into pieces, chat forked them again, and
  the real console answered «this thread continues in a newer
  conversation» or stayed on «Opening the real console…». Silos now reads
  that record, keeps the thread whole, and opens the conversation where it
  really continues. Existing transcripts are re-read once on the first start.
- The subscription usage bars no longer disappear after a restart when the
  usage endpoint is rate-limited: the last good reading is kept, marked as
  not current.
- The chat's live activity shows what each tool is running (no more
  «Bash {}»), and repeated calls of one tool fold into one row.

## [0.4.0] - 2026-11-26

### Added

- **Silos says when a newer version is out.** A quiet chip on Home's date
  line and Settings › About name the new version and the exact update line
  for this install (npm/npx, Docker, Railway, a git checkout). The check
  asks the npm registry at most once a day, sends nothing about the
  install, and `SILOS_NO_UPDATE_CHECK=1` turns it off.

- **The column says what a conversation keeps running in the background.**
  The Processes block becomes «In the background»: the engine's own awaited
  commands (a watcher, a long build sent to the background) appear as rows
  with their description and age beside the machine's processes — until the
  engine's own notification ends them.

### Fixed

- **Agents can save their own memory again.** Since each agent got its own
  automatic memory (0.3.0), the territory fence silently denied every
  fenced agent reading and writing its own notes; the agents' bearer
  tokens stay fenced, other agents' memory stays private.
- An adopted conversation whose last turn never closed — its claude
  crashed or was killed before Silos existed — no longer refuses chat
  forever with «the console is still working on this conversation».
- A session lock whose pid the system reused no longer reads as «a claude
  outside Silos still holds this conversation», and «Close and open here»
  no longer signals an innocent process.
- A machine without tmux is told plainly that the real console needs tmux
  and how to install it — not «try again». The chat view works without it.
- Conversation pins follow the thread: a `/clear` no longer strands them.
- Every conversation's prompt carried the scheduled-work rule twice (the
  briefing and the system append); it lands once now.
- Two paths differing only by letter case or Unicode form (a `~/Silos` Projects folder
  beside a `~/silos` repo) no longer cross their fence rules: the engine
  matches deny paths without case, and a rule that would fence the agent's
  own project by case alone is skipped and said.
- Opening an adopted conversation under Anywhere no longer logs 404s, and
  the conversation's Tools line counts the engine plugins apart — where a
  machine plugin (a hook, a style) enters every conversation is now
  findable from the conversation itself.

## [0.3.0] - 2026-11-25

### Changed for installs

- **Each agent keeps its own automatic memory.** Every conversation Silos
  starts for an agent (Claude Code) points the engine's auto memory at
  `<data dir>/agents/<id>/memory/`, so agents sharing a folder no longer read
  or write one another's notes. Notes already in the folder's memory stay
  there, listed on the project page; only sessions started outside Silos
  read or write them now.
- **Docker: new projects are born in `/data/home/Silos`** (`$HOME/Silos`,
  the same rule as every install), which the image now creates. Projects
  already in `/data/projects` stay registered where they are.

### Added

- **The Projects folder is a setting**: Settings › Territory › Projects
  folder says where the next new project is born (default `~/Silos`).
  Changing it moves nothing; the path shown in Welcome and New agent leads
  there.
- **An instance deployed without an owner email starts unclaimed**: the
  login page asks for the deploy's access token, and the first sign-in made
  with it becomes the owner. `SILOS_OWNER_EMAIL` still wins when set.
- **Settings › Memories** lists each agent's own notes, each with a door to
  its agent.
- **At start** names the day and the login of the conversation it breaks
  down.

### Fixed

- The entry screen never hangs on a blank canvas after the computer wakes.
- An OpenCode console on tmux 3.6 or later gets Silos' palette instead of
  its own blue theme.

### Security

- No agent writes a file an engine loads from above a project (`CLAUDE.md`,
  `AGENTS.md`, `.claude/rules` and the like) in any folder above a project,
  in the Projects folder or in the home folder — territory on or off.
  Reading stays open, and a file already there never stops a project from
  being registered. A loadable file right in the Projects folder is raised
  in Needs you.

## [0.2.0] - 2026-11-24

### Changed for installs

- **A project is the edge of what an agent knows and reaches.** An agent is
  told only the agents of its projects, messages, asks and hands tasks only
  inside them, and reads only their plans and files. What Silos does on its
  own (wakes, escalations, routed rows, automations) stays in the project a
  thing lives in. The file fence now closes other projects' folders, their
  engine stores and Silos' own credentials for every agent, with or without
  territory turned on. An agent that worked across projects before needs the
  other folder added to it (its profile › Runs on).

### Added

- **Agent birth in one model**: Project · Name · How it works · Mission ·
  Engine, the same in Welcome and New agent; Welcome has its own Project
  step, and Engine is asked only when more than one engine runs here.
- **Skill change proposals**: an agent proposes a change to a skill its
  project has; you see the diff in Needs you and accept it in one click. A
  proposal made in a conversation is decided in that conversation's column.
- **Settings › Territory** shows what the file fence refused today, per
  agent and project, with a door to the conversations.
- **Org** draws each project's own chart; a reporting line whose agents
  share no project is drawn apart, with a way to redraw it.
- **A task whose owner works in another project** offers its own project's
  agents to give it to.
- **New project** starts with what you set up on this machine, on by
  default and easy to turn off; Silos never writes to the engine's own
  settings for it.

### Changed

- The profile's Runs on line says who the agent works with, and a change of
  folders says what it opens before you save.
- The Vault's Add a secret starts at the scope it was opened from, and a
  secret for everyone is spelled as the projects it reaches.
- A nested folder's page says which project each agent around it comes from.
- One project-folder check at every door (real path, refusals derived from
  the fence), with an audit at boot that lands in Needs you.

### Security

- An `http` watch an agent set is fetched through the address guard on
  every check: each connection and each redirect must reach a public
  address, so a name that resolves to a private one later is refused.
- A bearer's automation create reaches exactly what its edit may.

## [0.1.0] - 2026-11-24

The first public release.

### Added

- **Install with one command**: `npx silosplatform` installs the npm package
  `silosplatform` and starts Silos; the command `silos` starts it from then on
  (`silos doctor`, `silos service install`, `silos update`, `silos uninstall`).
  The terminal module installs as optional: without a C/C++ toolchain the
  install finishes and `silos` names the fix.
- **Home**: a one-sentence pulse of what is true right now and one inbox,
  _Needs you_, for agent questions, approvals, plan tasks assigned to you,
  failed runs and escalations; a daily digest at the hour you choose and
  optional push notifications.
- **Agents as identities**: each with a name, a role, its skills, a working
  folder, its permissions and its conversations.
- **Conversations in two modes**: the agent's real terminal console (the
  unmodified CLI in a tmux session, in the browser) or a chat view, with a
  switch between them.
- **Standing duties and automations**: missions with a heartbeat, and
  automations that run once, on a schedule, by webhook, on file changes or
  when a conversation finishes — as an agent turn or as a plain command that
  spends no tokens. Every run says what happened in plain words.
- **What each agent knows and can do**: memory, skills, files, deliverables
  and what loads at the start of every conversation, each with who sees it;
  skills, MCP servers and plugins can be turned off per folder.
- **What every conversation loads, by origin**: a project's Tools lists each
  plugin, MCP server and claude.ai connector its conversations load — from
  the project, your machine or your Claude account (per login) — with its
  health and how it was read (connected, needs your sign-in, didn't start
  with its reason and count, still connecting), its weight at the last
  start (or, for a plugin not loaded, Claude Code's estimate), «Check now»,
  «Sign in ›» / «Connect in claude.ai ›», and a switch per item and per
  account origin that writes only documented keys of the folder's
  `.claude/settings.local.json`; a switch that didn't take says so. Skills
  gain on · name only · off for personal and account skills, Memory can keep
  your personal instructions out of one project, a conversation folds its
  tool problems into one alert, and new projects start with what your
  Claude account sends off for plugins and connectors (Recommended,
  changeable in Welcome and Settings › Accounts & providers).
- **Where it loads — one switch, five places**: every plugin, MCP server,
  connector, skill and your personal instructions can be switched for this
  machine, this project, one agent or one conversation,
  with your Claude account's own page one click away. Each row's ▾ shows
  its places with whom each reaches and the narrower one winning, in
  Claude Code's own order; one phrase says when they disagree («off on this
  machine», «only Builder loads it»). A plain click acts where you are: the
  project's page for the project, an agent's page for that agent; one
  conversation is a line on its agent's page opened from it, saying when
  it takes effect. «Turn all off / on» with Undo,
  a switch that didn't take named per place, runs that load exactly what
  the screen says, and OpenCode's places too. Silos writes your
  `~/.claude/settings.json` only when you click its «This machine» line,
  only that entry, and the same switch undoes it.
- **Memory, every instruction file at every place**: Project › Memory and
  Agent › Memory list every instruction file Claude Code loads — your
  machine's `CLAUDE.md` and rules, a folder above, the project's files and
  rules, `AGENTS.md`, subfolder files, imports, `CLAUDE.local.md`, auto
  memory, the agent's own memory — grouped by origin, each row saying whom
  it reaches, when it loads and what it weighed. A row opens in place and
  Save names its reach (your machine's files ask first, from any page that
  shows them); «+ Write instructions» creates a file at a fixed place and
  says the one `.git/info/exclude` line it adds. Each file switches per
  project, agent and conversation, auto memory too (with a machine line),
  and a conversation's own record proves the switch. One label per place
  everywhere («This machine», «Your Claude account · login», «Project ·
  name», «Agent · name», «Conversation · title»), one «From» filter plus an
  «Only» row, group heads that say origin only, bulk buttons that name
  their place; the conversation's column is one summary line and a door
  per kind, and its tools alert counts only live failures — a thing you
  turned off is never a problem.
- **Plans you can read at a glance**: the sidebar lists each project's
  plans first, each with its full name, a progress bar (done over all its
  tasks) and how many are yours to do, then the tasks in no plan under
  «No plan». A plan's own view opens with its name, progress and the one
  thing it waits on you for; finished plans are listed in Tasks › Done
  («Finished plans ›» at the sidebar's foot). A conversation's column
  labels what each block is — «Plan · name», «Checklist · this
  conversation», «Plan mode · Claude's plan» — and the Tasks head counts
  tasks in plans and in no plan apart.
- **Territory**: an optional per-agent fence and a per-agent API token.
- **Vault**: secrets delivered to agents through their environment, scoped
  to the agents you choose.
- **Silos**: Silos is built of installable ways of working (modes, views,
  functions or your own records). Recommended silos come installed — Plans,
  Task mode, System — and each can be removed, saying first what goes with
  it; optional ones — Support, Hierarchy, Executions (for users of the
  superpowers plugin), Heather — install in one click; your own install from
  a manifest, with `npm run silo-check` to validate one. Where a recommended
  silo is missing, a quiet door says so and installs it.
- **Engines**: Claude Code (default, console and Agent SDK chat, with extra
  accounts per conversation) and OpenCode (optional).
- **Deployment**: run from source on your own machine, with Docker, or on
  Railway; remote sign-in through Silos ID, its settings in the environment
  or in `server.env` in the data folder.

[0.5.0]: https://github.com/cheapestinference/silos/releases/tag/v0.5.0
[0.4.0]: https://github.com/cheapestinference/silos/releases/tag/v0.4.0
[0.3.0]: https://github.com/cheapestinference/silos/releases/tag/v0.3.0
[0.2.0]: https://github.com/cheapestinference/silos/releases/tag/v0.2.0
[0.1.0]: https://github.com/cheapestinference/silos/releases/tag/v0.1.0

# Changelog

All notable changes to Silos are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

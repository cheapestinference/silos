# Silos — Product North Star

This document is binding. Every feature, surface, or visual change must name
which moment it serves and how it is reached from the story below. A change
that cannot answer both questions is furniture, and furniture is how this
product drifts into patchwork. When a proposal conflicts with this document,
either the proposal changes or this document does — explicitly, never
silently. HOW each piece works (which mechanism, Claude Code's or Silos')
lives in `docs/architecture.md`, kept current; this document does not
repeat it.

## The job

The user puts coding agents to work on a server of their own. They hire
Silos to:

> have that workplace set up, working together and up to date — the apps
> they work in, and what those apps share — without assembling it by hand.

Silos is a product made of a few chosen products. It does not write the
apps: it installs each one unmodified, hands it what is shared, keeps it
alive and up to date, and puts the operator's sign-in in front of it. What
is shared is what is Silos' own, and what nobody gets by installing an app
alone: model accounts and keyed providers, secrets, project folders,
machines.

Three promises, each one checkable on a screen:

1. **One gesture and the app works**, behind your sign-in, from any
   browser: no desktop client and no private network.
2. **Accounts and keys are entered once** and every app uses them.
3. **It updates by itself and goes back** when a release does not come up.

An app earns its place when it serves this one job, gains something from
what is shared, fills a slot no other app fills, installs unmodified, may
be redistributed under its licence, and ships releases regularly. One app
per slot: the choice is the product.

**The Console is one of those apps** — Silos' own: the fleet of agents with
a name, a role and limits. It is declared like the others (a silo,
`reference/console.silo.json`), comes on, and the owner can turn it off —
which hides it and stops nothing ([home.md](product/surfaces/home.md), «Turning
the Console off»). Its job is the one this document was first
written for:

> know what matters, decide what's theirs to decide, and hand out work in a
> sentence — without living on top of the agents.

## The user

The **owner-operator**: someone who puts coding agents to work for a
business, a codebase or an operation, on a machine that stays on. Silos
holds two different bars:

- **Using it asks for no thinking and no documentation.** On any screen a
  newcomer sees what this is, what will happen and what to press. Engine
  and machine terms are never the only way to understand or finish
  something. The console is there for whoever wants it; no daily moment
  requires it.
- **Installing it still takes a technical person, once:** one command in
  a terminal; from there the browser takes over, and an operator someone
  else set up never needs to know a CLI exists.

## The moments

One moment comes before the others and belongs to the whole product:

0. **What runs here, and on what?** — the apps, the state of each, what
   each was given and what they all share, and who reaches it: the owner,
   and the people the owner added (Settings › People, which each app's
   «Reached by» line opens). Home answers it, and holds nothing else; adding an app is one
   gesture from there. What an app asks of the owner is said on the app
   itself: an add left halfway, a newer version of it waiting.

The Console IS the three moments below, and they start at its own start
page (`/console`), never on Home. Everything else in it is machinery in
their service.

1. **What's happening?** — the pulse: who is working right now, what got
   done today. Context, not a destination.
2. **What's mine to decide?** — THE inbox: agent questions, approvals,
   escalations — **Needs you**, what blocks on you — and the tasks you
   own. On the Console's start page they are ONE list named Needs you (your to do and what
   needs you are the same thing): what holds someone up first, then your own
   tasks, each row saying which it is («holds up X» / «yours»). The Tasks
   page keeps its **Yours to do** view, and your own tasks' full list
   (opened from that page's «N are your own») keeps that name (the words are
   fixed under *One vocabulary* in the design rules). One place, dispatchable,
   engine-independent (file-borne signals, never only tool-borne ones).
3. **Direct** — talk to an agent, hand out a task, steer a
   conversation. One sentence in, work happens.

## The four nouns

A newcomer must get the model without study. Silos has **four nouns**:
Agent, Project, Task and Conversation. Other things *look like* a task or a
plan and are **not** Silos nouns.

- **Agent** — someone with a name, a mission and a folder (Silos).
- **Project** — the place where work happens: a folder (Silos) — and the
  edge of what its agents know and reach. Folders that nest are one project.
- **Task** — a piece of work with an owner, a status and its history
  (Silos). A task belongs to a project; a task without a project does not
  exist (no fenced agent could read it). «New task» asks what, who and —
  when the owner doesn't settle it — which project; never which plan.
- **Conversation** — talking to an agent, console or chat. The only noun
  native to Claude Code (and OpenCode): the session is the engine's, Silos
  links to it and never owns or embeds it.

| | What it is | Whose | Where it lives |
|---|---|---|---|
| **Task** | work with an owner (an agent or a person), a status and a history; it outlives the conversation | Silos | one entry of `tasks[]` in a plan file of the project: `plans/tasks.plan.json` (the project's list, no name on screen) or a named plan |
| **Plan** (named) | an optional grouping of tasks that coordinate, and that closes | Silos | `plans/<slug>.plan.json`; when finished it moves to `plans/closed/`. The project's list (`plans/tasks.plan.json`) is a plan file, but **on screen it is not «a plan»** |
| **Conversation** | talking to an agent, console or chat | the engine | Claude Code: `$CLAUDE_CONFIG_DIR/projects/<cwd>/<id>.jsonl`. OpenCode: `~/.silos/agents/<id>/opencode.db`; launched by hand, `~/.local/share/opencode/opencode.db` |
| **Checklist** | the steps of ONE conversation | the engine | Claude Code: TaskCreate/TaskUpdate (or TodoWrite) — on by default only on some models (Claude 5.x models need `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`, which only the owner turns on — the «Checklist on current models» switch in Settings › Engines). OpenCode: `todowrite`. Silos reads it from the transcript (or OpenCode's database). **It may not exist** |
| **Plan mode's proposal** | what Claude proposes before acting, for someone to approve | Claude Code only | `$CLAUDE_CONFIG_DIR/plans/<slug>.md` — nothing to do with the project's `plans/` |
| **Execution document** | an engineering plan an agent executes step by step | the project and its skill | wherever the project's planning skill writes it (`docs/**/plans/*.md` by default; a project may name its own house, e.g. `plans/*.md`) and its ledger. One task per task of the document, chained with `dependsOn` in its order, each small enough for one sitting — so a long document runs one wake at a time; a short one may stay **one** task «Execute …» |

**Mind the names:** Claude Code calls its Checklist «tasks», and its
subagent tool was called «Task» (today «Agent»). Neither is a Silos Task.

**The rule:** what the engine writes for itself is the engine's; Silos reads
it and never turns it into a task. What has an owner in the team is a Silos
Task. «Your own steps inside this conversation stay here — in the engine's
checklist when it has one — never as Silos tasks. Plan mode's proposal is
Claude Code's; it never goes in `plans/`.»

**A project is a boundary.** An agent works in one or more folders; the
agents that work in a project of its own are the only ones it knows.
Silos tells an agent about, and lets it reach, only that: those agents
in its roster, messages and asks among them, the tasks of its projects'
plans, the files of its folders. Every other project of the install —
its agents, tasks, files and conversations — does not exist for it.
**Only you open a way across**: an agent asks you and you carry it, or
you give the agent that folder (its Profile › Runs on) — it is then of
that project, in sight of everyone there, and it knows both. What you
set up on this machine and what your Claude account sends stay above
every project: they are the engine's and yours, shown on each project
under «From This machine» and «From Your Claude account» and switched
there.

**Where projects live**. A new
project is born in the **Projects folder** — `~/Silos` unless changed in
Settings › Territory (a change moves nothing; it only says where the next
one is born), one per install, `<Projects folder>/<project>`. A folder you already work in (a
repo with its Claude Code history) is **registered where it is**: nothing is
moved, linked or copied, because Claude Code keys a folder's conversations,
memory and permissions by its absolute path — moving it would start them
over. What a project is, is Silos' record (the agents and their folders,
sealed), never what sits on disk: the Projects folder shows the new ones,
it is never read back to decide anything. Every door that gives an agent a
folder (Welcome, New agent, its Profile, a role pack) goes through one
check, on the folder's real path: never your home, `/`, Silos' or the
engine's own folders, the Projects folder itself, nor a folder that holds
another project or sits inside one — an agent works in its project's
folder, never a subfolder of it; working in two projects is giving it the
second folder. A project keeps its name and place: renaming it would mean
moving it. Removing a registered project forgets it and never touches its
files. No agent may write a file the engine loads from above a project (a
`CLAUDE.md` in the Projects folder would reach every project). Inside a
project, `CLAUDE.md` and `.claude/` are the engine's, shared by every agent
there; `plans/` holds its tasks, `context/shared/` what all its agents
read, `context/<agent>/<topic>/` what each one delivers. An agent's own
identity — name, mission, its «Never» lines — is Silos', kept outside the
project: only you write it.

### How tasks work

The whole of it — the task file, claiming, waits, wakes and limits — is in
[product/tasks.md](product/tasks.md), binding like this document.

## The surface map

**Silos opens as a launcher.** The moment: an operator opens Silos to see
what runs here, on what, and what needs them; the console is one of the
apps. **The apps rail**, at the far left of every page, is how they move:
Home, **Console** while it is on (Silos' own agents: conversations, tasks, projects, Map,
automations — with the sidebar), one entry per app with a door (its state as
a dot, an arrow while a newer release is out), Add and Settings. Every
surface below but Home lives in the Console or in Settings; the
conversations sidebar is the Console's alone.

One file per surface, each binding like this document:

- **Home** — [product/surfaces/home.md](product/surfaces/home.md)
- **The Console's start page** — [product/surfaces/console.md](product/surfaces/console.md)
- **Usage** — [product/surfaces/usage.md](product/surfaces/usage.md)
- **Scope is the first fact** — [product/surfaces/scope-is-the-first-fact.md](product/surfaces/scope-is-the-first-fact.md)
- **Tasks** — [product/surfaces/tasks.md](product/surfaces/tasks.md)
- **Agent page** — [product/surfaces/agent-page.md](product/surfaces/agent-page.md)
- **Project page** — [product/surfaces/project-page.md](product/surfaces/project-page.md)
- **Conversation** — [product/surfaces/conversation.md](product/surfaces/conversation.md)
- **Background** — [product/surfaces/background.md](product/surfaces/background.md)
- **Vault** — [product/surfaces/vault.md](product/surfaces/vault.md)
- **Settings** — [product/surfaces/settings.md](product/surfaces/settings.md)
- **Silos** — [product/surfaces/silos.md](product/surfaces/silos.md)
- **Role packs** — [product/surfaces/role-packs.md](product/surfaces/role-packs.md)
- **The doorbell** — [product/surfaces/the-doorbell.md](product/surfaces/the-doorbell.md)
- **The seal** — [product/surfaces/the-seal.md](product/surfaces/the-seal.md)
- **Executions** — [product/surfaces/executions.md](product/surfaces/executions.md)
- **The window itself** — [product/surfaces/the-window-itself.md](product/surfaces/the-window-itself.md)

What is deliberately NOT a surface: per-capability tabs that exist because a
capability exists (an empty box with a crown, a second door to what the
sidebar already holds). A capability earns exactly the surface its moment
needs. Sections that answer a question — and say their state on the index —
are not that, and a long page you must scroll through is not a virtue.

## Design rules

- **Summaries are boards; lists are destinations** (no page stacks
  lists one under another). A page that
  gathers several things of different kinds (a project's Now, an agent's
  Now, the automations of several agents, the silos) is a grid of tiles —
  `Tile` / `TileGrid` (web/src/components/Tile.tsx): a name, ONE sentence,
  at most three preview lines, one target. A tile may be a **figure**
  instead of a sentence when its fact is a quantity over time. Where
  several things of one kind each have something to say, they are ONE
  compact list of rows, each a door, rather than a tile each — never a wall
  of sentences. **The Console's start page is the exception that proves it**: not a board
  but ONE list (Needs you, bounded, its full lists one click away) and the
  week drawn; never two lists of the same thing side by side. The list
  itself is one click away: a `Sheet` over the page (Esc closes) or the
  page that owns it. A page whose job IS one list (Vault, Files, Tasks, one
  agent's automations, a silo's records) stays a list — with its filter,
  never a second list stacked under it.
- **State decides hierarchy.** The accent and the top slot belong to what is
  alive. An empty capability renders as a quiet invitation at the bottom,
  never as an empty crowned box.
- **Proof of life.** Every rendered state derives from a real signal (file,
  transcript, process). Nothing simulated, nothing guessed; degraded states
  say so honestly.
- **Everything is on screen**. No capability exists only as
  an API route, a settings key or a CLI step, and no row ends on «type
  this»: what a row can do is a control on that row — a switch, «Check
  now», «Sign in ›», «Connect in claude.ai ›». A change names the screen
  and the control it ships.
- **The razor.** Agent↔platform channels are files and transcripts. Both
  engines write the same truth; features that only work in one engine are
  half-features.
- **Plan-native.** Tasks — agents' and the platform's own — live in
  `plans/*.plan.json` files (a named plan, or the project's list,
  `plans/tasks.plan.json`) where the column and Tasks can paint them;
  the file stays the truth agents share, no database. If the owner can't
  see where you are, you aren't showing your work.
- **Text has a measure.** Running text ~62ch; timestamps mono; one accent
  voice (terracotta) spent on the single live thing per page.
- **One vocabulary.** Conversations (not threads). Plan (not team plan).
  Around the apps: an **app** is never called a silo on screen; you **Add**
  one and **Retire** it (a silo you install and uninstall); a newer release is
  taken with **Update** (never «upgrade»); what a login is paid with is a
  **subscription** («plan» is only a named plan), what is reached with a key a
  **model provider**, and an account whose login ended **needs sign-in**; an
  app that stopped answering is **not answering**; a **secret** is the thing
  and the **Vault** where it is kept; where Silos runs is **this machine**.
  «Fleet» is the owner's word for the whole install and is never said to
  an agent: to an agent it is «your projects» and «the agents of your
  projects». An
  action keeps its name through the whole flow. Native things keep their
  native names: Claude Code's
  per-conversation list (TaskCreate, Ctrl+T) is the **Checklist** — never
  «Plan» or «Tasks»; plan mode stays «Plan mode · Claude's plan». The three
  plan-shaped things take the scope pairs' grammar, the second word saying
  whose: «Plan · <name>» · «Checklist · this conversation» · «Plan mode ·
  Claude's plan». A **Plan** is only a named plan: the project's list is
  never «a plan» nor counted among plans, and its one word is **«No plan»**
  (the sidebar's head, the column's door, the facet). A plan's progress is
  one fraction everywhere (`planProgress`: done over all its tasks, dropped
  out of the total). A
  **Task** is only Silos' task. **Needs you** is what blocks on you —
  and, on the Console's start page, the one list that also carries the tasks
  you own after it;
  **Yours to do** is the tasks you own (the Tasks page's view, the full
  list of your own) — no «On you», «Yours», «ready on you» as its label;
  counted, it is «N yours to do» (a plan's unit in the sidebar, its line in
  the column), always the set that view would show. Written exceptions: «waits / waiting on
  you» is the verb of Needs you; «Yours» stays the quiet word of a row of
  yours, never the tasks' label.
  - **Fixed phrases**: «in any project» and
    «Reading tasks…» when the subject is tasks; «On a mission» for the mission
    pill; one verb for letting go, «Unlink»; a plan view over the project's list
    with nothing of yours says «Nothing yours to do here»; the briefing says
    «The owner follows its tasks live». The first day works: Tasks always has
    «New task» in its header, and an empty install says «Nothing here yet.
    **Give an agent something to do.**» (the gesture is Give).
  - **One word per thing** (binding, applied on every screen): the fence is «territory» on screen («fence» only in code); what is
    scheduled is an «automation» (never scheduled / recurring / on repeat), and
    run-once work that must outlive a turn is not one: it is a background
    shell in the conversation that owns it, which wakes when it ends; the
    ceiling counts «started N times» and queues say «things», never «turns»;
    «Stuck» only for what stopped after its tries, what nobody moves «sits
    untouched»; «Not started», never «Ready»; Start = without you, Open = you go
    in, Give = New task's gesture; «Drop» for cancelling a task (shown «dropped»);
    creating an agent is «Create» everywhere;
    what a conversation loads says its health as «didn't start», «needs
    your sign-in», «still connecting», «off in Claude Code» (the engine's
    own toggle); what the Claude
    account sends and a project has not added «could add»; a skill listed
    without its description «name only»; a plugin's server with no address
    a «placeholder», never a failure; the owner's reading is «Check now»;
    each place and origin has ONE label — «This machine», «Your Claude
    account · <login>», «Project · <name>», «Agent · <name>»,
    «Conversation · <title>» (and «Silos platform», «Claude Code», «Your
    organization», «This repository») — the place is the bare label (a
    line of «Where it loads», a bulk ▾ item, a pill, an Upload chip), the
    origin is «From» + the label (a group head, the «From» filter, an
    opened item), so a group's origin never reads like the place it is
    switched at; «Your Claude account» as a place is a door, «Manage in
    claude.ai ›»; «Your personal instructions» is your machine's
    `CLAUDE.md` on every surface; the conversation's summary in its column
    says «here» («off here», «on only here»), its line says «from its next
    message», «when this console is reopened»; the block is «Where it
    loads», a line without a choice of its own «follows» the one above
    («follows this machine», «follows the project», «follows Builder»);
    the filters are «From» (origin) and «Only» (a condition); a group head
    says origin only — never reach words; the all-or-nothing button names
    its place, «Turn all off in this project ▾» / «Turn all off for
    <agent> ▾»; the gesture for one agent is «Make it <agent>’s alone»
    («Only <agent>» is no label); the phrases are «off on this machine»,
    «off in this project», «off for <agent>», «only <agent> loads it»,
    «on in this project — off on the rest of this machine», «off in
    «<title>»»; a row's reach is muted on the row, its disagreement amber;
    no scope symbols (◌ ◉ ▢ ▲ ⌂ ◇ ⚙) anywhere; «scope» is a word of the
    code, never on screen;
    Welcome's step is «At start»; «starting set» is a word of the code,
    never on screen;
    «heartbeat» appears only in its row and in Automations («X's heartbeat ·
    <period> · Runs › · Rhythm › · Run now»; on its Automations tab its row says «<period> ·
    change», on Now «Runs › · Run now» — Run now is its one verb everywhere,
    «Wake now» only the way out of Sleeping, and every sentence that names
    where its rhythm is set is a door there) — the control says «looks at what
    arrived <period>»;
    a heartbeat **looks** (at what arrived), **thinks** (weekly, about its
    mission) or — Proactive — does a **round** (of what its mission covers),
    never «check» (a task's next check is its own word); bytes changed outside Silos are «set
    aside», «held» is a capability state; never «backlog», «check-in», «Moves on
    its own», «In charge of» or «Task mode» outside its silo's page.
- **Behavior ships as platform or plugin, never as instructions in a
  session's memory.** Skills in `plugin/` are the native contract; versions
  travel with the plugin.
- **A view that exists is reachable by name**. A surface's
  sibling views derive their doors — tab, lens line, ⌘K — from one
  registry, never hand-listed in three places; the next view appears
  everywhere or does not compile.
- **One header, the same on every page** (its options
  never shift). `PageHeader` (web/src/components/PageHeader.tsx) is the only
  page header: crumbs (where the page LIVES — each a door up, never
  history: Back is the browser's) with, on their right, where you came
  from when it applies («‹ <conversation>», a list's «N of M ‹ ›») · seal ·
  title · actions (secondary first, the primary filled and last) · one line
  of facts · tabs. The crumbs by place: conversation = project › agent;
  agent = its project (Anywhere: «Anywhere»); project = «Project»; task =
  project › plan (the plan only when there is one); automation =
  Automations (a run: Automations › automation); silo record = Silos ›
  silo; root pages (Home, the Console's start page, Tasks, Automations, Map, Vault, Settings…) none
  — their name is the title.
  Options never move: tabs and view switches sit in their own row,
  left-aligned under the title, and a page's views keep every row so
  switching them moves nothing; variable text lives in the facts line
  (one line, truncates), never beside an option. On a phone the crumbs
  fold to «‹ parent» and the list door sits where the seal begins.

## Scope

Silos is a system for any operator's fleet, MIT-licensed, the whole
product in one install: from source (`README.md`) or the Railway
template (`docs/deploy/railway-template.md`; a VPS with
`deploy/docker-compose.yml`). Installing it takes a technical person once:
Node ≥ 22.13, the `claude` CLI and a terminal (`README.md`); from there the browser opens, checks Claude and its
sign-in («Sign in to Claude ›») and walks through the first agent — its
engine, what it runs on and which silos come with it, each already
picked —, with no command on screen. Deployed from the template with no
owner email typed, the first visit is the claim: the login page asks for
the deploy's access token (`SILOS_TOKEN`, a variable only the deployer
sees) beside the usual sign-in, and the signed-in email becomes the owner
— nobody gets in before the claim, nobody else after it. A deploy may
declare the apps a new Silos starts with (`SILOS_APPS=orca`): the deployer
signs in and Orca is already there, installing or running, one «Open» away.
The operator's own Claude subscription is signed in on
their machine; Silos never stores or intermediates those credentials.

CheapestInference is an optional per-agent provider — a way to keep
working when a subscription limit nears, or a cheaper engine for
unattended work (disclosed in `README.md`).

What this rules in: identity per agent — the deny-rule territory fence
and a bearer per agent, agent identity on the API, agents of one project
that message each other (a message is read at the recipient's next
conversation); the project as the edge of what an agent is told, reaches
and opens, the owner the only one who opens a way across; agents that
wake on an assigned task, and the role's own skills (a plugin per agent,
`agent-state/<id>/plugin`, loaded per launch on both engines). The Claude
ACCOUNT is interchangeable fuel that follows the conversation (it can as
well be another provider), so identity never rides it; the stronger
isolation a `CLAUDE_CONFIG_DIR` per identity (or a container per agent)
would give is out of scope. Then a complete Needs you (failed run, stuck
agent, a message nobody read) that reaches the phone; role templates the
fleet can export and import; and the packaging — install in two minutes,
deploy buttons. Projects kept apart are not tenants — one owner sees
everything, and the wall is the fence's kind: what Silos tells, offers and
does, and what file tools open; not a process that sets out to cross it.
What it rules out in the core: org charts (a hierarchy is
an optional silo — Hierarchy — that an operator installs; without it
there is no Org view, no team lens, and escalation goes straight to the
owner), a task database replacing the plan files (tasks come first, but
the file stays the shared truth), multiple users, a hosted multi-tenant
service, and rebuilding agent runtimes others already give away.

## Contributing

How changes land — branches, tests, reviews — is in `CONTRIBUTING.md`;
security reports follow `SECURITY.md`. Every UX change names its moment;
this file is the reviewer.

# Agent page

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **Agent page** — tabs under the header: **Now · Messages · Automations ·
  Files · Memory · Skills · Tools · Secrets · At start · Profile**. **Messages** holds
  both halves of what passes between it and the agents of its projects in
  ONE list — what it received
  (↙) and what it sent (↗), each with the other side, where it stands in the
  recipient's inbox and the answer it got (the moment: «what did it ask,
  what was it asked, who still owes an answer?», across all its
  conversations, not only the one in view). It scales by narrowing:
  Received/Sent and Open/Answered with counts, «with» chips, a search over
  text and answers, one sentence saying what the list is, date bands and
  pages of 25. What waits on you (handed to you, either way) is pinned above
  with Answered / Seen; no filter hides it. The rule that
  places everything (a Profile tab must not compete with tabs that
  already work as settings): **a thing with a list is edited in its
  list; a value is edited in the card that shows it; Profile holds only
  the agent's own fields.** And the agent page splits by tense: **Now is what happens and edits nothing** — what is live, then
  how its unattended work went (its control in words, one door to where
  it is set; its heartbeat's last and next round, Run now, Runs ›; what it
  Decided, with Undo; Measured; what was added Outside Silos; its
  automations' last and next runs, three at most, «All N ›») — then the
  tiles. So **Secrets** is a tab of what it reaches
  (`/agent/<id>/secrets`), beside Skills and Tools; **Automations**
  (`/agent/<id>/control`) is what it does without you, SET — the control
  ladder, its heartbeat's rhythm, Proactive, its **limits** (starts a day,
  spend a day) and every automation you gave it, with «New automation ›»
  (each opens its own page, their one house); and **Profile**, the
  last tab (`/agent/<id>/settings`), is one flat page: its **Mission** on
  top (why it acts, its Never rules, its proposals), then two cards, each
  with its own Edit: **Who** (name, whom it reports to) and **Runs on**
  (engine, model, the voice it answers in, provider, folders, and its
  territory with its switch and its token). Under the folders, one derived
  line — **Works with** «Finance and Ops», per folder when it has several,
  or «The only agent in its projects». Changing its folders says before
  Save what that opens and closes: «Scribe will also work in beta: it will
  know and reach Maker there, open that folder, and may carry what it
  learns between acme and beta. Its conversations still start in acme.» —
  and that it takes effect in new conversations (the ones open now keep
  what they started with). No second level.
  Nouns, never questions. ONE tab at a time; every link (a URL facet, the
  conversation's column) lands on its tab. **Now** is the cover — what is
  alive, then a door line per tab. Memory, Files, Skills and Tools show
  **everything the agent reaches** (show it all, filtered by
  origin), each row with its owner: grouped by origin (the agent · the
  project · Silos · you · each Claude account login). A group head says
  origin and nothing else: «From» · the label · its count ·
  ONE control on the right — the bulk button where the tab has switches,
  the door to the house where it has none, named for what is there
  («Memory in acme ›», «Skills in <project> ›»; your machine's skills
  «Inventory ›», a plugin skill's item «Tools in <project> ›» to its
  plugin's row; your machine's MCP servers no door — ~/.claude.json is
  read, never written). **No reach words on a head**, no «Own /
  Inherited»: whom it reaches is said on the opened item («From Project ·
  acme — every agent in this folder: Builder · Writer») and on the block's
  lines, where it cannot be read as the button's reach. A qualifier only
  where one origin makes two groups (Memory's «a folder above», «private to
  you», «auto memory»; Files' «told at every start» and «papers of its
  conversations»). **ONE filter, «From»**: «All», then a chip per head with
  its count, the page's own origin first; one origin in the list, no row.
  A second row, «Only», is a condition, not an origin — «off on this
  machine», «off for an agent» (on an agent's page «off for Builder»),
  «need your sign-in», «different in «Fix the importer»», Memory's «type:
  project» and the like —, shown only when a chip has rows; each row counts
  with the other's choice applied, so no number on screen contradicts the
  list. Colour stays only as the key of a bar (At start, Context size),
  beside its label. Yours is the machine's, and Silos
  writes it in `~/.claude` only on the click of a row's «This machine» line
  (every project and every login Silos connects, said and confirmed first)
  or on Save of one of your instruction files (its reach on the button,
  confirmed first),
  but it is no longer only a fact: a project, an agent or one conversation
  can leave one of your servers or personal skills out (a plugin or a
  skill can even be turned back on there), and the foot counts it with the
  rest. What a Claude account sends
  is listed under its login, apart from yours, and counted under «Claude
  account»; a row loads only where the conversation runs on that login. **Tools** opens with «From Agent · <agent>» (tools
  are per agent): MCP servers only this agent
  gets, switched (Turn off / Turn on) on their row, removed on their item,
  added with «Add a tool» in the list — its secrets named by their Secret,
  never typed in; the moment served is shaping what the agent can do, and
  the conversation's column counts them in its one Tools line. Below them, complete, every row the folder loads with its health
  — and **its Tools, Skills and Memory are the house of «this agent»**: the tab says once «A switch here is for <agent>. ▾ on a
  row: this machine, its project.» (opened from a conversation, «… or «Fix
  the importer»»), a row's plain switch turns
  it off or on for this agent alone, and its ▾ opens the same «Where it
  loads» as on the project's page, with the machine's, the project's and
  THIS agent's lines (never another agent's). A row the project loads and
  this agent alone keeps off stays in its group, dimmed, «off for
  <agent> only»; a line a wider place locks (an MCP server the machine
  keeps off) writes nothing — the click opens the block on that line,
  saying why. «Check now» on this page reads as this agent (its login,
  its tools, its own choices). Now's Tools door line says where they
  stand («14 load · 1 didn't start · 14 need your sign-in ›», else «all
  connected») and counts what the agent itself holds.
  Its Skills and Tools show what loads for it, so
  their foot always says what is held back — «2 turned off · 5
  could be added — in <project>» with «Skills in <project> ›», and
  «· 3 off only for <agent> ›» (narrowing the list to them) — present
  even when every folder skill is off. Write a note and Upload start
  on «Agent · <agent>» here — the narrower reach; sharing in the
  project is one click and says so. Files ends with one folded line,
  «Given to conversations», opening the files the owner gave single
  conversations, by conversation («no longer listed» for threads whose
  conversations are gone) — never mixed into the agent's own list (Direct). A plain click here is the agent's own:
  what the agent inherits is SHOWN with its owner and switched FOR this
  agent only; changing it for the project or the whole machine is a line
  of the row's ▾, which says whom it reaches. **Memory** is the house of
  «this agent» for instruction files: «From Agent · <agent>» first (its own
  memory file, added when it has none, and who learned each note where
  known), then every instruction file it inherits in the folder its
  conversations start in, by origin, the same rows as the project's Memory
  (below); a row's plain switch is this agent only, its ▾ its project and
  this agent, never another's, and an «off for <agent> only» row stays in
  place, dimmed. A project's file edited here says its reach on Save
  («Save — for every agent here»), unasked; your machine's files ask
  first. An agent that works in other folders gets one line, no rows:
  «<agent> also works in docs — instruction files there do not load».
  **At start** is what a NEW
  conversation of the agent starts with, MEASURED: the median first-reply total of its last conversations per
  mode — console, chat, automation runs, never mixed (an agent can start at
  ~87k in the console and ~50k in its runs) — split by owner (the seven owners:
  the conversation · the agent · the project · Silos platform · This
  machine · your Claude account · Claude Code, each a bar's colour beside
  its label), then its newest conversation part by part,
  each part opening the exact text it received. Never an estimate. The
  project's name in the header is a door to it.
  Nothing opens over a conversation: an agent thing navigates to
  the agent page and its header carries «‹ <conversation>» (`?from=`,
  survives a refresh); the composer's unsent draft is kept per
  conversation and Esc only cancels a turn on screen.
  **Skills carry the capability grammar** (the rule every dimension
  adopts as it is touched: _available / held / active_, and only states the
  engine truly respects), switched on the project page's Skills for the
  project and on the agent page's Skills for that agent —
  the agent page shows what reaches the agent: Active = the copies in its folder (plus personal
  `~/.claude/skills` and what the Claude account sends, which load in every
  folder unless a place switches one there — the project, the agent, one
  conversation, or this whole machine on its own line),
  Held = moved out of the folder into Silos' store — the engine no longer
  sees it, both engines —, Available = Silos' plugin skills not yet copied
  in. Turning off is real at every place: the project's in its folder
  (agents sharing a folder share it), an agent's or a conversation's
  carried by Silos into every process it starts for them — a real
  per-agent switch, its reach said on its line (a project skill's agent
  line only turns it off; a skill the engine locks — a plugin's, a name
  settings can't store — has inert lines saying why). Settings › Skills
  stays the machine's inventory (where each skill sits on disk, a door per folder to
  its Skills; no switch — only «+ Create» for a new skill). Available is exactly what Add
  can do; a skill merely seen elsewhere (a transcript, another folder, a
  plugin that is off) is never offered. On OpenCode, which loads Silos'
  skills from its own skills path too, a held name is denied at launch
  (`permission.skill`), so held is off there as well.
  **An agent never writes a skill — it proposes it.** The three states say
  whether a skill loads, never who may change it: an agent reads and uses
  an active skill and does not edit it, in any turn. When it wants a new
  skill of its own, or a better version of one its project has, it writes
  the whole skill aside and proposes it; you meet it in Needs you («Builder ·
  changed a skill — support — in <project>»), read every file that would
  load — a changed one opens as its diff against the project's copy, a
  removed one struck — and Accept or Dismiss. Accept puts it in place (the
  copy it replaces goes to the trash) and it loads at the next
  conversation; if either side changed after it was proposed, Accept
  refuses and asks you to read it again. An agent proposes only for its own
  project folders, and never over Silos' own skills.
  **What an agent proposes in a conversation is decided there too.** While
  you talk to it, its proposal (a skill, an automation, its mission) shows
  in that conversation's column as «Proposed here» — what it is, the
  agent's why, Accept or Dismiss, and «Read it all» for the same sheet as
  Needs you — so you never leave the conversation to say yes. It is the
  column, never a window over the conversation, and only the conversation
  it was proposed in carries it; Needs you keeps the row for when you were
  not there. **Trust (an agent you no longer want to approve).** The
  moment: you have accepted this agent's proposals for weeks and the
  clicks are only friction. On its page, Settings › Runs on › Proposals,
  «Apply without asking» turns on trust for that one agent (only you can;
  off for every agent until you do). Its one line says what you give up:
  what it sets up runs at once — its commands too, without you seeing them
  first. A trusted proposal is accepted through the same Approve you would
  click (a `once` already past runs now, any other trigger is armed), never
  reaches Needs you, and the conversation's column keeps one line — applied
  without asking, a door to where it now lives (the automation's page, the
  agent's Skills or Mission). A mission and a crossing still wait for you. «Ask me
  again» puts every next proposal back in front of you.
  **An agent that wants something of value gone asks Silos, never `rm`.**
  What is plainly its own work moves to the trash at once; anything else
  (another project's file, something in your home, a private path) is a
  row in Needs you — «Builder asks to move `<path>` to the trash — in
  Finance's folder | outside its projects — its why», Accept · Dismiss; a
  private path says so first. The row shows only what was asked until you
  open its sheet («Read it all»), which checks what is really there and
  its size; Accept moves exactly that, or says it changed. The same
  request sits in the column of the conversation it was asked in
  («Proposed here»), so «trash ~/.claude-mem» said to an agent is approved
  without leaving the conversation. Trust never applies one: your files
  are always your click. Your own desk, in a conversation you are having,
  moves at once — but a private path waits for your click there too.
  A mission, and an automation that reaches outside the agent's
  projects, stay «Review ›»: their editor decides. A command the agent wants
  on a clock is decided on its card: the card shows it whole — the exact
  line it will exec, where it runs, when it stops (its own limit, none, or
  its place's), what a failure does, and when it runs — and with that in
  front of you it is «Approve», or «Approve and run» to start one run right
  now, as Run now would; «Review ›» still opens the editor to change it
  first. A one-off whose moment already passed says so on the card:
  approved, it is kept paused (it runs only when you run it); approved and
  run, it runs now, once.
  **At start** answers "why does it
  write like that?": what every conversation receives before its first
  message, read from disk by its engine and never run — the start hooks
  (plugins, settings, Silos' own briefing) with what their last start really
  added, its instruction files as ONE door line to Memory, their house
  («Instructions — 6 files · ≈ 21k tokens at start · Memory ›»), the output style or the plugin
  standing in for one, and the MCP servers it sees (switched in its own
  Tools for this agent, or the project's — no switches here; «Tools in
  <project> ›»). A Silos part that carries a silo's words — its
  brief in the system prompt, a wake whose method words are a silo's —
  names that silo under it, «from <silo> ›», a door to the silo's page
  (where its words are switched; no switch here). An engine
  that can't say hides it.
  Its Profile tab holds who it is and what it runs on — with its
  **territory**: whether its fence is on — off, it is still kept out of
  other projects' folders, conversations and memory and of the credentials
  Silos keeps (switched there; the roster in
  Settings › Territory is the fleet's view of the three surfaces, and the door
  for network and private paths), what it works in, its token. No conversation
  section: its conversations live in the sidebar — the sidebar is navigation, and an
  automation is not a place: the agent's own row carries one small ⚡ (only
  when it has automations; muted, terracotta when one failed or waits for
  approval, blinking while one runs) that opens the Automations page
  narrowed to that agent — `/automations?agent=<id>`, the title still
  «Automations», the agent a removable chip (Tasks' grammar; there is no
  `/automations/<agent>` page with an «X's automations» title). Its Now shows three of them and «All N ›» to that same list; the
  conversation column's «all N in Automations ›» lands there too. A `once` that has
  run and will not fire again reads **ended**, never «paused»: it leaves
  its agent for one folded «Ended · N» at the bottom of the list, whose
  «Clear ended» moves them all to the trash after asking, with an «Undo»
  right after (the conversations they ran stay). The rail's Automations door
  carries the same dot across every agent: the tree says where things are,
  the rail says what needs you, the Console's start page dispatches. The sidebar lists the
  conversations you opened; one Silos opens lives under its cause and is a
  row only while it is open or a search finds it — an automation's kept
  thread on the automation's page (its row, when shown, carries the muted
  ⚡), the conversation Task mode opened for a task on that task's page, one
  Silos opened for a message in the agent's Messages (✉). A run is never a
  row, and a nested `claude -p` shows in the column of the conversation
  that launched it — Silos knows it is nested by the birth marker its
  SessionStart hook writes, so without the hooks installed (or without an
  agent identity) such a session lists as a conversation of the owner's.
  Bulk pruning in Settings › Maintenance.
  Entrances from a conversation — its header's FIRST line is the agent's,
  its title line the conversation's: «project › [⚡ Dev │▾] ✉ N new ⑂ branch», then the
  conversation's title alone (no seal, no role under it). The pill is the
  agent as one control: seal + name open its page (Now, with the way back);
  its ▾ unfolds the agent's sections at the header's foot, under the
  title and its facts — one row of the page's OWN sections as plain links (the pill already names the agent)
  (`lib/agent-tabs.ts`: same list, order and figures as its tab bar),
  Settings after a «·»; nothing selected, no band. Folded by default,
  remembered per viewer; a fold is not a popup, so Esc never stops there.
  On a phone the ▾ opens a sheet of the same, headed by name and role (a
  row there would hide five of nine behind a scroll). «✉ N new» beside the
  pill only while its inbox holds unread messages and the fold is closed
  (open, «Messages N» is there) — opens Messages; the column no longer
  points at them. When THIS conversation runs on its own pin (provider,
  model or style — the column's runs-on truth, `useRunsOn`), the title's
  facts say «on <model> here» (opens the runs-on panel). And every row of
  the column's Knows opens its tab — Memory, Files, Skills, Tools, Secrets,
  At start: what THIS conversation used of each; the fold says the agent's
  totals — on a conversation each is one summary line, and the tab it
  opens is the one where this conversation's own line switches (below,
  Conversation). Nothing in the column opens Settings: beside the runs-on line a
  door there read as the account's, and the agent's default model and
  account are set in the runs-on panel itself («Also make it <name>’s
  default»).
  The sidebar's ⋯ ›
  Edit and ⌘K «Agent · X › Profile» open Profile. Its
  control (Only when told · On its own · Proactive), its heartbeat's
  rhythm, its limits and its automations are set on its Automations tab;
  what they did is on Now, where the heartbeat is seen alive.
  A door that names a territory to turn on lands on the agent's Profile;
  «Raise ›» lands on the Limits row, on Automations, its editor open.
  Machinery never outranks identity.

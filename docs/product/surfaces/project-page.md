# Project page

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **Project page** — the house of what the folder owns. Tabs **Now ·
  Memory · Files · Skills · Tools · Map** — the agent page's nouns in its
  order (each id is its
  tab's name, `/project/<folder>/<tab>`, no aliases): Now is the Home scoped
  to the folder (pulse, inbox, agents, its plans, orphaned conversations;
  its agents follow the one resolver — an agent whose folder is around
  this one is of it too, and its tile says «from acme»; a nested folder's
  page shows its project's Org);
  **Memory** is the house of «this project» for the one class every
  conversation reads before you say anything: **every instruction file
  Claude Code loads here** — your machine's (`~/.claude/CLAUDE.md`,
  «Your personal instructions», and its rules), your organization's, a
  file in a folder above, the project's `CLAUDE.md`, `.claude/CLAUDE.md`,
  its rules, `AGENTS.md` (through a CLAUDE.md, or alone in place of one),
  a subfolder's files, the imports each one names (indented under it),
  `CLAUDE.local.md`, the auto memory index and every note (with who
  learned it where known), each agent's own memory. Moment: Direct — «what
  does it read before I say anything, who wrote it, whom does it reach, and
  can I change it here?». Reached from the project's tabs, an agent's
  Memory head, a door in Settings › Memories. The rows are grouped by
  origin in the engine's load order, each head «From» + its label with a
  qualifier only where one origin makes two groups («From This machine ·
  a folder above», «From Project · acme · private to you», «… · auto
  memory»). A row says, without opening anything: its name · whom it
  reaches by default, muted («every project on this machine», «every agent
  here · only for files matching src/**», «every agent here · the
  conversations you open — not wakes or isolated runs», «with CLAUDE.md»
  for an import) · when it loads (at start, or «when it works under web/»)
  · its weight as last loaded («≈ 2.1k tokens», «on disk» until a start
  names it; amber over Claude Code's own size warning) · the amber phrase
  when places disagree · its switch and ▾. **Places, per file**: the plain
  switch is this project, ▾ «Where it loads» has the project's line and
  each agent's («Agent · <name>»: off for that agent's conversations,
  whichever login runs them, computed at each launch so a login added
  later is covered), and the conversation's line on its agent's page
  opened from it. An instruction file only comes off — the file itself is
  untouched («off in this project»; another settings file that already
  keeps it out is named instead, a fact with no switch); there is never a
  machine line for one: for the whole machine it is the file itself,
  edited from this row or in Settings › Memories. Auto memory is the one
  override: it can be off on this machine and on in a project, and its
  machine line says the whole of it and asks first («No project on this
  machine reads these notes or writes new ones — the claude you start by
  hand included.»). Rows with no place say why (your organization's
  files, an agent's own memory, a note — the index decides). Off proves
  itself like every switch: «still loaded — the switch didn't take» when a
  start after it still read the file, proven from the conversation's own
  record of what it loaded (never a guess: a start with no new record
  changed nothing); a conversation's line keeps its when-words («off from
  its next message», «off when this console is reopened») until a start
  has it. **Edited where shown**: a click opens the
  file's text, and Edit saves it in place, Save naming its reach («Save —
  for every agent here»); your machine's files are edited from ANY page
  that shows them, Save saying «Save — for every project on
  this machine» and asking to confirm. A row Silos doesn't write says where
  it is changed («Read-only here — …»: a folder above, an import from
  outside, an auto memory moved elsewhere). **«+ Write instructions»**
  picks a fixed place, each naming its file and whom it reaches: Agent ·
  <name> (its own memory, kept by Silos) · Project · <name> (`CLAUDE.md`,
  or a rule — always, or only for files matching …) · Project · <name> ·
  only you (`CLAUDE.local.md`) · This machine (`~/.claude/CLAUDE.md` or a
  personal rule, with the confirm above). One conversation has no file:
  you tell it in its composer. The click writes nothing else, except what
  the option says: «Also adds CLAUDE.local.md to .git/info/exclude» —
  only where the folder's `.git` is a directory; where its git is
  elsewhere, «keep CLAUDE.local.md out of your commits yourself». Only the
  folder a conversation starts in loads its instruction files: an agent's
  other folders don't. **Skills** is where the folder's
  skills are switched and **Tools** where its MCP servers, plugins and
  connectors are — a plain click for this project, each switch saying which
  agents it reaches, and ▾ on every row for the other places; both lists
  use the same «From» heads and filter as the agent page (the
  project's own rows switchable, and yours and the Claude account's
  switchable here, for an agent or for this whole machine — what decides
  elsewhere a fact naming its file). Skills
  gives what the engine itself loads three positions, **on · name only ·
  off** («name only»: listed without its description, lighter, still
  callable): your personal skills, and a group «From Your Claude account ·
  <login>» per login with its head («Turn all off in this project» / «Off
  in this project · Turn all on in this project»; adding one while it is off keeps the others off, as Tools
  does). A name a personal skill and the account both carry is said on both
  rows, and a click that reaches both says so first — each line of its
  «Where it loads» says which copies it reaches. The project's own
  skills keep on and off (held in Silos' store, both engines), with no
  machine line; every skill row — but a served one — carries the same ▾ block as Tools, its
  lines with the three positions instead of a switch, and every owner group
  the same «Turn all off in this project ▾» / «Turn all on in this project
  ▾» with its sentence and «Undo»
  («Turns off 5 skills in this project. 1 is decided elsewhere. Skills
  added later will load.» — the account's group by its head, the project's
  own skills through Silos' store; a plugin's skill is decided elsewhere,
  never touched). Skills an MCP server serves sit in one read-only group,
  **Served by MCP servers**, after the machine's plugins: each row the name
  as it is called (`docs:pdf`), the server's description, and which server
  serves it («docs · .mcp.json»); opened, «Served by docs · .mcp.json — it
  goes on and off with the server, in the project's Tools» with its door
  «Tools in <project> ›» (onto the server's row), how it was read («listed
  by a console, 2h ago»), «Listed by consoles only — no chat or run here has
  listed this server's skills» when that is so, «Not listed in this
  conversation» opened from one whose latest start did not, and «Its text
  lives on the server — Silos has no copy». No switch, no position, no ▾
  block, no head: Silos can't say it loads at a place — that depends on the
  surface, the login and the model. One Silos can't place says why («— no
  server here has the id …», «— … share the id …») and its door opens Tools
  with no row open. Silos' composer never suggests one; the console's own
  `/` menu does. **Files** has the
  agent page's two parts, **Files · Artifacts**, each an address
  (`…/files/artifacts`), the Artifacts list in the same box on both pages,
  and «Browse the folder ›» — the Files page rooted at the folder
  (`/files?folder=`), where everything in it is; Map is Uses and Org
  pinned to the folder. A door that names a row («Turn off ›» on a
  server that didn't start, a plugin skill's «Tools in <project> ›») lands
  on its tab with that row open.
  Reached from a sidebar group's name and an agent's header.
  **Tools** is everything the folder's conversations load from outside
  Skills — plugins, MCP servers, connectors — ONE row per thing (what it
  is, where it comes from, whether this project loads it, how its last
  starts went, what it weighed), in origin groups: **From Project ·
  <name>** (its `.mcp.json`), **From This machine** (the plugins you
  installed, each with its servers under it, and your `~/.claude.json`
  servers), **From Your Claude account · <login>** (the plugins and
  connectors that account sends, a group per login), and a row Silos sees load but can't
  place («seen when it last loaded — Silos can't tell where it is set
  up»). Moment: Direct — «what does every conversation here start with,
  and is it working?». Reached from the project's tabs, the agent's Tools
  foot and row doors, the column's alert, At start's «Tools in <project>
  ›», a plugin skill's door, the first minute's «Tools from your Claude
  account ›».
  - **State**, the capability grammar: on (this project loads it) · turned
    off (a thing of yours or the project's, off here) · «could add» (a thing
    the Claude account sends that this project has not added). The word
    follows the origin; nothing is remembered.
  - **Switches** are only keys Claude Code documents, the same key at every
    place — a plugin (`enabledPlugins`, an account one as `<name>@synced`),
    a plugin's server or one of yours or a connector (`deniedMcpServers`),
    a project server (`disabledMcpjsonServers`) — kept where the place is:
    **Project · <name>** in `<folder>/.claude/settings.local.json` (kept out of
    git via `.git/info/exclude`); **This machine** in your
    `~/.claude/settings.json`, only on a click of its line; **Agent ·
    <name>** and **Conversation · <title>** kept by Silos and carried into every process
    it starts for them («kept by Silos»). Never `~/.claude.json`, `claude
mcp remove`, an install or uninstall, the repository's
    `.claude/settings.json`, an extra login's file by hand, or claude.ai. A
    plugin brings what it carries — its servers come on with it, as in
    Claude Code — and each of its servers is a row of its own, switched
    alone. The tab says once what its plain switch reaches — «A switch here
    is for this project — Builder · Writer. ▾ on a row: this machine, or one
    agent. New conversations only.» — never a pill per row. A plain click is this project: off turns it off
    here, on turns it back; where a wider place still keeps it off, a plugin
    is turned on HERE, and an MCP server or a connector can't be — the block
    opens on the line that holds it, saying why. A change only reaches NEW
    conversations, said beside it; unattended turns carry it too — a run
    loads what the screen says, and never more (a heartbeat takes no «on»
    from any place).
  - **Where it loads** — ▾ beside every row's switch opens the row's places,
    broadest first, one line each, one layout on Tools and Skills: the
    place's label and its state on the first line, whom it reaches and
    where it is kept (muted) below, and «follows this machine» / «follows
    the project» / «follows Builder» when it has no choice of its own.
    **This machine** («every project and every claude on this machine, on
    every login Silos connects») · **Project · <name>** (its agents by name,
    and what you start here by hand — on an agent's page too, where it
    switches the project, its reach said first) · **Agent · <name>**, one
    line per agent of the project (five or fewer; else the ones with a
    choice of their own, then «Another agent ▾»). An account thing opens
    with «Your Claude account», the login in its reach line
    («sam@example.com — everywhere it is signed in»), and its door, «Manage in
    claude.ai ›» where Silos knows the page (else «changed in claude.ai»),
    no switch. What Silos never writes sits in its place in the order with
    no switch: «Managed settings — your organization turns it off» on top,
    the repository's `.claude/settings.json` between machine and project, a
    plugin's own default, `~/.claude.json` turning one off for this folder,
    Claude Code's own `/mcp` toggle («off in Claude Code»). A line that can't
    take a click shows its switch off and inert with the reason («Off for
    this whole machine — an MCP server can't be turned back on for one
    project»), the line that holds it right above; a folder whose `.claude`
    is a login's config dir keeps its refusal on the project line only; an
    engine older than the one a line's key was confirmed on says so in
    place of its switch («needs Claude Code 2.1.331 · Update ›»). A line
    that reaches more than its words asks first: a namesake it reaches, a
    server several plugins ship, the machine's «off» («Turns it off in every
    project on this machine and every login Silos connects — 3 projects
    load it now»; a login that didn't follow is named after). A
    conversation is a line with a switch only on its agent's page opened
    from it («‹ Fix the importer» in the header): the block's last line,
    «Conversation · Fix the importer». Opened any other way, where one
    differs the block ends on a fact and a door to it, «Also off in «Fix
    the importer» ›» — the door opens this tab from that conversation.
  - **One phrase when the places disagree**, on the row, itself a door to
    the block on the line it names: «off in this project» · «off on this
    machine» · «on in this project — off on the rest of this machine» ·
    «off for Builder» («off for Builder and Writer», «off for 3 agents») ·
    «only Builder loads it» · on an agent's page «off for Builder only» ·
    «off in «Fix the importer»» / «on only in «Fix the importer»» · a
    fact's own words («off — set in .claude/settings.json», your
    organization). Places that agree say nothing. The «Only» row carries
    the removable chips (Tasks' grammar): «off on this machine · N», «off
    for an agent · N», «need your sign-in · N» — there is no machine Tools
    page: the machine is a line of every row, and the chip lists what it
    holds.
  - **All / nothing**: the head of each origin group, and of the tab,
    carries a button that **names its place** — «Turn all off
    in this project ▾» / «Turn all on in this project ▾» on a project's
    page, «Turn all off for Builder ▾» on an agent's —, so the origin head
    beside it is never read as its reach; ▾ lists the other places with
    the labels and reach words of the block («This machine — every project
    and every claude on this machine…», «Agent · Builder — the conversations
    Silos starts for Builder», and on a page opened from a conversation
    «Conversation · Fix the importer — only this conversation»). Before the
    click it says what it reaches and what it can't — «Turns off 23 things
    for Builder — 4 plugins, 14 MCP servers, 5 connectors. 2 are decided
    elsewhere. What you set up later will load.» — and asks; it writes ONE
    change at that place (an account group uses its head, which also covers
    what the account sends later). After it, «Undo» on that head puts back
    exactly what the click changed, while the place still reads as the
    click left it — kept across a restart of Silos, replaced by the next
    bulk click there. A single switch needs none: it is its own undo.
    **«Make it Builder’s alone»**, a verb beside an agent's line (its link
    and its confirm button), is the same family of click — one gesture for
    «this is Builder's alone», said first: for a plugin or a
    skill «off in this project, on for Builder — an agent added later won't
    load it»; for an MCP server or a connector «on in this project, off for
    Writer and Helpdesk — an agent added later WILL load it».
  - **Origin heads**: each Claude account group opens its plugins and its
    connectors under a head with the origin's own switch — «Off in this
    project» · «Turn all on in this project» / «Turn all off in this
    project» — and, while it is off and has
    nothing to list, «See what it sends ›». **Adding one thing never turns
    on another**: «Add» on a row whose origin is off says first «Adds only
    <name> — the others stay off; what your Claude account sends later will
    load here» and asks to confirm; the head closes it again. A head has
    its places too (its own ▾): the account's door, this machine, this
    project, each agent; adding one thing at a place whose head is off
    keeps the others off at THAT place, and a head a wider place keeps off
    locks the narrower lines («open it for this machine first»). Only the
    machine's «off» moves anything, so it says it and asks: for plugins and
    skills «Stops the download for this machine's Claude and every account
    Silos connects. Claude Code moves the copies it had synced to its trash
    (deleted after its retention period) and downloads them again when you
    turn this back on.»; for connectors «Neither this machine's Claude nor
    any account Silos connects fetches or connects them.» A head the
    machine keeps off says «Off on this machine», never «in this project».
  - **What a plugin carries**, opened: its skills, slash commands, subagent
    types, hooks (how many, on which events, what its start hook added), MCP
    servers, placeholders, LSP servers, output styles — names and counts. A
    **placeholder** is a server a plugin declares with no address: it leaves
    that tool to a connector of your Claude account and points at it; two
    plugins naming one address are «the same server as» the first. Neither
    is ever a failure. A server or connector that serves skills says how
    many on its line while it is on («· serves 3 skills»), and, opened, «Serves
    3 skills — as a console listed them, 2h ago» with «Skills in <project>
    ›» (off: «listed 3 skills when it last loaded») — a count and a door,
    never the list.
  - **Health**, for servers and connectors, each saying how it was read
    («read 2h ago, in a chat of Builder» · «in a run of Builder» · «in a
    check» · «from start notices — they name some failures, not all»):
    connected (with its tool count) · **needs your sign-in** · **didn't
    start** — the engine's reason, how often, since when («the last 12
    times · since 3 Nov», «3 of the last 20 times») — · **still
    connecting** · **off in Claude Code** (the engine's own toggle, its file
    named) · not read yet. A failure never switches anything: it is said,
    counted and offered off. **«Check now»** in the head is the owner's
    click and only that — one per login the folder's agents run on, its cost
    beside it: Silos starts one `claude` in the folder, sends no prompt,
    reads its servers and closes it; no timer, never at a birth or after a
    switch. A project where only consoles ran says its health comes from
    their start notices, with «Check now ›».
  - **Sign-in has a door**: a row that needs your sign-in offers «Sign in ›»
    — a new real console of an agent of the project (the one whose
    conversation saw it waiting, when it starts there), the only place
    Claude Code hands a server its sign-in; above the console, the ask for
    that server with «Copy» — the owner sends it (Silos never types for
    them), Claude gives a link, and when the browser ends on a connection
    error (it is not on the machine running Claude Code) its address is
    pasted back into the console; Silos sees no credential. A server known
    only by its tool id offers «/mcp in a console ›», the same console with
    Claude Code's own menu. A claude.ai connector offers «Connect in
    claude.ai ›», where connectors are connected. «need your sign-in» is a
    removable chip that narrows the list to them.
  - **Weight**: what each row took at the newest measured start in the
    folder (a plugin: its parts and its servers); a plugin this project
    doesn't load, opened, says what it would add («Would add about 2.1k
    tokens to every start — Claude Code’s estimate»). Nothing measured,
    nothing shown.
  - **A switch proves itself**, per place: a reading taken after a switch
    that still lists the thing puts an amber line under its row, naming the
    place — «still loaded — the switch didn't take · read 20 min ago, in a
    chat of Builder», «still loaded for Builder — the switch didn't take»,
    this machine's —, and the other way for a plugin's own «on», «didn't
    load for Builder — its own “on” didn't take»; the block's line says it
    too. Only a reading the place reaches, started after THAT place last
    changed, counts: an agent's line by that agent's conversations, the
    machine's by a reading where nothing narrower turns it back on. Its way
    out is «Check now ›» (on an agent's page, as that agent), or the
    group's head for an account item; never a fix made for him. A
    conversation has no check: its next start is its proof, and until then
    its row says «from its next message» — pending is never «didn't take».
    Health and weight stay the project's: a reading of an agent or a
    conversation that holds the row is skipped, never «not read».
    **OpenCode** has the same places with its own carriers: **This machine**
    is its global `~/.config/opencode/opencode.json(c)` — switched only while
    that file is plain JSON (one with comments is named and refused:
    rewriting it would lose them) —; **Project · <name>**, **Agent · <name>**
    and **Conversation · <title>** are kept by Silos and carried into every OpenCode
    process it starts («the conversations Silos starts here» — the folder's
    own `opencode.json` is the repository's, a fact on its line, never
    written); a managed config and `OPENCODE_PERMISSION` sit above every line
    as facts. Its MCP servers switch at every line, a skill only off; it has
    no account place, no health and no proof, said in one line.
    **What a new project starts with is set by origin, once, at its birth**
    (the first time a folder is given to an agent of an engine, as its folder
    or an extra one): what you set up on this machine loads — except what
    this machine itself keeps off, named —, and the project switches any of it
    item by item. It is a class of its own, Recommended on (nothing changes
    for an install with one business); off, the birth writes, in the new
    folder's local settings and nowhere else, the per-item «off» entries
    «Turn all off in this project» writes, for what exists at that moment —
    what you set up later will load. No control writes `~/.claude` for it,
    and Silos never guesses which project a machine thing belongs to. What
    your Claude account sends
    follows the install's choice — Silos recommends its plugins and
    connectors off and its skills on. A choice already in the folder's file
    wins, a project that already exists is never changed, and undo is the
    group's head in Tools. It is a project's thing, never asked when an
    agent is born: the New agent form says nothing of it, and Welcome's At
    start (the first project) counts what the machine loads and names what
    it keeps off («12 plugins · 3 MCP servers — 2 off on this machine»).
    The agent page's At start points here — the folder is the one house.

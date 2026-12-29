# The Console's start page

Part of the surface map of [docs/product.md](../../product.md), which is binding.
The Console is one of the apps Silos runs ([home.md](home.md)); this is where
its three moments start. The owner can turn the Console off
([home.md](home.md)): while it is off this page and every other address inside
it answer «The Console is off», and nothing on the server stops.

- **The Console's start page** (`/console`) — moments 1 and 2 fused («the
  list and what is alive»: one list for what needs you and what is yours, the
  rest drawn rather than counted). Doors: the rail's Console when there is no
  place in it to return to, Home's «3 need you», the sidebar's **Needs you**
  (first of its header's doors), ⌘K «Needs you», a notification. The date line
  and the pulse sentence on top, then **Needs you**, and beside it «This week»
  over «This month» and the fleet's line; on a phone one column in that
  order. A session scoped to a project has the same list on the project's page.
  **Needs you** is ONE list: first every
  row that holds someone up, in the server's order (questions, approvals,
  failed runs, escalations, a silo's waiting rows…), then the tasks you own
  in their projects' order (idle plans last) — one rule,
  `lib/home.ts homeList`. Each row says in a quiet word which it is
  («holds up Finance · 6m ago», «waits on you» when no agent is stopped, or
  «yours · <project>» / «yours · due Nov 29»). The first rows that hold
  someone up AND carry their question in words (at most two: an agent's
  task waiting on you, a permission) are large cards — who is stopped, the
  question in the serif voice, its answers as buttons (the one-tap answer;
  Approve on a review; Allow / Deny on a permission), else the door to where
  it is answered; a conversation's own question is answered in the
  conversation, so its row is the door there. The rest are plain rows with
  their one action (Done on a task of yours) and the row itself the door to
  where it is settled (its task, its conversation, its agent, its install
  review — or the Needs you sheet for what only that list's buttons decide:
  Approve/Skip, Accept, Seen, Keep them all). About seven rows show; the
  head's counts («12 hold someone up · 3 are your own») open the full lists
  — the Needs you sheet (every row with all its buttons, j k; its line
  repeats the head's count — «12 hold someone up · 2 of your own, due or
  with an agent waiting» — for a task you own is never someone held up:
  one predicate, `lib/home.ts holdsSomeoneUp`) and your own
  tasks plan by plan (with «as a list in Tasks ›») — and the foot says
  what was left out («5 more holding someone up › · 3 more of your own ›»).
  Empty, it says «Nothing needs you.» large. **Who is at work this
  minute** is said by the pulse and, for the conversations you opened, by
  the Console's sidebar — each agent's conversations by activity, the working one's
  dot blinking; agents and projects keep the order you gave them. A
  conversation Silos opens is not a sidebar row: its work shows in the
  pulse and its Working now sheet, on the page of its cause, and — for an
  automation's run — on the agent's ⚡. Never a third column (`fleet` /
  `waitingNow` are the sidebar's signal). The pulse's sentence «X is working on…» is the
  door to the **Working now** sheet (each conversation with its state, what
  a parked one waits on, the tasks nobody is on, the subagents at work) —
  while the pulse speaks of something else, the quiet line under it carries
  that door as the sheet's counts («1 waiting on something ›»); on that same
  line «N conversations finished today ›» opens the digest's sheet («· while
  you were away» beside it while a digest is unread); the figure counts
  every conversation that finished — a wake, a run, a heartbeat and a
  nested `claude -p` are conversations too — and each row of the sheet says
  which it is on its quiet line, as Working now's rows do. The pulse
  is the page's own reading of what is alive. **This week**
  — the last 7 days as bars in two colours, with you / on their own (Usage's
  classes cut in two beside the class drawing — `attendanceDay`,
  `attendanceStacking` — so a day's total is the same on both pages), today
  marked, each plan account's weekly window as one meter (Usage's words
  when it can't be read), the week's tokens quiet under it; the whole
  block is the door to Usage; nothing measured yet: Usage's empty words.
  **This month** (moment 1: the shape of what keeps
  happening) — the miniature whose full plate is **System**: the same
  series, the same colour, two sizes, nothing counted twice. It clones This
  week's grammar — a head with its door «System ›» (the whole block is the
  door), thin marks, today marked, no figure at rest — three 30-day
  sparklines with a quiet label on the left: automations (runs a day, in
  Usage's «Automations you set» hue), executions (the kernel's, in «Task
  starts»' hue) and disk (used of the capacity as an area from the base in
  neutral ink, the capacity a dotted line on top, the last point
  terracotta); a day's figure is under the cursor. Admission rule: only a
  series that moves day to day earns a line here — the census is flat for
  weeks and its history lives in System. A series with nothing in it says
  quiet words («no runs this month»); a read that failed draws nothing but
  the door (`GET /api/vitals`, `GET /api/system`). Under it, quiet, **the
  fleet's line** (moment 1, the census with its kinds said): «● Proactive 2
  · ◐ On its own 3 · ○ Only when told 3» — the mark is ink weight (solid ·
  half · hollow: the control ladder is ordinal, never three hues), each
  kind said with its word and its count, a kind with nobody not listed; the
  cursor names the agents of that kind; under it «8 agents · 5 projects · 6
  automations armed». The project page (this page scoped to a folder) carries neither week
  nor month: they are fleet figures, Usage's and System's.
  The page holds no tiles: the projects and agents are the
  sidebar's, the silos and the org the date line's lenses (`map · uses ·
org · silos ›` — Settings › Silos says each silo's term and opens its
  page), a silo's waiting rows are Needs-you rows, and who is on the
  Claude subscription stays the page's last calm line. The pulse speaks
  by priority (moment 1): «Create your first agent ›» when there is none · who needs you · «X is
  working on <task>» · «X decided something ›» · «All quiet.» (with «Next:
  Mon 09:00, X's heartbeat» only when something comes). Under it, coming
  back after a day — or whenever an agent decided something since your last
  visit (`visits.json`, stamped when you open this page) —, the band «Since
  Tuesday: 9 done, 1 automation ran 7 times, 1 stuck, X decided 2 things ›»
  («<n> agents decided <m> things ›» with several), whose sheet lists each
  decision with its Undo (moment 2: what an agent decided alone goes to its
  page and to Since, never to Needs you); the plan's use by account lives
  in This week's meter. There is no separate
  board of conversations: what is working or waiting is the start page's Working now
  sheet (opened from the pulse, each with its state), what finished today
  is the digest's sheet (each finished conversation a link), and
  Automations has its own page. An unknown path lands on Home. The Map and its
  Uses and Org views are _lenses_ opened from the start page's date line
  (`map · uses · org` — one line, one family) and ⌘K, not menu
  destinations — the sidebar carries no door to them (their
  pages stay; a project's Map tab draws its own). The sidebar's own
  header keeps the mark (the door Home) and three doors: **Needs you** (this
  page, the one door that says its name), Automations (its own page; its dot
  is the only global signal besides Home's) and **System** — ONE house for
  the machine, and the full plate of this page's This month (the
  machine told in Silos' terms — disk by who eats it, memory, the fleet by
  control over time, runs and executions a day; reached from the rail and
  from This month's «System ›»): what runs on it (the System silo's lists, Processes ·
  Worktrees), **Files** and **Vault**, as tabs of one row under the title
  «System». Files carries its own explorer column inside the page (the
  sidebar stays as it is); each tab keeps its own address (`/silo/system…`,
  `/files`, `/vault`) and ⌘K says «System › Files», «System › Vault». The
  door is native: uninstalling the System silo takes its two lists, never
  the way to the keyring — Vitals then says, quietly, «Processes and
  worktrees come with the System silo — Install ›». Tasks has no icon — the sidebar's Conversations |
  Tasks switch is its door (one Tasks, not two). On the narrow icon
  column the doors stack and the switch, with no room for its words, takes
  the shape of a Tasks icon that opens the page — drawn only there. Any other silo granted the
  `rail` slot adds its door — Support among them (an optional
  silo: installing it brings its door, uninstalling it takes it).
  The Map has up to three views — `Uses | Apps | Org`: **Apps**
  (`/map/apps`, there while an installed silo brings an app) answers «what
  runs here, and what did I give it?» — each app Silos runs with its state
  and release, the account each engine it starts runs on, the model
  providers and secrets it was given and who reaches it, then the accounts
  and providers you hold with who runs on each; read-only, every name the
  door to the house where it changes (the app's page, Settings › Accounts &
  providers), labels only. It is the moment «I have several subscriptions
  and several apps: which lives where?». **Uses** (`/map`, the landing)
  answers "who actually used this?" — an agents/projects/conversations ×
  models/files/tools/MCP/skills/accounts matrix counted from the
  transcripts, each cell opening the conversations behind it; **Org**
  (`/map/org`) draws who reports to whom from the installed
  reporting silo — present only while one is active, and named wherever
  its sibling views are named (the lens line, ⌘K): a view that exists is
  a view you can reach by name. The Map draws what did happen, never what
  the configuration says could. **Org is one word**: the start page's date line, a project's tile, the Map's tab, the way back from a count («‹ Org»,
  from the Map or from the reporting silo's page) and that page's section
  all say «Org»; «who reports to whom» is what it draws, never its name.
  One org per project (folders that nest are one project). A line whose
  two agents share no project is drawn **kept apart** under the org of
  the one that reports — a broken stroke, «out of every chain» — with
  «Redraw ›» to the reporting silo's page; the agent's Who card says the
  same in its «Reports to» line.

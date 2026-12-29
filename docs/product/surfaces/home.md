# Home

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **The apps rail** — the moment: an operator opens Silos to see what runs
  here, on what, and what needs them; the console is one of the apps. A
  narrow column at the far left of every page: **Home**; **Console**, which
  opens where you last were in it this browser session, else its start page
  ([console.md](console.md)); one
  entry per app with a door — a dot for its state, a small arrow while its
  upstream has a newer release than the one installed —, which opens it, or
  its page while it is not running; a «!» beside the dot when a place of it
  failed or stopped answering (the moment: «is anything broken?», answered by
  a shape, not only a colour); **Add** (the Add page, below); and
  **Settings** at the bottom. The entries are links. A retired app has no
  entry. **The app you are in**
  has a chevron: its entry opens **its panel** — the moment: «what is this
  app on, and can I change it without leaving?» — beside the rail, a sheet
  from the bottom on a phone, over the app, which has the whole page and
  stays as it was. In this order: its name, state and release (a newer one
  is the door to its page); per engine it starts, the account or provider of
  yours it runs on, changed right there — each one says whether it is signed
  in, needs signing in again (a Claude account is signed in right there, so the panel stays; else the door to Settings › Accounts & providers) or hands its key, and a provider with models says which one is
  the main one —; the machines it works on, each with its kind and state as
  the app says them, asked again about once a minute while the page is in
  front of you (they are added and removed inside the app), its model
  providers, its secrets by name and who reaches it, to read; and **«Orca’s page»**, where it is started,
  stopped and upgraded. The same engine control stands on that page («Runs
  on»), and the same list of machines («Works on»). Escape or a click outside closes it. The conversations
  sidebar is the Console's: only its own pages have it; Home, Add, Settings,
  an app's frame and an app's own page take the whole width. A session that may not
  read the apps (they are the owner's) sees Home and Console alone. On a
  phone the rail is a bar at the bottom, with the same entries, and
  it is put away while a conversation is open; Console opens its start
  page the first time, and the list of agents and conversations when tapped
  from inside.
- **Adding an app** — the moment: «I want this app running». One gesture:
  «Add Orca» — on Home, on the Add page, on Welcome, on the app's
  tile in Settings › Silos — opens **a sheet** over the page you are on. In
  plain words it says what the app is, who makes it and which release Silos
  installs; **what it runs on** — per engine it starts, the account of yours
  it will use, already chosen when one is signed in, changed right there, «a
  login of its own» included; with none signed in it says so and signs in
  right there, inside the sheet. An account that hands its key is offered and never chosen for
  you —; what it needs from the Vault, when it needs something — one the
  Vault does not hold is typed in right there, and the button waits for it —; and **what
  it can reach** — the moment: «what am I agreeing to?». In the open, only
  what hands the app something of yours or reaches outside, as the server's
  consent rule says (`apps/consent.ts`; a line it marks nothing about stays
  open); the rest folds under «More about what it can reach», beside
  «Everything it will run», which unfolds the whole install review,
  what is downloaded, what is run and what it is given (the rest of the silo's
  review is Settings › Silos' dialog). One button, «Add and start», says both
  things it does, and is one request: the server approves, gives each engine
  its account and starts the app, so a tab reloaded or closed half-way loses
  nothing — the app says where it is. An app added this way **updates by
  itself**, said at the foot of the sheet and changed on its page. The sheet
  then follows it — the first start downloads the app — and
  opens it when it runs. While it starts, the sheet names the stage Silos is
  in — downloading (with how much of the release it has, when the publisher
  says its size) or installing, starting, waiting for the app to answer —
  and how long it has been; never an estimate. Added but not started, it says
  why, with the door to the app's page. Closed before the button, nothing
  stays, not even a row waiting for you; closed after, the app keeps starting
  and Home shows it. A tab that died on the sheet (a crash, a closed
  laptop) leaves the add begun: the app is still on offer, its button says
  **Finish adding**, and the sheet goes on from there — never a second one.
- **An app's page** — the moment: «how is this app, and what do I do about
  it?», from Home, the rail's panel («Orca’s page») or the sheet. While it starts
  or updates it shows the same stages as the sheet; after a failure, the
  cause in a sentence with what the program printed folded under it, and «Try
  again» in the header; a secret it lacks is added there. **Updates** is a
  section in the open: by itself, when you say, or never. Opening it to
  «anyone with its address» asks first, saying what that means. «Details»
  keeps what a person reads about it; the kernel's bookkeeping and the
  sign-ins are not listed, and «What happened» says each event in plain words.
  **Signing in**: «Open» signs you in by itself, so there is no «Sign in»
  beside it; under «Reached by», **«Sign in on another device»** — the moment:
  «I want it on my phone» — makes a one-use link to copy there, shown once
  and kept by nobody; with no address another device could reach, it says so
  and leads to Access instead. **Retire** takes it off Home and the rail and says its
  data stays.
- **A retired app** — the moment: «I had it, I may want it back». It is under
  «Add an app» again, on Home and on the Add page, saying whether its data is
  still on this server — adding it again is one click that uses that data and
  the accounts it had — and nowhere else: no rail entry, no row, no «used by».
  Its page stays, with «Add it again».
- **An app's frame** — the moment: «open it». Only something that answers is
  framed: one that is stopped or failed says so there with **Start** / **Try
  again** and the door to its page, one that is starting shows the stages, and
  one that stopped answering says so over the frame while the kernel restarts
  it.
- **Updating how an app runs** — the moment: «something newer is waiting for
  this app: what does it change, and can I have it?». When a newer version of
  an installed app's silo waits (Silos ships one, or a keeper submits one),
  the app says it itself — on Home, its panel, its page and the Add
  page: «Silos has a newer way to run Orca — See what changes». The recipe's
  version number is never shown beside the app's. That opens a sheet with **what changes** in plain
  sentences from your side, written by the server: what it will newly be able
  to see or do (marked «New», said first), what it stops doing, what stays —
  and the changes as written folded under «Everything that changes». What it
  would run is folded below, and one button, «Update». Pressing it approves;
  an app that is running is started again under
  the new version when what it runs changed, and the sheet follows the same
  stages; a stopped one stays stopped. Its data and the accounts you chose
  stay. Closed without pressing, it keeps waiting. It is also a row of Needs
  you, whose dialog is the same review — the full page of it opens on «What
  changes» before what the silo shows and runs, since the difference is what
  is decided. **The Add page** (`/app`; the rail's «Add», Home's «All apps») —
  the moment: «what else can this server run?» — holds the apps you can add,
  the ones already here — every place of each, with or without a door — with their state and the door to each (a retired one is back among those to add), and one quiet
  line to Settings › Silos for the methods, themes and silos that come with
  Silos.
- **Home** (`/`) — moment 0, «What runs here, and on what?»: the server's
  stack, and what Silos puts around it, and nothing else, so the answer takes five seconds. Top to bottom:
  **one quiet line about the server** — the address people open (the public
  one when Silos knows it, else «This machine»), the Silos version with
  «Update to …» (the door to Settings › About) when a newer one waits, and who
  reaches it («you», or «you and 2 more people»), the door to Settings ›
  People. **A title that states the fact** — «2 apps run here.», «1 app runs
  here, 1 does not.», «1 app is starting.», «Nothing runs here yet.» (no app
  added): an app counts once, by the best of its places, and only what runs is
  said to run —
  no date, no clock, no pulse. **The apps, one wide row for each place an app is** (an app placed on a
  second target has a row per place, together, each saying where; one without
  a door is listed too): name, state and release on the left — while it
  starts, the stage and how much of the release is here —; in the middle what it was given (per engine it
  starts, the account or provider of yours it runs on — «needs sign-in», with
  the door, when that login ended —, or «a login of its own» with the door to
  give it one; the machines it works on; its model providers; its secrets, by
  name; who reaches it); on the right what it asks of you — a newer way to run
  it («See what changes», the sheet), a newer release («… is out», the door to
  its page), what happened to one that is not running — and its one action:
  **Open**, **Start** where the kernel offers a start («Try again» after a failure), else **Its page**.
  **The Console is not on Home** — not a row, not a column, not a figure: it
  is opened from the rail and everything of it lives there. Turned off, it is
  offered on the Add page, not here. On a phone a row stacks. **What Silos adds** — the
  moment: «what do I get from Silos here, besides the apps?» —, one table: a
  row per piece Silos puts around an app (your sign-in in front; accounts and
  keys entered once; secrets by name; kept running and up to date), each with
  one plain line of what it is, a column per app and the door to where the
  piece is managed. A cell says what is true for that app today, in its own
  figure («Claude Max», «1.4.325»): a filled mark when Silos does it, a half
  one when it does a part (an engine with a login of its own, a secret the
  Vault does not hold), a hollow one when it is left to the app — never drawn
  as given. With no app here the table is not shown.
  On a phone each piece lists its apps. **Add an app**, quieter:
  the apps not added yet, each with its one-gesture button — «Finish adding»,
  saying so, for one left halfway — and «All apps», the Add page. **Shared by
  your apps**, one table: subscriptions and model providers (each account,
  with the apps on it and «needs sign-in» beside an account whose login ended,
  «Manage» to Settings ›
  Accounts & providers), secrets by name (the Vault; only when an app asks
  for one — an app gets the secrets its manifest declares and no other), a row per set of
  apps that declare and hold them, those no app was given said as such,
  projects (the apps handed them; the row is there only when one is; «See
  all» to Settings › Projects, [settings.md](settings.md)),
  machines (this one with the apps that run on it, then each app's own with
  that app, «Open Orca» where they are added inside it), people (Settings › People). A figure that cannot be read is left out,
  never guessed. Nothing of the Console's work is on Home — no Needs you, no
  week, no digest, no lenses —: that is its start page. An app reached by anyone with its address is marked in its row. Home is read-only, labels only (`GET /api/apps`, the owner's alone): a session that may not
  read it gets the server line and the title. On a phone
  Home is the first screen: the app opens on it and browser back returns to
  it.
- **First run, app already declared** — the moment: «I just deployed this;
  where is what I came for?». A deploy that declared its apps (`SILOS_APPS`,
  read at its first start only) signs its owner in on Home, not on Welcome:
  the app is there, under «1 app is starting.» with the stage it is in, then
  running with **Open**. It was added with no account of yours — its row says
  «a login of its own» and offers one. What the owner does with it afterwards
  stands: retired, it is never added back.
- **First run** — a fresh install — no agent of
  yours and no app; with an app here Home shows it, whatever the
  agents — opens on Welcome instead, and
  the app comes first: **«Start with an app»** (on the left, on top on a
  phone), each app you can add with the sheet that adds it; then the second
  way to begin, one line, «Or give an agent some work», which opens «What do
  you want done?», a sentence and «Start» (with no app to offer, that
  question is the page; with folders already worked in, it is open beside
  the apps). Start makes the rest with every recommended
  value (an agent named Assistant in a new project of its own, fenced to
  it, on the engine and the sign-in this machine has, the recommended
  silos), makes that sentence its first task and opens the conversation
  on it: the newcomer sees work before learning a noun, and everything is
  changed later on the agent's page. Only what cannot be defaulted is
  asked there — signing in, when this machine never did, and Start waits
  for it. A task that could not be made or opened lands on the agent's
  first minute, where the same box waits. A machine that already
  worked with its engine sees Welcome too (it shows while no agent of the
  owner's and no app exists, conversations or not), and under the question «Or carry
  on where you were»: the folders those conversations ran in, newest
  first, each ticked — «Bring them in» makes a project of each with an
  agent named like its folder, opens the Console's start page, and their conversations are then that
  agent's, read where they are (nothing is copied; the folder gains only
  the fence's own file). A folder the server refuses says why on its row.
  «Set it up yourself» opens the
  tour instead — a short tour on one card, each step saying in a line
  what the thing is, a rail on top naming only the steps that exist and
  what each has picked; it draws the same birth model as the New agent
  form (`lib/birth.ts`), in two steps where the form has one dialog:
  **Project** first («What are you working on?», and that a project is a
  folder its agents work in, the edge of what they know: a fresh install
  knows none, so it is a new one by name, made at `~/Silos/<project>` —
  the folder said under it —, named like the agent until you name it
  yourself; never a path), **Who** («Who do you want working for you?»:
  its first agent — a loose conversation is not offered here, the «+» menu
  keeps it —: a name,
  how it works, asked and never inferred — the control ladder's three rungs
  as one choice: _When you give it work_ (recommended), _Also on its own_
  (it wakes once a week for its mission) or _Proactive_ (on its own, and it
  looks for work: born with Silos' default limits — a round every 3 hours
  by day, up to 5 tasks a day —, changed on its page); the two upper rungs
  need a mission and the Task mode silo —, and what it takes care of (the
  mission — optional when it works only when given work, and in every case
  the head of each of its conversations)), **Engine** (only when this
  machine can run more than one — with one, it is that one: every
  registered engine with its version here, the default recommended; one
  this machine can't run is shown with its verdict and can't be picked;
  one line says Silos connects to it, the detail — Claude Code's two
  hooks, which Create installs — lives in Settings › Engines, which
  removes them),
  **Runs on** (the machine's own login first — signing in to Claude in
  place —, another account or an API key, connected right there; on an
  engine with its own sign-in by link, its subscriptions too — a ChatGPT
  Plus/Pro one on OpenCode: open the provider's page, enter the code shown,
  and it is picked once it lands; the same block lives in Settings ›
  Accounts & providers),
  **At start** («What should <Name> start with?» — only on an engine that
  declares what a new project starts with; Claude Code does: _Included_ is
  what you set up on this machine, a class with its counts and a box,
  Recommended on — what this machine keeps off named apart, never «always
  on»; unticked, a new project turns each of them off in its own Tools and
  Skills, and this machine is not changed —, and the skills
  your Claude account sends, untickable with one line of what goes; _Add if
  you like_ are the plugins and the connectors your Claude account sends,
  each naming what the login sends when Silos knows it; «Create» saves the
  choice for every new project, then creates the agent) and
  **Silos** (the recommended ones — Plans, Task mode, System — shown as
  included, each untickable with what it gives up in one line; the optional
  ones that need no agent offered to add). Every step starts
  on its recommended value and «Create» is live from the first: a name and
  «Create» is still the whole first run, no commands; «Skip for now» makes
  nothing and gives the pane to Home. Every later agent is born the same way: the
  **New agent** form (the «+» menu's New agent, a project's «+ agent»,
  New project's proposal — which opens on its project) asks only Project
  (first: a project Silos knows, or a new one by name, by default named like
  the agent), Name, How it works (the same three rungs), Mission and —
  only when this machine can run more than one — Engine; a door that
  opens it on a project has that project picked. No path is typed (adopting
  a folder from outside is New project's), and the agent's folder is its
  project's folder itself. The rest is chosen later: the model per
  conversation (its Run on panel), skills and files on its page («Give
  <Name> something to work with»), what a project starts with in that
  project's Tools. While the install is still empty the
  sidebar's list holds one door, «Start a conversation or a project», and
  its «+» a quiet terracotta mark, both gone once anything exists. The new
  agent's page proves it is alive («<Name> is reading its mission…», then
  its answer as a card), offers «Give <Name> something to work with» —
  optional files (only it, or shared in its folder), skills from its
  folder's catalog and «Tools from your Claude account ›» (its project's
  Tools, where what the account sends is added one by one or as a whole);
  a folder whose file could not be written at its birth says so there,
  with «Tools ›» — and asks «What should <Name> do first?» (moment 3).

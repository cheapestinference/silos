# How tasks work

Part of [docs/product.md](../product.md) (The four nouns), which is binding.

A named plan shows as a crumb, a unit in the sidebar, the Tree's groups
(«project › plan › task»), the head of its own narrowed view and, once
finished, a line in Tasks › Done's Plans strip; nowhere else does a plan
earn a surface. In the sidebar, per project, the named plans come FIRST,
each a two-line unit: its full name (and the live dot), then a progress
bar with done/total over ALL its tasks — a dropped task leaves the total —
and «N yours to do». Its chevron unfolds its task tree; its name opens its
house. That fraction is ONE number (`planProgress`): the sidebar's, the
plan head's and the conversation column's. Tasks narrowed to exactly one
named plan (never «No plan», never two) wear that plan's head — the serif
name, the bar, and the one wait that names you, when one does. Finished
plans are hidden everywhere else (no echo of them in the
sidebar); the sidebar's quiet foot door «Finished plans ›» opens Tasks ›
Done, whose Plans strip lists them from `plans/closed/` — a listing only,
each row opening its file read-only; their tasks join no open list. Every
project has a default list, `plans/tasks.plan.json`: a reserved
name, seeded as `{"title": "", "tasks": []}` (the empty title is on purpose),
never closed, with no name in the UI — its tasks sit under the quiet head
«No plan», AFTER the project's plans (only when it holds open tasks), and
where a task has no named plan the one word for that absence
is «No plan». New task always lands in the project's list; a named plan only
when the owner picks it, or opens New task from that plan.
So a task never needs a plan to exist. Light grouping is done in place with
`parent` inside the list; moving tasks between files is not supported.

**Rotation.** Silos rotates the project's list itself, at most once a day: every task finished (`done` or `cancelled`) before the current month began (UTC) — or finished with no date on record — moves to `plans/closed/tasks-<YYYY-MM>.plan.json`, unless an open task still names it in `dependsOn` or `parent`; its id is listed in `retired`, and links to it keep opening.
The sweep only touches a project list that already exists (it never
creates one), `retired` never shrinks (it is the union of the archives'
ids), and when a task is both live and archived the live one wins. The
archive is titled «<project> — closed <YYYY-MM>» and shows under Tasks ›
Done as a fold «Archived · <month> ›».

**Ref and label:** a task of the project's list is named by its
project everywhere it is said — on screen, in the agent's wakes and claim
answers, in notes: `<project>#t3` (or `<project>/tasks#t3` when the
project also has a named plan called like its folder, which team-plan
forbids). The API, ⌘K and every `plan#id` door take `"plan":"<project>"`
for it; `tasks#t3` (the file's name, kept in task keys and URLs) reads
too. The conversation's column never paints the project's list as a plan card: it
says «Tasks of <project> ›».

**The link task ⇄ conversation is made by the gesture**, never by the
agent's memory: the task's door, assigning a task, waking its owner, and
⌘K in a conversation — «Make this a task» and «Link this conversation to a
task…» (they live in ⌘K; the header shows nothing when the conversation
works no task). When an agent takes a task on its own it calls Silos' verb
**`claim`** — the same curl on both engines:

```
curl -s -X POST ${SILOS_API:-http://127.0.0.1:3210}/api/tasks/claim \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $SILOS_AGENT_TOKEN" \
  ${SILOS_AGENT_ID:+-H "X-Silos-Agent: $SILOS_AGENT_ID"} \
  -d '{"plan":"<slug>","task":"<id>","session":"'"${SILOS_SESSION_ID:-${CLAUDE_CODE_SESSION_ID:-$SILOS_CONSOLE_KEY}}"'","turn":"'"$SILOS_TURN"'"}'
```

The recipes have ONE source each, `plugin/context/recipes/claim.sh` and
`release.sh`: this document, team-plan and its briefing
fragment quote them verbatim, the SessionStart hook reads the file, and the
server's prompts take them from `recipeText` — a test holds them equal.
Link + `in_progress` + the task's briefing in one write. The session is the
first one set: `SILOS_SESSION_ID` (a Silos console — with Claude Code the
console's key, unchanged by `/clear`; with OpenCode the `ses_…` id Silos'
plugin sets —, or the conversation above a nested `claude -p`),
`CLAUDE_CODE_SESSION_ID` (a Claude Code console Silos did not launch),
`SILOS_CONSOLE_KEY` (a new OpenCode console before its id is known). A conversation Silos doesn't know yet (a
`claude -c` / `--resume` without an id) answers 200 with `linked: false`:
the task is `in_progress`, nothing is linked, and the owner links it from
⌘K. The bearer is the permission (another agent's task → 403, «message its
owner»; a known conversation of another agent → 403); `X-Silos-Agent` only
gives authorship, never permission. Two warnings ride the answer without
blocking: the conversation is another agent's («it's linked, but Y's door
and wakes won't see it»), and you claimed someone else's task («Y is still
its owner»). Refused with an explained 409 only when another conversation
of that task is live (a turn running, or its transcript moved in the last
~10 min: «Builder's conversation «…» is working it, 2 min ago»); `takeover`
passes and Silos writes the hand-over note in the feed. The owner's
gestures never block — they warn. Editing the plan JSON stays a valid
fallback (no server, old skill copies): it is the same data — the session
id appended to `conversations`, plus `{"session", "released": false}` in
`releases` when its last entry there was a release.
The owner's own link is ONE function on the server, `ownerLink` (⌘K Link,
«Make this a task», the task's door `/work` — resuming or new): a
`pending` or `in_progress` task is claimed (it ends `in_progress`); a
`blocked` or `in_review` one gets the conversation in `conversations`
without its status moving, and the header says «Linked to «title»».
**Both sides show the link**, with the same ☑ and the same words: the
conversation's header «☑ Working on «title» ›» while it is open and
current (+N when several), «Linked to «title»» for an owner's link that
left the status alone, «Worked on «title» · <status>» once released while
the task is still open (no ✓), «Worked on ✓» when done, nothing when none;
☑ on its sidebar row only for open current tasks, and the task page says
who works it now — computed only over its current conversations
(«Nobody works it now — last in «title» 2 min ago»; «no conversation yet»
only when it never had one), the released ones listed under Conversations
in quiet ink with «unlinked · <date>».

**`/clear`: a console is ONE conversation for a task, and letting go is a
gesture**. A console (one tmux) is a single
conversation as far as its tasks go: after `/clear` a new row appears in
the sidebar but it **inherits the link** — the written exception to «the
gesture makes the link»: the gesture was on the console. Releasing is its
own verb, `POST /api/tasks/release`; on screen its one name is **Unlink**
(⌘K «Unlink…», and «Unlink…» on the task page's current row only). The
agent's recipe:

```
curl -s -X POST ${SILOS_API:-http://127.0.0.1:3210}/api/tasks/release \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $SILOS_AGENT_TOKEN" \
  ${SILOS_AGENT_ID:+-H "X-Silos-Agent: $SILOS_AGENT_ID"} \
  -d '{"plan":"<slug>","task":"<id>","session":"'"${SILOS_SESSION_ID:-${CLAUDE_CODE_SESSION_ID:-$SILOS_CONSOLE_KEY}}"'","turn":"'"$SILOS_TURN"'"}'
```

The conversation stays in the task's history (`releases[]`, append-only)
and stops working it; claiming again revives it in the same write.
**Release carries a disposition:** as it is, the task goes back to
`pending` (to pick up); `"state"` says `done`, `blocked` or `in_review`
instead (anything else is a 400 that lists them). **An agent's `done`
carries its evidence** — `"evidence"`: what it ran and what that answered,
the file, the record, the commit. Silos writes it as the agent's closing
note in the same write («Done — evidence: …»), so the task page shows why
it is done; an agent's `done` without it is a 409 that says what to send,
or to leave it `in_review` naming who reviews. The owner's Unlink needs
none: the owner's word closes it. The status moves only
when the task is `in_progress` and the released conversation was the
**last current** one — if another conversation still works it, it stays in
progress there; otherwise the answer says `"kept": "<status>"`. Releasing
twice changes nothing (`"already": "released"`). The owner's Unlink offers
the same choice («Unlink — leave it _to pick up_ · _done_ · _blocked_ ·
_in review_», to pick up by default) only in that case, and plain «Unlink»
otherwise; «blocked» asks in the same sheet what it waits on (a task, a
person, or «blocked — on you»), so no blocker is born without an owner.
**Accepted, written cost:** while a console is _current_ on a task, other
conversations' claims get 409 if it moved in the last 10 minutes, and the
owner's wakes for that task wait while its tmux lives. The remedy is to
release it, and the proof of life offers that on every `/clear` — «This
console was working on «title» (plan#id). Continue it — or, if you are
switching to something else, release it (it goes back to pending; add
"state" to say done (with "evidence"), blocked or in_review — in_review
only with waitingOn naming who reviews it):» followed by the recipe as a
fenced block, filled with that task.

**Asking and waiting have one rule** (written in team-plan): work for another agent is a task
it owns (+ `dependsOn` if you wait) — creating it wakes nobody; a message is
read at its next conversation, never a wake; to move it now, the owner
starts it (its row says «Not started», and an agent On its own may pick it
up when it next thinks). In a folder that is another agent's of your
projects and not yours, only the message, which the receiver turns into a
task. Outside its projects an agent has nobody to message: it asks you. A wait on a person is their task +
`dependsOn`, or `waitingOn {owner, action, asked}` on yours; `in_review`
only when that task IS the review. A wait on the owner always says what it
asks (`asked`, and `options` when the answer is a choice): Needs you quotes
it — «Finance asks: …» — with the options as one-tap answers, each a note +
the wait cleared + the task back to pending; the agent then moves the way
it moves (below). A review that waits on you (an agent's `in_review` task
whose wait names you) is decided in the row, moment 2: **Approve** closes
it — «Approved.», the wait out, done — and **Send back…** asks what to
change, then the answer goes to the agent with the task back to pending;
nothing is sent unsaid.

**One agent asks another through Silos** (moment 2 for you, moment 3
between agents). The request wakes nobody: the asked agent
sees it at its next heartbeat or conversation start, and its answer lands
on the task and wakes the one who waits. The task page says which of two
it is — «<Agent> sees it at its next beat» while Silos carries it, «you
relay» when it can't (the asked agent has no heartbeat in reach, or the
wait was written by hand): then it is a Needs-you row, «X waits on Y —
<what>», and you are the one who tells Y. A wait an agent wrote on itself
says so — «X wrote a wait on itself — <what>».

**Give it to someone who will move it** (moment 2). A
task nobody moves — nobody's, an archived agent's, the wrong agent's, an
agent's that does not work in its project — is
given on its page: «Give to… ›», beside Drop, lists you and the agents
whose folders hold its project, none picked for you. One gesture: the new
owner, a note saying who it came from, the old conversations let go; an
agent On its own starts on it, one Only when told waits for you («Open Y
›»). Needs you's «N tasks sit untouched» leads there through its lens — no
row gives a task in one tap. A task whose owner works in another project
says so on the row («…its owner works in another project; give it to an
agent of its own»); its Untouched line ends in «Give to… ›» and opens the
page on the form, and the page's banner names the agents of its project as
the way out («Give it to Builder, Finance … or you») — each a pick, Give
still the one gesture. Writing to a closed task of an agent reopens
it; writing on a person's is for the record.

**New work is one gesture** (moment 3). New task, the
agent's first «What should <Name> do first?» and «Make it a task instead»
make the task whole in one request — its details as your first note, the
conversation it came from linked — so nothing is ever half-made, and a
task saved for later wakes nobody until you give it.

**A console open and idle holds its wakes** (moment 2). A wake waits for a console that has its conversation open; when nobody
uses that console for two hours, Needs you says it once per console —
«X's console on «title» is open and idle — N wakes wait for it» — with
Open › and Seen; a new hold comes back on its own.

**What happens without you**. ONE setting decides whether anything happens without
you — the agent's **control**, a ladder of three positions where each step
does what the one below does, and more: «Only when told» (it opens with you;
nothing starts without you — except the automations you set, accepted or
kept) · «On its own» (it starts what you give it, then its next step, and
looks at what arrived as often as its heartbeat beats — any period: minutes,
hours, days, weeks, or never; it needs a mission and its territory on) ·
«Proactive» (On its own and more: it goes looking for work — on each
**round** it checks what its mission covers, creates the tasks it finds, up
to a count a day, and starts them). Proactive is never a third value of the
control: it is On its own plus a setting, chosen only by the owner in «Make
X proactive» (how often it does a round, how many tasks a day, whether a
round uses its tools — skills, MCP servers, connectors and the web, the
connectors named from its project's Tools, the Claude account's included —
or its files only, and what holds it); going back to On its own needs no sheet, and «Only when
told» clears it. A cut agent does no rounds: its control's sentence says
«Rounds are off — it can't create work of its own.» (never the rounds it
won't do) and its Proactive row why, from its record, with «Allow again». The
sheet says before the click what holds a round and what doesn't, and a skipped round is marked on its page with its one door. The same control
(`ControlSwitch`) sits on the agent page, the task page (where «Proactive ›»
is a door to the agent's page) and Give; the agent page counts «Started N times today · max
C ›» (C = `ownTurnsPerDay`, 10 by default: the task starts and runs of its
own initiative — never work you asked for, never its heartbeat, whose
rhythm you chose; and a daily spend cap, $5 by default, which the heartbeat
does count; both set right there, in the control block's Limits row, named
after the ladder they bound: how long one turn without you may run — what
you asked for (no limit by default) and its own initiative (30 min) — and
what it may start and spend a day on its own («On its own» is a position,
and these caps bind what the agent starts of its own in every position); the
Needs-you row says «started N times without you today»),
says apart what its heartbeat did today («Heartbeat: looked twice today»,
«Heartbeat: 5 rounds today»)
and the plan it runs on by account. Reaching the max or the cap is a
Needs-you row that says why — what the day was made of, in starts or in
money — with «Let it continue today», «Raise ›» and «See today ›». «Task mode» is said only on its silo's page (and, as the door to
that page, under an At start part that carries its words); the
sidebar marks an agent On its own with ⟳ and a proactive one with its own
mark («Proactive — a round <period>»), nothing when it is only told; Map ›
Org paints the same. What an agent decided after reading outside says so
where you take it back — Decided and Since add « — after reading <tool>». **Waking on
assignment is a gesture, never an inference:** New task is **Give** and its
button says what will happen — «Give to X» «Starts
now, on its own» for an agent On its own; «Give and open console ›» /
«Give and open chat ›» «Opens with you — nothing starts without you» for
one Only when told (a console only when it has one) —, and the gesture is
`assign` (Give after it writes the task; «Start X ›» on the task page), which goes through
the usual wake pipe and never wakes twice. A task another agent creates,
or that its agent releases, is a surface, not a wake.

**What you ask for runs like Claude Code; what an agent does on its own
has limits** (moment 2). Work the owner asked for — a task you gave or
wrote on, an automation you set up, your «Run now» (a heartbeat's
excepted: a heartbeat is always the agent's own) — runs with no clock and
outside the day's counts, as a turn in Claude Code runs until it ends. The
limits bind only the agent's own initiative: such a turn is cut at 30
minutes, and the day allows 10 starts and $5 without you. Which one a turn
is follows where its work came from: what you gave, kept or blessed is
asked, and so is a task an agent splits off work you asked for; what it
found in a heartbeat, a round or its mission is its own until you keep it.
Every limit is set by place — a task or an automation, an agent, a
project, all of Silos — and the narrowest place that says something wins;
they are set at five places — Settings › Accounts & providers ›
Unattended turns (your defaults, also ⌘K), Project › Now (one line, a sheet
away), the agent's Automations tab, the task page's Without you block (the
one cap its turn runs under, named by class) and the automation's page
beside its daily ceiling. Every value says which place it comes from (set
here, follows the project ›, follows your defaults ›), and change offers
Follow <wider place>: <value> · No limit · a number — following is
clearing — so a cut turn is never a mystery. Silos sets defaults, never
ceilings: any number the owner types is taken. A command an automation
runs follows the same rule: one you set up has no time limit unless you
give it one («Stop it after N min» or «No limit» in its editor), one of an
agent's own work stops at its 30 minutes; while one runs, Stop on its page
ends it.

**A command left running in the background runs as long as the engine
lets it — unless you say otherwise** (moment 2). Run-once work that
outlives a turn is a background command in the conversation that owns it,
and the engine stops such a command at its own limits (Claude Code: 30
minutes by default, 2 hours at most). Silos changes nothing there by
default: with no value set, an agent runs exactly as plain Claude Code. The
same limits rows carry one more, «A command left running in the background
· May run for» (on a task's and an automation's line, «A background
command may run for»): the engine's own, a number of minutes, or No limit
(the engine's highest ceiling) — set at the same five places, the narrowest
winning. A value at or under the engine's own default changes nothing,
since Silos never lowers the engine. It reaches every launch of the agent —
its chat turns, its unattended turns and its consoles — from the next one
on. Raising it raises the engine's limit for foreground commands too: a
command the agent waits on may also run that long before the engine stops
it.

**A quiet turn is said, never killed** (moment 2). An unattended turn that
writes nothing, runs no tool and asks nothing for ten minutes is quiet: it
gives its place in the line back, so the rest of the fleet goes on, and
Needs you says it, one row per conversation — «X has been quiet for N min
on «what» — nothing written, no tool running» — with Open ›, Stop it and
Seen. The row leaves on its own when the turn works again or ends. An
automation that fires while its last run is still alive records one
skipped run, «still running since HH:MM», instead of nothing.

**An unattended wake decides; it never waits for a person.** A task wake's
text says the turn is unattended — and the cut it really has, or none —:
where a skill, a plan or the agent would stop for approval, it decides
what is its to decide and says so in a note (what, why, what it costs if
wrong), writes what is someone else's as a `waitingOn` on the task, and
ends the turn.

**What agents are told is a silo's, and you see it whole.** The method
words of a wake, of the last line of a turn about one task and of a review
ask come from a silo — Task mode's and Plans' by default; Silos' facts,
recipes and frames are never a silo's. Moment 3, «What happens without
you»: before you install a silo that tells agents how to work, its install
dialog says **What it tells your agents** — who will read it, the full
words, what they replace drawn as a change, their size, and what Silos
stops showing if they never name a word it reads (`asked`, `evidence`).
When another silo already tells them the same thing, the dialog asks which
words their agents read — «Keep <the other>'s» (chosen unless you change
it) or «Use these»; nothing is replaced by whoever came last. Switching
later is on the silo's page (Settings › Silos › the silo), in the same
fold: the words in force and for whom, their size, how they were measured
or «not measured», and «Use <other>'s instead» only when another silo
fills the same place. Uninstalling a silo gives its place back to the
next one, and the confirmation says so. On an agent, At start names the
silo behind each Silos part it received, with a door to that page. No
new page, rail entry or noun.

**Not started; untouched.** A `pending` task with nothing open before it
and no current conversation is **Not started** (Start
= without you, Open = you go in): of an agent On its own, «Not started
— nobody is on it» with «Start X ›» and the door, and Home's Working now
sheet ends with «N tasks not started — nobody is on them ›»
(`/tasks?view=idle`); of one Only when told, «Not started — it opens with X
and you» with «Open with X ›» as the main action (or «Waiting for you to
continue X on it — last in «title» <ago>» when it was in progress), counted
in Yours to do («N tasks not started — they open with you ›») and the
digest. None of these lines enters the pulse's headline or Needs you's
lead; what sits with nobody to move it is one due row, «N tasks sit
untouched — nobody is moving them ›». **Stuck** is said only of a task that
stopped after its tries («Stuck — stopped after 2 tries, so it spends no
more · Start again ›»); one waiting on a dropped task reads «Blocked».

**«You» is only the owner**. Every other person is named:
«Sam's turn», «· Sam's», «Writer waits on Sam: …», «Sam's task «t» unblocks
Writer — chase Sam ›» (a Needs-you row with a note and Done in your name); an
owner who is neither an agent nor the owner reads «<name> — not an agent
here». What comes to you before it is ready is «Coming to you · N», a
quiet fold of Yours to do's sheet, each with its wait in words — never in
the pulse.

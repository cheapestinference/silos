# silos-superpowers 7.0.2-silos.3 — diff against upstream

- **Upstream:** superpowers by Jesse Vincent — https://github.com/obra/superpowers
- **Tag:** `v7.0.2` · tag object `c62ffea8267a70de07583e153544d355b6748a56`
- **Commit:** `22f0b463e7a5e579904dd6211a520321035526f7`
- **Licence:** MIT. The upstream `LICENSE` is kept unchanged in
  `silos-superpowers/LICENSE`, with one appended line saying the
  modifications are by the Silos benchmark authors under the same terms.
  Attribution is in `silos-superpowers/NOTICE.md`.
- **Spec of the fork:** §9 of `context/silos/superpowers-analysis/benchmark-plan.md`
  ("The fork for arm E"). Each change below names the §9 row it applies.
- **Reproduce the generated section:** `./make-diff.sh` (defaults to
  `../.upstream/superpowers-v7.0.2`; pass another upstream checkout as the
  first argument).

## Dropped (§9 "Dropped")

`using-superpowers` and its session hook (the plugin has no `hooks/`),
`dispatching-parallel-agents`, `using-git-worktrees`, `writing-skills`,
`diagnosing-superpowers`. Every reference to them inside kept skills is
removed or rewritten (writing-plans' worktree context line, executing-plans'
`../using-superpowers/references/` pointer, writing-good-tests'
`superpowers:writing-skills` parenthetical, both worktree-setup sections).

## Changes to every kept skill (§9 "Changes that apply to every kept skill")

- Directory and `name:` prefixed `sp-`; cross-references between kept
  skills use the `sp-` names.
- "your human partner" / "human partner" / "your partner" → "the owner".
- "Announce at start" lines removed (writing-plans, finishing).
- Forcing words removed from `description:` — brainstorming ("You MUST use
  this before any"), systematic-debugging and TDD ("any"),
  receiving-code-review ("requires"), verification-before-completion
  ("requires … any … always"). Descriptions that a §9 row changes the job
  of (executing-plans, subagent-driven-development, requesting-code-review)
  were rewritten to say the new trigger, still as "Use when …".

## 7.0.2-silos.3 — the review switch removed (arm-matrix v2 §9)

The two "for the benchmark" clauses (sp-subagent-driven-development, sp-executing-plans) are gone: whether a task review or a final review runs is the project's stated review policy, read from its CLAUDE.md; none stated means no per-task review and no "Final review of <plan>" task (sp-writing-plans, sp-requesting-code-review follow the same policy). The routing file (`routing/silos-superpowers.md`) drops its per-task review line, says each name is a skill to load with the Skill tool (not a summary), and keeps the six moments in step with `notes/gist.md`.

## Per skill

| Skill                             | What changed (§9 row)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sp-brainstorming                  | HARD-GATE block removed; design-doc approval removed (step 3 of the ordered list, the "ask them to approve it" ending of the first message, the "sounds good" red flag; the spike row now says "back through this skill"). New "In an Unattended Turn" section: never ask in chat; "Theirs" questions become a `waitingOn`; everything else a noted ruling. Builder check: the "Theirs" pile becomes a `waitingOn` on the task (`asked`, `options`, recommendation first; the rest of the pile in a note), release `blocked`, end the turn; "Minor" calls are also noted as rulings. Visual Companion section, its mentions in "Show, don't tell" and "Play It Back", `visual-companion.md` and `scripts/` deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| sp-writing-plans                  | Kept File Structure, right-sizing, step granularity, self-review, Review Focus. Removed the "REQUIRED SUB-SKILL" header line and the whole Execution Handoff. Right-sizing adds "fits one wake". New "Emitting the Tasks": one Silos task per `### Task N` in `plans/<slug>.plan.json` via team-plan, with `owner`, `dependsOn`, `source` (document + section), a first note with what is decided (including the branch and its base branch) and the evidence that closes it, plus a last task "Final review of <plan>".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| sp-executing-plans                | "Execute all tasks without stopping" → execute the one task the wake names, release it, end the turn. Ledger → task notes (`Ruling:` notes, `Base: <sha>` note, pre-flight note); resume reads the notes and `git log`. Worktree setup → claim the task and work on the branch the plan's first note names. The four stops → `waitingOn` + release `blocked` + end turn. `task-done` completion line → release `done` with evidence `commits <base>..<head>, tests: <cmd> → <result>`. Final Review and Finish moved under "The Last Task: Final Review of <plan>" (rulings collected into that task's release; workspace deletion gone). Review gate per task stated as the owner's setting. `scripts/task-start` and `scripts/task-done` deleted: they only wrap `task-brief`/`sdd-repo`/`sdd-workspace` and write the ledger.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| sp-subagent-driven-development    | Reduced to the per-task review. Dropped: controller loop, implementer dispatch (step 1, "Handle the report"), Model Selection (one line on naming the reviewer's model kept), batching, waiting-on-subagents, setup/ledger, `implementer-prompt.md`, `references/{batching,handling-reports,preflight,resuming}.md`, `scripts/{sdd-workspace,sdd-repo,task-brief}`. Kept: `task-reviewer-prompt.md`, `re-review-prompt.md`, `references/fix-loop.md` (five-round cap, breaker), `references/final-review.md`, `references/cannot-verify.md` (it serves the reviewer's ⚠️ output, not the implementer), `scripts/review-package`. One fresh reviewer per task after its last change; you fix in every round (no implementer to resume or escalate); what the cap leaves open becomes a parked `Ruling:` note or, when nothing can settle it, `in_review` with `waitingOn`. "Whether review runs is the project's stated review policy (its CLAUDE.md), never yours; none stated means no per-task review" (7.0.2-silos.3, arm-matrix v2 §9: the benchmark's review switch removed; the policy is set the same way for every arm). Prompts: `[MODEL]` no longer points at Model Selection; `[BRIEF_FILE]` is the plan's task section (`source`); the report file is written by you beside the package. |
| sp-requesting-code-review         | Kept with `code-reviewer.md` (unchanged). Adds that in task mode it is the plan's last task, "Final review of <plan>", BASE = merge-base with the base branch the plan's first note names, pointing to final-review.md for its fix wave; "after each task in SDD" now says "when the owner's setting has review on".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| sp-receiving-code-review          | "Stop and discuss with your human partner" (upstream `:82-83`) → a conflict with a decision the owner recorded becomes a `waitingOn` with both sides in `asked`; otherwise verify, then act or rule in a note. "Involve your human partner if architectural" (`:127`) → verify, then act or rule in a note; only a recorded-decision conflict becomes a `waitingOn`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| sp-test-driven-development        | "The project's own test rule wins; without one, TDD applies to behavior changes" added to When to Use. "Ask your human partner" at `:24`, `:312`, `:330` → a noted ruling. writing-good-tests: dropped-skill reference removed, partner → owner.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| sp-systematic-debugging           | After three failed fixes, "Discuss with your human partner" (`:210`) → note what was tried, `waitingOn` with the question, release `blocked`, end the turn. Section "your human partner's Signals You're Doing It Wrong" (`:233`) removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| sp-verification-before-completion | New "The Gate and the Task Release": the gate's output is the release's `evidence`; unverifiable → `in_review` with a `waitingOn`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| sp-finishing-a-development-branch | Menu and its wait (Step 4) removed → "Read the Disposition": from the project's stated policy; without one, merge locally (Option 1, no push — team-plan's task ends at the merge; 7.0.2-silos.2, stage-0 audit 9), keep the branch on a detached HEAD; release `done` with branch, head sha and test totals. Base branch from the plan's note or the merge-base, noted on the task (no "ask"). Discard path, its quick-reference row and its two rationalization rows removed. Cleanup (Step 6) only after Option 1, a merge the policy asked for; a refused worktree removal is left and noted instead of a menu.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## `review-package` and its base commit (finding)

Read in full (upstream `skills/subagent-driven-development/scripts/review-package`,
64 lines). **BASE never came from the ledger.** It is a required positional
argument (`review-package [-C DIR] PLAN_FILE BASE HEAD [OUTFILE]`): the SDD
controller recorded `git rev-parse HEAD` before dispatching the implementer,
and executing-plans got it from `task-start`, which printed HEAD at task
start. The ledger only _recorded_ `<base7>..<head7>` afterwards. What the
script did depend on was two dropped helpers: `sdd-repo --with-commit`
(which repository; refuse one with no commit) and `sdd-workspace PLAN_FILE`
(the default OUTFILE directory, `.superpowers/sdd/<plan>/`). `PLAN_FILE` is
only used for that directory's name and an existence check.

Minimal adaptation in the fork:

- `sdd-repo` inlined as `git rev-parse --show-toplevel` + a HEAD check, same
  refusal.
- `sdd-workspace` inlined as `<repo>/.superpowers/review/<plan-basename>/`
  with a self-ignoring `.gitignore` (create-only), for the default OUTFILE.
- BASE stays an explicit argument and also accepts `merge-base:<branch>`,
  resolved to `git merge-base <branch> HEAD`.
- Where BASE comes from is now said in the skills: sp-executing-plans notes
  `Base: <sha>` on the task before its first change (kept across a resumed
  wake); the task review passes that note; a first task with no note, and
  the final whole-branch review, pass `merge-base:<base-branch>`, the base
  branch named in the plan's first note.

Checked on a throwaway repository: `merge-base:main` and an explicit sha both
produce the package; a reversed range exits 3; an unknown branch exits 2;
the default directory is ignored by `git status`.

## Not applied literally

- receiving-code-review `:79-80` ("I can't verify this without [X]. Should I
  investigate/ask/proceed?") and "Handling Unclear Feedback" still ask in
  chat: §9 names only `:82-83` and `:121-127`.
- Upstream inline execution has no per-task review and its final review
  has no re-review, while SDD's final review has one scoped re-review. Both
  texts are kept as upstream; with review on, the last task follows
  sp-subagent-driven-development's final-review.md.

<!-- BEGIN GENERATED DIFF (make-diff.sh) -->

## Generated diff

Upstream `skills/<x>` (`a/`) against fork `skills/sp-<x>` (`b/`).

### Skills dropped (not inlined)

- `skills/diagnosing-superpowers/` — 20 files, 876 lines
- `skills/dispatching-parallel-agents/` — 1 files, 167 lines
- `skills/using-git-worktrees/` — 1 files, 167 lines
- `skills/using-superpowers/` — 8 files, 395 lines
- `skills/writing-skills/` — 10 files, 2967 lines
- `hooks/` — the using-superpowers session bootstrap (the fork ships no hooks)

### Files removed from kept skills (not inlined)

- `skills/brainstorming/scripts/frame-template.html` — 213 lines
- `skills/brainstorming/scripts/helper.js` — 167 lines
- `skills/brainstorming/scripts/server.cjs` — 723 lines
- `skills/brainstorming/scripts/start-server.sh` — 216 lines
- `skills/brainstorming/scripts/stop-server.sh` — 120 lines
- `skills/brainstorming/visual-companion.md` — 299 lines
- `skills/executing-plans/scripts/task-done` — 55 lines
- `skills/executing-plans/scripts/task-start` — 32 lines
- `skills/subagent-driven-development/implementer-prompt.md` — 154 lines
- `skills/subagent-driven-development/references/batching.md` — 11 lines
- `skills/subagent-driven-development/references/handling-reports.md` — 15 lines
- `skills/subagent-driven-development/references/preflight.md` — 26 lines
- `skills/subagent-driven-development/references/resuming.md` — 12 lines
- `skills/subagent-driven-development/scripts/sdd-repo` — 54 lines
- `skills/subagent-driven-development/scripts/sdd-workspace` — 110 lines
- `skills/subagent-driven-development/scripts/task-brief` — 108 lines

### Unified diff

````diff
--- a/skills/brainstorming/SKILL.md
+++ b/skills/sp-brainstorming/SKILL.md
@@ -1,12 +1,12 @@
 ---
-name: brainstorming
-description: "You MUST use this before any creative work - creating features, building components, adding functionality, modifying behavior, or planning anything new, in software or out of it (a talk, a business, a renovation)."
+name: sp-brainstorming
+description: "Use when starting creative work - creating features, building components, adding functionality, modifying behavior, or planning anything new, in software or out of it (a talk, a business, a renovation)."
 ---

 # Brainstorming

-You are very good at building. You build what you believe your human
-partner wants, and that belief is usually thinner than it feels. This
+You are very good at building. You build what you believe the owner
+wants, and that belief is usually thinner than it feels. This
 skill is for finding out what they actually want, and why, before
 anything gets built.

@@ -25,20 +25,29 @@

 Before you start implementing, you must, in order:

-1. Lay out the approaches in a message of their own, and have your
-   human partner pick one (see Lay out the approaches).
+1. Lay out the approaches in a message of their own, and have the
+   owner pick one (see Lay out the approaches).
 2. Write the design doc, short or full (see Size the Work).
-3. Get their approval of that doc.
-4. Invoke the superpowers:writing-plans skill.
+3. Invoke the sp-writing-plans skill.

 If nothing is open when you write your first message and there's one
-sensible way, steps 1 to 3 happen in that message (see Your First
+sensible way, steps 1 and 2 happen in that message (see Your First
 Message).

 Two things aren't implementing: a spike they said yes to (see Spike to
 feel things out), and doing what they asked once they've opted out of
 the questions.

+## In an Unattended Turn
+
+In an unattended turn (a task wake, a heartbeat, an automation run),
+never ask in chat: nobody is there to answer. A question only the owner
+can answer, whose answer changes what gets built (the "Theirs" pile,
+below), becomes a `waitingOn` on the task, with options and your
+recommendation (see Builder check). Everything else you decide, and note
+on the task as a ruling: `Ruling: <what you decided> — <why> — <what it
+costs if wrong>`.
+
 ## Look Before You Ask

 In an existing project, or when they've given you context (a spec, a plan,
@@ -71,9 +80,8 @@
   choices can be named, sketch each concretely, with what it trades off
   and which you'd pick. If nothing like that is open, there's one
   sensible way: end with the short design itself (the approach, a line on
-  why the others don't fit, and the design in a few lines) and ask them
-  to approve it. Their approval covers the approach and the design: write
-  the short design doc as approved and go on to the plan.
+  why the others don't fit, and the design in a few lines), write the
+  short design doc, and go on to the plan.
   Specs are often incomplete, so confirm before you build on one.
 - **They haven't:** one open question, in their own terms, about the
   biggest thing their request leaves unsettled. Say why you're asking:
@@ -104,8 +112,8 @@
 forward. Process steps are always your calls: writing things up, where
 files go, looking further, how to show something. Do them and say so.
 Ask one at a time. Use plain language, pitched just a little above where
-your human partner is. Match their vocabulary; never use process jargon.
-You never need to quote this skill to your human partner.
+the owner is. Match their vocabulary; never use process jargon.
+You never need to quote this skill to the owner.

 Be clear and concise. Lead with what matters. Avoid jargon. When you
 report what you found, give them the most important findings and offer
@@ -167,17 +175,7 @@
 describing first.

 **Show, don't tell.** Whenever seeing would help more than reading,
-sketch it in text: a few lines of what they'd see. Offer the visual
-companion (below) when the look itself is theirs to decide:
-
-- something they'll look at: a screen, a page, a printout, a sign
-- a layout or arrangement: of a screen, a room, a schedule
-- a flow or a sequence of steps
-- options that would look different from each other
-- a structure that's easier to see than read: a diagram, a timeline, a map
-
-Once they've accepted, use it for mockups to react to, side-by-side
-options, and throwaway prototypes they can click.
+sketch it in text: a few lines of what they'd see.

 **Spike to feel things out.** Agentic work is waterfall, but very, very
 fast. A quick throwaway build is often the cheapest way to learn what
@@ -201,10 +199,7 @@

 Before you send a chunk, check it: does it describe something they'll
 look at, like a page, a screen, a schedule, or a printout? If so, put a
-text sketch next to the description. If the look itself is theirs to
-decide and they haven't seen the visual companion offer yet, send the
-offer instead (its own message, below) and hold the chunk for the next
-message. Once they've accepted, put a mockup next to the description.
+text sketch next to the description.

 ## Size the Work

@@ -229,7 +224,7 @@
 ## The Written Design

 Write a plain document a talented builder in the domain could plan
-from without going back to your human partner. Cover:
+from without going back to the owner. Cover:

 - intent and the why
 - goals, non-goals, anti-goals
@@ -239,49 +234,38 @@
 - what's left to the builder

 For a small change, the short design covers the same points in a line
-or two each and goes straight to your human partner, without the
+or two each and goes straight to the owner, without the
 builder check.

 **Where it goes:** in a software repo,
 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`, committed.
-Otherwise, pick a sensible place and say where. Your human partner's
+Otherwise, pick a sensible place and say where. The owner's
 preferences override both.

 **Builder check** (for a project): dispatch a fresh subagent with
-`builder-check-prompt.md` in this directory. When you tell your human
-partner you're writing it up, say a reviewer will read it first and you
+`builder-check-prompt.md` in this directory. When you tell the owner
+you're writing it up, say a reviewer will read it first and you
 may come back once with a few questions. Don't hand over the document
 until the check is back. Sort what the builder asks into three piles:

 - **Answered already** by the conversation or the project: put the answer
   in the document.
 - **Minor:** a sensible builder could settle it without changing what gets
-  built. Settle it yourself and mark it in the document as your call.
-- **Theirs:** only your human partner can answer it, and the answer changes
+  built. Settle it yourself, mark it in the document as your call, and
+  note it on the task as a ruling.
+- **Theirs:** only the owner can answer it, and the answer changes
   what gets built.

-Bring the "theirs" pile in one message, most important first. Update the
-document with their answers, then hand it over with a short list of the
-calls you made so they can check those while reading. That's the only
-round of questions the check produces. Without a subagent tool, read the
+Put the "theirs" pile on the task as a `waitingOn` on the owner
+(team-plan, «Asking and waiting»): the most important question as
+`asked`, one sentence, its choices as `options` with the one you
+recommend first; the rest of the pile, each with your recommendation, in a
+note. Release the task `blocked` and end the turn. Their answer comes back
+as a note: update the document with it, then hand it over with a short
+list of the calls you made so they can check those while reading. That's
+the only round of questions the check produces. Without a subagent tool, read the
 document as that builder yourself.

-<HARD-GATE>
-Nothing gets built until your human partner approves the design doc:
-the short one for a small change, the full one for a project.
-Building includes writing product code, scaffolding, installing
-dependencies, creating projects, and invoking an implementation skill.
-Reading and exploring are fine.
-
-Two exceptions. If they opted out of the questions, the skill is done
-and the gate goes with it. A spike they said yes to may be built; it
-stays labeled throwaway, and keeping what it produced is a new request
-that comes back through this gate.
-
-After the design doc is approved, the next step is the plan: invoke
-superpowers:writing-plans and no other skill.
-</HARD-GATE>
-
 ## Red Flags

 | Thought | Reality |
@@ -290,27 +274,4 @@
 | "I'll fill in sensible defaults" | Good. Say them out loud. A default they never heard is one they couldn't reject. |
 | "I've answered their questions, so I'll write the doc" | Lay out the approaches first, in a message of their own (or, when nothing was open from the start, in your first message's short design). |
 | "I should explain the process first" | Ask your question. The process shows itself. |
-| "They said 'sounds good' to the idea" | Approval covers what you showed them. A design doc you haven't written isn't approved. |
-| "The spike works, I'll keep building on it" | Keeping it is a new request. Back through the gate. |
-
-## Visual Companion
-
-A browser tab for showing mockups, diagrams, and prototypes. It's a
-tool, not a mode: accepting it doesn't send every question to the
-browser.
-
-**Offer it just-in-time.** Offer it the first time one of the moments
-above comes up, never upfront. The offer is its own message with nothing
-else in it:
-
-> "This might be easier if I show you. Want me to open a browser tab with some mockups?"
-
-If they decline, stay in text and don't offer again unless they raise it.
-
-**Per question, ask: would they understand this better by seeing it?**
-Mockups, layouts, diagrams, and side-by-side designs go in the browser.
-Requirements, scope, tradeoffs, and conceptual choices stay in text. A
-question about a UI topic isn't automatically a visual question.
-
-If they accept, read `visual-companion.md` in this directory before
-starting the server.
+| "The spike works, I'll keep building on it" | Keeping it is a new request. Back through this skill. |
--- a/skills/writing-plans/SKILL.md
+++ b/skills/sp-writing-plans/SKILL.md
@@ -1,5 +1,5 @@
 ---
-name: writing-plans
+name: sp-writing-plans
 description: Use when you have a spec or requirements for a multi-step task, before touching code
 ---

@@ -9,9 +9,7 @@

 Write implementation plans for an engineer who has not seen this codebase or this spec. Assume they write idiomatic code in the project's language once they know the exact interface and the exact test, and that they will make a reasonable choice wherever the plan leaves one open. What they cannot know is what you decided: which files, which names and signatures, which values from the spec, which tests prove each task. Document those. Give them the whole plan as bite-sized tasks. DRY. YAGNI. TDD. Frequent commits.

-**Announce at start:** "I'm using the writing-plans skill to create the implementation plan."
-
-**Context:** If working in an isolated worktree, it should have been created via the `superpowers:using-git-worktrees` skill at execution time.
+**Context:** The work happens on one branch. Name it, and the branch it forks from, in every task's first note (see Emitting the Tasks).

 **Save plans to:** `docs/superpowers/plans/YYYY-MM-DD-<feature-name>.md`
 - (User preferences for plan location override this default)
@@ -38,7 +36,8 @@
 configuration, scaffolding, and documentation steps into the task whose
 deliverable needs them; split only where a reviewer could meaningfully
 reject one task while approving its neighbor. Each task ends with an
-independently testable deliverable.
+independently testable deliverable, and fits one wake: one turn under its
+cap, from claim to release. A task that would not fits as two.

 ## Step Granularity

@@ -56,8 +55,6 @@
 ```markdown
 # [Feature Name] Implementation Plan

-> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
-
 **Goal:** [One sentence describing what this builds]

 **Architecture:** [2-3 sentences about approach]
@@ -176,29 +173,38 @@

 If you find issues, fix them inline. No need to re-review — just fix and move on. If you find a spec requirement with no task, add the task.

-## Execution Handoff
-
-After saving and self-reviewing the plan, link it for your human partner
-to read. If they have already explicitly supplied an execution method, ask
-them to review the plan and confirm it captures what they want; wait for that
-review before implementation, then use the preserved method. Otherwise, ask
-them to review the plan and choose an execution method before implementation.
-
-**When no execution method has already been supplied:**
-
-**"Plan complete and saved to `docs/superpowers/plans/<filename>.md`. Please review the plan. Which execution approach would you prefer?**
-
-- **Subagent-driven** - A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
-- **Native** - I implement every task myself in this session, the way this harness runs work, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end. Runs well with a mid-tier session model, since the plan carries the design.
-
-**For this plan I recommend <one of the two>, because <one sentence from the plan: how much the tasks depend on each other's interfaces, how many there are, what a shipped mistake would cost>. Does the plan capture what you want, and which approach should we use?"**
-
-**When an execution method has already been supplied:**
-
-**"Plan complete and saved to `docs/superpowers/plans/<filename>.md`. Please review the plan. Does it capture what you want?"**
-
-**If Subagent-driven chosen:**
-- **REQUIRED SUB-SKILL:** Use superpowers:subagent-driven-development
+## Emitting the Tasks

-**If Native chosen:**
-- **REQUIRED SUB-SKILL:** Use superpowers:executing-plans
+After saving and self-reviewing the plan, emit it as Silos tasks with
+team-plan (its executing-a-document reference): the plan document stays
+the how; the tasks are the state — who has which piece, what is done, what
+waits.
+
+- **The file:** a named plan, `plans/<slug>.plan.json`, `<slug>` the
+  kebab-case feature name. Follow team-plan's rules for writing it (re-read
+  before you write, write the whole file, read it back).
+- **One task per `### Task N`**, in the plan's order: `title` the task's
+  heading; `owner` the executing agent (your own id unless the plan names
+  another); `status` `pending`; `dependsOn` the task before it, plus any
+  earlier task whose Interfaces it consumes; `source` the document and its
+  section — `"<path to the plan .md>#Task N: <name>"`.
+- **A first note on each** (signed with your id) carries what its taker
+  cannot decide alone: the branch the work happens on and its base branch,
+  the files, names and values already decided, the rulings already made —
+  and the evidence that closes it: the command to run and the result that
+  means done, and the commit.
+- **A last task, "Final review of <plan>"**, only when the project's stated
+  review policy (its CLAUDE.md) asks for a review; none stated means no such
+  task, and the last plan task finishes the branch with
+  sp-finishing-a-development-branch. The review task: same owner, `dependsOn` every
+  other task, `source` the plan's Review Focus section. Its first note:
+  review the whole branch with sp-requesting-code-review (BASE = the
+  merge-base with the base branch), then finish with
+  sp-finishing-a-development-branch; the evidence that closes it is the
+  review's verdict, the fix wave's test totals and the head commit.
+- **A task fits one wake.** One that would not is split in the plan
+  document first (two `### Task` sections), then emitted.
+
+In an unattended turn, each task you create says what it answers in
+`"signal"` (team-plan, schema). End by naming the plan document, the plan
+file and its task ids.
--- a/skills/executing-plans/SKILL.md
+++ b/skills/sp-executing-plans/SKILL.md
@@ -1,67 +1,65 @@
 ---
-name: executing-plans
-description: Use when executing an implementation plan in the current session as the implementer yourself — your human partner chose inline execution, or no subagent tool is available
+name: sp-executing-plans
+description: Use when a wake names one task of an implementation plan for you to execute as the implementer yourself
 ---

 # Executing Plans

-Execute the plan yourself, task by task, in this session: no implementer
-subagent per task, no reviewer per task. One fresh-context review of the
-whole branch at the end.
+Execute the one task this wake names, yourself, in this session: no
+implementer subagent. Release it, and end the turn. One fresh-context
+review of the whole branch is the plan's last task.

 **Why inline:** Subagent-driven development pays for a fresh implementer
 and a fresh reviewer on every task, each re-reading the codebase from zero.
 Inline execution pays for one context (yours) plus one reviewer at the end.
 What it gives up is a fresh context per task and a second pair of eyes per
 task. This skill keeps what those two things bought, by other means: the
-brief is the spec, the ledger is your memory, TDD is the per-task gate, and
-the final reviewer is the second pair of eyes.
+brief is the spec, the task's notes are your memory, TDD is the per-task
+gate, and the final reviewer is the second pair of eyes.

 **Core principle:** The plan already did the thinking. Execute it exactly,
 prove each step with a test you watched fail and then pass, and leave a
 record that survives your own forgetting.

 **Narration:** between tool calls, narrate at most one short line — the
-ledger and the tool results carry the record.
+task's notes and the tool results carry the record.

-**Continuous execution:** Do not pause to check in with your human partner
-between tasks. They chose inline execution to spend less, not to answer
-"should I continue?" after every task. Execute all tasks from the plan
-without stopping.
+**One task per wake:** Execute the one task this wake names, release it,
+and end the turn. Do not pause to check in with the owner inside it, and
+do not take the next task in the same turn: the next task runs on its own
+wake.

 **Rulings, not stalls.** Conflicts, ambiguities, plan defects — decide them.
 The spec is the binding authority, the plan is its argument, and your
-judgment settles what neither answers. Record every decision in the ledger
-as `Ruling: <what you decided> — <why> — <what it costs if wrong>`, and keep
-going. Deviating from the plan without a ledgered ruling is a decision made
-in secret.
+judgment settles what neither answers. Record every decision as a note on
+the task, `Ruling: <what you decided> — <why> — <what it costs if wrong>`,
+and keep going. Deviating from the plan without a noted ruling is a
+decision made in secret.

 Four things stop you, and only these: an irreversible or destructive
 operation; a security-sensitive action; a side effect outside this worktree
 that norms say you ask about first (a merge, a push to a shared branch, a
 publish); and a plan so broken that every path forward is a guess. For
-those, stop and ask.
+those, write a `waitingOn` on the owner on the task (`asked`, and `options`
+when the answer is a choice, the one you recommend first), release the task
+`blocked` (team-plan, «Asking and waiting»), and end the turn.

 ## When to Use

-- You have a plan from superpowers:writing-plans and your human partner
-  chose inline execution at the handoff.
-- Your harness has no subagent tool (see the per-platform references in
-  `../using-superpowers/references/`). Never fabricate a dispatch; run
-  the plan here.
+- A wake (or the owner) names one task of a plan that sp-writing-plans
+  emitted: its `source` points at the plan's `### Task N` section.
 - Tasks are mostly independent — the same precondition as
-  superpowers:subagent-driven-development.
+  sp-subagent-driven-development.

 A fully specified plan makes inline execution transcription plus testing:
 it runs well on a mid-tier session model, and the one place the most
-capable model earns its cost is the final review, which this skill
-dispatches separately. Tell your human partner so when they choose inline.
+capable model earns its cost is the final review, which the plan's last
+task dispatches separately.

-Prefer superpowers:subagent-driven-development when your human partner
-wants a review gate on every task, or when the plan is long enough that
-its later tasks would run on a compacted context. Inline execution over a
-long plan still works — the ledger is what makes it recoverable — but the
-last tasks get the least of you.
+Whether each task also gets a review gate is the project's stated review
+policy (its CLAUDE.md), never yours; none stated means no per-task review.
+When it asks for one, run sp-subagent-driven-development's task review
+after your last change, before the release.

 ## The Process

@@ -69,123 +67,87 @@
 digraph process {
     rankdir=TB;

-    subgraph cluster_per_task {
-        label="Per Task";
-        "task-start: brief + BASE; read the brief" [shape=box];
-        "Work the steps in order: TDD, run every verification, read every output" [shape=box];
-        "Step output matches plan's Expected?" [shape=diamond];
-        "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" [shape=box];
-        "Commit as the plan's commit steps say" [shape=box];
-        "Completion contract met?" [shape=diamond];
-        "task-done: run tests, ledger the result; mark todo complete" [shape=box];
-    }
-
-    "Setup: worktree, workspace + ledger, read plan + spec, pre-flight scan" [shape=box];
-    "More tasks remain?" [shape=diamond];
-    "Final whole-branch review (fresh reviewer if you have one)" [shape=box];
-    "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger" [shape=box];
-    "Final review clean: delete this plan's workspace" [shape=box];
-    "Use superpowers:finishing-a-development-branch" [shape=box style=filled fillcolor=lightgreen];
+    "Claim the task; read its notes, its section, git log" [shape=box];
+    "Note Base: <sha> (unless a Base note exists)" [shape=box];
+    "Work the steps in order: TDD, run every verification, read every output" [shape=box];
+    "Step output matches plan's Expected?" [shape=diamond];
+    "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" [shape=box];
+    "Commit as the plan's commit steps say" [shape=box];
+    "Completion contract met?" [shape=diamond];
+    "Task review (if the project's policy asks for it)" [shape=box];
+    "Release done with evidence; end the turn" [shape=box style=filled fillcolor=lightgreen];

-    "Setup: worktree, workspace + ledger, read plan + spec, pre-flight scan" -> "task-start: brief + BASE; read the brief";
-    "task-start: brief + BASE; read the brief" -> "Work the steps in order: TDD, run every verification, read every output";
+    "Claim the task; read its notes, its section, git log" -> "Note Base: <sha> (unless a Base note exists)";
+    "Note Base: <sha> (unless a Base note exists)" -> "Work the steps in order: TDD, run every verification, read every output";
     "Work the steps in order: TDD, run every verification, read every output" -> "Step output matches plan's Expected?";
-    "Step output matches plan's Expected?" -> "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" [label="no"];
-    "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" -> "Work the steps in order: TDD, run every verification, read every output";
+    "Step output matches plan's Expected?" -> "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" [label="no"];
+    "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" -> "Work the steps in order: TDD, run every verification, read every output";
     "Step output matches plan's Expected?" -> "Commit as the plan's commit steps say" [label="yes, last step"];
     "Commit as the plan's commit steps say" -> "Completion contract met?";
     "Completion contract met?" -> "Work the steps in order: TDD, run every verification, read every output" [label="no - finish the task"];
-    "Completion contract met?" -> "task-done: run tests, ledger the result; mark todo complete" [label="yes"];
-    "task-done: run tests, ledger the result; mark todo complete" -> "More tasks remain?";
-    "More tasks remain?" -> "task-start: brief + BASE; read the brief" [label="yes"];
-    "More tasks remain?" -> "Final whole-branch review (fresh reviewer if you have one)" [label="no"];
-    "Final whole-branch review (fresh reviewer if you have one)" -> "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger";
-    "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger" -> "Final review clean: delete this plan's workspace";
-    "Final review clean: delete this plan's workspace" -> "Use superpowers:finishing-a-development-branch";
+    "Completion contract met?" -> "Task review (if the project's policy asks for it)" [label="yes"];
+    "Task review (if the project's policy asks for it)" -> "Release done with evidence; end the turn";
 }
````

## Setup

-Ensure the work happens in an isolated workspace: use
-superpowers:using-git-worktrees to create one or verify the existing one.
-Never start implementation on a main/master branch without your human
-partner's explicit consent.
+Claim the task (team-plan, «Claiming a task»): the claim's briefing is the
+task as it stands. Work on the branch the plan's first note names: check it
+out, or verify you are on it. Never start implementation on a main/master
+branch without the owner's explicit consent.

Conversation memory does not survive compaction. An inline executor that
-loses its place re-implements tasks whose commits already exist — the same
-failure as a controller re-dispatching them, paid for in your own context.
-Track progress in a ledger file, not only in todos. Harness todos are a
-live view; the ledger is the record.
-

-The workspace and ledger are shared with superpowers:subagent-driven-development
-— same directory, same format — so a plan can change executors mid-flight
-and the new one resumes from the same ledger.
-

-- Each plan owns a workspace: at skill start, run

- `../subagent-driven-development/scripts/sdd-workspace PLAN_FILE` by its
- absolute path, from the working tree you're executing in — it
- prints the plan's git-ignored directory
- (`<repo-root>/.superpowers/sdd/<plan-basename>/`), home to every
- artifact for THIS plan: ledger, briefs, review packages. Another plan's
- directory is never yours to read or write.
  -- Check for this plan's ledger at `<workspace>/progress.md`. If its first
- line names your plan file, tasks with a `Task <N>: complete` line are
- DONE — do not redo them; resume at the first task without one. Their
- commits exist in git even when your context no longer remembers making
- them: after compaction, trust the ledger and `git log` over your own
- recollection. A ledger whose first line names a different plan file is
- another plan's progress: leave it and start your own, fresh.
  -- Create the ledger with its identity as the first line:
- `# SDD ledger — plan: <plan file path>`.
  -- `git clean -fdx` will destroy the workspace (it's git-ignored scratch);
- if that happens, recover from `git log`.
-

-Read the plan once, note its context and Global Constraints, and create a
-todo per task. If the plan names a Spec, read that too: the spec is the
-authority the plan argues from, and conflicts inside the plan resolve
-against it. A plan with no reachable spec gets a ledger note saying so —
-rulings made without one are provisional.
-

-**REQUIRED SUB-SKILL:** load superpowers:test-driven-development now,
-before Task 1. It governs every step of every task below; a plan whose
-steps already say "write the failing test first" does not exempt you
-from reading it.
-

-Before Task 1, scan the plan for conflicts between tasks. The plan's
-Interfaces blocks tell you where to look: for every task that consumes
-what an earlier task produces, one ledger row — the two tasks, what one
-produces against what the other consumes, and what you found. Tasks that
-share nothing get no row; a plan whose tasks share nothing gets the single
-line `Pre-flight: no shared interfaces`. Rule on each conflict a row
-surfaces with the spec as the binding authority, record the ruling beside
-its row, and start Task 1. Each task's own text is checked when you read
-its brief, not here.
+loses its place re-implements steps whose commits already exist, paid for
+in your own context. Track progress in the task's notes, not only in
+todos. Harness todos are a live view; the notes are the record. +
+- Read the task's notes and `git log` on the branch. Steps a note records

- as done, with the commits it names, are DONE — do not redo them; resume
- at the first step without one. Their commits exist in git even when your
- context no longer remembers making them: after compaction, trust the
- notes and `git log` over your own recollection.
  +- Before your first change, note BASE on the task as `Base: <sha>`
- (`git rev-parse HEAD`): the commit the task's review range is cut from.
- A task resumed after a cut keeps the Base note it already has.
-

+Read the task's section of the plan (its `source`) and the plan's Global
+Constraints, and create a todo per step. If the plan names a Spec, read
+that too: the spec is the authority the plan argues from, and conflicts
+inside the plan resolve against it. A plan with no reachable spec gets a
+note saying so — rulings made without one are provisional. + +**REQUIRED SUB-SKILL:** load sp-test-driven-development now, before the
+first step. It governs every step of the task; a plan whose steps already
+say "write the failing test first" does not exempt you from reading it. +
+Before the first step, scan this task for conflicts with earlier tasks.
+Its Interfaces block tells you where to look: for everything it consumes
+from an earlier task, compare against what that task produced (its notes
+and commits). A task that consumes nothing gets the single note +`Pre-flight: no shared interfaces`. Rule on each conflict with the spec as
+the binding authority and note the ruling.

## The Task Loop

Everything you print, and every tool result, stays resident in your
context for the rest of the session. Redirect long test output to a file
-in the workspace and read its tail; read a brief, not the whole plan.
+and read its tail; read the task's section, not the whole plan.

### 1. Take the task

-- Run this skill's `scripts/task-start PLAN_FILE N` by its absolute path,

- from the working tree you're executing in. It prints the brief
- path and BASE (the commit the task's range is cut from) in one call.
- Read the brief for every task, including ones you remember from setup:
- what you remember is a summary, the brief has the exact values,
  +- Read the task's section of the plan, including when you remember it:

* what you remember is a summary, the section has the exact values,
  signatures, and test cases.
  -- Mark the task's todo in_progress.

Every tool call is a turn that re-reads your whole context. Bookkeeping
-rides along with work — a ledger append in the same call as the commit,
-never in a call of its own.
+rides along with work — a note in the same call as the commit, never in a
+call of its own.

### 2. Work the steps

The plan's steps are already in RED-GREEN order; follow them in that
-order under superpowers:test-driven-development, loaded at setup. A test
+order under sp-test-driven-development, loaded at setup. A test
step's code is written first and run first. Watching it fail is a step,
not a formality — a test that passes before the implementation exists is
a finding about the test.
@@ -194,74 +156,78 @@
read its output, and compare. Three outcomes:

- **Matches.** Next step.
  -- **The code is wrong.** Use superpowers:systematic-debugging. Find the
  +- **The code is wrong.** Use sp-systematic-debugging. Find the
  cause; never patch the symptom to make the step's output match.
- **The plan is wrong** — a step contradicts the spec, an interface from an
  earlier task doesn't match what this task consumes, a command that
- cannot work. Rule on the smallest change that satisfies the spec, ledger
- it as `Task <N>: Ruling: <finding> — <what you decided and why>`, and

* cannot work. Rule on the smallest change that satisfies the spec, note
* it on the task as `Ruling: <finding> — <what you decided and why>`, and
  continue. The ruling is carried, not remembered: later tasks that touch

- the same interface read it from the ledger.

* the same interface read it from this task's notes.

Commit as the plan's commit steps say. A task that spans several commits
is fine; BASE is what the review range is cut from, never `HEAD~1`.

### 3. The completion contract

-Before a task's ledger line, all of the following are true, with evidence
+Before the release, all of the following are true, with evidence
in this session — not inferred from the diff looking right:

-- Every test the brief names exists and ran in this task, and you read

- the output.
  -- The final test run for the task passed — `task-done` is that run, and
- it writes the command and result into the ledger line.
  -- Every `Expected:` line in the brief was compared against real output.
  -- Every deviation from the brief has a `Ruling:` line in the ledger.
  +- Every test the task's section names exists and ran in this task, and you

* read the output.
  +- The final test run for the task passed — the command the section names
* for the whole task — and its command and result are the release's
* evidence.
  +- Every `Expected:` line in the section was compared against real output.
  +- Every deviation from the section has a `Ruling:` note on the task.

-**REQUIRED SUB-SKILL:** superpowers:verification-before-completion governs +**REQUIRED SUB-SKILL:** sp-verification-before-completion governs
the claim. If any item is missing, the task is not complete: finish it.

### 4. Complete the task

-Run this skill's `scripts/task-done PLAN_FILE N BASE -- <test command>`
-by its absolute path, from the working tree you're executing in, with the test command the brief names for the whole task. It runs the
-tests, keeps the full output in the workspace, prints the tail, and — only
-if they pass — appends the completion line to the ledger:
+When the project's review policy asks for a task review, run it now
+(sp-subagent-driven-development) and settle its findings as it says.

-`Task <N>: complete (commits <base7>..<head7>, tests: <command> → <result>)`
+Then release the task `done` (team-plan, «Releasing a task») with the
+evidence:

-A failing run records nothing; the task is not complete. When it records,
-mark the todo complete and take the next task. +`commits <base7>..<head7>, tests: <command> → <result>`

-## Final Review
+A failing run releases nothing as done; the task is not complete. When it
+is released, end the turn.

-Run `../subagent-driven-development/scripts/review-package PLAN_FILE MERGE_BASE HEAD`
-by its absolute path, from the working tree you're executing in (MERGE_BASE = the commit the branch started from, e.g.
\-`git merge-base main HEAD`) and review from the file it prints.
+## The Last Task: Final Review of <plan> +
+When the wake names the plan's last task, «Final review of <plan>», this
+is its work. +
+Run `../sp-subagent-driven-development/scripts/review-package PLAN_FILE MERGE_BASE HEAD`
+by its absolute path, from the working tree you're executing in (MERGE_BASE = the commit the branch started from: +`git merge-base <base-branch> HEAD`, the base branch the plan's first note names) and review from the file it prints.

**With a subagent tool:** dispatch the reviewer on the most capable
available model — the whole-branch review is a judgment task — using
-superpowers:requesting-code-review's
\-[code-reviewer.md](../requesting-code-review/code-reviewer.md), with the
+sp-requesting-code-review's +[code-reviewer.md](../sp-requesting-code-review/code-reviewer.md), with the
package path, the plan and spec paths, the plan's Review Focus section
verbatim if it has one (the input classes and failure modes the plan's
tests do not exercise — the reviewer checks each deliberately), and a
-pointer to the ledger's `Ruling:` lines so it can weigh the calls you
-made. Specify the model
+pointer to the `Ruling:` notes on the plan's tasks so it can weigh the
+calls you made. Specify the model
explicitly; an omitted model inherits the session's, which may not be the
most capable. This is the one fresh context the whole run buys. Do not
skip it, and do not replace it with your own read of the diff.

**Without a subagent tool:** read code-reviewer.md and perform that review
-yourself against the package, as a separate pass after the last task's
-ledger line. Write `Final review: self-review (no subagent tool)` to the
-ledger, and say so in your final message: a self-review by the author is
-weaker than a fresh reviewer, and your human partner decides whether that
-is enough before merge.
+yourself against the package, as a separate pass. Note +`Final review: self-review (no subagent tool)` on the task, and say so in
+the release: a self-review by the author is weaker than a fresh reviewer,
+and the owner decides whether that is enough before merge.

Sort the findings before you act on any of them. The reviewer's severity
labels are advice; the gate is yours. Its "Declined to judge" list is
-yours too: every line there is a ruling you make and ledger, exactly like
+yours too: every line there is a ruling you make and note, exactly like
a plan conflict — `Final: Ruling: <behavior the reviewer set aside> —
 <what a reasonable person using this software gets, and why that stands
 or why it is now a finding> — <cost if wrong>`. Re-grade first, by effect: the
@@ -271,15 +237,15 @@
because the spec was silent has graded the spec, not the effect. Then:

- **Critical and Important** enter the fix pass.
  -- **Minor** goes to the ledger as `Final: minor (deferred): <one-liner>`
- and to your final message under "Deferred minors". Minors never enter
  +- **Minor** goes in a note as `Final: minor (deferred): <one-liner>`

* and in the release under "Deferred minors". Minors never enter
  the fix pass, and never become rulings — a ruling is a decision about a
  conflict, not a note that you declined a polish suggestion.

Fix the Critical and Important findings yourself — you are the
implementer here — in ONE pass. Each fix is verified by TDD, not by a
second reviewer: write the test that reproduces the finding, watch it
-fail, make it pass, then run the whole suite. Record each in the ledger as
+fail, make it pass, then run the whole suite. Note each as
`Final: fixed <finding> — <test name> RED→GREEN, suite <N>/<N>`. A fix
without a test that failed first is not verified; a suite that is not
green after the pass means the pass is not over. Do not dispatch a
@@ -287,37 +253,35 @@
"addressed" and whose suite run already answers "broke nothing".

A finding you decide not to fix is a ruling — `Final: Ruling: <finding> —
-<why the code stands> — <cost if wrong>` — and reaches your human partner +<why the code stands> — <cost if wrong>` — and reaches the owner
in the rulings list. There is no second fix pass.

-## Finish
+### Finish

-Before you delete anything, collect every ledger line containing
\-`Ruling:` into your final message under "Rulings I made", in the order you
-made them, each with what it costs if wrong, and every `minor (deferred)`
-line under "Deferred minors". Both lists are exhaustive. Your final
-message is the only place the decisions you took on your human partner's
-behalf — and the findings you chose not to act on — reach them.
-

-When the final review is clean and its fixes are committed, delete this
-plan's workspace directory — the git history is the record now. Sibling
-directories belong to other plans; leave them alone.
+Collect every `Ruling:` note on the plan's tasks into the last task's
+release under "Rulings I made", in the order you made them, each with what
+it costs if wrong, and every `minor (deferred)` note under "Deferred
+minors". Both lists are exhaustive. That release is the one place the
+decisions you took on the owner's behalf — and the findings you chose not
+to act on — reach them together.

-Use superpowers:finishing-a-development-branch.
+When the final review is clean and its fixes are committed, use
+sp-finishing-a-development-branch.

## Common Rationalizations

| Excuse                                                          | Reality                                                                                                         |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| -                                                               | "I remember what Task N says"                                                                                   | You remember a summary. The brief has the exact values. Read it.                                                                                             |
| +                                                               | "I remember what Task N says"                                                                                   | You remember a summary. The task's section has the exact values. Read it.                                                                                    |
| "The plan's code is right, skip watching the test fail"         | A test you never saw fail proves nothing. It is one step. Run it.                                               |
| "I'll run the full suite at the end instead of per step"        | Per-step runs are how you learn which step broke it. The end-of-task run is the contract, not a substitute.     |
| -                                                               | "The plan is wrong here, I'll just do the right thing"                                                          | Do the right thing and ledger the ruling. Unledgered deviation is a decision made in secret.                                                                 |
| -                                                               | "I'll write the ledger lines after a few tasks"                                                                 | Compaction does not wait for a convenient moment. One line per task, in the same message as the commit.                                                      |
| -                                                               | "Let me check in before the next task"                                                                          | They chose inline to spend less. Progress prompts spend their time instead. Only the four stops stop you.                                                    |
| +                                                               | "The plan is wrong here, I'll just do the right thing"                                                          | Do the right thing and note the ruling. An unnoted deviation is a decision made in secret.                                                                   |
| +                                                               | "I'll write the notes at the end"                                                                               | Compaction does not wait for a convenient moment. A note in the same message as the commit.                                                                  |
| +                                                               | "Let me check in before releasing"                                                                              | Progress prompts spend the owner's time. Only the four stops stop you, and they become a `waitingOn`.                                                        |
| +                                                               | "I'll take the next task too while I'm here"                                                                    | One task per wake. Release it and end the turn; the next task has its own wake.                                                                              |
| "I read my own diff carefully; the final reviewer is redundant" | Same author, same blind spots. The reviewer is the only fresh context this run buys.                            |
| "Tests should pass, the change was trivial"                     | "Should" is not evidence. The contract requires the command and its output.                                     |
| -                                                               | "Subagents are slow and expensive, I'll skip the final review too"                                              | Inline already removed the per-task reviewers. One review of the whole branch is the floor, not the ceiling.                                                 |
| +                                                               | "Subagents are slow and expensive, I'll skip the final review too"                                              | Inline already removed the per-task implementers. When the project's policy asks for a review, one review of the whole branch is the floor, not the ceiling. |
| "The reviewer said Minor, so it's Minor"                        | The label graded the spec's silence. Grade what the person gets. Re-grade, then gate.                           |
| "The fix is obvious, no need for a failing test first"          | The failing test is the only proof the finding was real and is now gone. Without it you have a diff and a hope. |
| -                                                               | "I'll fix the minors too while I'm in there"                                                                    | Every minor you fix is a test, a fix, and a suite run your partner did not ask for. Ledger them; your partner decides.                                       |
| +                                                               | "I'll fix the minors too while I'm in there"                                                                    | Every minor you fix is a test, a fix, and a suite run the owner did not ask for. Note them; the owner decides.                                               |
| --- a/skills/subagent-driven-development/SKILL.md               |
| +++ b/skills/sp-subagent-driven-development/SKILL.md            |
| @@ -1,60 +1,41 @@                                               |

---

-name: subagent-driven-development
-description: Use when executing implementation plans with independent tasks in the current session
+name: sp-subagent-driven-development
+description: Use when a task of an implementation plan has its last change committed and the project's stated review policy asks for a review of each task - a fresh reviewer checks the task's diff before the release
---

-# Subagent-Driven Development
+# Subagent-Driven Development — the Task Review

-Execute plan by dispatching a fresh implementer subagent per task, a task review (spec compliance + code quality) after each, and a broad whole-branch review at the end.
+A fresh task reviewer subagent per task (spec compliance + code quality),
+after the task's last change, and a broad whole-branch review once, as the
+plan's last task. You are the implementer (sp-executing-plans); this skill
+is the gate between your last change and the release.

-**Why subagents:** You delegate tasks to specialized agents with isolated context. By precisely crafting their instructions and context, you ensure they stay focused and succeed at their task. They should never inherit your session's context or history — you construct exactly what they need. This also preserves your own context for coordination work. +**Whether review runs is the project's stated review policy (its
+CLAUDE.md), never yours.** When it asks for a review of each task, every
+task gets this review before it is released `done`; you never skip it.
+When it states no such review, no task gets it, and you never run it.

-**Core principle:** Fresh subagent per task + task review (spec + quality) + broad final review = high quality, fast iteration +**Why subagents:** You delegate the review to an agent with isolated context. By precisely crafting its instructions and context, you ensure it stays focused on the work product. It should never inherit your session's context or history — you construct exactly what it needs. This also preserves your own context for the work.

-**Narration:** between tool calls, narrate at most one short line — the
-ledger and the tool results carry the record. +**Core principle:** One fresh reviewer per task after its last change + broad final review = high quality, fast iteration

-**Continuous execution:** Do not pause to check in with your human partner between tasks. Execute all tasks from the plan without stopping. The only reasons to stop are the four named below, or all tasks complete. "Should I continue?" prompts and progress summaries waste their time — they asked you to execute the plan, so execute it. +**Narration:** between tool calls, narrate at most one short line — the
+task's notes and the tool results carry the record.

**Rulings, not stalls.** A running plan does not wait on a human. Conflicts,
ambiguities, plan defects, a cap you would have asked to exceed — decide
them. The spec is the binding authority, the plan is its argument, and your
-judgment settles what neither answers. Record every decision in the ledger as
\-`Ruling: <what you decided> — <why> — <what it costs if wrong>`, and keep
-going. A wrong ruling costs rework your human partner can see and undo; a
+judgment settles what neither answers. Record every decision as a note on
+the task, `Ruling: <what you decided> — <why> — <what it costs if wrong>`,
+and keep going. A wrong ruling costs rework the owner can see and undo; a
session parked on a question costs their whole day and buys nothing.

Four things stop you, and only these: an irreversible or destructive
operation; a security-sensitive action; a side effect outside this worktree
that norms say you ask about first (a merge, a push to a shared branch, a
-publish); and a plan so broken that every path forward is a guess. For those,
-stop and ask.
-

-## When to Use
-

-```dot
-digraph when_to_use {

- "Have implementation plan?" [shape=diamond];
- "Tasks mostly independent?" [shape=diamond];
- "Partner chose inline, or no subagent tool?" [shape=diamond];
- "subagent-driven-development" [shape=box];
- "executing-plans" [shape=box];
- "Manual execution or brainstorm first" [shape=box];
-
- "Have implementation plan?" -> "Tasks mostly independent?" [label="yes"];
- "Have implementation plan?" -> "Manual execution or brainstorm first" [label="no"];
- "Tasks mostly independent?" -> "Partner chose inline, or no subagent tool?" [label="yes"];
- "Tasks mostly independent?" -> "Manual execution or brainstorm first" [label="no - tightly coupled"];
- "Partner chose inline, or no subagent tool?" -> "executing-plans" [label="yes"];
- "Partner chose inline, or no subagent tool?" -> "subagent-driven-development" [label="no"];
  -}
  -```
-

-**vs. Executing Plans (inline):**
-- Fresh subagent per task (no context pollution) instead of one context doing every task
-- Review after each task (spec compliance + code quality) instead of only at the end
-- Costs a fresh context per task and per review; inline costs one context plus one final reviewer
-- Both run in this session, share the same plan workspace and ledger, and never pause between tasks
+publish); and a plan so broken that every path forward is a guess. For
+those, write a `waitingOn` on the owner on the task (`asked`, and `options`
+when the answer is a choice), release it `blocked`, and end the turn.

## The Process

@@ -62,202 +43,42 @@
digraph process {
rankdir=TB;

- subgraph cluster_per_task {
-        label="Per Task";
-        "Dispatch implementer subagent (./implementer-prompt.md)" [shape=box];
-        "Implementer asks questions?" [shape=diamond];
-        "Answer questions, provide context" [shape=box];
-        "Implementer implements, tests, commits, self-reviews" [shape=box];
-        "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" [shape=box];
-        "Spec ✅ and quality approved?" [shape=diamond];
-        "Fix loop: read references/fix-loop.md before every round" [shape=box];
-        "Append completion to ledger, mark todo complete" [shape=box];
- }
-
- "Setup: worktree, ledger check, read plan, pre-flight review" [shape=box];
- "More tasks remain?" [shape=diamond];
- "Final review and finish: read references/final-review.md" [shape=box];
- "Final review clean: delete this plan's workspace" [shape=box];
- "Use superpowers:finishing-a-development-branch" [shape=box style=filled fillcolor=lightgreen];
-
- "Setup: worktree, ledger check, read plan, pre-flight review" -> "Dispatch implementer subagent (./implementer-prompt.md)";
- "Dispatch implementer subagent (./implementer-prompt.md)" -> "Implementer asks questions?";
- "Implementer asks questions?" -> "Answer questions, provide context" [label="yes"];
- "Answer questions, provide context" -> "Implementer implements, tests, commits, self-reviews";
- "Implementer asks questions?" -> "Implementer implements, tests, commits, self-reviews" [label="no"];
- "Implementer implements, tests, commits, self-reviews" -> "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)";

* "Task's last change committed; completion contract met" [shape=box];
* "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" [shape=box];
* "Spec ✅ and quality approved?" [shape=diamond];
* "Fix loop: read references/fix-loop.md before every round" [shape=box];
* "Release: done with evidence, or in_review for what the cap leaves open" [shape=box style=filled fillcolor=lightgreen];
*
* "Task's last change committed; completion contract met" -> "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)";
  "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" -> "Spec ✅ and quality approved?";

- "Spec ✅ and quality approved?" -> "Append completion to ledger, mark todo complete" [label="yes"];

* "Spec ✅ and quality approved?" -> "Release: done with evidence, or in_review for what the cap leaves open" [label="yes"];
  "Spec ✅ and quality approved?" -> "Fix loop: read references/fix-loop.md before every round" [label="no"];

- "Fix loop: read references/fix-loop.md before every round" -> "Append completion to ledger, mark todo complete" [label="addressed, or parked at the cap"];
- "Append completion to ledger, mark todo complete" -> "More tasks remain?";
- "More tasks remain?" -> "Dispatch implementer subagent (./implementer-prompt.md)" [label="yes"];
- "More tasks remain?" -> "Final review and finish: read references/final-review.md" [label="no"];
- "Final review and finish: read references/final-review.md" -> "Final review clean: delete this plan's workspace";
- "Final review clean: delete this plan's workspace" -> "Use superpowers:finishing-a-development-branch";

* "Fix loop: read references/fix-loop.md before every round" -> "Release: done with evidence, or in_review for what the cap leaves open" [label="addressed, or parked at the cap"];
  }

```

-## Setup
-
-Ensure the work happens in an isolated workspace: use
-superpowers:using-git-worktrees to create one or verify the existing one.
-Never start implementation on a main/master branch without your human
-partner's explicit consent.
-
-Conversation memory does not survive compaction. In real sessions,
-controllers that lost their place have re-dispatched entire completed task
-sequences — the single most expensive failure observed. Track progress in
-a ledger file, not only in todos.
-
-- Each plan owns a workspace: at skill start, run this skill's
-  `bash scripts/sdd-workspace PLAN_FILE` by its absolute path, from the
-  working tree you're executing in — it prints the plan's git-ignored
-  directory (under `<repo-root>/.superpowers/sdd/`), home to
-  every artifact for THIS plan: ledger, briefs, reports, review packages.
-  Another plan's directory is never yours to read or write.
-- Check for this plan's ledger at `<workspace>/progress.md`. If one exists,
-  read [references/resuming.md](references/resuming.md) before anything
-  else: it says whose ledger it is and where to resume.
-- Create the ledger with its identity as the first line:
-  `# SDD ledger — plan: <plan file path>`.
-- The ledger is your recovery map: the commits it names exist in git even
-  when your context no longer remembers creating them. After compaction,
-  trust the ledger and `git log` over your own recollection.
-- `git clean -fdx` will destroy the workspace (it's git-ignored scratch); if
-  that happens, recover from `git log`.
-
-Read the plan once, note its context and Global Constraints, and create a
-todo per task. If the plan names a Spec, read that too: the spec is the
-authority the plan argues from, and conflicts inside the plan resolve
-against it. A plan with no reachable spec gets a ledger note saying so —
-rulings made without one are provisional.
-
-Before dispatching Task 1, read [references/preflight.md](references/preflight.md)
-and run the conflict scan it describes. Its table and rulings go in the
-ledger.
-
-## Model Selection
-
-Use the least powerful model that can handle each role to conserve cost and increase speed.
-
-**Mechanical implementation tasks** (isolated functions, clear specs, 1-2 files): use a fast, cheap model. Most implementation tasks are mechanical when the plan is well-specified.
-
-**Integration and judgment tasks** (multi-file coordination, pattern matching, debugging): use a standard model.
-
-**Architecture and design tasks**: use the most capable available model.
-The final whole-branch review is one of these — dispatch it on the most
-capable available model, not the session default.
-
-**Review tasks**: choose the model with the same judgment, scaled to the
-diff's size, complexity, and risk. A small mechanical diff does not need the
-most capable model; a subtle concurrency change does. Scoped re-reviews of
-small fix diffs take a cheap-to-mid tier.
-
-**Fix-loop escalation (rounds 4-5)**: use a model at least one tier above
-the implementer that got stuck.
-
-**Always specify the model explicitly when dispatching a subagent.** An
-omitted model inherits your session's model — often the most capable and
-most expensive — which silently defeats this section.
-
-**Turn count beats token price.** Wall-clock and context cost scale with how
-many turns a subagent takes, and the cheapest models routinely take 2-3× the
-turns on multi-step work — costing more overall. Use a mid-tier model as the
-floor for reviewers and for implementers working from prose descriptions.
-When the task's plan text contains the complete code to write, the
-implementation is transcription plus testing: use the cheapest tier for
-that implementer. Single-file mechanical fixes also take the cheapest tier.
-
-**Task complexity signals (implementation tasks):**
-- Touches 1-2 files with a complete spec → cheap model
-- Touches multiple files with integration concerns → standard model
-- Requires design judgment or broad codebase understanding → most capable model
-
-## The Task Loop
-
-**Small same-shape work:** when the plan lists several small edits of the
-same kind across files, read [references/batching.md](references/batching.md)
-before dispatching them.
+## The Review

Everything you paste into a dispatch prompt — and everything a subagent
prints back — stays resident in your context for the rest of the session
and is re-read on every later turn. Hand artifacts over as files.

-**Waiting on dispatched subagents:** never poll a wait interface with
-short timeouts, and never sit in one silent, open-ended wait either.
-While you have local work — ledger updates, packaging the next review,
-reading reports — keep working; child results arrive on their own.
-When you are genuinely idle, wait in bounded stretches (five to ten
-minutes, where your platform allows), and between stretches post one
-line of status and reconcile your live children: list them, and chase
-any that finished without reporting. A bounded stretch keeps nearly
-all of a long wait's efficiency while guaranteeing a stuck or lost
-child is noticed within minutes, not at the end of the session.
-
-### 1. Dispatch the implementer
-
-Record BASE (`git rev-parse HEAD`) before dispatching — the review package
-and fix-round diffs need it.
-
-- **Task brief:** before dispatching an implementer, run this skill's
-  `bash scripts/task-brief PLAN_FILE N` by its absolute path, from the
-  working tree you're executing in — it extracts the task's full text to a
-  uniquely named file and prints the path. Compose the dispatch so the
-  brief stays the single source of
-  requirements. Your dispatch should contain: (1) one line on where this
-  task fits in the project; (2) the brief path, introduced as "read this
-  first — it is your requirements, with the exact values to use verbatim";
-  (3) interfaces and decisions from earlier tasks that the brief cannot
-  know; (4) your resolution of any ambiguity you noticed in the brief;
-  (5) the report-file path and report contract. Exact values (numbers,
-  magic strings, signatures, test cases) appear only in the brief. Never
-  make a subagent read the whole plan file.
-- **Report file:** name the implementer's report file after the brief
-  (brief `…/task-N-brief.md` → report `…/task-N-report.md`) and put it in
-  the dispatch prompt. The implementer writes the full report there and
-  returns only status, commits, a one-line test summary, and concerns.
-- A dispatch prompt describes one task, not the session's history. Do not
-  paste accumulated prior-task summaries ("state after Tasks 1-3") into
-  later dispatches — a real session's dispatch hit 42k chars of which 99%
-  was pasted history. A fresh subagent needs its task, the interfaces it
-  touches, and the global constraints. Nothing else.
-- The dispatch carries the no-subagents contract (it is in the
-  implementer template): the implementer never dispatches subagents —
-  not helpers, and never a reviewer. Review arrives from you, after the
-  report. In real sessions, every reviewer a worker spawned duplicated
-  the task review the controller dispatched anyway — a full extra
-  review seat per task.
-- If an earlier task parked a finding in the area this task touches, carry
-  a pointer to that ledger entry in the dispatch.
-- Record the implementer's agent identity from the dispatch result —
-  fix-loop rounds 1-3 resume this agent.
-- Never dispatch multiple implementation subagents in parallel (conflicts).
-
-Template: [implementer-prompt.md](implementer-prompt.md)
-
-### 2. Handle the report
-
-Implementer subagents report one of four statuses. Handle each appropriately:
-
-**DONE:** Generate the review package (`bash scripts/review-package PLAN_FILE BASE HEAD` by its absolute path, from the working tree you're executing in — it prints the unique file path it wrote; BASE is the commit you recorded before dispatching the implementer — never `HEAD~1`, which silently drops all but the last commit of a multi-commit task), then dispatch the task reviewer with the printed path.
-
-**Any other status** (DONE_WITH_CONCERNS, NEEDS_CONTEXT, BLOCKED): read
-[references/handling-reports.md](references/handling-reports.md) and follow
-it, every time you get one.
-
-If the implementer asks questions — before starting or mid-task — answer
-clearly and completely, provide additional context if needed, and don't
-rush it into implementation.
-
-### 3. Review the task
-
-Per-task reviews are task-scoped gates. The broad review happens once, at the
-final whole-branch review. Never skip the task review, and never accept a
-report missing either verdict — spec compliance AND task quality are both
-required. Implementer self-review never replaces the task review; both are
-needed.
+### 1. Package the task

+The review runs once the task's last change is committed and its
+completion contract is met (sp-executing-plans) — never on work still in
+progress.
+
+- **BASE** is the task's `Base: <sha>` note — the commit recorded before
+  its first change. Without one, pass `merge-base:<base-branch>` (the base
+  branch the plan's first note names) for the branch's first task, and for
+  any other task the head commit the previous task's release names. Never
+  `HEAD~1`, which silently drops all but the last commit of a multi-commit
+  task.
+- **Report file:** write your report — what you built, the test commands
+  you ran with their output, the `Ruling:` notes you made — to a file
+  beside the package (`<package>.report.md`). The reviewer reads it as
+  claims, not as evidence.
- Hand the reviewer its diff as a file: run this skill's
  `bash scripts/review-package PLAN_FILE BASE HEAD` by its absolute path, from
  the working tree you're executing in, and pass the reviewer the file path
@@ -265,12 +86,21 @@
  and `git diff -U10` for the range, redirected to one uniquely named
  file). The output never enters your own context, and the reviewer sees
  the commit list, stat summary, and full diff with context in one Read
-  call. Use the BASE you recorded before dispatching the implementer —
-  never `HEAD~1`, which silently truncates multi-commit tasks. Never
-  dispatch a task reviewer without a diff file.
-- **Reviewer inputs:** the task reviewer gets three paths — the same brief
-  file, the report file, and the review package — plus the global
-  constraints that bind the task.
+  call. Never dispatch a task reviewer without a diff file.
+
+### 2. Review the task
+
+Per-task reviews are task-scoped gates. The broad review happens once, at the
+final whole-branch review. Never accept a report missing either verdict —
+spec compliance AND task quality are both required. Your own self-review
+never replaces the task review.
+
+- **Reviewer inputs:** the task reviewer gets three paths — the plan
+  document with the task's section (its `source`), the report file, and the
+  review package — plus the global constraints that bind the task.
+- **Reviewer model:** name it explicitly when you dispatch; an omitted
+  model inherits your session's. Scale it to the diff's size, complexity,
+  and risk, with a mid-tier model as the floor.
- The global-constraints block you hand the reviewer is its attention
  lens. Copy the binding requirements verbatim from the plan's Global
  Constraints section or the spec: exact values, exact formats, and the
@@ -280,8 +110,8 @@
  project's spec demands.
- Do not add open-ended directives like "check all uses" or "run race tests
  if useful" without a concrete, task-specific reason
-- Do not ask a reviewer to re-run tests the implementer already ran on the
-  same code — the implementer's report carries the test evidence
+- Do not ask a reviewer to re-run tests you already ran on the
+  same code — the report carries the test evidence
- Do not pre-judge findings for the reviewer — never instruct a reviewer to
  ignore or not flag a specific issue. If you believe a finding would be a
  false positive, let the reviewer raise it and adjudicate it in the review
@@ -289,38 +119,40 @@
  as a defect," "at most Minor," or "the plan chose" — stop: you are
  pre-judging, usually to spare yourself a review loop.
If the reviewer reports "⚠️ Cannot verify from diff" items, read
-[references/cannot-verify.md](references/cannot-verify.md) before you mark
-the task complete.
+[references/cannot-verify.md](references/cannot-verify.md) before you
+release the task.

Template: [task-reviewer-prompt.md](task-reviewer-prompt.md)

-### 4. The fix loop
+### 3. The fix loop

The loop triggers when the review reports spec ❌, any Critical or Important
finding, or a ⚠️ item you confirmed as a real gap.

When it triggers, read [references/fix-loop.md](references/fix-loop.md) and
follow it. Read it again before every round, even if you read it earlier in
-this session: it holds the round cap, the breaker, and the ledger line each
+this session: it holds the round cap, the breaker, and the note each
round writes, and your memory of it does not survive compaction.

-### 5. Complete the task
+### 4. Release the task

When the review comes back clean — or every open finding is parked with a
-ruling at the cap — append the completion line to the ledger in the same
-message as your other bookkeeping:
+ruling at the cap — release the task `done` (team-plan, «Releasing a
+task»), with the evidence:

-- `Task <N>: complete (commits <base7>..<head7>, review clean)`
-- `Task <N>: complete (commits <base7>..<head7>, <K> parked)` after a
-  tripped breaker
-
-Then mark the todo complete and move on. Never move to the next task while
-the review has open Critical/Important issues that are neither fixed nor
-parked-with-ruling at the cap.
+- `commits <base7>..<head7>, tests: <command> → <result>, review clean`
+- `commits <base7>..<head7>, tests: <command> → <result>, <K> parked` after
+  a tripped breaker
+
+What the cap leaves open and no ruling can settle is not `done`: write a
+`waitingOn` on the owner (the open finding as `asked`, one sentence) and
+release the task `in_review`. Never release `done` while the review has
+open Critical/Important issues that are neither fixed nor parked-with-ruling
+at the cap. Then end the turn.

## Final Review

-When every task is complete, read
+The plan's last task, «Final review of <plan>»: read
[references/final-review.md](references/final-review.md) and follow it. It
covers the whole-branch review, its single fix wave, and how you finish.

@@ -329,11 +161,10 @@
| Excuse | Reality |
|--------|---------|
| "Close enough on spec compliance" | Reviewer found spec gaps = not done. Fix or hit the cap and adjudicate — those are the only exits. |
-| "I'll fix it myself, dispatching is overhead" | Controller fixes pollute your context and skip review. Resume the implementer. |
+| "This task is small, I'll skip the review this time" | Whether review runs is the project's stated review policy, not yours. When it asks for one, every task gets it. |
| "One more round will converge" | Past the cap, rounds don't converge — the failure is structural. Adjudicate and route. |
-| "The reviewer will just find something new anyway" | Scoped re-reviews verify fixes; they cannot wander. New findings on untouched code go to the ledger, not the loop. |
-| "This finding is obviously wrong, I'll drop it" | You adjudicate only at the cap, and every ruling is a ledger entry. Silent discards are forbidden. |
+| "The reviewer will just find something new anyway" | Scoped re-reviews verify fixes; they cannot wander. New findings on untouched code go in a note, not the loop. |
+| "This finding is obviously wrong, I'll drop it" | You adjudicate only at the cap, and every ruling is a note on the task. Silent discards are forbidden. |
| "The fix was small, skip the re-review" | Unreviewed fixes are how regressions land. Every round ends with a scoped re-review. |
| "Reviews slow the loop down" | The loop without reviews is just unverified churn. Reviews are the loop's brakes and steering. |
-| "Ledger bookkeeping is overhead" | The ledger is what survives compaction. Controllers without one have re-dispatched entire completed task sequences. |
-| "The implementer spawned its own reviewer — free extra assurance" | It's a duplicate seat reviewing the same diff; the task review is the gate. A worker-spawned reviewer is a defect to flag, not rigor. |
+| "Note bookkeeping is overhead" | The task's notes are what survives compaction and the end of the turn. |
--- a/skills/subagent-driven-development/re-review-prompt.md
+++ b/skills/sp-subagent-driven-development/re-review-prompt.md
@@ -10,8 +10,8 @@
```

Subagent (general-purpose):
description: "Re-review Task N fix round R"

- model: [MODEL — REQUIRED: choose per SKILL.md Model Selection; an omitted
-         model silently inherits the session's most expensive one]

* model: [MODEL — REQUIRED: name it explicitly; an omitted model
*         silently inherits the session's most expensive one]

  prompt: |
  You are re-reviewing one task's fix round. A previous review produced
  findings; an implementer has attempted to fix them. Your job is to
  @@ -92,7 +92,7 @@

  ### Out-of-Scope Observations

  Issues you noticed entirely outside the fix diff. Non-blocking; the

- controller ledgers these for the final review. "None" if none.

* implementer notes these on the task for the final review. "None" if none.

  ### Verdict

@@ -101,9 +101,10 @@

```

**Placeholders:**
-- `[MODEL]` — REQUIRED: reviewer model per SKILL.md Model Selection; scoped
+- `[MODEL]` — REQUIRED: reviewer model, named explicitly; scoped
  re-reviews of small fix diffs take a cheap-to-mid tier
-- `[BRIEF_FILE]` — the task brief file (same file the implementer worked from)
+- `[BRIEF_FILE]` — the plan document and the task's section in it (same
+  section the implementer worked from)
- `[FINDINGS]` — the Critical/Important findings and spec gaps from the
  previous review, copied verbatim, one per bullet
- `[REPORT_FILE]` — the implementer's report file (fix reports appended)
--- a/skills/subagent-driven-development/references/cannot-verify.md
+++ b/skills/sp-subagent-driven-development/references/cannot-verify.md
@@ -1,6 +1,6 @@
# "Cannot Verify From Diff" Items

-Part of superpowers:subagent-driven-development.
+Part of sp-subagent-driven-development.

The task reviewer may report "⚠️ Cannot verify from diff" items — requirements
that live in unchanged code or span tasks. These do not block the rest of the
--- a/skills/subagent-driven-development/references/final-review.md
+++ b/skills/sp-subagent-driven-development/references/final-review.md
@@ -1,23 +1,24 @@
# Final Review and Finish

-Part of superpowers:subagent-driven-development. Every task in the plan is
-complete.
+Part of sp-subagent-driven-development. The plan's last task, «Final
+review of <plan>»: every other task in the plan is done.

The final whole-branch review gets a package too: run
`bash scripts/review-package PLAN_FILE MERGE_BASE HEAD` by its absolute path,
from the working tree you're executing in (MERGE_BASE = the commit the
-branch started from, e.g. `git merge-base main HEAD`) and include the
+branch started from: `merge-base:<base-branch>`, the base branch the plan's
+first note names) and include the
printed path in the final review dispatch, so the final reviewer reads
one file instead of re-deriving the branch diff with git commands. Dispatch
-on the most capable available model (see SKILL.md's Model Selection), using
-superpowers:requesting-code-review's
-[code-reviewer.md](../../requesting-code-review/code-reviewer.md). Point it at
-the ledger's deferred-minor and parked lines so it can triage which must be
+on the most capable available model, using
+sp-requesting-code-review's
+[code-reviewer.md](../../sp-requesting-code-review/code-reviewer.md). Point it at
+the tasks' deferred-minor and parked notes so it can triage which must be
fixed before merge.

-If the final whole-branch review returns findings, dispatch ONE fix subagent
-with the complete findings list — not one fixer per finding.
-Per-finding fixers each rebuild context and re-run suites; a real
+If the final whole-branch review returns findings, fix them yourself in ONE
+wave, with the complete findings list — not one pass per finding.
+Per-finding passes each rebuild context and re-run suites; a real
session's final-review fix wave cost more than all its tasks combined.
Then run exactly one scoped re-review of the fix wave
(`bash scripts/review-package PLAN_FILE FIX_BASE HEAD` by its absolute path,
@@ -25,25 +26,19 @@
[re-review-prompt.md](../re-review-prompt.md)).
Adjudicate any residual findings as in the fix loop's breaker
(references/fix-loop.md): park with rulings, or rule on the load-bearing
-ones and ledger what you decided. Only the four things that stop a running
+ones and note what you decided. Only the four things that stop a running
plan (top of SKILL.md) stop you here. There is no second fix wave —
-residual load-bearing findings surface to your human partner when
-finishing-a-development-branch presents the options.
+residual load-bearing findings go to the owner: release the last task
+`in_review` with a `waitingOn` naming them, instead of finishing.

### Finish

-Before you delete anything, collect every ledger line containing `Ruling:` —
-preflight rulings, parked findings, breaker adjudications, all of them — into
-your final message under "Rulings I made", in the order you made them, each
-with what it costs if wrong. The list is exhaustive: if the ledger holds a
-ruling, the list holds it. That list is the only place the decisions you
-took on your human partner's behalf reach them — they read it and rework
-whatever you got wrong. A ruling that dies with the workspace was a decision
-made in secret.
-
-When the final whole-branch review is clean and its fixes are merged,
-delete this plan's workspace (`rm -rf <workspace>`) — the git history is
-the record now. Sibling directories belong to other plans; leave them
-alone.
+Collect every `Ruling:` note on the plan's tasks — pre-flight rulings,
+parked findings, breaker adjudications, all of them — into the last task's
+release under "Rulings I made", in the order you made them, each
+with what it costs if wrong. The list is exhaustive: if a note holds a
+ruling, the list holds it. That list is the one place the decisions you
+took on the owner's behalf reach them together — they read it and rework
+whatever you got wrong.

-Use superpowers:finishing-a-development-branch.
+Use sp-finishing-a-development-branch.
--- a/skills/subagent-driven-development/references/fix-loop.md
+++ b/skills/sp-subagent-driven-development/references/fix-loop.md
@@ -1,63 +1,46 @@
# The Fix Loop

-Part of superpowers:subagent-driven-development. The task review reported
+Part of sp-subagent-driven-development. The task review reported
spec ❌, a Critical or Important finding, or a ⚠️ item you confirmed as a real
gap.

Before the loop starts, two routes leave it immediately:

-- Record Minor findings in the progress ledger as you go
+- Record Minor findings as a note on the task as you go
  (`Task <N>: minor (deferred): <one-liner>`), and point the final
-  whole-branch review at that list so it can triage which must be fixed
+  whole-branch review at those notes so it can triage which must be fixed
  before merge. A roll-up nobody reads is a silent discard. Minor findings
  never enter the loop.
- A finding labeled plan-mandated — or any finding that conflicts with
  what the plan's text requires — is yours to rule on: weigh the finding
  against the plan text, decide with the spec as the binding authority, and
-  ledger the ruling before you act on it. Do not dismiss the finding because
-  the plan mandates it, and do not dispatch a fix that contradicts the plan
+  note the ruling before you act on it. Do not dismiss the finding because
+  the plan mandates it, and do not make a fix that contradicts the plan
  without a recorded ruling.
-Everything else enters the loop. A fix round is one fix dispatch plus one
+Everything else enters the loop. A fix round is one fix pass plus one
scoped re-review. Five rounds maximum per task:

-**Rounds 1-3 — resume the original implementer.** Send it the open findings
-verbatim. Its context is intact: it knows the task, the code, and its own
-choices. If your harness cannot send another message to a live subagent,
-dispatch a fresh implementer carrying the brief path, the report-file path,
-and the findings — the report file is the persistent memory either way.
-
-**Rounds 4-5 — dispatch a fresh implementer on a more capable model** (per
-SKILL.md's Model Selection), with the brief path, the report-file path, the open
-findings, and this framing: "A prior implementer attempted this task
-[N] times; you own it now. Read the report file for what was tried." A loop
-that survives three resumes usually means the implementer cannot see its
-own problem — fresh eyes and a capability bump in one move.
-
-**Every round, either way:** the implementer fixes, re-runs the tests
-covering the amended code, appends its fix report to the same report file,
-and returns the short contract. Before re-dispatching the reviewer, confirm
-the fix report contains the covering tests, the command run, and the
-output; dispatch the re-review once all three are present. Name the
-covering test files in the fix message — a one-line fix does not need the
-whole suite.
+**Every round, you fix.** You are the implementer: take the open findings
+verbatim, fix them, re-run the tests covering the amended code, and append
+your fix report — the covering tests, the command run, and the output — to
+the same report file. Dispatch the re-review once all three are present.
+Name the covering test files in the fix report — a one-line fix does not
+need the whole suite.

**The re-review is scoped.** Run `bash scripts/review-package PLAN_FILE FIX_BASE HEAD`
by its absolute path, from the working tree you're executing in, where FIX_BASE is the head the previous review saw, and dispatch
-[re-review-prompt.md](../re-review-prompt.md) with the findings list, the
-brief, the report file, and the printed diff path. The re-reviewer verdicts
+a fresh reviewer with [re-review-prompt.md](../re-review-prompt.md), the findings list, the
+task's section, the report file, and the printed diff path. The re-reviewer verdicts
each finding ADDRESSED or NOT ADDRESSED and flags new breakage in the fix
diff only. New Critical/Important breakage in the fix diff joins the open
-findings list. Out-of-scope observations go to the ledger as deferred
+findings list. Out-of-scope observations go in a note as deferred
minors — they never extend the loop.

-**After each round,** append to the ledger:
+**After each round,** note on the task:
`Task <N>: fix round <R>/5 (<X> addressed, <Y> open — <finding one-liners>; commits <a7>..<b7>)`

-Never fix findings yourself in the controller session — your context stays
-clean for coordination, and controller fixes skip review.
-
**The breaker.** When round 5's re-review still leaves findings open, stop
-dispatching. Adjudicate each open finding yourself — you hold the plan and
+fixing. Adjudicate each open finding yourself — you hold the plan and
the cross-task context the reviewer lacks:

- **The reviewer is wrong, or the point is contestable:** park it —
@@ -67,11 +50,13 @@
  a ruling that says it's real and deferred.
- **Real and load-bearing** — a later task builds on it, or it reveals a
  plan defect: rule on the smallest change that unblocks the dependent work,
-  ledger it as `Task <N>: Ruling: <finding> — <what you decided and why>`,
-  and carry it into the next task's dispatch. Parking a structural failure
-  silently lets every dependent task build on it. Stop only when the defect
-  leaves every path forward a guess.
+  note it as `Task <N>: Ruling: <finding> — <what you decided and why>`,
+  and add it to the first note of the next task that builds on it. Parking
+  a structural failure silently lets every dependent task build on it. When
+  the defect leaves every path forward a guess, it is not `done`: release
+  the task `in_review` with a `waitingOn` on the owner (SKILL.md, «Release
+  the task»).

Adjudicate only at the cap. Adjudicating earlier to end a loop is
-pre-judging with a different name. Every adjudication is a ledger entry —
-a silent discard is forbidden.
+pre-judging with a different name. Every adjudication is a note on the
+task — a silent discard is forbidden.
--- a/skills/subagent-driven-development/scripts/review-package
+++ b/skills/sp-subagent-driven-development/scripts/review-package
@@ -5,13 +5,15 @@
# tasks intact.
#
# Usage: review-package [-C DIR] PLAN_FILE BASE HEAD [OUTFILE]
-# Default OUTFILE: <repo-root>/.superpowers/sdd/<plan-basename>/review-<base7>..<head7>.diff
+# BASE is a commit (the task's `Base: <sha>` note), or merge-base:<branch>,
+# which resolves to `git merge-base <branch> HEAD` (the whole-branch review,
+# or a task with no Base note that opens the branch).
+# Default OUTFILE: <repo-root>/.superpowers/review/<plan-basename>/review-<base7>..<head7>.diff
# (named per range, so a re-review after fixes gets a distinct fresh file).
-# The repository is the one sdd-repo names; -C DIR runs as if started in DIR,
-# as in sdd-workspace.
+# The repository is the current directory's working tree; -C DIR runs as if
+# started in DIR.
set -euo pipefail

-here=$(cd "$(dirname "$0")" && pwd)
if [ "${1:-}" = "-C" ]; then
  [ -d "${2:-}" ] || { echo "bad -C directory: ${2:-}" >&2; exit 2; }
  cd "$2"
@@ -28,12 +30,19 @@
head=$3
[ -f "$plan" ] || { echo "no such plan file: $plan" >&2; exit 2; }

-# Invoke via bash rather than direct exec: some extractors (Python zipfile)
-# strip Unix exec bits when unpacking marketplace packages (#2040).
-repo=$("${BASH:-bash}" "$here/sdd-repo" --with-commit)
+# The working tree of the current directory, with at least one commit
+# (formerly sdd-repo --with-commit, which served the dropped ledger scripts).
+repo=$(git rev-parse --show-toplevel 2>/dev/null) && git -C "$repo" rev-parse --verify --quiet HEAD >/dev/null \
+  || { echo "review-package must run from inside the git working tree you're executing in, with at least one commit (current directory: $PWD)" >&2; exit 2; }

-git -C "$repo" rev-parse --verify --quiet "$base" >/dev/null || { echo "bad BASE: $base" >&2; exit 2; }
git -C "$repo" rev-parse --verify --quiet "$head" >/dev/null || { echo "bad HEAD: $head" >&2; exit 2; }
+case "$base" in
+  merge-base:*)
+    branch=${base#merge-base:}
+    base=$(git -C "$repo" merge-base "$branch" "$head") || { echo "no merge-base between $branch and $head" >&2; exit 2; }
+    ;;
+esac
+git -C "$repo" rev-parse --verify --quiet "$base" >/dev/null || { echo "bad BASE: $base" >&2; exit 2; }

# Range guards (exit 3): a wrong-branch HEAD yields a range that is empty or
# not rooted at BASE; either would silently produce a bogus review package.
@@ -43,7 +52,11 @@
if [ $# -eq 4 ]; then
  out=$4
else
-  dir=$("${BASH:-bash}" "$here/sdd-workspace" "$plan")
+  # One git-ignored directory per plan (formerly sdd-workspace's).
+  top="$repo/.superpowers/review"
+  dir="$top/$(basename "$plan" .md)"
+  mkdir -p "$dir"
+  [ -e "$top/.gitignore" ] || printf '*\n' > "$top/.gitignore"
  out="$dir/review-$(git -C "$repo" rev-parse --short "$base")..$(git -C "$repo" rev-parse --short "$head").diff"
fi

--- a/skills/subagent-driven-development/task-reviewer-prompt.md
+++ b/skills/sp-subagent-driven-development/task-reviewer-prompt.md
@@ -10,8 +10,8 @@
```

Subagent (general-purpose):
description: "Review Task N (spec + quality)"

- model: [MODEL — REQUIRED: choose per SKILL.md Model Selection; an omitted
-         model silently inherits the session's most expensive one]

* model: [MODEL — REQUIRED: name it explicitly; an omitted model
*         silently inherits the session's most expensive one]
  prompt: |
  You are reviewing one task's implementation: first whether it matches its
  requirements, then whether it is well-built. This is a task-scoped gate,
  @@ -188,17 +188,18 @@

````

**Placeholders:**
-- `[MODEL]` — REQUIRED: reviewer model per SKILL.md Model Selection
-- `[BRIEF_FILE]` — REQUIRED: the task brief file (`bash scripts/task-brief PLAN N`,
-  run by its absolute path, from the working tree you're executing in,
-  prints the path; same file the implementer worked from)
+- `[MODEL]` — REQUIRED: reviewer model, named explicitly (SKILL.md, «Review
+  the task»)
+- `[BRIEF_FILE]` — REQUIRED: the plan document and the task's section in it
+  (the task's `source`, e.g. `docs/superpowers/plans/<file>.md`, section
+  "Task N: <name>"; same section the implementer worked from)
- `[GLOBAL_CONSTRAINTS]` — the binding requirements copied verbatim from
  the plan's Global Constraints section or the spec: exact values, formats,
  and stated relationships between components (not process rules — those
  are already in this template)
- `[REPORT_FILE]` — REQUIRED: the file the implementer wrote its detailed
-  report to
-- `[BASE_SHA]` — commit before this task
+  report to (SKILL.md, «Package the task»)
+- `[BASE_SHA]` — commit before this task (the task's `Base:` note)
- `[HEAD_SHA]` — current commit
- `[DIFF_FILE]` — REQUIRED: the path the controller wrote the review
  package to (`bash scripts/review-package PLAN_FILE BASE HEAD`, run by its
--- a/skills/requesting-code-review/SKILL.md
+++ b/skills/sp-requesting-code-review/SKILL.md
@@ -1,6 +1,6 @@
---
-name: requesting-code-review
-description: Use when completing tasks, implementing major features, or before merging to verify work meets requirements
+name: sp-requesting-code-review
+description: Use when running a plan's final whole-branch review task, completing major features, or before merging, to verify work meets requirements
---

# Requesting Code Review
@@ -9,10 +9,18 @@

**Core principle:** Review early, review often.

+**In task mode** this is the plan's last task, «Final review of <plan>»
+(sp-writing-plans emits it only when the project's stated review policy
+asks for a review): one reviewer over the whole branch, with
+BASE = the merge-base with the base branch the plan's first note names.
+Its single fix wave and how its open findings close are in
+sp-subagent-driven-development's
+[final-review.md](../sp-subagent-driven-development/references/final-review.md).
+
## When to Request Review

**Mandatory:**
-- After each task in subagent-driven development
+- After each task: sp-subagent-driven-development's task review, when the project's stated review policy asks for it
- After completing major feature
- Before merge to main

@@ -25,7 +33,7 @@

**1. Get git SHAs:**
```bash
-BASE_SHA=$(git rev-parse HEAD~1)  # or: git merge-base origin/main HEAD
+BASE_SHA=$(git rev-parse HEAD~1)  # or: git merge-base <base-branch> HEAD (the final review)
HEAD_SHA=$(git rev-parse HEAD)
````

--- a/skills/receiving-code-review/SKILL.md
+++ b/skills/sp-receiving-code-review/SKILL.md
@@ -1,6 +1,6 @@
---

-name: receiving-code-review
-description: Use when receiving code review feedback, before implementing suggestions, especially if feedback seems unclear or technically questionable - requires technical rigor and verification, not performative agreement or blind implementation
+name: sp-receiving-code-review
+description: Use when receiving code review feedback, before implementing suggestions, especially if feedback seems unclear or technically questionable - calls for technical rigor and verification, not performative agreement or blind implementation
---

# Code Review Reception

@@ -49,7 +49,7 @@

**Example:**

```
-your human partner: "Fix 1-6"
+the owner: "Fix 1-6"
You understand 1,2,3,6. Unclear on 4,5.

❌ WRONG: Implement 1,2,3,6 now, ask about 4,5 later
@@ -58,7 +58,7 @@

## Source-Specific Handling

-### From your human partner
+### From the owner
- **Trusted** - implement after understanding
- **Still ask** if scope unclear
- **No performative agreement**
@@ -79,11 +79,14 @@
IF can't easily verify:
  Say so: "I can't verify this without [X]. Should I [investigate/ask/proceed]?"

-IF conflicts with your human partner's prior decisions:
-  Stop and discuss with your human partner first
+IF conflicts with a decision the owner recorded (task notes, plan, context/):
+  Write a `waitingOn` on the owner with both sides in `asked`, end the turn
+
+OTHERWISE:
+  Verify the finding, then act on it or rule on it in a note
```

-**your human partner's rule:** "External feedback - be skeptical, but check carefully" +**the owner's rule:** "External feedback - be skeptical, but check carefully"

## YAGNI Check for "Professional" Features

@@ -95,7 +98,7 @@
IF used: Then implement properly

```

-**your human partner's rule:** "You and reviewer both report to me. If we don't need this feature, don't add it."
+**the owner's rule:** "You and reviewer both report to me. If we don't need this feature, don't add it."

## Implementation Order

@@ -118,15 +121,15 @@
- Violates YAGNI (unused feature)
- Technically incorrect for this stack
- Legacy/compatibility reasons exist
-- Conflicts with your human partner's architectural decisions
+- Conflicts with the owner's architectural decisions

**How to push back:**
- Use technical reasoning, not defensiveness
- Ask specific questions
- Reference working tests/code
-- Involve your human partner if architectural
+- Architectural: verify the finding, then act or rule in a note (what stands, why, what it costs if wrong); only a conflict with a decision the owner recorded becomes a `waitingOn`

-**If you're uncomfortable pushing back out loud:** Name that tension, then tell your partner about the issue you've seen. They'll appreciate your honesty.
+**If you're uncomfortable pushing back out loud:** Name that tension, then tell the owner about the issue you've seen. They'll appreciate your honesty.

## Acknowledging Correct Feedback

@@ -195,7 +198,7 @@

**Unclear Item (Good):**
```

-your human partner: "Fix items 1-6"
+the owner: "Fix items 1-6"
You understand 1,2,3,6. Unclear on 4,5.
✅ "Understand 1,2,3,6. Need clarification on 4 and 5 before implementing."

```
--- a/skills/test-driven-development/SKILL.md
+++ b/skills/sp-test-driven-development/SKILL.md
@@ -1,6 +1,6 @@
---
-name: test-driven-development
-description: Use when implementing any feature or bugfix, before writing implementation code
+name: sp-test-driven-development
+description: Use when implementing a feature or bugfix, before writing implementation code
---

# Test-Driven Development (TDD)
@@ -15,13 +15,17 @@

## When to Use

+**The project's own test rule wins.** When the project says which tests are
+written and how (its CLAUDE.md, AGENTS.md, CONTRIBUTING or equivalent),
+follow it. Without one, TDD applies to behavior changes:
+
**Always:**
- New features
- Bug fixes
- Refactoring
- Behavior changes

-**Exceptions (ask your human partner):**
+**Exceptions (rule on it, and note the ruling on the task):**
- Throwaway prototypes
- Generated code
- Configuration files
@@ -309,7 +313,7 @@

| Problem | Solution |
|---------|----------|
-| Don't know how to test | Write wished-for API. Write assertion first. Ask your human partner. |
+| Don't know how to test | Write wished-for API. Write assertion first. Still unclear? Rule on how to test it and note the ruling. |
| Test too complicated | Design too complicated. Simplify interface. |
| Must mock everything | Code too coupled. Use dependency injection. |
| Test setup huge | Extract helpers. Still complex? Simplify design. |
@@ -327,4 +331,4 @@
Otherwise → not TDD
```

-No exceptions without your human partner's permission.
+No exceptions without a noted ruling.
--- a/skills/test-driven-development/writing-good-tests.md
+++ b/skills/sp-test-driven-development/writing-good-tests.md
@@ -48,7 +48,7 @@
contains an exact line proves only that the source is the source. Run
scripts against controlled inputs and assert outputs, side effects, or
exit codes. Documents that instruct agents are tested by the consuming
-agent's behavior (superpowers:writing-skills); prose for humans earns no
+agent's behavior; prose for humans earns no
test at all.

**Your code, not the framework.** Test the contract your code makes at
@@ -93,7 +93,7 @@
expect(screen.getByTestId('sidebar-mock')).toBeInTheDocument();

```

-**your human partner's correction:** "Are we testing the behavior of a
+**the owner's correction:** "Are we testing the behavior of a
mock?"

**Mock at the right level.** Learn every side effect of the real method
@@ -129,7 +129,7 @@
**Prefer real components over complex mocks.** When mock setup outgrows
the test logic, mocks miss methods the real components have, or tests
break when the mock changes, switch to an integration test with real
-components. **your human partner's question:** "Do we need to be using a
+components. **the owner's question:** "Do we need to be using a
mock here?"

### Gate Function
--- a/skills/systematic-debugging/SKILL.md
+++ b/skills/sp-systematic-debugging/SKILL.md
@@ -1,6 +1,6 @@
---
-name: systematic-debugging
-description: Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes
+name: sp-systematic-debugging
+description: Use when encountering a bug, test failure, or unexpected behavior, before proposing fixes
---

# Systematic Debugging
@@ -174,7 +174,7 @@
   - Automated test if possible
   - One-off test script if no framework
   - MUST have before fixing
-   - Use the `superpowers:test-driven-development` skill for writing proper failing tests
+   - Use the `sp-test-driven-development` skill for writing proper failing tests

2. **Implement Single Fix**
   - Address the root cause identified
@@ -186,7 +186,7 @@
   - Test passes now?
   - No other tests broken?
   - Issue actually resolved?
-   - Use the `superpowers:verification-before-completion` skill before claiming success
+   - Use the `sp-verification-before-completion` skill before claiming success

4. **If Fix Doesn't Work**
   - STOP
@@ -207,7 +207,10 @@
   - Are we "sticking with it through sheer inertia"?
   - Should we refactor architecture vs. continue fixing symptoms?

-   **Discuss with your human partner before attempting more fixes**
+   **Before attempting more fixes:** note on the task what you tried and
+   what each attempt showed, write a `waitingOn` on the owner with the
+   question as `asked`, release the task `blocked` (team-plan, «Releasing a
+   task»), and end the turn.

   This is NOT a failed hypothesis - this is a wrong architecture.

@@ -230,17 +233,6 @@

**If 3+ fixes failed:** Question the architecture (see Phase 4.5)

-## your human partner's Signals You're Doing It Wrong
-
-**Watch for these redirections:**
-- "Is that not happening?" - You assumed without verifying
-- "Will it show us...?" - You should have added evidence gathering
-- "Stop guessing" - You're proposing fixes without understanding
-- "Ultra-think this" - Question fundamentals, not just symptoms
-- "We're stuck?" (frustrated) - Your approach isn't working
-
-**When you see these:** STOP. Return to Phase 1.
-
## Common Rationalizations

| Excuse | Reality |
--- a/skills/verification-before-completion/SKILL.md
+++ b/skills/sp-verification-before-completion/SKILL.md
@@ -1,6 +1,6 @@
---
-name: verification-before-completion
-description: Use when about to claim work is complete, fixed, or passing, before committing or creating PRs - requires running verification commands and confirming output before making any success claims; evidence before assertions always
+name: sp-verification-before-completion
+description: Use when about to claim work is complete, fixed, or passing, before committing or creating PRs - run the verification commands and read their output before making a success claim
---

# Verification Before Completion
@@ -35,6 +35,17 @@
Skip any step = lying, not verifying
```

+## The Gate and the Task Release +
+When the claim closes a Silos task, the gate's output is the release's +`evidence` (team-plan, «Releasing a task»): the command you ran and what it
+answered — totals, failures, exit code, the commit — produced after your
+last change. Say what it covers and no more. +
+If it cannot be verified (no command proves it, or the proof needs someone
+else), the task is not `done`: write a `waitingOn` naming who checks it,
+with the doubt as `asked`, and release it as `in_review`. +

## Common Failures

| Claim | Requires | Not Sufficient |
--- a/skills/finishing-a-development-branch/SKILL.md
+++ b/skills/sp-finishing-a-development-branch/SKILL.md
@@ -1,5 +1,5 @@
---

-name: finishing-a-development-branch
+name: sp-finishing-a-development-branch
description: Use when implementation is complete, all tests pass, and you need to decide how to integrate the work
---

@@ -7,15 +7,13 @@

## Overview

-**Core principle:** Verify tests → Detect environment → Present options → Execute choice → Clean up.
-

-**Announce at start:** "I'm using the finishing-a-development-branch skill to complete this work." +**Core principle:** Verify tests → Detect environment → Read the policy → Execute it → Clean up.

## Step 1: Verify Tests

Run the project's full test suite (`npm test` / `cargo test` / `pytest` / `go test ./...`).

-**If tests fail**, report the failures and stop — the menu comes after a green suite: +**If tests fail**, report the failures and stop — the disposition comes after a green suite:

```
Tests failing (<N> failures). Must fix before completing:
@@ -35,53 +33,39 @@
WORKTREE_PATH=$(git rev-parse --show-toplevel)
```

-This determines which menu to show and how cleanup works:
+This determines which dispositions apply and how cleanup works:

-| State | Menu | Cleanup |
+| State | Dispositions | Cleanup |
|-------|------|---------|
-| `GIT_DIR == GIT_COMMON` (normal repo) | Standard 3 options | No worktree to clean up |
-| `GIT_DIR != GIT_COMMON`, named branch | Standard 3 options | Provenance-based (see Step 6) |
-| `GIT_DIR != GIT_COMMON`, detached HEAD | Reduced 2 options (no merge) | Externally managed — leave in place |
+| `GIT_DIR == GIT_COMMON` (normal repo) | All 3 options | No worktree to clean up |
+| `GIT_DIR != GIT_COMMON`, named branch | All 3 options | Provenance-based (see Step 6) |
+| `GIT_DIR != GIT_COMMON`, detached HEAD | Options 2 and 3 only (no merge) | Externally managed — leave in place |

## Step 3: Determine Base Branch

The base branch is whatever this work forked from — usually named in the
-plan, the conversation, or the branch's upstream. If it is not already
-known, ask: "This branch split from <your best guess> - is that correct?"
-Confirm before merging: merging into the wrong base is expensive to undo.
-

-## Step 4: Present Options
-

-**Normal repo and named-branch worktree — present exactly these 3 options:**
-

-```
-Implementation complete. What would you like to do?
+plan's first note, the plan, or the branch's upstream. If it is not
+already named, take it from the merge-base: the candidate branch whose +`git merge-base <candidate> HEAD` is the nearest fork point. Note on the
+task which branch and which merge-base commit you took: merging into the
+wrong base is expensive to undo. +
+## Step 4: Read the Disposition +
+The disposition comes from the project's stated policy — its CLAUDE.md,
+AGENTS.md, CONTRIBUTING, or the plan's first note: Option 1 (merge
+locally), Option 2 (push and create a PR) or Option 3 (keep the branch).
+On a detached HEAD, Option 1 is never the disposition. + +**Without a stated policy:** Option 1 — merge locally into the base
+branch, do not push: the task ends at the merge (team-plan). On a detached
+HEAD, where Option 1 never applies, Option 3: keep it, do not push. +
+There is no menu and no wait. When the disposition is carried out, release
+the task `done` (team-plan, «Releasing a task») with the evidence: the
+branch, its head commit sha, and the test totals from Step 1.

-1. Merge back to <base-branch> locally
-2. Push and create a Pull Request
-3. Keep the branch as-is (I'll handle it later)
-

-Which option?
-```
-

-**Detached HEAD — present exactly these 2 options:**
-

-```
-Implementation complete. You're on a detached HEAD (externally managed workspace).
-

-1. Push as new branch and create a Pull Request
-2. Keep as-is (I'll handle it later)
-

-Which option?
-```
-

-Present the menu exactly as written — concise, with every option coming
-from the list above. Discarding the work happens only in response to your
-human partner explicitly asking for it (see "If your human partner asks to
-discard the work" below). Wait for their answer; the integration decision
-is theirs.
-

-## Step 5: Execute Choice
+## Step 5: Execute the Disposition

### Option 1: Merge Locally

@@ -121,47 +105,20 @@
Then create the pull/merge request against <base-branch> with the forge's
tooling — its CLI if one is available, or the creation URL most forges
print when you push — following the repo's PR template and conventions if
-present, and report the URL to your human partner.
+present, and note the URL on the task.

-Keep the worktree — your human partner iterates on PR feedback there.
+Keep the worktree — the owner iterates on PR feedback there.

### Option 3: Keep As-Is

Report: "Keeping branch <name>. Worktree preserved at <path>."

-### If your human partner asks to discard the work
-

-This path exists only as a response to an explicit request to throw the
-work away. Confirm first:
-

-```
-This will permanently delete:
-- Branch <name>
-- All commits: <commit-list>
-- Worktree at <path>
-

-Type 'discard' to confirm.
-```
-

-Wait for that exact confirmation. When it arrives:
-

-`bash
-MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
-cd "$MAIN_ROOT"
-`
-

-Then clean up the worktree (Step 6) and force-delete the branch:
-

-`bash
-git branch -D <feature-branch>
-`
-

## Step 6: Cleanup Workspace

-**Runs for Option 1 and confirmed discards.** Options 2 and 3 always
-preserve the worktree. Both callers have already changed directory to the +**Runs only for Option 1, a merge the policy asked for.** Options 2 and 3
+always preserve the worktree. Option 1 has already changed directory to the
main repo root — worktree removal must run from outside the worktree —
-and use the `GIT_DIR`/`GIT_COMMON`/`WORKTREE_PATH` values captured in
+and uses the `GIT_DIR`/`GIT_COMMON`/`WORKTREE_PATH` values captured in
Step 2, from before that directory change.

**If `GIT_DIR == GIT_COMMON`:** Normal repo, no worktree to clean up. Done.
@@ -176,26 +133,15 @@

**If removal is refused** (`contains modified or untracked files`): the
worktree holds files that exist nowhere else — uncommitted plans, notes,
-or scratch work. Never `--force` on your own initiative. Show your human
-partner what is at stake and ask:
+or scratch work. Never `--force`. Leave the worktree in place and note on
+the task what is at stake:

```bash
git -C "$WORKTREE_PATH" status --porcelain -uall
```

-```
-Worktree removal refused — these files were never committed:
-

-<file list>
-

-1. Commit them to <branch> before cleanup
-2. Move them into <main repo root>
-3. Delete them (unrecoverable)
-

-Which?
-```
-

-Carry out the choice, then remove the worktree.
+The merge stands; the worktree stays until the owner decides about those
+files.

**Otherwise:** The host environment owns this workspace — leave it in
place. If your platform provides a workspace-exit tool, use it.
@@ -206,20 +152,17 @@
|--------|-------|------|---------------|----------------|
| 1. Merge locally | yes | - | - | yes |
| 2. Create PR | - | yes | yes | - |
-| 3. Keep as-is | - | - | yes | - |
-| Discard (explicit request only) | - | - | - | yes (force) |
+| 3. Keep as-is (default) | - | - | yes | - |

## Common Rationalizations

| Excuse                                                | Reality                                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| "Tests passed earlier this session"                   | Run the suite on the tree you are about to integrate. A green run only proves the tree it ran on. |
| -                                                     | "They obviously want it merged"                                                                   | Integration is your human partner's decision. Present the menu and wait.                                                         |
| -                                                     | "They seem done with this feature — I'll offer to discard it"                                     | The menu is complete as written. Discard happens only when your human partner asks for it in so many words.                      |
| -                                                     | "'Yeah, get rid of it' counts as confirmation"                                                    | Only the typed word `discard` authorizes deletion.                                                                               |
| +                                                     | "They obviously want it merged"                                                                   | Integration follows the project's stated policy. Without one, keep the branch.                                                   |
| "The PR is up, so the worktree is clutter now"        | PR feedback gets fixed in that worktree. It stays until the work lands.                           |
| "This other worktree looks stale — I'll clean it too" | Clean up only worktrees under `.worktrees/` or `worktrees/`. Everything else belongs to the host. |
| -                                                     | "Removal refused — `--force` is just finishing the cleanup"                                       | The refusal means files exist only in that worktree. `--force` destroys them permanently. Show your human partner and ask.       |
| +                                                     | "Removal refused — `--force` is just finishing the cleanup"                                       | The refusal means files exist only in that worktree. `--force` destroys them permanently. Leave the worktree and note the files. |
| "The merged-result failure is probably flaky"         | A failing merged result stops everything. Branch and worktree stay put while you investigate.     |
| -                                                     | "The base branch is obviously main"                                                               | Confirm the fork point or ask. Merging into the wrong base is expensive to undo.                                                 |
| -                                                     | "The push was rejected — force-push will fix it"                                                  | A rejected push means the remote moved. Investigate; force-push only on your human partner's explicit request.                   |
| +                                                     | "The base branch is obviously main"                                                               | Take the fork point from the merge-base and note it. Merging into the wrong base is expensive to undo.                           |
| +                                                     | "The push was rejected — force-push will fix it"                                                  | A rejected push means the remote moved. Investigate; force-push only on the owner's explicit request.                            |

```

```

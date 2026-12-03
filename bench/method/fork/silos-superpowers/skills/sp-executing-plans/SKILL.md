---
name: sp-executing-plans
description: Use when a wake names one task of an implementation plan for you to execute as the implementer yourself
---

# Executing Plans

Execute the one task this wake names, yourself, in this session: no
implementer subagent. Release it, and end the turn. One fresh-context
review of the whole branch is the plan's last task.

**Why inline:** Subagent-driven development pays for a fresh implementer
and a fresh reviewer on every task, each re-reading the codebase from zero.
Inline execution pays for one context (yours) plus one reviewer at the end.
What it gives up is a fresh context per task and a second pair of eyes per
task. This skill keeps what those two things bought, by other means: the
brief is the spec, the task's notes are your memory, TDD is the per-task
gate, and the final reviewer is the second pair of eyes.

**Core principle:** The plan already did the thinking. Execute it exactly,
prove each step with a test you watched fail and then pass, and leave a
record that survives your own forgetting.

**Narration:** between tool calls, narrate at most one short line — the
task's notes and the tool results carry the record.

**One task per wake:** Execute the one task this wake names, release it,
and end the turn. Do not pause to check in with the owner inside it, and
do not take the next task in the same turn: the next task runs on its own
wake.

**Rulings, not stalls.** Conflicts, ambiguities, plan defects — decide them.
The spec is the binding authority, the plan is its argument, and your
judgment settles what neither answers. Record every decision as a note on
the task, `Ruling: <what you decided> — <why> — <what it costs if wrong>`,
and keep going. Deviating from the plan without a noted ruling is a
decision made in secret.

Four things stop you, and only these: an irreversible or destructive
operation; a security-sensitive action; a side effect outside this worktree
that norms say you ask about first (a merge, a push to a shared branch, a
publish); and a plan so broken that every path forward is a guess. For
those, write a `waitingOn` on the owner on the task (`asked`, and `options`
when the answer is a choice, the one you recommend first), release the task
`blocked` (team-plan, «Asking and waiting»), and end the turn.

## When to Use

- A wake (or the owner) names one task of a plan that sp-writing-plans
  emitted: its `source` points at the plan's `### Task N` section.
- Tasks are mostly independent — the same precondition as
  sp-subagent-driven-development.

A fully specified plan makes inline execution transcription plus testing:
it runs well on a mid-tier session model, and the one place the most
capable model earns its cost is the final review, which the plan's last
task dispatches separately.

Whether each task also gets a review gate is the project's stated review
policy (its CLAUDE.md), never yours; none stated means no per-task review.
When it asks for one, run sp-subagent-driven-development's task review
after your last change, before the release.

## The Process

```dot
digraph process {
    rankdir=TB;

    "Claim the task; read its notes, its section, git log" [shape=box];
    "Note Base: <sha> (unless a Base note exists)" [shape=box];
    "Work the steps in order: TDD, run every verification, read every output" [shape=box];
    "Step output matches plan's Expected?" [shape=diamond];
    "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" [shape=box];
    "Commit as the plan's commit steps say" [shape=box];
    "Completion contract met?" [shape=diamond];
    "Task review (if the project's policy asks for it)" [shape=box];
    "Release done with evidence; end the turn" [shape=box style=filled fillcolor=lightgreen];

    "Claim the task; read its notes, its section, git log" -> "Note Base: <sha> (unless a Base note exists)";
    "Note Base: <sha> (unless a Base note exists)" -> "Work the steps in order: TDD, run every verification, read every output";
    "Work the steps in order: TDD, run every verification, read every output" -> "Step output matches plan's Expected?";
    "Step output matches plan's Expected?" -> "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" [label="no"];
    "Plan wrong? Rule and note. Code wrong? sp-systematic-debugging" -> "Work the steps in order: TDD, run every verification, read every output";
    "Step output matches plan's Expected?" -> "Commit as the plan's commit steps say" [label="yes, last step"];
    "Commit as the plan's commit steps say" -> "Completion contract met?";
    "Completion contract met?" -> "Work the steps in order: TDD, run every verification, read every output" [label="no - finish the task"];
    "Completion contract met?" -> "Task review (if the project's policy asks for it)" [label="yes"];
    "Task review (if the project's policy asks for it)" -> "Release done with evidence; end the turn";
}
```

## Setup

Claim the task (team-plan, «Claiming a task»): the claim's briefing is the
task as it stands. Work on the branch the plan's first note names: check it
out, or verify you are on it. Never start implementation on a main/master
branch without the owner's explicit consent.

Conversation memory does not survive compaction. An inline executor that
loses its place re-implements steps whose commits already exist, paid for
in your own context. Track progress in the task's notes, not only in
todos. Harness todos are a live view; the notes are the record.

- Read the task's notes and `git log` on the branch. Steps a note records
  as done, with the commits it names, are DONE — do not redo them; resume
  at the first step without one. Their commits exist in git even when your
  context no longer remembers making them: after compaction, trust the
  notes and `git log` over your own recollection.
- Before your first change, note BASE on the task as `Base: <sha>`
  (`git rev-parse HEAD`): the commit the task's review range is cut from.
  A task resumed after a cut keeps the Base note it already has.

Read the task's section of the plan (its `source`) and the plan's Global
Constraints, and create a todo per step. If the plan names a Spec, read
that too: the spec is the authority the plan argues from, and conflicts
inside the plan resolve against it. A plan with no reachable spec gets a
note saying so — rulings made without one are provisional.

**REQUIRED SUB-SKILL:** load sp-test-driven-development now, before the
first step. It governs every step of the task; a plan whose steps already
say "write the failing test first" does not exempt you from reading it.

Before the first step, scan this task for conflicts with earlier tasks.
Its Interfaces block tells you where to look: for everything it consumes
from an earlier task, compare against what that task produced (its notes
and commits). A task that consumes nothing gets the single note
`Pre-flight: no shared interfaces`. Rule on each conflict with the spec as
the binding authority and note the ruling.

## The Task Loop

Everything you print, and every tool result, stays resident in your
context for the rest of the session. Redirect long test output to a file
and read its tail; read the task's section, not the whole plan.

### 1. Take the task

- Read the task's section of the plan, including when you remember it:
  what you remember is a summary, the section has the exact values,
  signatures, and test cases.

Every tool call is a turn that re-reads your whole context. Bookkeeping
rides along with work — a note in the same call as the commit, never in a
call of its own.

### 2. Work the steps

The plan's steps are already in RED-GREEN order; follow them in that
order under sp-test-driven-development, loaded at setup. A test
step's code is written first and run first. Watching it fail is a step,
not a formality — a test that passes before the implementation exists is
a finding about the test.

Every step that runs a command has an `Expected:` line. Run the command,
read its output, and compare. Three outcomes:

- **Matches.** Next step.
- **The code is wrong.** Use sp-systematic-debugging. Find the
  cause; never patch the symptom to make the step's output match.
- **The plan is wrong** — a step contradicts the spec, an interface from an
  earlier task doesn't match what this task consumes, a command that
  cannot work. Rule on the smallest change that satisfies the spec, note
  it on the task as `Ruling: <finding> — <what you decided and why>`, and
  continue. The ruling is carried, not remembered: later tasks that touch
  the same interface read it from this task's notes.

Commit as the plan's commit steps say. A task that spans several commits
is fine; BASE is what the review range is cut from, never `HEAD~1`.

### 3. The completion contract

Before the release, all of the following are true, with evidence
in this session — not inferred from the diff looking right:

- Every test the task's section names exists and ran in this task, and you
  read the output.
- The final test run for the task passed — the command the section names
  for the whole task — and its command and result are the release's
  evidence.
- Every `Expected:` line in the section was compared against real output.
- Every deviation from the section has a `Ruling:` note on the task.

**REQUIRED SUB-SKILL:** sp-verification-before-completion governs
the claim. If any item is missing, the task is not complete: finish it.

### 4. Complete the task

When the project's review policy asks for a task review, run it now
(sp-subagent-driven-development) and settle its findings as it says.

Then release the task `done` (team-plan, «Releasing a task») with the
evidence:

`commits <base7>..<head7>, tests: <command> → <result>`

A failing run releases nothing as done; the task is not complete. When it
is released, end the turn.

## The Last Task: Final Review of <plan>

When the wake names the plan's last task, «Final review of <plan>», this
is its work.

Run `../sp-subagent-driven-development/scripts/review-package PLAN_FILE MERGE_BASE HEAD`
by its absolute path, from the working tree you're executing in (MERGE_BASE = the commit the branch started from:
`git merge-base <base-branch> HEAD`, the base branch the plan's first note names) and review from the file it prints.

**With a subagent tool:** dispatch the reviewer on the most capable
available model — the whole-branch review is a judgment task — using
sp-requesting-code-review's
[code-reviewer.md](../sp-requesting-code-review/code-reviewer.md), with the
package path, the plan and spec paths, the plan's Review Focus section
verbatim if it has one (the input classes and failure modes the plan's
tests do not exercise — the reviewer checks each deliberately), and a
pointer to the `Ruling:` notes on the plan's tasks so it can weigh the
calls you made. Specify the model
explicitly; an omitted model inherits the session's, which may not be the
most capable. This is the one fresh context the whole run buys. Do not
skip it, and do not replace it with your own read of the diff.

**Without a subagent tool:** read code-reviewer.md and perform that review
yourself against the package, as a separate pass. Note
`Final review: self-review (no subagent tool)` on the task, and say so in
the release: a self-review by the author is weaker than a fresh reviewer,
and the owner decides whether that is enough before merge.

Sort the findings before you act on any of them. The reviewer's severity
labels are advice; the gate is yours. Its "Declined to judge" list is
yours too: every line there is a ruling you make and note, exactly like
a plan conflict — `Final: Ruling: <behavior the reviewer set aside> —
<what a reasonable person using this software gets, and why that stands
or why it is now a finding> — <cost if wrong>`. Re-grade first, by effect: the
spec is a vision document, and a finding's grade is what a reasonable
person using this software gets if it ships, not whether the spec names
the input that triggers it — a reviewer who set a finding at Minor
because the spec was silent has graded the spec, not the effect. Then:

- **Critical and Important** enter the fix pass.
- **Minor** goes in a note as `Final: minor (deferred): <one-liner>`
  and in the release under "Deferred minors". Minors never enter
  the fix pass, and never become rulings — a ruling is a decision about a
  conflict, not a note that you declined a polish suggestion.

Fix the Critical and Important findings yourself — you are the
implementer here — in ONE pass. Each fix is verified by TDD, not by a
second reviewer: write the test that reproduces the finding, watch it
fail, make it pass, then run the whole suite. Note each as
`Final: fixed <finding> — <test name> RED→GREEN, suite <N>/<N>`. A fix
without a test that failed first is not verified; a suite that is not
green after the pass means the pass is not over. Do not dispatch a
re-review: it would re-read a diff whose covering tests already answer
"addressed" and whose suite run already answers "broke nothing".

A finding you decide not to fix is a ruling — `Final: Ruling: <finding> —
<why the code stands> — <cost if wrong>` — and reaches the owner
in the rulings list. There is no second fix pass.

### Finish

Collect every `Ruling:` note on the plan's tasks into the last task's
release under "Rulings I made", in the order you made them, each with what
it costs if wrong, and every `minor (deferred)` note under "Deferred
minors". Both lists are exhaustive. That release is the one place the
decisions you took on the owner's behalf — and the findings you chose not
to act on — reach them together.

When the final review is clean and its fixes are committed, use
sp-finishing-a-development-branch.

## Common Rationalizations

| Excuse                                                             | Reality                                                                                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "I remember what Task N says"                                      | You remember a summary. The task's section has the exact values. Read it.                                                                                    |
| "The plan's code is right, skip watching the test fail"            | A test you never saw fail proves nothing. It is one step. Run it.                                                                                            |
| "I'll run the full suite at the end instead of per step"           | Per-step runs are how you learn which step broke it. The end-of-task run is the contract, not a substitute.                                                  |
| "The plan is wrong here, I'll just do the right thing"             | Do the right thing and note the ruling. An unnoted deviation is a decision made in secret.                                                                   |
| "I'll write the notes at the end"                                  | Compaction does not wait for a convenient moment. A note in the same message as the commit.                                                                  |
| "Let me check in before releasing"                                 | Progress prompts spend the owner's time. Only the four stops stop you, and they become a `waitingOn`.                                                        |
| "I'll take the next task too while I'm here"                       | One task per wake. Release it and end the turn; the next task has its own wake.                                                                              |
| "I read my own diff carefully; the final reviewer is redundant"    | Same author, same blind spots. The reviewer is the only fresh context this run buys.                                                                         |
| "Tests should pass, the change was trivial"                        | "Should" is not evidence. The contract requires the command and its output.                                                                                  |
| "Subagents are slow and expensive, I'll skip the final review too" | Inline already removed the per-task implementers. When the project's policy asks for a review, one review of the whole branch is the floor, not the ceiling. |
| "The reviewer said Minor, so it's Minor"                           | The label graded the spec's silence. Grade what the person gets. Re-grade, then gate.                                                                        |
| "The fix is obvious, no need for a failing test first"             | The failing test is the only proof the finding was real and is now gone. Without it you have a diff and a hope.                                              |
| "I'll fix the minors too while I'm in there"                       | Every minor you fix is a test, a fix, and a suite run the owner did not ask for. Note them; the owner decides.                                               |

---
name: sp-subagent-driven-development
description: Use when a task of an implementation plan has its last change committed and the project's stated review policy asks for a review of each task - a fresh reviewer checks the task's diff before the release
---

# Subagent-Driven Development — the Task Review

A fresh task reviewer subagent per task (spec compliance + code quality),
after the task's last change, and a broad whole-branch review once, as the
plan's last task. You are the implementer (sp-executing-plans); this skill
is the gate between your last change and the release.

**Whether review runs is the project's stated review policy (its
CLAUDE.md), never yours.** When it asks for a review of each task, every
task gets this review before it is released `done`; you never skip it.
When it states no such review, no task gets it, and you never run it.

**Why subagents:** You delegate the review to an agent with isolated context. By precisely crafting its instructions and context, you ensure it stays focused on the work product. It should never inherit your session's context or history — you construct exactly what it needs. This also preserves your own context for the work.

**Core principle:** One fresh reviewer per task after its last change + broad final review = high quality, fast iteration

**Narration:** between tool calls, narrate at most one short line — the
task's notes and the tool results carry the record.

**Rulings, not stalls.** A running plan does not wait on a human. Conflicts,
ambiguities, plan defects, a cap you would have asked to exceed — decide
them. The spec is the binding authority, the plan is its argument, and your
judgment settles what neither answers. Record every decision as a note on
the task, `Ruling: <what you decided> — <why> — <what it costs if wrong>`,
and keep going. A wrong ruling costs rework the owner can see and undo; a
session parked on a question costs their whole day and buys nothing.

Four things stop you, and only these: an irreversible or destructive
operation; a security-sensitive action; a side effect outside this worktree
that norms say you ask about first (a merge, a push to a shared branch, a
publish); and a plan so broken that every path forward is a guess. For
those, write a `waitingOn` on the owner on the task (`asked`, and `options`
when the answer is a choice), release it `blocked`, and end the turn.

## The Process

```dot
digraph process {
    rankdir=TB;

    "Task's last change committed; completion contract met" [shape=box];
    "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" [shape=box];
    "Spec ✅ and quality approved?" [shape=diamond];
    "Fix loop: read references/fix-loop.md before every round" [shape=box];
    "Release: done with evidence, or in_review for what the cap leaves open" [shape=box style=filled fillcolor=lightgreen];

    "Task's last change committed; completion contract met" -> "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)";
    "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" -> "Spec ✅ and quality approved?";
    "Spec ✅ and quality approved?" -> "Release: done with evidence, or in_review for what the cap leaves open" [label="yes"];
    "Spec ✅ and quality approved?" -> "Fix loop: read references/fix-loop.md before every round" [label="no"];
    "Fix loop: read references/fix-loop.md before every round" -> "Release: done with evidence, or in_review for what the cap leaves open" [label="addressed, or parked at the cap"];
}
```

## The Review

Everything you paste into a dispatch prompt — and everything a subagent
prints back — stays resident in your context for the rest of the session
and is re-read on every later turn. Hand artifacts over as files.

### 1. Package the task

The review runs once the task's last change is committed and its
completion contract is met (sp-executing-plans) — never on work still in
progress.

- **BASE** is the task's `Base: <sha>` note — the commit recorded before
  its first change. Without one, pass `merge-base:<base-branch>` (the base
  branch the plan's first note names) for the branch's first task, and for
  any other task the head commit the previous task's release names. Never
  `HEAD~1`, which silently drops all but the last commit of a multi-commit
  task.
- **Report file:** write your report — what you built, the test commands
  you ran with their output, the `Ruling:` notes you made — to a file
  beside the package (`<package>.report.md`). The reviewer reads it as
  claims, not as evidence.
- Hand the reviewer its diff as a file: run this skill's
  `bash scripts/review-package PLAN_FILE BASE HEAD` by its absolute path, from
  the working tree you're executing in, and pass the reviewer the file path
  it prints (or, without bash: `git log --oneline`, `git diff --stat`,
  and `git diff -U10` for the range, redirected to one uniquely named
  file). The output never enters your own context, and the reviewer sees
  the commit list, stat summary, and full diff with context in one Read
  call. Never dispatch a task reviewer without a diff file.

### 2. Review the task

Per-task reviews are task-scoped gates. The broad review happens once, at the
final whole-branch review. Never accept a report missing either verdict —
spec compliance AND task quality are both required. Your own self-review
never replaces the task review.

- **Reviewer inputs:** the task reviewer gets three paths — the plan
  document with the task's section (its `source`), the report file, and the
  review package — plus the global constraints that bind the task.
- **Reviewer model:** name it explicitly when you dispatch; an omitted
  model inherits your session's. Scale it to the diff's size, complexity,
  and risk, with a mid-tier model as the floor.
- The global-constraints block you hand the reviewer is its attention
  lens. Copy the binding requirements verbatim from the plan's Global
  Constraints section or the spec: exact values, exact formats, and the
  stated relationships between components ("same layout as X", "matches
  Y"). The reviewer's template already carries the process rules (YAGNI,
  test hygiene, review method) — the constraints block is for what THIS
  project's spec demands.
- Do not add open-ended directives like "check all uses" or "run race tests
  if useful" without a concrete, task-specific reason
- Do not ask a reviewer to re-run tests you already ran on the
  same code — the report carries the test evidence
- Do not pre-judge findings for the reviewer — never instruct a reviewer to
  ignore or not flag a specific issue. If you believe a finding would be a
  false positive, let the reviewer raise it and adjudicate it in the review
  loop. If the prompt you are writing contains "do not flag," "don't treat X
  as a defect," "at most Minor," or "the plan chose" — stop: you are
  pre-judging, usually to spare yourself a review loop.
  If the reviewer reports "⚠️ Cannot verify from diff" items, read
  [references/cannot-verify.md](references/cannot-verify.md) before you
  release the task.

Template: [task-reviewer-prompt.md](task-reviewer-prompt.md)

### 3. The fix loop

The loop triggers when the review reports spec ❌, any Critical or Important
finding, or a ⚠️ item you confirmed as a real gap.

When it triggers, read [references/fix-loop.md](references/fix-loop.md) and
follow it. Read it again before every round, even if you read it earlier in
this session: it holds the round cap, the breaker, and the note each
round writes, and your memory of it does not survive compaction.

### 4. Release the task

When the review comes back clean — or every open finding is parked with a
ruling at the cap — release the task `done` (team-plan, «Releasing a
task»), with the evidence:

- `commits <base7>..<head7>, tests: <command> → <result>, review clean`
- `commits <base7>..<head7>, tests: <command> → <result>, <K> parked` after
  a tripped breaker

What the cap leaves open and no ruling can settle is not `done`: write a
`waitingOn` on the owner (the open finding as `asked`, one sentence) and
release the task `in_review`. Never release `done` while the review has
open Critical/Important issues that are neither fixed nor parked-with-ruling
at the cap. Then end the turn.

## Final Review

The plan's last task, «Final review of <plan>»: read
[references/final-review.md](references/final-review.md) and follow it. It
covers the whole-branch review, its single fix wave, and how you finish.

## Common Rationalizations

| Excuse                                               | Reality                                                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| "Close enough on spec compliance"                    | Reviewer found spec gaps = not done. Fix or hit the cap and adjudicate — those are the only exits.              |
| "This task is small, I'll skip the review this time" | Whether review runs is the project's stated review policy, not yours. When it asks for one, every task gets it. |
| "One more round will converge"                       | Past the cap, rounds don't converge — the failure is structural. Adjudicate and route.                          |
| "The reviewer will just find something new anyway"   | Scoped re-reviews verify fixes; they cannot wander. New findings on untouched code go in a note, not the loop.  |
| "This finding is obviously wrong, I'll drop it"      | You adjudicate only at the cap, and every ruling is a note on the task. Silent discards are forbidden.          |
| "The fix was small, skip the re-review"              | Unreviewed fixes are how regressions land. Every round ends with a scoped re-review.                            |
| "Reviews slow the loop down"                         | The loop without reviews is just unverified churn. Reviews are the loop's brakes and steering.                  |
| "Note bookkeeping is overhead"                       | The task's notes are what survives compaction and the end of the turn.                                          |

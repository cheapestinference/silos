# The Fix Loop

Part of sp-subagent-driven-development. The task review reported
spec ❌, a Critical or Important finding, or a ⚠️ item you confirmed as a real
gap.

Before the loop starts, two routes leave it immediately:

- Record Minor findings as a note on the task as you go
  (`Task <N>: minor (deferred): <one-liner>`), and point the final
  whole-branch review at those notes so it can triage which must be fixed
  before merge. A roll-up nobody reads is a silent discard. Minor findings
  never enter the loop.
- A finding labeled plan-mandated — or any finding that conflicts with
  what the plan's text requires — is yours to rule on: weigh the finding
  against the plan text, decide with the spec as the binding authority, and
  note the ruling before you act on it. Do not dismiss the finding because
  the plan mandates it, and do not make a fix that contradicts the plan
  without a recorded ruling.
  Everything else enters the loop. A fix round is one fix pass plus one
  scoped re-review. Five rounds maximum per task:

**Every round, you fix.** You are the implementer: take the open findings
verbatim, fix them, re-run the tests covering the amended code, and append
your fix report — the covering tests, the command run, and the output — to
the same report file. Dispatch the re-review once all three are present.
Name the covering test files in the fix report — a one-line fix does not
need the whole suite.

**The re-review is scoped.** Run `bash scripts/review-package PLAN_FILE FIX_BASE HEAD`
by its absolute path, from the working tree you're executing in, where FIX_BASE is the head the previous review saw, and dispatch
a fresh reviewer with [re-review-prompt.md](../re-review-prompt.md), the findings list, the
task's section, the report file, and the printed diff path. The re-reviewer verdicts
each finding ADDRESSED or NOT ADDRESSED and flags new breakage in the fix
diff only. New Critical/Important breakage in the fix diff joins the open
findings list. Out-of-scope observations go in a note as deferred
minors — they never extend the loop.

**After each round,** note on the task:
`Task <N>: fix round <R>/5 (<X> addressed, <Y> open — <finding one-liners>; commits <a7>..<b7>)`

**The breaker.** When round 5's re-review still leaves findings open, stop
fixing. Adjudicate each open finding yourself — you hold the plan and
the cross-task context the reviewer lacks:

- **The reviewer is wrong, or the point is contestable:** park it —
  `Task <N>: parked — <finding> — Ruling: <why the code stands>`. The final
  review sees both sides.
- **Real, but nothing downstream builds on it:** park it the same way, with
  a ruling that says it's real and deferred.
- **Real and load-bearing** — a later task builds on it, or it reveals a
  plan defect: rule on the smallest change that unblocks the dependent work,
  note it as `Task <N>: Ruling: <finding> — <what you decided and why>`,
  and add it to the first note of the next task that builds on it. Parking
  a structural failure silently lets every dependent task build on it. When
  the defect leaves every path forward a guess, it is not `done`: release
  the task `in_review` with a `waitingOn` on the owner (SKILL.md, «Release
  the task»).

Adjudicate only at the cap. Adjudicating earlier to end a loop is
pre-judging with a different name. Every adjudication is a note on the
task — a silent discard is forbidden.

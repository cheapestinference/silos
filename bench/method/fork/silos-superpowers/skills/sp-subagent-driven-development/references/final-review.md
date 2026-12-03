# Final Review and Finish

Part of sp-subagent-driven-development. The plan's last task, «Final
review of <plan>»: every other task in the plan is done.

The final whole-branch review gets a package too: run
`bash scripts/review-package PLAN_FILE MERGE_BASE HEAD` by its absolute path,
from the working tree you're executing in (MERGE_BASE = the commit the
branch started from: `merge-base:<base-branch>`, the base branch the plan's
first note names) and include the
printed path in the final review dispatch, so the final reviewer reads
one file instead of re-deriving the branch diff with git commands. Dispatch
on the most capable available model, using
sp-requesting-code-review's
[code-reviewer.md](../../sp-requesting-code-review/code-reviewer.md). Point it at
the tasks' deferred-minor and parked notes so it can triage which must be
fixed before merge.

If the final whole-branch review returns findings, fix them yourself in ONE
wave, with the complete findings list — not one pass per finding.
Per-finding passes each rebuild context and re-run suites; a real
session's final-review fix wave cost more than all its tasks combined.
Then run exactly one scoped re-review of the fix wave
(`bash scripts/review-package PLAN_FILE FIX_BASE HEAD` by its absolute path,
from the working tree you're executing in, over the fix range,
[re-review-prompt.md](../re-review-prompt.md)).
Adjudicate any residual findings as in the fix loop's breaker
(references/fix-loop.md): park with rulings, or rule on the load-bearing
ones and note what you decided. Only the four things that stop a running
plan (top of SKILL.md) stop you here. There is no second fix wave —
residual load-bearing findings go to the owner: release the last task
`in_review` with a `waitingOn` naming them, instead of finishing.

### Finish

Collect every `Ruling:` note on the plan's tasks — pre-flight rulings,
parked findings, breaker adjudications, all of them — into the last task's
release under "Rulings I made", in the order you made them, each
with what it costs if wrong. The list is exhaustive: if a note holds a
ruling, the list holds it. That list is the one place the decisions you
took on the owner's behalf reach them together — they read it and rework
whatever you got wrong.

Use sp-finishing-a-development-branch.

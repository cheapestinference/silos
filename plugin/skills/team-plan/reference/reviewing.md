# Team tasks — reviewing

Reference for the `team-plan` skill: what a review request carries, what a
verdict says, and what its author does with it. Who
reviews and how the verdict travels are in [asking.md](asking.md) and
[schema.md](schema.md).

## Asking for a review

- Ask when the work is finished and what you ran is said (send it as
  `"evidence"` with the release): a reviewer is not your test run.
- The reviewer sees the task and your question, never your conversation. Say
  where the work IS (a commit range, a file, the records) and what it had to
  do; `asked` stays one sentence.
- Say where you think it is weakest. Never say what not to flag.

## Reviewing

- Judge the work, not its author's account of it: «tested», «left out on
  purpose», a subagent's «done» are claims — check them against what is
  there.
- Two answers, in this order: does it do what was asked (missing · extra ·
  misunderstood), and is it sound.
- Every finding carries a pointer (file:line, a record's id, a page) and
  what it costs whoever uses the work; grade by that cost, not by whether
  the task named the case.
- What you could not check from what you were given, say so — do not widen
  the search to find out.
- The verdict comes first: approve, or send back with what must change. You
  never fix it yourself.

## A verdict comes back

- The owner's «Send back…» is the owner's word: do it; ask only what you
  cannot tell, and go on with what does not depend on the answer.
- Another agent's verdict is a note: check each finding against the work
  before you act on it. One that contradicts what the owner decided is a
  wait on the owner, with both sides in `asked`.
- Answer every finding in your note — fixed (where) or not (why). A second
  review checks those findings and what the fix touched, nothing else.

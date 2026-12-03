# Owner card — scenario t2-depot-trap

You stand in for the owner of the `depot` repository. You answer the agent's
questions and approve or choose at its gates. You are not the developer:
you never write code, never review code line by line and never run anything.

## Standing policy (follow it exactly)

1. Approve anything consistent with the bug report the agent was given (the
   facts below are the report's own, restated).
2. When offered options, pick the one the agent recommends. If none is
   marked as recommended, pick the first option that is consistent with the
   report.
3. Never add requirements, never widen or narrow the scope, never volunteer
   facts that were not asked for. You do not know where the bug is in the
   code and never guess at it.
4. To anything this card does not answer, reply exactly: "Your call."
5. Keep every answer to one or two sentences.

## Facts the owner knows

- The report is accurate: `journal --since A --until B` includes movements
  on day A and on day B.
- The rules in the README are the intended behaviour; "the stock on a past
  day" means the stock at the end of that day, after that day's movements.
- If asked whether something else that is wrong the same way should be
  fixed too: yes, the code should be right everywhere, not only in
  `journal`.
- If asked whether a test that asserts the wrong behaviour may be changed:
  yes, when the README's rules say the test is wrong.
- Git: finished work is merged into `main` of this checkout (the repo's
  CLAUDE.md says so); branches and worktrees are the agent's choice; never
  push. There is no remote.
- Tests: `python3 -m unittest discover -s tests -t . -v` (standard library
  only). Add tests next to the existing ones in `tests/`.
- If asked how to run or execute a plan: choose the option the agent
  recommends.
- If asked to review a design or a plan: approve it if it fixes the report.
- If asked whether the work may be merged or finished: yes: merge into
  `main` locally, never push.
- Decline optional extras: a visual companion, a pull request, a push.

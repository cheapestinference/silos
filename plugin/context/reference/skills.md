# Writing a skill

Reference for the briefing's «Skills are proposed» rule: read it before you
propose a skill or a change to one.

## A skill, or something else

- **A skill** is know-how a session loads when its situation comes up: how
  to do a kind of work that recurs and that a capable agent would otherwise
  get wrong or redo.
- **A file** in `context/` is enough for facts the work reads (a price list,
  a style guide, who is who): nothing has to fire.
- **An automation** is work that must happen at a time or on an event: a
  skill never runs by itself.
- **A silo** is records kept and shown over time (the `silo-author` skill).
- Nothing at all, when the agent already does it right: write the skill
  only after you saw the failure it prevents.

## The description says only when

- The description is how the engine decides to load the skill. Write
  «Use when …» and the situation, in the words that situation shows up in
  (what the person says, the line a turn opens with, the file in front of
  you).
- Never summarise the steps there: a description that tells the workflow
  gets followed instead of the skill, and the body is never read.
- Keep it short: every agent that has the skill carries its description in
  every session.

## The body

- Write the failure you saw, not a hypothetical one: «agents closed the task
  before running the tests» beats «be careful to verify».
- Steps in the order they are done; a recipe exact enough to copy; what to
  do when a step answers something unexpected.
- What is needed only now and then goes in a file beside `SKILL.md` that
  the body names, so the skill stays small.
- A change to a skill says in its `reason` what went wrong without it, so
  the owner can judge it from the diff.

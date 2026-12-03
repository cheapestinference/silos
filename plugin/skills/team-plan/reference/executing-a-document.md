# Team tasks — executing an engineering document

Reference for the `team-plan` skill.

When an implementation plan already exists as a document (for example one
written with a planning skill into `docs/**/plans/<name>.md`, with
"### Task N: …" sections) and agents execute it, the document stays the
source of the HOW — what to build, in what order, how to check it — and the
team tasks are the state: who has which piece, what is done, what waits.

1. A document whose execution outlives one sitting becomes ONE agent task
   per task of the document, chained with `dependsOn` in the document's
   order, in the named plan that holds the work (or the project's list).
   Each one is small enough for one sitting — the smallest piece someone
   could accept or send back on its own, ending in something checkable —
   and its first note carries what its taker cannot decide alone: the
   section it executes, what is already decided (names, values, files) and
   the evidence that will close it. A section too big for one sitting is
   several tasks; a short document still may be ONE task, `title` =
   "Execute <document title>". Each task carries `owner` = the executing
   agent and `source` = "<path to the .md>". Claim it when
   execution starts (that links the executing conversation, which hangs the
   execution from the task) and release it `done`, with its evidence, when
   what it ends in exists — the last one when the branch is merged.
2. The HUMAN tasks the document names (an approval, a credential to add, a
   setting only the owner can change), with the human as owner and
   `dependsOn` as the document implies (same file as the agent tasks). Not a
   "final validation" task: the merge is the end ([schema.md](schema.md)).

An unattended turn is cut when its cap says so: execute a document in an
attended console, or split it into tasks.

The executor's own ledger (`.superpowers/sdd/<plan>/progress.md`, written by
that skill at every approval) is the record of progress inside a sitting:
Silos reads it, paints the real progress in the conversation's column, and
keeps a copy when the worktree goes. Across sittings, the tasks and their
notes are what the next taker reads.

`source` is an extra field: tooling that doesn't know it ignores it.

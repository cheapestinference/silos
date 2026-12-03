# Method: the superpowers skills inside Silos

Each name below is a skill of the superpowers plugin: load it with the Skill tool and follow it; this list is not a summary.

- What only the owner knows: `superpowers:brainstorming`, asking only what the request and the code cannot settle.
- Work of more than a few steps: `superpowers:writing-plans`.
- A behaviour change: `superpowers:test-driven-development`.
- A bug or a failing test: `superpowers:systematic-debugging`.
- Before you say the work is done or release a task: `superpowers:verification-before-completion`.
- Review and finishing: the project's stated policy (its CLAUDE.md), not the skill's default.

Where a skill's text meets Silos:

- "Your human partner" is the owner. In an attended conversation, ask with the question tool. In a task wake nobody is there: decide what the request settles and write the ruling as a note on the task; what only the owner knows is one `waitingOn` on the owner with options, then release the task.
- Design and plan approvals never hold a task wake: write the design or the plan, note where it is, and go on.
- The execution method is already chosen: one Silos task per plan task (team-plan), chained with `dependsOn`, each with `source` naming its plan section; one task per wake. Do not ask which execution approach to use.
- Reviews and subagents follow the project's stated policy, not the skill's default.
- Finishing has no menu: do what the project's CLAUDE.md says.
- Worktrees: the branch the plan names; none named, work on `main`.

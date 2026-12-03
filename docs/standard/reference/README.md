# Reference silos — the index

The silos Silos ships, one line each. **Each manifest is the source of
truth**: its `description` is what the silo's page shows the owner, its
version moves when its content does, and updates to an installed silo go
through Settings › Silos (submit + approve). This index only names and
points — when it disagrees with a manifest, the manifest wins.

| Silo | Manifest | What it is |
|---|---|---|
| Plans | [plans.silo.json](plans.silo.json) | Shared plans that agents and humans carry out together (team-plan): one file per plan, tasks with dependencies. |
| Task mode | [task-mode.silo.json](task-mode.silo.json) | Tasks become the bound agent's motor: Silos wakes it on its plan tasks, one wake, one task, in that task's conversation. An unbound agent moves only when spoken to. |
| System | [system.silo.json](system.silo.json) | What your conversations left on this machine: builds, tests, dev servers — including orphans. |
| Executions | [executions.silo.json](executions.silo.json) | For users of the superpowers plugin: an agent carrying out a written plan shows its run, step by step. |
| Support | [support.silo.json](support.silo.json) | Support cases an agent opens from its mailbox: state, intent, notes and pointers to threads. |
| Hierarchy | [hierarchy.silo.json](hierarchy.silo.json) | Who reports to whom among your agents: an org chart you draw; groups tasks by team. |
| Heather | [heather.silo.json](heather.silo.json) | A look for Silos taken from moorland: lilac-grey paper and aubergine ink by day, peat-dark by night. |

Three are recommended and installed with Silos — Plans, Task mode, System
(`authoring.md` §catalog) — and an agent's birth form shows them as
included, each untickable with what it gives up in one line
(`docs/product.md`, New agent). The rest are offered, installed when the
owner adds them.

How a silo is written, validated and installed: [../authoring.md](../authoring.md) ·
[../silo-standard-v0.md](../silo-standard-v0.md) · schema in
[../silo.schema.json](../silo.schema.json).

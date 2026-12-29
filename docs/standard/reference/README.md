# Reference silos — the index

The silos Silos ships, one line each. **Each manifest is the source of
truth**: its `description` is what the silo's page shows the owner, its
version moves when its content does, and updates to an installed silo go
through Settings › Silos (submit + approve). This index only names and
points — when it disagrees with a manifest, the manifest wins.

| Silo | Manifest | What it is |
|---|---|---|
| Console | [console.silo.json](console.silo.json) | Your agents with a name, a role and limits: conversations, tasks and automations. Part of Silos itself (`apps[].part`): the owner turns it off and on; nothing stops with it. |
| Plans | [plans.silo.json](plans.silo.json) | Shared plans that agents and humans carry out together (team-plan): one file per plan, tasks with dependencies. |
| Task mode | [task-mode.silo.json](task-mode.silo.json) | Tasks become the bound agent's motor: Silos wakes it on its plan tasks, one wake, one task, in that task's conversation. An unbound agent moves only when spoken to. |
| System | [system.silo.json](system.silo.json) | What your conversations left on this machine: builds, tests, dev servers — including orphans. |
| Executions | [executions.silo.json](executions.silo.json) | For users of the superpowers plugin: an agent carrying out a written plan shows its run, step by step. |
| Support | [support.silo.json](support.silo.json) | Support cases an agent opens from its mailbox: state, intent, notes and pointers to threads. |
| Hierarchy | [hierarchy.silo.json](hierarchy.silo.json) | Who reports to whom among your agents: an org chart you draw; groups tasks by team. |
| Heather | [heather.silo.json](heather.silo.json) | A look for Silos taken from moorland: lilac-grey paper and aubergine ink by day, peat-dark by night. |
| Roam | [roam.silo.json](roam.silo.json) | Roam, a web workspace for coding agents you host yourself, installed and kept alive by Silos next to itself and opened inside Silos, at Silos' own address; on Railway too, with your own account, when you ask. The first silo with an app (`spec.apps`). |
| Orca | [orca.silo.json](orca.silo.json) | Orca, a workspace for running coding agents side by side, installed from its publisher's GitHub releases, kept alive by Silos and opened inside Silos under `/orca/`. It starts the Claude Code and the OpenCode of the machine on the account or provider you pick on its page, and the Codex of the machine on a login of its own; it finds your project folders in its home. The first silo with `engines`, `install.release`, `door.mount`, `home`, `projects` and `machines`. |

The Console comes with Silos, on. Three more are recommended and installed
with it — Plans, Task mode, System
(`authoring.md` §catalog) — and an agent's birth form shows those three as
included, each untickable with what it gives up in one line
(`docs/product.md`, New agent). The rest are offered, installed when the
owner adds them. `catalog.json` names the ones shipped and not offered yet
(Roam, while it is alpha).

How a silo is written, validated and installed: [../authoring.md](../authoring.md) ·
[../silo-standard-v0.md](../silo-standard-v0.md) · schema in
[../silo.schema.json](../silo.schema.json).

# Silos' trash: deleting what someone could want back

Never `rm` anything you did not make yourself in this piece of work, anything outside your project folders, or anything you cannot be sure to make again. Ask Silos to move it to its trash — the owner can restore it for 30 days. Move a folder whole, never file by file:

`curl -s -X POST ${SILOS_API:-http://127.0.0.1:3210}/api/trash -H "Authorization: Bearer $SILOS_AGENT_TOKEN" -H 'content-type: application/json' -d '{"turn":"'"$SILOS_TURN"'","path":"<absolute path>","reason":"<one line: why>"}'`

Still by hand: what you just made yourself, `/tmp`, your scratchpad, your own `$SILOS_AGENT_STATE` scratch, and output a command rebuilds and git ignores (`node_modules`, `dist`, caches). Git's operations stay git's: `git rm`, `git clean`, `git worktree remove`, deleting a branch — the door refuses `.git` and a worktree and says which command to use.

The answers:
- `moved` — done.
- `pending` — the owner decides. Never delete it another way and do not ask again; `GET /api/trash/requests/<id>` with your bearer says what came of it.
- 403 — it names what is never trashed. Tell the owner; never work around it.

Never `mv` into `~/.silos/trash`: it is closed on purpose, and that refusal means «use the door».

# Silos automations — triggers, command runs, limits

The reference behind the briefing's scheduling rule. An automation is proposed with `POST /api/proposals` (the recipe is in the rule itself); this is what its `input` may say.

An automation is for work that is scheduled, recurring or fired by a trigger. Run-once work that must outlive your turn is not one: run it as one background shell in your conversation (Bash `run_in_background`, steps chained with `&&`, resumable) — you are woken when it ends. Never propose a `once` in the past to «run now».

## Trigger kinds

- `{"kind":"cron","expr":"<5-field cron>"}`
- `{"kind":"once","at":"<ISO>"}`
- `{"kind":"files","glob":"<pattern>"}` (fires on file changes; optional `"folder"` — your own folder when left out)
- `{"kind":"webhook"}` (optional `"secret"` — when left out Silos makes one and shows it once, as `generatedSecret` in the answer)
- `{"kind":"conversation","when":"finished"|"needs_you"}`

## Options

Optional: `"thread":{"mode":"keep"}` to run every time in one persistent conversation, `"approval":true` to require the owner's OK before each run, `"maxRunsPerDay":N`.

## A command run

A script with no judgment (a command) is proposed the same way, with a `run`:

`"input":{"name":"<short name>","agentId":"'"$SILOS_AGENT_ID"'","prompt":"<what you are asked if it fails>","trigger":{"kind":"cron","expr":"0 */2 * * *"},"run":{"kind":"command","argv":["<absolute path>","<arg>"],"cwd":"<absolute dir>","onFailure":"inbox"|"agent","okCodes":[0]}}`

`onFailure:"agent"` hands a failure to a turn of yours with the log's tail. `"timeoutMs"` is optional: a number of ms (1000 or more, no ceiling) or `"none"`; left out, the command follows its place — no time limit for work the owner set up, 30 min for your own recurring work. Silos sets defaults, never ceilings. A command runs with no conversation: it never claims or releases a task (its run's outcome is its record). The owner sees the whole command on its card and approves it there — or approves it and runs it at once.

## Limits

Withdraw your own with `POST /api/proposals/<id>/dismiss` and `{"turn":"$SILOS_TURN"}`. At most 3 of your suggestions wait for the owner at once. When the owner trusts your proposals, they do not wait: the answer carries `applied` and the automation (or skill) is already in place — a `once` already past runs now.

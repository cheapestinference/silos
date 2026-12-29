#!/bin/sh
# UserPromptSubmit hook of an agent's Silos console (wired at launch by
# server/src/harnesses/claude-code/console.ts, never in the operator's
# settings.json): prints the messages that reached the agent's inbox since
# its last prompt — a hook's stdout joins the turn's context. A message used
# to wait for the agent's next conversation; a console lives for days.
#
# Same never-break-claude contract as session-start.sh: no identity, no
# python3, Silos down or nothing new — it prints nothing and exits 0.
[ -n "$SILOS_AGENT_ID" ] && [ -n "$SILOS_AGENT_TOKEN" ] || exit 0
dir=$(dirname "$0")
# python3 that really runs (see session-start.sh: the macOS stub opens an
# install dialog instead of running anything)
has_python3() {
  command -v python3 >/dev/null 2>&1 || return 1
  [ "$(uname -s 2>/dev/null)" = Darwin ] || return 0
  [ "$(command -v python3)" = /usr/bin/python3 ] || return 0
  xcode-select -p >/dev/null 2>&1
}
has_python3 || exit 0
python3 "$dir/inbox.py" --new 2>/dev/null
exit 0

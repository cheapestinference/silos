#!/usr/bin/env bash
# Regenerate the generated section of DIFF.md: the unified diff between the
# upstream superpowers v7.0.2 skills/ tree and this fork's skills/ tree.
#
# Rename-aware: upstream skills/<x> is compared to fork skills/sp-<x>.
# Skills dropped from the fork, and files removed from kept skills, are
# listed (with their upstream line counts), not inlined as deletions.
#
# Usage: make-diff.sh [UPSTREAM_DIR]
#   UPSTREAM_DIR defaults to ../.upstream/superpowers-v7.0.2 (beside this
#   folder). Everything after the BEGIN marker in DIFF.md is replaced;
#   without DIFF.md the section goes to stdout.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
up=${1:-"$here/../.upstream/superpowers-v7.0.2"}
up=$(cd "$up" && pwd)
fork="$here/silos-superpowers"
marker='<!-- BEGIN GENERATED DIFF (make-diff.sh) -->'

kept="brainstorming writing-plans executing-plans subagent-driven-development
requesting-code-review receiving-code-review test-driven-development
systematic-debugging verification-before-completion
finishing-a-development-branch"

section() {
  echo "$marker"
  echo
  echo "## Generated diff"
  echo
  echo "Upstream \`skills/<x>\` (\`a/\`) against fork \`skills/sp-<x>\` (\`b/\`)."
  echo
  echo "### Skills dropped (not inlined)"
  echo
  for d in "$up"/skills/*/; do
    x=$(basename "$d")
    [ -d "$fork/skills/sp-$x" ] && continue
    n=$(find "$d" -type f | wc -l | tr -d ' ')
    l=$(find "$d" -type f -exec cat {} + | wc -l | tr -d ' ')
    echo "- \`skills/$x/\` — $n files, $l lines"
  done
  echo "- \`hooks/\` — the using-superpowers session bootstrap (the fork ships no hooks)"
  echo
  echo "### Files removed from kept skills (not inlined)"
  echo
  for x in $kept; do
    (cd "$up/skills/$x" && find . -type f | sort) | while read -r f; do
      f=${f#./}
      [ -e "$fork/skills/sp-$x/$f" ] && continue
      echo "- \`skills/$x/$f\` — $(wc -l < "$up/skills/$x/$f" | tr -d ' ') lines"
    done
  done
  echo
  echo "### Unified diff"
  echo
  echo '```diff'
  for x in $kept; do
    { (cd "$up/skills/$x" && find . -type f); (cd "$fork/skills/sp-$x" && find . -type f); } \
      | sed 's|^\./||' | sort -u | while read -r f; do
      a="$up/skills/$x/$f"; b="$fork/skills/sp-$x/$f"
      [ -e "$b" ] || continue            # removed: listed above
      [ -e "$a" ] || a=/dev/null         # added in the fork
      diff -u --label "a/skills/$x/$f" --label "b/skills/sp-$x/$f" "$a" "$b" || true
    done
  done
  echo '```'
}

if [ -f "$here/DIFF.md" ]; then
  tmp=$(mktemp)
  if grep -qF "$marker" "$here/DIFF.md"; then
    sed "/$(printf '%s' "$marker" | sed 's/[][\/.*^$]/\\&/g')/,\$d" "$here/DIFF.md" > "$tmp"
  else
    cat "$here/DIFF.md" > "$tmp"
    echo >> "$tmp"
  fi
  section >> "$tmp"
  mv "$tmp" "$here/DIFF.md"
  echo "updated $here/DIFF.md"
else
  section
fi

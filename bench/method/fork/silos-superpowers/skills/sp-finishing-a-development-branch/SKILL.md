---
name: sp-finishing-a-development-branch
description: Use when implementation is complete, all tests pass, and you need to decide how to integrate the work
---

# Finishing a Development Branch

## Overview

**Core principle:** Verify tests → Detect environment → Read the policy → Execute it → Clean up.

## Step 1: Verify Tests

Run the project's full test suite (`npm test` / `cargo test` / `pytest` / `go test ./...`).

**If tests fail**, report the failures and stop — the disposition comes after a green suite:

```
Tests failing (<N> failures). Must fix before completing:

[Show failures]
```

**If tests pass:** continue to Step 2.

## Step 2: Detect Environment

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
# Capture now, while still inside the workspace — Step 5 changes directory
# before cleanup (Step 6) needs this value
WORKTREE_PATH=$(git rev-parse --show-toplevel)
```

This determines which dispositions apply and how cleanup works:

| State                                  | Dispositions                    | Cleanup                             |
| -------------------------------------- | ------------------------------- | ----------------------------------- |
| `GIT_DIR == GIT_COMMON` (normal repo)  | All 3 options                   | No worktree to clean up             |
| `GIT_DIR != GIT_COMMON`, named branch  | All 3 options                   | Provenance-based (see Step 6)       |
| `GIT_DIR != GIT_COMMON`, detached HEAD | Options 2 and 3 only (no merge) | Externally managed — leave in place |

## Step 3: Determine Base Branch

The base branch is whatever this work forked from — usually named in the
plan's first note, the plan, or the branch's upstream. If it is not
already named, take it from the merge-base: the candidate branch whose
`git merge-base <candidate> HEAD` is the nearest fork point. Note on the
task which branch and which merge-base commit you took: merging into the
wrong base is expensive to undo.

## Step 4: Read the Disposition

The disposition comes from the project's stated policy — its CLAUDE.md,
AGENTS.md, CONTRIBUTING, or the plan's first note: Option 1 (merge
locally), Option 2 (push and create a PR) or Option 3 (keep the branch).
On a detached HEAD, Option 1 is never the disposition.

**Without a stated policy:** Option 1 — merge locally into the base
branch, do not push: the task ends at the merge (team-plan). On a detached
HEAD, where Option 1 never applies, Option 3: keep it, do not push.

There is no menu and no wait. When the disposition is carried out, release
the task `done` (team-plan, «Releasing a task») with the evidence: the
branch, its head commit sha, and the test totals from Step 1.

## Step 5: Execute the Disposition

### Option 1: Merge Locally

```bash
# Get main repo root for CWD safety
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"

# Merge first — verify success before removing anything
git checkout <base-branch>
git pull
git merge <feature-branch>

# Verify tests on merged result
<test command>
```

If tests fail on the merged result: stop, leave the worktree and branch in
place, and investigate — nothing has been pushed, so the merge is local
and recoverable.

Once the merged result is green: clean up the worktree (Step 6), then
delete the branch:

```bash
git branch -d <feature-branch>
```

### Option 2: Push and Create PR

```bash
git push -u origin <feature-branch>
# From a detached HEAD, name the new branch on the remote:
# git push origin HEAD:refs/heads/<new-branch>
```

Then create the pull/merge request against <base-branch> with the forge's
tooling — its CLI if one is available, or the creation URL most forges
print when you push — following the repo's PR template and conventions if
present, and note the URL on the task.

Keep the worktree — the owner iterates on PR feedback there.

### Option 3: Keep As-Is

Report: "Keeping branch <name>. Worktree preserved at <path>."

## Step 6: Cleanup Workspace

**Runs only for Option 1, a merge the policy asked for.** Options 2 and 3
always preserve the worktree. Option 1 has already changed directory to the
main repo root — worktree removal must run from outside the worktree —
and uses the `GIT_DIR`/`GIT_COMMON`/`WORKTREE_PATH` values captured in
Step 2, from before that directory change.

**If `GIT_DIR == GIT_COMMON`:** Normal repo, no worktree to clean up. Done.

**If `WORKTREE_PATH` is under `.worktrees/` or `worktrees/`:** Superpowers
created this worktree — we own cleanup:

```bash
git worktree remove "$WORKTREE_PATH"
git worktree prune  # Self-healing: clean up any stale registrations
```

**If removal is refused** (`contains modified or untracked files`): the
worktree holds files that exist nowhere else — uncommitted plans, notes,
or scratch work. Never `--force`. Leave the worktree in place and note on
the task what is at stake:

```bash
git -C "$WORKTREE_PATH" status --porcelain -uall
```

The merge stands; the worktree stays until the owner decides about those
files.

**Otherwise:** The host environment owns this workspace — leave it in
place. If your platform provides a workspace-exit tool, use it.

## Quick Reference

| Option                  | Merge | Push | Keep Worktree | Cleanup Branch |
| ----------------------- | ----- | ---- | ------------- | -------------- |
| 1. Merge locally        | yes   | -    | -             | yes            |
| 2. Create PR            | -     | yes  | yes           | -              |
| 3. Keep as-is (default) | -     | -    | yes           | -              |

## Common Rationalizations

| Excuse                                                      | Reality                                                                                                                          |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| "Tests passed earlier this session"                         | Run the suite on the tree you are about to integrate. A green run only proves the tree it ran on.                                |
| "They obviously want it merged"                             | Integration follows the project's stated policy. Without one, keep the branch.                                                   |
| "The PR is up, so the worktree is clutter now"              | PR feedback gets fixed in that worktree. It stays until the work lands.                                                          |
| "This other worktree looks stale — I'll clean it too"       | Clean up only worktrees under `.worktrees/` or `worktrees/`. Everything else belongs to the host.                                |
| "Removal refused — `--force` is just finishing the cleanup" | The refusal means files exist only in that worktree. `--force` destroys them permanently. Leave the worktree and note the files. |
| "The merged-result failure is probably flaky"               | A failing merged result stops everything. Branch and worktree stay put while you investigate.                                    |
| "The base branch is obviously main"                         | Take the fork point from the merge-base and note it. Merging into the wrong base is expensive to undo.                           |
| "The push was rejected — force-push will fix it"            | A rejected push means the remote moved. Investigate; force-push only on the owner's explicit request.                            |

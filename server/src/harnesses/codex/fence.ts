// harnesses/codex/fence — the territory fence (territory.ts fenceFor,
// written as Claude Code deny rules) as a Codex permission profile.
//
// Codex runs the model's commands inside its own sandbox (Linux: bubblewrap
// + seccomp; its docs, «permissions»). A named profile says, per path or
// glob, `"read"`, `"write"` or `"deny"`; `"deny"` closes reads too (verified
// on 0.180.0: `cat` and `ls` of a denied folder answer «Permission denied»,
// a write outside the workspace «Read-only file system», for a real turn's
// commands). So:
// - `Read(pattern)`           → `pattern = "deny"`
// - `Edit(pattern)` / `Write` → `pattern = "read"` (unless already denied).
//   Codex takes `"read"` on an exact path or a folder only («filesystem glob
//   path … only supports `deny` access»), so a GLOB closed to Edit is:
//   nothing where the profile gives no write anyway (outside the workspace
//   and what the launch opens), and `"deny"` inside it — closed to reads
//   too, never left writable.
// - `Bash(pattern)`           → nothing: the sandbox knows paths, not
//   commands. What a command could reach is closed by the path rules, which
//   hold however the command spells the path; the report says so.
// - a rule under `/proc` → nothing: the sandbox mounts a procfs of its own,
//   where only its own processes exist (verified: four pids), and Codex
//   refuses the rule outright («cannot enforce sandbox deny-read path …
//   with a fresh procfs»). Another process's environ is not there to read.
//
// A deny on a glob is resolved by Codex when each command starts: it lists
// what matches then, so a file made later is not covered, and a folder it
// cannot list under the glob fails the launch — closed, never open.
//
// The profile rides the launch as `-c` values (launch.ts): nothing is
// written in the operator's `$CODEX_HOME`.

import type { FenceOverlay } from '../../territory.js'
import { RULE_RE, TOOL_MAP, type PermissionAction, type PermissionConfig } from '../fence-rules.js'
import { codexHome } from './paths.js'

export type CodexAccess = 'read' | 'write' | 'deny'
export interface CodexFence {
  /** path or glob → access, in the profile's own form */
  filesystem: Record<string, CodexAccess>
  /** the Bash rules the sandbox cannot express */
  bash: string[]
}

/** What a Codex launch denies to Edit on top of the overlay
 *  (Harness.extraDenies): Codex's own home — config, hooks, logins — and the
 *  project's `.codex/`, which Codex loads config and hooks from. */
export function codexExtraDenies(folder: string, home: string): string[] {
  const f = folder.replace(/\/+$/, '') || '/'
  return [`${codexHome(home).replace(/\/+$/, '')}/**`, `${f}/.codex/**`]
}

/** A Claude path pattern in Codex's form: `//abs` is Claude's absolute
 *  path; a folder's `/**` is the folder itself (a rule on a folder covers
 *  what is under it). `null`: not an absolute path — nothing Codex can pin. */
export function codexPath(pattern: string): string | null {
  const p = pattern.replace(/^\/\//, '/').replace(/\/\*\*$/, '')
  return p.startsWith('/') && p !== '/' ? p : null
}

const GLOB_RE = /[*?[\]{}]/
const under = (p: string, root: string): boolean => {
  const r = root.replace(/\/+$/, '')
  return p === r || p.startsWith(`${r}/`)
}

/** `writable`: what the launch opens for writing besides the workspace
 *  (launch.ts) — with the temp folders, where a glob closed to Edit must deny. */
export function codexFence(fence: FenceOverlay, opts: { worktree: string; home: string; writable?: string[] }): CodexFence {
  const out: CodexFence = { filesystem: {}, bash: [] }
  const roots = [opts.worktree, ...(opts.writable ?? []), ...fence.permissions.additionalDirectories, '/tmp', '/var/tmp', process.env.TMPDIR ?? ''].filter(
    (r) => r.startsWith('/'),
  )
  const close = (pattern: string, asked: 'read' | 'deny'): void => {
    const p = codexPath(pattern)
    if (p === null || /^\/proc[^/]*(\/|$)/.test(p)) return
    let access = asked
    if (asked === 'read' && GLOB_RE.test(p)) {
      // the part before the first wildcard says where the glob can match
      const fixed = p.slice(0, p.search(GLOB_RE)).replace(/\/[^/]*$/, '') || '/'
      if (!roots.some((r) => under(fixed, r) || under(r, fixed))) return
      access = 'deny'
    }
    if (access === 'deny' || out.filesystem[p] !== 'deny') out.filesystem[p] = access
  }
  for (const rule of fence.permissions.deny) {
    const m = RULE_RE.exec(rule)
    const tool = m?.[1],
      arg = m?.[2]
    const kind = tool !== undefined && Object.hasOwn(TOOL_MAP, tool) ? TOOL_MAP[tool] : undefined
    if (!kind || !arg) continue
    if (kind === 'bash') {
      if (!out.bash.includes(arg)) out.bash.push(arg)
    } else close(arg, kind === 'read' ? 'deny' : 'read')
  }
  for (const p of codexExtraDenies(opts.worktree, opts.home)) close(p, 'read')
  return out
}

/** The same fence as the report Settings › Territory reads
 *  (Harness.fencePermission). The Bash rules are absent on purpose: the
 *  sandbox does not enforce them, and a report never claims what it does not. */
export function codexFencePermission(fence: FenceOverlay, opts: { worktree: string; home: string }): PermissionConfig {
  const f = codexFence(fence, opts)
  const of = (access: CodexAccess[]): Record<string, PermissionAction> =>
    Object.fromEntries(
      Object.entries(f.filesystem)
        .filter(([, a]) => access.includes(a))
        .map(([p]) => [p, 'deny' as const]),
    )
  return { read: of(['deny']), edit: of(['deny', 'read']) }
}

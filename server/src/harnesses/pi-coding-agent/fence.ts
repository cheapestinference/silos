// harnesses/pi-coding-agent/fence — the territory fence (territory.ts
// fenceFor, written as Claude Code deny rules) in the form Silos' Pi
// extension enforces (extension.ts).
//
// Pi has no permission system of its own (its docs, security.md: «Pi's
// tools and extensions run with the permissions of the Pi process»). What it
// has is the `tool_call` event: an extension that answers `{ block: true }`
// stops the call (verified on 1.11.0: the tool result is an error carrying
// the reason). So the fence here is a list of path patterns per kind that
// the extension checks on each call of Pi's four tools:
// - `read` → its `path` against the read patterns
// - `edit`, `write` → their `path` against the edit patterns
// - `bash` → the command against the Bash rules (wildcard), and against
//   every denied path it names literally. A shell can reach a file without
//   naming it; no pattern fence closes that, on any engine.

import type { FenceOverlay } from '../../territory.js'
import { RULE_RE, TOOL_MAP, type PermissionAction, type PermissionConfig } from '../fence-rules.js'
import { piAgentDir } from './paths.js'

export interface PiFence {
  read: string[]
  edit: string[]
  bash: string[]
}

/** What a Pi launch denies to Edit on top of the overlay (Harness.extraDenies):
 *  Pi's own agent directory — settings, extensions, logins: what
 *  `~/.claude/settings.json` is to a Claude agent — and the project's `.pi/`,
 *  which Pi loads extensions from. */
export function piExtraDenies(folder: string, home: string): string[] {
  const f = folder.replace(/\/+$/, '') || '/'
  return [`${piAgentDir(home).replace(/\/+$/, '')}/**`, `${f}/.pi/**`]
}

export function piFence(fence: FenceOverlay, opts: { worktree: string; home: string }): PiFence {
  const out: PiFence = { read: [], edit: [], bash: [] }
  for (const rule of fence.permissions.deny) {
    const m = RULE_RE.exec(rule)
    const tool = m?.[1],
      arg = m?.[2]
    const kind = tool !== undefined && Object.hasOwn(TOOL_MAP, tool) ? TOOL_MAP[tool] : undefined
    if (!kind || !arg) continue
    // `//abs` is Claude's absolute-path form: one slash off gives `/abs`
    const pattern = kind === 'bash' ? arg : arg.replace(/^\/\//, '/')
    if (!out[kind].includes(pattern)) out[kind].push(pattern)
  }
  for (const p of piExtraDenies(opts.worktree, opts.home)) if (!out.edit.includes(p)) out.edit.push(p)
  return out
}

/** The same fence as the report Settings › Territory reads (Harness.fencePermission). */
export function piFencePermission(fence: FenceOverlay, opts: { worktree: string; home: string }): PermissionConfig {
  const f = piFence(fence, opts)
  const deny = (patterns: string[]): Record<string, PermissionAction> => Object.fromEntries(patterns.map((p) => [p, 'deny' as const]))
  return { read: deny(f.read), edit: deny(f.edit), bash: deny(f.bash) }
}

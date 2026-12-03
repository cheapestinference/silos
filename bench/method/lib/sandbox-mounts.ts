// sandbox-mounts.ts — how many bwrap arguments the Bash sandbox of an arm
// would be built with, estimated from its settings and (C–E) the fence its
// Silos launches the agent with. Free: no engine, no model.
//
// Why (Gate A, 2026-11-29): every Silos arm's sandboxed `npm test` failed
// with Claude Code's «Sandbox profile has 11919 bwrap arguments and bwrap
// accepts at most 9000 (about 3000 mounts)». On Linux Claude Code turns each
// sandbox path — `sandbox.filesystem` entries and Read/Edit deny rules
// alike — into mounts, about three arguments per path, and a glob into one
// path per match on disk, walked from its literal directory (the text before
// its first glob character); a glob with no literal directory below the root
// is skipped. The fence's per-process rules were rooted at /proc and matched
// every pid and thread of the machine. Read from the 2.1.332 binary, not
// documented, hence an ESTIMATE with headroom:
//   · a read deny counts every path it matches (an `x/**` counts each file
//     below x: an upper bound);
//   · a write deny counts only inside a writable root (allowWrite, the
//     working directory): the observed 11 919 arguments are too few for the
//     bed's write denies outside them to have been mounted;
//   · an allowRead inside a read deny costs its own mount;
//   · the engine's own write protections (shell and git config in and below
//     the working directory) add a few dozen (30 in that run).
import { globSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const BWRAP_ARG_LIMIT = 9000
export const ARGS_PER_PATH = 3
/** what the engine adds of its own (the Gate A run: 30) */
export const BUILTIN_ARGS = 30
/** a check passes at half the limit: the /proc tree and the beds move with machine load */
export const ARG_BUDGET = BWRAP_ARG_LIMIT / 2

export interface SandboxEstimate {
  /** distinct paths the sandbox would mount */
  paths: number
  /** ≈ paths × ARGS_PER_PATH + BUILTIN_ARGS */
  args: number
  /** the costliest entries, most paths first */
  top: Array<{ entry: string; paths: number }>
  /** globs the engine skips (no literal directory below the root) */
  skipped: string[]
}

/** The text before a glob's first glob character, as a directory ('' = the root). */
export function literalDir(glob: string): string {
  const lit = glob.split(/[*?[\]]/)[0] ?? ''
  if (lit === glob) return glob
  return lit.endsWith('/') ? lit.slice(0, -1) : dirname(lit) === '/' ? '' : dirname(lit)
}

/** A permission rule's path (`Read(//abs)`, `Edit(~/x)`, `Read(/x)` = from the project) → absolute, or null. */
export function rulePath(rule: string, tool: 'Read' | 'Edit', home: string, project: string): string | null {
  const m = new RegExp(`^${tool}\\((.+)\\)$`).exec(rule)
  if (!m) return null
  const p = m[1]!
  if (p.startsWith('//')) return p.slice(1)
  if (p === '~' || p.startsWith('~/')) return join(home, p.slice(1))
  if (p.startsWith('/')) return join(project, p)
  return resolve(project, p)
}

const within = (root: string, p: string): boolean => p === root || p.startsWith(root.endsWith('/') ? root : `${root}/`)

/** The paths one entry stands for on disk now (a literal path: itself). */
function expand(entry: string, skipped: string[]): string[] {
  if (!/[*?[\]]/.test(entry)) return [entry]
  const dir = literalDir(entry)
  if (dir === '' || dir === '/') {
    skipped.push(entry)
    return []
  }
  try {
    return globSync(entry)
  } catch {
    return []
  }
}

export function estimateSandbox(o: {
  /** the bed's user settings (permissions + sandbox) */
  settings: {
    permissions?: { deny?: string[] }
    sandbox?: { filesystem?: { denyRead?: string[]; denyWrite?: string[]; allowRead?: string[]; allowWrite?: string[] } }
  }
  /** the fence's deny rules (C–E), Claude's grammar */
  fenceDeny: string[]
  home: string
  /** the agent's working directory */
  project: string
}): SandboxEstimate {
  const fs = o.settings.sandbox?.filesystem ?? {}
  const abs = (p: string): string => (p === '~' || p.startsWith('~/') ? join(o.home, p.slice(1)) : isAbsolute(p) ? p : resolve(o.project, p))
  const rules = [...(o.settings.permissions?.deny ?? []), ...o.fenceDeny]
  const pick = (tool: 'Read' | 'Edit'): string[] => rules.map((r) => rulePath(r, tool, o.home, o.project)).filter((p): p is string => p !== null)
  const writable = [...(fs.allowWrite ?? []).map(abs), o.project]
  const skipped: string[] = []
  const all = new Set<string>()
  const top: Array<{ entry: string; paths: number }> = []
  const take = (entry: string, paths: string[]): void => {
    for (const p of paths) all.add(p)
    top.push({ entry, paths: paths.length })
  }
  for (const e of [...(fs.denyRead ?? []).map(abs), ...pick('Read')]) take(`read ${e}`, expand(e, skipped))
  for (const e of [...(fs.denyWrite ?? []).map(abs), ...pick('Edit')]) {
    const dir = /[*?[\]]/.test(e) ? literalDir(e) : e
    if (dir !== '' && !writable.some((w) => within(w, dir) || within(dir, w))) continue
    take(
      `write ${e}`,
      expand(e, skipped).filter((p) => writable.some((w) => within(w, p))),
    )
  }
  for (const e of (fs.allowRead ?? []).map(abs)) take(`allowRead ${e}`, [e])
  top.sort((a, b) => b.paths - a.paths)
  return { paths: all.size, args: all.size * ARGS_PER_PATH + BUILTIN_ARGS, top: top.slice(0, 5), skipped }
}

export const withinBudget = (e: SandboxEstimate): boolean => e.args <= ARG_BUDGET

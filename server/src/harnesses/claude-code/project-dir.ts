// harnesses/claude-code/project-dir.ts — the name Claude Code gives a
// folder's store under `<config dir>/projects/` (and its scratch space under
// `<tmp>/claude-<uid>/`): every character outside [A-Za-z0-9] becomes '-';
// when that name is longer than 200 characters, the engine keeps the first
// 200 and appends '-' and the base-36 absolute value of a 32-bit
// `h = h * 31 + charCode` hash of the original path. Read off the engine's
// real folders (a 207-character name ends `-jf44j1`). The name is lossy —
// `/home/user/acme/web` and `/home/user/acme-web` share one — so it is only
// ever compared, never turned back into a path.

/** How many characters of the munged path a name keeps before its hash. */
export const PROJECT_DIR_MAX = 200

const munge = (path: string): string => path.replace(/[^A-Za-z0-9]/g, '-')

/** Claude Code's store name for a conversation started in `cwd`. */
export function projectDirName(cwd: string): string {
  const s = munge(cwd)
  if (s.length <= PROJECT_DIR_MAX) return s
  let h = 0
  for (let i = 0; i < cwd.length; i++) h = (Math.imul(h, 31) + cwd.charCodeAt(i)) | 0
  return `${s.slice(0, PROJECT_DIR_MAX)}-${Math.abs(h).toString(36)}`
}

/** Is `name` the store of `cwd` itself or of a path under it (a subfolder, a
 *  worktree beside it)? A name past 200 characters keeps only its first 200,
 *  so a long path's own and its subpaths' stores are matched on those. */
export function projectDirWithin(name: string, cwd: string): boolean {
  const s = munge(cwd)
  if (name === s || name.startsWith(`${s}-`)) return true
  if (name === projectDirName(cwd)) return true
  return s.length >= PROJECT_DIR_MAX && name.length > PROJECT_DIR_MAX && name.startsWith(`${s.slice(0, PROJECT_DIR_MAX)}-`)
}

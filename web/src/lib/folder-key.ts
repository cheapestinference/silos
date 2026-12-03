// folder-key.ts — the name a session's folder carries (SessionView.folder).

// Claude Code's own name for a folder under ~/.claude/projects: every
// character outside [A-Za-z0-9] becomes '-' (/home/u/x → -home-u-x); past
// 200 characters, the first 200 plus '-' and the base-36 absolute value of
// a 32-bit `h * 31 + char` hash of the path (the server's
// harnesses/claude-code/project-dir.ts). Lossy on purpose — lib/home's
// resolver only ever maps it BACK onto a folder Silos already knows,
// never invents one.
export function mungeFolder(path: string): string {
  const s = path.replace(/[^A-Za-z0-9]/g, '-')
  if (s.length <= 200) return s
  let h = 0
  for (let i = 0; i < path.length; i++) h = (Math.imul(h, 31) + path.charCodeAt(i)) | 0
  return `${s.slice(0, 200)}-${Math.abs(h).toString(36)}`
}

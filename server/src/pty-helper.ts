// pty-helper.ts — node-pty's spawn-helper must be executable on macOS.
//
// On macOS node-pty starts every terminal through a small binary of its own,
// `spawn-helper` (prebuilds/darwin-<arch>/, or build/Release/ when built
// from source). The npm tarball of node-pty 1.x ships it WITHOUT the exec
// bit (seen on disk: -rw-rw-r--), so on a Mac every console — the real
// console, the login terminal, the shell — died with «posix_spawnp failed»
// while node-pty itself loaded fine. Linux never runs the helper, which is
// why it never showed here.
//
// The fix is the dependency's own file, never the engine's: at boot (and in
// `silos doctor`) every helper found is given u+x/g+x/o+x when it lacks it.
// A helper Silos may not chmod (a global install owned by root) is reported
// with the command that fixes it — never a crash.
import { chmodSync, existsSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/** node-pty's package folder, or null when it cannot be resolved. */
export function ptyPackageDir(): string | null {
  try {
    return dirname(createRequire(import.meta.url).resolve('node-pty/package.json'))
  } catch {
    return null
  }
}

/** Every spawn-helper the package holds for macOS. */
export function ptyHelpers(ptyDir: string): string[] {
  const out: string[] = []
  const built = join(ptyDir, 'build', 'Release', 'spawn-helper')
  if (existsSync(built)) out.push(built)
  let arches: string[] = []
  try {
    arches = readdirSync(join(ptyDir, 'prebuilds')).filter((d) => d.startsWith('darwin-'))
  } catch {
    /* no prebuilds */
  }
  for (const a of arches) {
    const p = join(ptyDir, 'prebuilds', a, 'spawn-helper')
    if (existsSync(p)) out.push(p)
  }
  return out
}

export interface HelperRepair {
  /** helpers that were not executable and now are */
  fixed: string[]
  /** helpers that are not executable and could not be made so */
  refused: Array<{ path: string; error: string }>
}

/** Make every macOS spawn-helper executable. Off macOS nothing is touched. */
export function ensurePtyHelpersExecutable(o: { platform?: NodeJS.Platform; ptyDir?: string | null } = {}): HelperRepair {
  const out: HelperRepair = { fixed: [], refused: [] }
  if ((o.platform ?? process.platform) !== 'darwin') return out
  const dir = o.ptyDir === undefined ? ptyPackageDir() : o.ptyDir
  if (dir === null) return out
  for (const p of ptyHelpers(dir)) {
    let mode: number
    try {
      mode = statSync(p).mode
    } catch {
      continue
    }
    if ((mode & 0o111) === 0o111) continue
    try {
      chmodSync(p, mode | 0o111)
      out.fixed.push(p)
    } catch (err) {
      out.refused.push({ path: p, error: (err as NodeJS.ErrnoException).code ?? String(err) })
    }
  }
  return out
}

/** The command that fixes a refused helper by hand. */
export const helperFix = (paths: readonly string[]): string => `chmod +x ${paths.map((p) => `'${p}'`).join(' ')}`

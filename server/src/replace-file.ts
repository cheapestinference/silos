// replace-file.ts — the ONE atomic replace: write a fresh temp file beside
// the target, then rename it over (a crash never leaves a half-written file;
// a reader sees the old bytes or the new ones). Every whole-file rewrite in
// the server goes through here, but for safe-file.ts writeContained — the
// same replace inside a pinned directory, for folders an agent can reshape.
//
// A rename swaps the FILE, so whatever the old one was besides its bytes is
// lost unless it is put on the new one. Two kinds of target:
//   replaceFile     a file somebody else owns too (a project file, an engine's
//                   settings): an existing one keeps its permissions (and its
//                   owner, where the process may set it) — a 0755 script stays
//                   executable, a 0600 file stays private; a new one gets
//                   `newMode`, the owner's alone unless the caller says
//                   otherwise. A link at the path is written THROUGH: the real
//                   file is replaced, the link stays a link. A caller with a
//                   containment rule judges the real path (realTarget) first.
//   replaceOwnFile  a record of Silos' own (the data dir): always `mode`
//                   (0600), whatever was there; a link at the name is not
//                   Silos' — it is replaced, never written through.
import { chownSync, chmodSync, lstatSync, readlinkSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync, type Stats } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'

/** The file a path really names: links followed, a dangling one to the place
 *  it points at; the path itself when nothing is there. */
export function realTarget(path: string): string {
  let at = path
  for (let hops = 0; hops < 40; hops++) {
    try {
      return realpathSync(at)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    try {
      if (!lstatSync(at).isSymbolicLink()) return at
      at = resolve(realpathSync(dirname(at)), readlinkSync(at))
    } catch {
      return at
    } // nothing there: it is created at this path
  }
  throw new Error(`${path}: too many links`)
}

// dotted and ending in .tmp: the watchers, the walkers and the seal's
// regimes all skip that shape; random, so two writers never share one
const tempFor = (real: string): string => join(dirname(real), `.${basename(real)}.${randomBytes(6).toString('hex')}.tmp`)
const drop = (tmp: string): void => {
  try {
    unlinkSync(tmp)
  } catch {
    /* never made, or gone */
  }
}

export interface ReplaceOptions {
  /** permissions of a file that did not exist (the umask applies). Default 0600. */
  newMode?: number
  /** called with the new bytes on disk, right before the rename: throwing
   *  leaves the target untouched — where a caller checks nobody wrote it meanwhile */
  beforeRename?: () => void
}

export function replaceFile(path: string, data: string | Buffer, opts: ReplaceOptions = {}): void {
  const real = realTarget(path)
  let prior: Stats | null = null
  try {
    prior = statSync(real)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  const tmp = tempFor(real)
  try {
    // never wider than its final mode while it is being written
    writeFileSync(tmp, data, { mode: prior ? 0o600 : (opts.newMode ?? 0o600), flag: 'wx' })
    if (prior) {
      const now = statSync(tmp)
      if (now.uid !== prior.uid || now.gid !== prior.gid) {
        try {
          chownSync(tmp, prior.uid, prior.gid)
        } catch {
          /* not ours to give */
        }
      }
      chmodSync(tmp, prior.mode & 0o777)
    }
    opts.beforeRename?.()
    renameSync(tmp, real)
  } catch (err) {
    drop(tmp)
    throw err
  }
}

export function replaceOwnFile(path: string, data: string | Buffer, mode = 0o600): void {
  const tmp = tempFor(path)
  try {
    writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' })
    chmodSync(tmp, mode)
    renameSync(tmp, path)
  } catch (err) {
    drop(tmp)
    throw err
  }
}

/** replaceOwnFile for a file large enough to hold the event loop. */
export async function replaceOwnFileAsync(path: string, data: string | Buffer, mode = 0o600): Promise<void> {
  const tmp = tempFor(path)
  try {
    await writeFile(tmp, data, { mode, flag: 'wx' })
    await rename(tmp, path)
  } catch (err) {
    drop(tmp)
    throw err
  }
}

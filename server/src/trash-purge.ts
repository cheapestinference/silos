// trash-purge.ts — the trash empties itself after 30
// days. Invariant 3 still holds for every DELETE the owner
// makes: it moves to ~/.silos/trash, never rm. This is the second step the
// owner chose: what has sat in the trash longer than the window is gone.
//
// "Since when is it in the trash" = the entry's ctime: trashing is a rename,
// which stamps ctime and keeps mtime (mtime still says when the transcript
// was last written, which is not the question). Entries are the top level
// of trash/<folder>/ — a transcript `<id>.jsonl` and its `<id>/` sidecar
// dir, each judged on its own stamp (both renamed in the same instant).
// A folder left empty is removed too. Nothing outside the trash dir is
// ever touched; a failure on one entry never stops the rest.
//
// An entry goes whole or stays whole. Before anything of it is removed it
// leaves its place in ONE rename, to trash/.purging/<16 hex>: that is the
// mark that its purge started. Everything that lists or restores looks at
// the place it left, so what is half removed is never offered back. Then:
//   - removed; a directory without its owner's write bit (0555) gets it first;
//   - cut by a crash → the next pass finishes it, whatever its age;
//   - refused by the disk → renamed <16 hex>.failed, reported once and never
//     tried again: the owner removes it by hand.
// Both kinds the disk refused are what trashLeftovers answers: Needs you says
// their paths until they are gone (inbox.ts trashLeftoversRow).
// An entry that cannot even leave its place is untouched and still
// restorable; each pass tries again, and says so once per server run.
import { randomBytes } from 'node:crypto'
import { chmodSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, rmdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

export const TRASH_KEEP_MS = 30 * 24 * 3600_000
export const TRASH_PURGE_INTERVAL_MS = 6 * 3600_000
/** Where an entry whose purge started is, inside the trash. */
export const TRASH_PURGING = '.purging'
const FAILED = '.failed'

/** The disk's removal — a test injects a refusal here. Never changed in production. */
export const purgeOps = { rm: (p: string): void => rmSync(p, { recursive: true, force: true }) }

/** entries the disk refused that carry no mark of their own: unable to leave
 *  their place, or to take the .failed name — each reported once */
const stuck = new Set<string>()

const errno = (e: unknown): string => (e as NodeJS.ErrnoException)?.code ?? (e instanceof Error ? e.message : String(e))

/** The owner's rwx on a real directory; a link is never followed, and a file
 *  is left alone (a hard link's mode is also its other name's). */
function openUp(path: string): boolean {
  const st = lstatSync(path)
  if (!st.isDirectory()) return false
  if ((st.mode & 0o700) !== 0o700) chmodSync(path, (st.mode & 0o7777) | 0o700)
  return true
}

function openUpTree(root: string): void {
  const left = [root]
  while (left.length > 0) {
    const dir = left.pop()!
    try {
      if (!openUp(dir)) continue
      for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) left.push(join(dir, e.name))
    } catch {
      /* not ours to open: the removal says so */
    }
  }
}

/** Removes what already left its place, or marks it failed and reports it. */
function finish(path: string, report: (line: string) => void): boolean {
  try {
    try {
      purgeOps.rm(path)
    } catch {
      openUpTree(path)
      purgeOps.rm(path)
    }
    return true
  } catch (e) {
    let at = path
    try {
      renameSync(path, `${path}${FAILED}`)
      at = `${path}${FAILED}`
    } catch {
      stuck.add(path) /* the next pass tries, and reports, again */
    }
    report(`trash purge: could not remove all of ${at} (${errno(e)}) — it is no longer restorable; remove it by hand`)
    return false
  }
}

export function purgeTrash(
  trashDir: string,
  now = Date.now(),
  keepMs = TRASH_KEEP_MS,
  report: (line: string) => void = (l) => console.warn(l),
): { removed: number } {
  const base = resolve(trashDir)
  const purging = join(base, TRASH_PURGING)
  let removed = 0
  let folders: string[]
  try {
    folders = readdirSync(base)
  } catch {
    return { removed } // no trash yet
  }
  // what a crash cut short
  try {
    if (lstatSync(purging).isDirectory()) {
      for (const name of readdirSync(purging)) if (!name.endsWith(FAILED) && finish(join(purging, name), report)) removed++
    }
  } catch {
    /* nothing was being purged */
  }
  for (const folder of folders) {
    if (folder === TRASH_PURGING) continue
    const dir = join(base, folder)
    let entries: string[]
    try {
      if (!lstatSync(dir).isDirectory()) continue
      entries = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of entries) {
      const path = join(dir, name)
      if (!resolve(path).startsWith(base + sep)) continue // never outside the trash
      const out = join(purging, randomBytes(8).toString('hex'))
      try {
        if (now - lstatSync(path).ctimeMs <= keepMs) continue
        try {
          mkdirSync(purging, { mode: 0o700 })
        } catch (e) {
          if (errno(e) !== 'EEXIST') throw e
        }
        if (!lstatSync(purging).isDirectory()) throw new Error(`${purging} is not a directory`) // a link there leads out
        openUp(path) // a directory changes parent only if it can be written
        renameSync(path, out)
      } catch (e) {
        if (errno(e) !== 'ENOENT' && !stuck.has(path)) {
          stuck.add(path)
          report(`trash purge: ${path} is past its 30 days and could not be removed (${errno(e)}) — it is whole; remove it by hand`)
        }
        continue
      }
      stuck.delete(path)
      if (finish(out, report)) removed++
    }
    try {
      if (readdirSync(dir).length === 0) rmdirSync(dir)
    } catch {
      /* not empty or gone */
    }
  }
  try {
    rmdirSync(purging)
  } catch {
    /* absent, or it holds what failed */
  }
  return { removed }
}

/** What the purge could not remove and is still there: the owner's to remove
 *  by hand. Names only, inside the trash; a link on the way is not followed. */
export function trashLeftovers(trashDir: string): string[] {
  const base = resolve(trashDir)
  const purging = join(base, TRASH_PURGING)
  const isDir = (p: string): boolean => {
    try {
      return lstatSync(p).isDirectory()
    } catch {
      return false
    }
  }
  const isThere = (p: string): boolean => {
    try {
      lstatSync(p)
      return true
    } catch {
      return false
    }
  }
  const out = new Set<string>()
  if (isDir(purging)) {
    try {
      for (const name of readdirSync(purging)) if (/^[0-9a-f]{16}\.failed$/.test(name)) out.add(join(purging, name))
    } catch {
      /* unlistable: the purge's own next pass reports it */
    }
  }
  for (const p of stuck) if (dirname(dirname(p)) === base && isDir(dirname(p)) && isThere(p)) out.add(p)
  return [...out].sort()
}

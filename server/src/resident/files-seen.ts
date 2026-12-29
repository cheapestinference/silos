// resident/files-seen.ts — what each `files` automation's watched paths looked
// like when their changes were last handled: <dataDir>/runs/<id>.files.json.
// Kept across a stop, so what changed meanwhile is told at the next start.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { FilesTrigger } from '../automations-types.js'
import { replaceOwnFile } from '../replace-file.js'

/** Past this many matching paths nothing is kept on disk: the watch works the
 *  same, but what changes while Silos is stopped is not told. */
export const FILES_SEEN_MAX = 20_000

const SUFFIX = '.files.json'

export type Seen = Map<string, string> // path in the folder → its signature

/** What a path looks like: null when it is gone, `?` when it can't be read. */
export function signatureOf(path: string): string | null {
  try {
    const st = statSync(path)
    return `${st.mtimeMs}:${st.size}`
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : '?'
  }
}

export class FilesSeenStore {
  private readonly dir: string
  private tooMany = new Set<string>() // said once each

  constructor(dataDir: string) {
    this.dir = join(dataDir, 'runs')
  }

  private path(id: string): string {
    return join(this.dir, `${id}${SUFFIX}`)
  }

  /** Null: nothing kept for this folder and glob. */
  load(id: string, trig: FilesTrigger): Seen | null {
    try {
      const raw = JSON.parse(readFileSync(this.path(id), 'utf8')) as { folder?: unknown; glob?: unknown; files?: unknown }
      if (raw.folder !== trig.folder || raw.glob !== trig.glob || !Array.isArray(raw.files)) return null
      return new Map(raw.files as [string, string][])
    } catch {
      return null
    }
  }

  save(id: string, trig: FilesTrigger, seen: Seen): void {
    try {
      if (seen.size > FILES_SEEN_MAX) {
        this.drop(id)
        if (!this.tooMany.has(id))
          console.warn(`resident: automation ${id} watches ${seen.size} files (over ${FILES_SEEN_MAX}) — what changes while Silos is stopped will not be told`)
        this.tooMany.add(id)
        return
      }
      mkdirSync(this.dir, { recursive: true })
      replaceOwnFile(this.path(id), JSON.stringify({ folder: trig.folder, glob: trig.glob, files: [...seen] }))
    } catch (err) {
      console.warn(`resident: the watched files of ${id} were not recorded —`, err instanceof Error ? err.message : err)
    }
  }

  drop(id: string): void {
    rmSync(this.path(id), { force: true })
  }

  /** An automation that no longer watches starts afresh if it ever does again. */
  keepOnly(ids: ReadonlySet<string>): void {
    let names: string[]
    try {
      names = readdirSync(this.dir)
    } catch {
      return
    }
    for (const n of names) {
      if (!n.endsWith(SUFFIX) || ids.has(n.slice(0, -SUFFIX.length))) continue
      try {
        rmSync(join(this.dir, n), { force: true })
      } catch {
        /* the next reconcile tries again */
      }
    }
  }
}

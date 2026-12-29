// file-version.ts — an editor's save names the version it was edited from.
// Agents write the same files the owner has open: a save that says nothing
// about what it read would drop whatever an agent wrote in between. Every
// editor read answers the version of the very bytes it served, every save
// sends it back, and a file that moved since is refused (409) with the
// version it holds now — sending THAT one is the owner's «overwrite», judged
// again like any other save.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

export const versionOf = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')

/** The version a save was edited from: null = there was no file; 'unknown' =
 *  the request names none (a tab older than this rule), so it never replaces
 *  a file. */
export type BaseVersion = string | null | 'unknown'

/** The request's `version` field as a BaseVersion; undefined when it is not one. */
export function baseVersionOf(v: unknown): BaseVersion | undefined {
  if (v === undefined) return 'unknown'
  return v === null || typeof v === 'string' ? v : undefined
}

export class FileChangedError extends Error {
  readonly status = 409
  /** `version`: what the file holds now (null = it is gone). */
  constructor(
    message: string,
    readonly version: string | null,
  ) {
    super(message)
    this.name = 'FileChangedError'
  }
}

/** Refuses a save whose base is not what is on disk. A file that already
 *  holds `content` passes: nothing would be lost (a save sent twice). */
export function assertUnchanged(real: string, base: BaseVersion, content: string): void {
  const now = existsSync(real) ? versionOf(readFileSync(real)) : null
  if (now === base || now === versionOf(content)) return
  if (base === 'unknown') {
    if (now === null) return
    throw new FileChangedError(
      'not saved: this tab does not say which version of the file it edited — copy your text, reload Silos and open the file again',
      now,
    )
  }
  if (base === null) throw new FileChangedError('not saved: a file is already there — open it to edit it', now)
  throw new FileChangedError(
    now === null ? 'not saved: the file was removed since you opened it' : 'not saved: the file changed on disk since you opened it',
    now,
  )
}

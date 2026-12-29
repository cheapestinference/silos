// trash-files.ts — the trash door's manifest (t53 R11): one row per thing the
// server moved into <dataDir>/trash/files/<id>/<name>. Written through
// atomicWriteJson (restore-sealed: a hand edit is set aside and Silos' copy
// put back), closed to every agent with a folder, territory on or off
// (territory.ts TRASH_DENIED). Memory is the truth while the server lives.
//
// Two inode pairs, never mixed: `dev, ino` is the ITEM (rewritten to the
// arrival's when a move finds another inode in the trash); `holder` is the
// empty directory Silos makes at the original name while it puts a
// directory back. All as decimal strings (read with `bigint: true`).
//
// A `moved` row whose container is gone (the purge took it out of its place
// before removing anything of it) is dropped at the next read; a restored row is dropped at once. The list the owner sees
// is exactly the `moved` rows whose container exists. `moving` and
// `restoring` rows belong to a move or a restore in flight, or to the boot's
// reconciliation (trash-door.ts) — never dropped by a read.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson, backupCorruptJson } from './json-store.js'

export const TRASH_FILES_JSON = 'trash-files.json'
/** The door's bucket inside the trash (purge-trash judges each container by its own ctime). */
export const TRASH_FILES_BUCKET = 'files'

export type TrashRowState = 'moving' | 'moved' | 'restoring'
export type TrashHow = 'own' | 'approved' | 'desk'

export interface TrashRow {
  id: string
  /** where it was: the canonical path (C) */
  path: string
  /** its last name, the one it keeps inside its container */
  name: string
  type: 'file' | 'dir' | 'link'
  dev: string
  ino: string
  /** the placeholder directory of a directory's restore */
  holder?: { dev: string; ino: string }
  /** the trash holds another inode than the one judged (R7 step 6) */
  changed?: true
  /** the asker's agent id */
  by: string
  /** ISO */
  at: string
  session?: string
  run?: string
  how: TrashHow
  proposal?: string
  reason: string
  state: TrashRowState
}

const ROW_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/

function isRow(v: unknown): v is TrashRow {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  const str = (k: string): boolean => typeof r[k] === 'string'
  return (
    str('id') &&
    ROW_ID.test(r.id as string) &&
    str('path') &&
    (r.path as string).startsWith('/') &&
    str('name') &&
    !(r.name as string).includes('/') &&
    r.name !== '' &&
    r.name !== '.' &&
    r.name !== '..' &&
    (r.type === 'file' || r.type === 'dir' || r.type === 'link') &&
    str('dev') &&
    str('ino') &&
    str('by') &&
    str('at') &&
    (r.how === 'own' || r.how === 'approved' || r.how === 'desk') &&
    str('reason') &&
    (r.state === 'moving' || r.state === 'moved' || r.state === 'restoring') &&
    (r.session === undefined || str('session')) &&
    (r.run === undefined || str('run')) &&
    (r.proposal === undefined || str('proposal')) &&
    (r.holder === undefined ||
      (typeof r.holder === 'object' &&
        r.holder !== null &&
        typeof (r.holder as Record<string, unknown>).dev === 'string' &&
        typeof (r.holder as Record<string, unknown>).ino === 'string'))
  )
}

export class TrashFiles {
  private rows: TrashRow[] = []
  readonly file: string
  readonly trashDir: string

  constructor(readonly dataDir: string) {
    this.file = join(dataDir, TRASH_FILES_JSON)
    this.trashDir = join(dataDir, 'trash')
  }

  load(): void {
    this.rows = []
    if (!existsSync(this.file)) return
    const text = readFileSync(this.file, 'utf8')
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      backupCorruptJson(this.file, text, 'trash-files')
      return
    }
    const list = (raw as { rows?: unknown } | null)?.rows
    if (!Array.isArray(list)) return
    for (const r of list) {
      if (isRow(r)) this.rows.push(r)
      else console.warn('trash-files: a row was discarded (malformed)')
    }
  }

  /** <dataDir>/trash/files/<id> */
  containerOf(id: string): string {
    return join(this.trashDir, TRASH_FILES_BUCKET, id)
  }

  /** Every row, whatever its state — the boot's reconciliation reads them all. */
  all(): TrashRow[] {
    return this.rows.map((r) => ({ ...r }))
  }

  get(id: string): TrashRow | null {
    const r = this.rows.find((x) => x.id === id)
    return r ? { ...r } : null
  }

  byProposal(proposalId: string): TrashRow | null {
    const r = this.rows.find((x) => x.proposal === proposalId)
    return r ? { ...r } : null
  }

  /** Adds or replaces a row — ONE write. */
  put(row: TrashRow): void {
    const i = this.rows.findIndex((x) => x.id === row.id)
    if (i >= 0) this.rows[i] = { ...row }
    else this.rows.push({ ...row })
    this.save()
  }

  drop(id: string): void {
    const before = this.rows.length
    this.rows = this.rows.filter((x) => x.id !== id)
    if (this.rows.length !== before) this.save()
  }

  /** The `moved` rows whose container still exists, newest first; a moved
   *  row whose container is gone (purged) is dropped here. */
  live(): TrashRow[] {
    const gone = this.rows.filter((r) => r.state === 'moved' && !existsSync(this.containerOf(r.id)))
    if (gone.length > 0) {
      const ids = new Set(gone.map((r) => r.id))
      this.rows = this.rows.filter((r) => !ids.has(r.id))
      this.save()
    }
    return this.rows
      .filter((r) => r.state === 'moved')
      .map((r) => ({ ...r }))
      .sort((a, b) => b.at.localeCompare(a.at))
  }

  /** R11's row cap: the `own` and `desk` rows of an asker whose container
   *  still exists (approved rows do not count — the owner chose each). */
  countOwn(by: string): number {
    return this.rows.filter((r) => r.by === by && (r.how === 'own' || r.how === 'desk') && existsSync(this.containerOf(r.id))).length
  }

  private save(): void {
    atomicWriteJson(this.file, { rows: this.rows })
  }
}

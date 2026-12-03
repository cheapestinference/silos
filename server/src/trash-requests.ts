// trash-requests.ts — what the server resolved for each trash request that
// waits for the owner (t53 R5.2), keyed by proposal id:
// `{ asked: L, state: 'resolved' | 'unresolved' }`, and when resolved
// `c, type, dev, ino` (decimal strings). Not in proposals.json, because that
// file is open to an agent whose territory is off; this one is closed to every
// agent with a folder (territory.ts TRASH_DENIED) and restore-sealed. A
// request that did not end blind is written `resolved` at once (its walk was
// the request's own); a blind one `unresolved` at once — resolved only on the
// owner's action (the sheet, or Accept). There is no in-between state on
// disk: a resolve in flight is memory only. An entry goes when its proposal
// is settled.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson, backupCorruptJson } from './json-store.js'

export const TRASH_REQUESTS_JSON = 'trash-requests.json'

export interface TrashRequest {
  /** L: the path as asked, lexically normalised */
  asked: string
  state: 'resolved' | 'unresolved'
  c?: string
  type?: 'file' | 'dir' | 'link'
  dev?: string
  ino?: string
}

function isEntry(v: unknown): v is TrashRequest {
  if (!v || typeof v !== 'object') return false
  const e = v as Record<string, unknown>
  if (typeof e.asked !== 'string' || !e.asked.startsWith('/')) return false
  if (e.state === 'unresolved') return true
  return (
    e.state === 'resolved' &&
    typeof e.c === 'string' &&
    (e.type === 'file' || e.type === 'dir' || e.type === 'link') &&
    typeof e.dev === 'string' &&
    typeof e.ino === 'string'
  )
}

export class TrashRequests {
  private entries = new Map<string, TrashRequest>()
  readonly file: string

  constructor(dataDir: string) {
    this.file = join(dataDir, TRASH_REQUESTS_JSON)
  }

  load(): void {
    this.entries.clear()
    if (!existsSync(this.file)) return
    const text = readFileSync(this.file, 'utf8')
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      backupCorruptJson(this.file, text, 'trash-requests')
      return
    }
    const map = (raw as { requests?: unknown } | null)?.requests
    if (!map || typeof map !== 'object' || Array.isArray(map)) return
    for (const [id, e] of Object.entries(map as Record<string, unknown>)) {
      if (isEntry(e)) this.entries.set(id, { ...e })
      else console.warn('trash-requests: an entry was discarded (malformed)')
    }
  }

  get(id: string): TrashRequest | null {
    const e = this.entries.get(id)
    return e ? { ...e } : null
  }

  ids(): string[] {
    return [...this.entries.keys()]
  }

  set(id: string, e: TrashRequest): void {
    this.entries.set(id, { ...e })
    this.save()
  }

  drop(id: string): void {
    if (this.entries.delete(id)) this.save()
  }

  private save(): void {
    atomicWriteJson(this.file, { requests: Object.fromEntries(this.entries) })
  }
}

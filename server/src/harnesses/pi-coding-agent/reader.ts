// harnesses/pi-coding-agent/reader — Pi's sessions as Silos conversations.
// Pi writes one JSONL file per session under `<sessions dir>/--<cwd>--/`
// (`<timestamp>_<id>.jsonl`, paths.ts); this reader lists them, maps each
// through map.ts, and polls for change — Pi writes nothing Silos could
// subscribe to. Read-only: a file here may be a session the operator
// started by hand. "Delete" hides (hidden.ts).
//
// Ids: every Pi session is known to Silos as `pi_…` (map.ts silosIdOf), so
// the id router can tell it from the fallback's bare UUIDs. `fileOf` gives
// the launch the file to resume, whatever Pi's own id is.

import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { HarnessReader, SessionRef } from '../contract.js'
import type { SessionContext, SessionMeta, TranscriptTurn } from '../../types.js'
import { mungePath } from '../../agent-registry.js'
import { HiddenList } from './hidden.js'
import { ID_PREFIX, contextOf, metaOf, parseSession, turnsOf, type PiSession } from './map.js'

export const PI_HARNESS_ID = 'pi-coding-agent'
const POLL_MS = 2_000

type Listener = (ref: SessionRef, kind: 'created' | 'updated' | 'removed') => void
interface Known {
  file: string
  mtime: number
  size: number
  session: PiSession
  meta: SessionMeta
}

export interface PiReaderOptions {
  sessionsDir: string
  dataDir: string
  now?: () => number
}

export class PiReader implements HarnessReader {
  readonly harness = PI_HARNESS_ID
  private readonly known = new Map<string, Known>()
  private readonly listeners = new Set<Listener>()
  private readonly hiddenList: HiddenList
  private timer: ReturnType<typeof setInterval> | null = null
  private scanning = false

  constructor(private readonly opts: PiReaderOptions) {
    this.hiddenList = new HiddenList(opts.dataDir, opts.now)
  }

  ownsId(id: string): boolean {
    return id.startsWith(ID_PREFIX)
  }

  async init(): Promise<void> {
    await this.scan(false)
  }

  list(): SessionMeta[] {
    return [...this.known.values()].filter((k) => !this.hiddenList.has(k.meta.id)).map((k) => k.meta)
  }

  private get(folder: string, id: string): Known | null {
    const k = this.known.get(id)
    return k && k.meta.folder === folder && !this.hiddenList.has(id) ? k : null
  }

  getMeta(folder: string, id: string): SessionMeta | null {
    return this.get(folder, id)?.meta ?? null
  }
  getContext(folder: string, id: string): SessionContext | null {
    const k = this.get(folder, id)
    return k ? contextOf(k.session) : null
  }
  async readTurns(folder: string, id: string): Promise<TranscriptTurn[]> {
    await this.refresh(folder, id)
    const k = this.get(folder, id)
    return k ? turnsOf(k.session) : []
  }

  async refresh(folder: string, id: string): Promise<SessionMeta | null> {
    const k = this.known.get(id)
    // an id not seen yet may have just been born: look at the disk once
    if (!k) await this.scan(false)
    else if (!(await this.load(k.file))) this.known.delete(id)
    return this.getMeta(folder, id)
  }

  remove(folder: string, id: string): boolean {
    if (!this.get(folder, id)) return false
    this.hiddenList.add(id)
    return true
  }

  watch(onChange: Listener): () => void {
    this.listeners.add(onChange)
    if (!this.timer) {
      this.timer = setInterval(() => {
        this.scan(true).catch((err: unknown) => console.warn('pi: reading the sessions failed —', err instanceof Error ? err.message : err))
      }, POLL_MS)
      this.timer.unref()
    }
    return () => {
      this.listeners.delete(onChange)
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** The session's own file: what a resume names (`pi --session <file>`). */
  fileOf(id: string): string | null {
    return this.known.get(id)?.file ?? null
  }

  /** Read one file into `known` when it changed. False: gone or not a session. */
  private async load(file: string): Promise<Known | null> {
    let st
    try {
      st = await stat(file)
    } catch {
      return null
    }
    const prev = [...this.known.values()].find((k) => k.file === file)
    if (prev && prev.mtime === st.mtimeMs && prev.size === st.size) return prev
    let session: PiSession | null
    try {
      session = parseSession(await readFile(file, 'utf8'))
    } catch {
      return null
    }
    if (!session) return null
    const meta = metaOf(session, { mtime: st.mtimeMs, size: st.size }, mungePath(session.header.cwd), PI_HARNESS_ID)
    const k: Known = { file, mtime: st.mtimeMs, size: st.size, session, meta }
    this.known.set(meta.id, k)
    return k
  }

  private async scan(emit: boolean): Promise<void> {
    if (this.scanning) return
    this.scanning = true
    try {
      const before = new Map([...this.known].map(([id, k]) => [id, k.mtime] as const))
      const seen = new Set<string>()
      let dirs: string[] = []
      try {
        dirs = await readdir(this.opts.sessionsDir)
      } catch {
        /* Pi never ran here: an empty list */
      }
      for (const d of dirs) {
        let files: string[] = []
        try {
          files = await readdir(join(this.opts.sessionsDir, d))
        } catch {
          continue
        }
        for (const f of files) {
          if (!f.endsWith('.jsonl')) continue
          const k = await this.load(join(this.opts.sessionsDir, d, f))
          if (k) seen.add(k.meta.id)
        }
      }
      for (const [id, k] of [...this.known]) {
        if (seen.has(id)) continue
        this.known.delete(id)
        if (emit && !this.hiddenList.has(id)) this.fire({ folder: k.meta.folder, id }, 'removed')
      }
      if (!emit) return
      for (const id of seen) {
        const k = this.known.get(id)!
        if (this.hiddenList.has(id)) continue
        const was = before.get(id)
        if (was === undefined) this.fire({ folder: k.meta.folder, id }, 'created')
        else if (was !== k.mtime) this.fire({ folder: k.meta.folder, id }, 'updated')
      }
    } finally {
      this.scanning = false
    }
  }

  private fire(at: { folder: string; id: string }, kind: 'created' | 'updated' | 'removed'): void {
    for (const l of this.listeners) l({ harness: PI_HARNESS_ID, ...at }, kind)
  }
}

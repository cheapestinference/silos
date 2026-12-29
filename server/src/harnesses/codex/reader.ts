// harnesses/codex/reader — Codex's sessions as Silos conversations. Codex
// writes one rollout file per session under
// `<sessions dir>/YYYY/MM/DD/rollout-<time>-<thread id>.jsonl` (paths.ts);
// this reader lists them, maps each through map.ts, and polls for change.
// Read-only: a file here may be a session the operator started by hand.
// "Delete" hides (hidden.ts).
//
// Ids: every Codex session is known to Silos as `codex_…` (map.ts
// silosIdOf), so the id router can tell it from the fallback's bare UUIDs.

import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { HarnessReader, SessionRef } from '../contract.js'
import type { SessionContext, SessionMeta, TranscriptTurn } from '../../types.js'
import { mungePath } from '../../agent-registry.js'
import { HiddenList } from './hidden.js'
import { ID_PREFIX, contextOf, metaOf, parseSession, turnsOf, type CodexSession } from './map.js'

export const CODEX_HARNESS_ID = 'codex'
const POLL_MS = 2_000

type Listener = (ref: SessionRef, kind: 'created' | 'updated' | 'removed') => void
interface Known {
  file: string
  mtime: number
  size: number
  session: CodexSession
  meta: SessionMeta
}

export interface CodexReaderOptions {
  sessionsDir: string
  dataDir: string
  now?: () => number
}

export class CodexReader implements HarnessReader {
  readonly harness = CODEX_HARNESS_ID
  private readonly known = new Map<string, Known>()
  // file → the id it was read as: a poll stats every file, and looks each up here
  private readonly byFile = new Map<string, string>()
  private readonly listeners = new Set<Listener>()
  private readonly hiddenList: HiddenList
  private timer: ReturnType<typeof setInterval> | null = null
  private scanning = false

  constructor(private readonly opts: CodexReaderOptions) {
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

  /** The working directory of a session this reader lists, hidden or not. */
  cwdOf(id: string): string | null {
    return this.known.get(id)?.meta.cwd ?? null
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
    else if (!(await this.load(k.file))) {
      this.known.delete(id)
      this.byFile.delete(k.file)
    }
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
        void this.scan(true)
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

  /** Read one file into `known` when it changed. False: gone or not a session. */
  private async load(file: string): Promise<Known | null> {
    let st
    try {
      st = await stat(file)
    } catch {
      return null
    }
    const prev = this.known.get(this.byFile.get(file) ?? '')
    if (prev && prev.mtime === st.mtimeMs && prev.size === st.size) return prev
    let session: CodexSession | null
    try {
      session = parseSession(await readFile(file, 'utf8'))
    } catch {
      return null
    }
    if (!session) return null
    const meta = metaOf(session, { mtime: st.mtimeMs, size: st.size }, mungePath(session.header.cwd), CODEX_HARNESS_ID)
    const k: Known = { file, mtime: st.mtimeMs, size: st.size, session, meta }
    this.known.set(meta.id, k)
    this.byFile.set(file, meta.id)
    return k
  }

  private async scan(emit: boolean): Promise<void> {
    if (this.scanning) return
    this.scanning = true
    try {
      const before = new Map([...this.known].map(([id, k]) => [id, k.mtime] as const))
      const seen = new Set<string>()
      for (const file of await rollouts(this.opts.sessionsDir, 3)) {
        const k = await this.load(file)
        if (k) seen.add(k.meta.id)
      }
      for (const [id, k] of [...this.known]) {
        if (seen.has(id)) continue
        this.known.delete(id)
        this.byFile.delete(k.file)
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
    for (const l of this.listeners) l({ harness: CODEX_HARNESS_ID, ...at }, kind)
  }
}

/** Every `.jsonl` under `dir`, at most `depth` folders down (year, month,
 *  day). A folder Codex never made is an empty list. */
async function rollouts(dir: string, depth: number): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (depth > 0) out.push(...(await rollouts(p, depth - 1)))
    } else if (e.name.endsWith('.jsonl')) out.push(p)
  }
  return out
}

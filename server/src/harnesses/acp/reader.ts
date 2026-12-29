// harnesses/acp/reader — one ACP engine's conversations, read from the files
// Silos itself writes (records.ts). Polled like the other file engines: the
// turn's process appends, nothing notifies. "Delete" hides (`hidden.json`
// beside the files, lapsing after 30 days like the trash).

import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { mungePath } from '../../agent-registry.js'
import { replaceOwnFile } from '../../replace-file.js'
import type { SessionContext, SessionMeta, TranscriptTurn } from '../../types.js'
import type { HarnessReader, SessionRef } from '../contract.js'
import { agentSessionOf, contextOf, idPrefixOf, metaOf, parseSession, turnsOf, type AcpSession } from './records.js'

const POLL_MS = 2_000
const HIDDEN_MS = 30 * 86_400_000
type Listener = (ref: SessionRef, kind: 'created' | 'updated' | 'removed') => void
interface Known {
  mtime: number
  size: number
  session: AcpSession
  meta: SessionMeta
}

export class AcpReader implements HarnessReader {
  private readonly known = new Map<string, Known>()
  private readonly listeners = new Set<Listener>()
  private hiddenAt: Record<string, string> = {}
  private timer: ReturnType<typeof setInterval> | null = null
  private scanning = false

  /** `dir`: `<dataDir>/added-engines/<engine>` — this engine's files and nothing else. */
  constructor(
    readonly harness: string,
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {
    try {
      const raw: unknown = existsSync(this.hiddenFile) ? JSON.parse(readFileSync(this.hiddenFile, 'utf8')) : {}
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const [id, at] of Object.entries(raw)) if (typeof at === 'string') this.hiddenAt[id] = at
    } catch {
      /* an unreadable list hides nothing */
    }
  }

  private get hiddenFile(): string {
    return join(this.dir, 'hidden.json')
  }
  private isHidden(id: string): boolean {
    const ms = Date.parse(this.hiddenAt[id] ?? '')
    return Number.isFinite(ms) && this.now() - ms <= HIDDEN_MS
  }

  ownsId(id: string): boolean {
    return id.startsWith(idPrefixOf(this.harness))
  }
  fileOf(id: string): string {
    return join(this.dir, `${id}.jsonl`)
  }
  /** The agent's own session id of a conversation (what a resume loads). */
  agentSessionOf(id: string): string | null {
    const k = this.known.get(id)
    return k ? agentSessionOf(k.session) : null
  }

  async init(): Promise<void> {
    await this.scan(false)
  }

  list(): SessionMeta[] {
    return [...this.known.values()].filter((k) => !this.isHidden(k.meta.id)).map((k) => k.meta)
  }

  private get(folder: string, id: string): Known | null {
    const k = this.known.get(id)
    return k && k.meta.folder === folder && !this.isHidden(id) ? k : null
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
    if (this.ownsId(id) && !(await this.load(id))) this.known.delete(id)
    return this.getMeta(folder, id)
  }

  remove(folder: string, id: string): boolean {
    if (!this.get(folder, id)) return false
    this.hiddenAt[id] = new Date(this.now()).toISOString()
    replaceOwnFile(this.hiddenFile, JSON.stringify(this.hiddenAt, null, 2))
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

  private async load(id: string): Promise<Known | null> {
    const file = this.fileOf(id)
    let st
    try {
      st = await stat(file)
    } catch {
      return null
    }
    const prev = this.known.get(id)
    if (prev && prev.mtime === st.mtimeMs && prev.size === st.size) return prev
    let session: AcpSession | null
    try {
      session = parseSession(await readFile(file, 'utf8'))
    } catch {
      return null
    }
    // the file's name is the id: a header naming another is not this conversation
    if (!session || session.header.id !== id) return null
    const k: Known = {
      mtime: st.mtimeMs,
      size: st.size,
      session,
      meta: metaOf(session, { mtime: st.mtimeMs, size: st.size }, mungePath(session.header.cwd), this.harness),
    }
    this.known.set(id, k)
    return k
  }

  private async scan(emit: boolean): Promise<void> {
    if (this.scanning) return
    this.scanning = true
    try {
      const before = new Map([...this.known].map(([id, k]) => [id, k.mtime] as const))
      const seen = new Set<string>()
      let files: string[] = []
      try {
        files = await readdir(this.dir)
      } catch {
        /* nothing ran here yet */
      }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue
        const id = f.slice(0, -'.jsonl'.length)
        if (this.ownsId(id) && (await this.load(id))) seen.add(id)
      }
      for (const [id, k] of [...this.known]) {
        if (seen.has(id)) continue
        this.known.delete(id)
        if (emit && !this.isHidden(id)) this.fire(k.meta, 'removed')
      }
      if (!emit) return
      for (const id of seen) {
        const k = this.known.get(id)!
        if (this.isHidden(id)) continue
        const was = before.get(id)
        if (was === undefined) this.fire(k.meta, 'created')
        else if (was !== k.mtime) this.fire(k.meta, 'updated')
      }
    } finally {
      this.scanning = false
    }
  }

  private fire(m: SessionMeta, kind: 'created' | 'updated' | 'removed'): void {
    for (const l of this.listeners) l({ harness: this.harness, folder: m.folder, id: m.id }, kind)
  }
}

// harnesses/codex/hidden — Silos' "trash" for Codex sessions. Their
// files belong to Codex (a session started by hand is the operator's own), so
// deleting one HIDES it: `<dataDir>/hidden/codex.json` maps
// session id → ISO time it was hidden. Like the trash, an entry lapses after
// 30 days — the session shows again if Codex still has it.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const HIDDEN_MS = 30 * 86_400_000

export class HiddenList {
  private readonly file: string
  private entries: Record<string, string> = {}

  constructor(
    dataDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = join(dataDir, 'hidden', 'codex.json')
    if (!existsSync(this.file)) return
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      return
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    for (const [id, at] of Object.entries(raw as Record<string, unknown>)) if (typeof at === 'string') this.entries[id] = at
  }

  has(id: string): boolean {
    const ms = Date.parse(this.entries[id] ?? '')
    return Number.isFinite(ms) && this.now() - ms <= HIDDEN_MS
  }

  add(id: string): void {
    this.entries[id] = new Date(this.now()).toISOString()
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.entries, null, 2))
    renameSync(tmp, this.file)
  }
}

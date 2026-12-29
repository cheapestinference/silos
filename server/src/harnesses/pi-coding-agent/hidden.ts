// harnesses/pi-coding-agent/hidden — Silos' "trash" for Pi sessions. Their
// files belong to Pi (a session started by hand is the operator's own), so
// deleting one HIDES it: `<dataDir>/hidden/pi-coding-agent.json` maps
// session id → ISO time it was hidden. Like the trash, an entry lapses after
// 30 days — the session shows again if Pi still has it.

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { replaceOwnFile } from '../../replace-file.js'
import { dirname, join } from 'node:path'

const HIDDEN_MS = 30 * 86_400_000

export class HiddenList {
  private readonly file: string
  private entries: Record<string, string> = {}

  constructor(
    dataDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = join(dataDir, 'hidden', 'pi-coding-agent.json')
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
    replaceOwnFile(this.file, JSON.stringify(this.entries, null, 2))
  }
}

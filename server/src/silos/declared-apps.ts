// silos/declared-apps.ts — the apps a deploy declares: SILOS_APPS=orca.
//
// Whoever deploys a Silos may say which apps it starts with. That is the
// owner's word given before there is a screen to give it on, so it is narrow:
//   - the environment alone: never server.env (an agent on the machine can
//     write it), never a request;
//   - only ids of apps Silos itself ships — no manifest, no URL, no path;
//   - read at the FIRST start of a data folder and never again: an app the
//     owner later retired or uninstalled is not added back, and nothing the
//     owner changed is touched.
// The adding itself is the add gesture's own (routes/silos.ts addDeclaredApp);
// this file only decides what is asked and keeps what came of it in
// <dataDir>/deploy-apps.json. A first start cut short is finished by the next
// one while the variable still names the app: the file alone adds nothing.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson } from '../json-store.js'

export const DECLARED_APPS_ENV = 'SILOS_APPS'
export const DECLARED_APPS_FILE = 'deploy-apps.json'

/** What came of one declared id: `added` (approved and asked to start),
 *  `kept` (this Silos already held it — left as it is), `refused`. */
export interface DeclaredOutcome {
  state: 'added' | 'kept' | 'refused'
  says: string
}

interface Ledger {
  apps: Record<string, { state: 'pending' | DeclaredOutcome['state']; says: string }>
}

/** «orca, roam» → ['orca', 'roam']: split on commas and blanks, each once. */
export function parseDeclaredApps(raw: string | undefined): string[] {
  return [
    ...new Set(
      (raw ?? '')
        .split(/[\s,]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s !== ''),
    ),
  ]
}

export interface DeclaredApps {
  /** the ids still to add, in the order declared */
  pending: string[]
  /** what to say at boot when the variable is not acted on, else null */
  note: string | null
  settle(id: string, outcome: DeclaredOutcome): void
}

/** Call at boot BEFORE anything is installed; `fresh`: this data folder holds
 *  no decision of anyone yet (its first start). */
export function declaredApps(o: { dataDir: string; value: string | undefined; fresh: boolean }): DeclaredApps {
  const file = join(o.dataDir, DECLARED_APPS_FILE)
  const asked = parseDeclaredApps(o.value)
  let ledger: Ledger | null = null
  let unreadable = false
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Ledger>
    if (raw && typeof raw.apps === 'object' && raw.apps !== null) ledger = { apps: raw.apps }
    else unreadable = true
  } catch (e) {
    unreadable = (e as NodeJS.ErrnoException).code !== 'ENOENT'
  }
  const write = (): void => atomicWriteJson(file, ledger, { mode: 0o600 })
  if (ledger === null && !unreadable && o.fresh && asked.length > 0) {
    ledger = { apps: Object.fromEntries(asked.map((id) => [id, { state: 'pending' as const, says: '' }])) }
    write()
  }
  const apps = ledger?.apps ?? {}
  const late = asked.filter((id) => !Object.hasOwn(apps, id))
  return {
    pending: asked.filter((id) => Object.hasOwn(apps, id) && apps[id]!.state === 'pending'),
    note:
      late.length > 0 ? `${DECLARED_APPS_ENV} is read at the first start of a data folder only — ${late.join(', ')} not added; add it from Silos (Add)` : null,
    settle(id, outcome) {
      if (!ledger || !Object.hasOwn(ledger.apps, id)) return
      ledger.apps[id] = { ...outcome }
      write()
    },
  }
}

/** Adds each pending app with the add gesture, one after another; one that
 *  cannot be added is said and never stops the others nor the server. */
export async function addDeclaredApps(declared: DeclaredApps, add: (id: string) => Promise<DeclaredOutcome>, log: (line: string) => void): Promise<void> {
  for (const id of declared.pending) {
    const outcome = await add(id).catch((e: unknown): DeclaredOutcome => ({ state: 'refused', says: e instanceof Error ? e.message : String(e) }))
    declared.settle(id, outcome)
    log(`${DECLARED_APPS_ENV}: ${id.slice(0, 64)} ${outcome.state} — ${outcome.says}`)
  }
}

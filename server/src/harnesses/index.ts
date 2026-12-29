// harnesses/index.ts — the registration list: the one place that names every
// engine. Evaluating it fills the leaf registry (registry.ts); only the
// composition root (server/src/index.ts), test/setup-harnesses.ts and tests
// import it. Neutral modules and adapters import ../registry.js instead, which
// keeps the runtime graph acyclic: index.ts → adapters → neutral → registry.ts.
// The registry API is re-exported so existing import paths still resolve.

import { registerHarness } from './registry.js'
import { claudeCode } from './claude-code/index.js'
import { opencode } from './opencode/index.js'
import { piCodingAgent } from './pi-coding-agent/index.js'
import { codex } from './codex/index.js'
import { readAcpEngines, registerAcpEngine, registerAcpEngines, unregisterAcpEngine, writeAcpEngines } from './acp/index.js'
import { AcpCatalog } from './acp/catalog.js'
import type { AddedEngines, Harness } from './contract.js'

// registered here, not by the adapter module itself: no import-order surprises
const BUILT_IN = [claudeCode, opencode, piCodingAgent, codex]
for (const h of BUILT_IN) registerHarness(h)

/** The engines the operator added as data (`<dataDir>/added-engines.json`),
 *  registered when the server starts — after the built-in ones above. */
export function registerAddedEngines(dataDir: string): { registered: string[]; skipped: string[] } {
  return registerAcpEngines(dataDir)
}

export interface AddedEnginesDeps {
  dataDir: string
  /** whether a runner an engine is started through is on this machine */
  has(runner: string): boolean
  fetch?: typeof fetch
  now?: () => number
  /** a just-registered engine joins the running server (its reader, its chat engine) */
  onAdd(h: Harness): Promise<void>
  onRemove(id: string): void
  /** the agents on this engine: one in use is not removed */
  agentsOn(id: string): string[]
}
/** The engines the operator can add and has added — the door behind
 *  Settings › Engines. An engine Silos ships is not offered again. */
export function addedEngines(deps: AddedEnginesDeps): AddedEngines {
  const catalog = new AcpCatalog(deps.dataDir, { has: deps.has, ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(deps.now ? { now: deps.now } : {}) })
  const head = (id: string): string => id.split('-')[0]!
  const shipped = new Set(BUILT_IN.map((h) => head(h.id)))
  const added = (): Set<string> => new Set(readAcpEngines(deps.dataDir).engines.map((e) => e.id))
  return {
    async list() {
      const got = await catalog.list()
      const mine = added()
      return { ...got, engines: got.engines.filter((e) => !shipped.has(head(e.id))).map((e) => ({ ...e, added: mine.has(e.id) })) }
    },
    async add(id) {
      if (shipped.has(head(id))) return { ok: false, status: 409, error: 'Silos already ships this engine' }
      const def = await catalog.defOf(id)
      if (!def) return { ok: false, status: 404, error: 'no such engine to add' }
      const file = readAcpEngines(deps.dataDir).engines
      if (file.some((e) => e.id === id)) return { ok: false, status: 409, error: 'this engine is already added' }
      let h: Harness
      try {
        h = registerAcpEngine(def)
      } catch (e) {
        return { ok: false, status: 409, error: e instanceof Error ? e.message : String(e) }
      }
      try {
        writeAcpEngines(deps.dataDir, [...file, def])
        await deps.onAdd(h)
      } catch (e) {
        unregisterAcpEngine(id)
        try {
          writeAcpEngines(deps.dataDir, file)
        } catch {
          /* the list is as it was or one entry longer: the next start reads it */
        }
        return { ok: false, status: 500, error: e instanceof Error ? e.message : String(e) }
      }
      return { ok: true, id }
    },
    remove(id) {
      const file = readAcpEngines(deps.dataDir).engines
      if (!file.some((e) => e.id === id)) return { ok: false, status: 404, error: 'not an engine you added' }
      const on = deps.agentsOn(id)
      if (on.length > 0)
        return { ok: false, status: 409, error: `still the engine of ${on.join(', ')}: move ${on.length === 1 ? 'it' : 'them'} to another engine first` }
      writeAcpEngines(
        deps.dataDir,
        file.filter((e) => e.id !== id),
      )
      unregisterAcpEngine(id)
      deps.onRemove(id)
      return { ok: true }
    },
  }
}

export {
  harnesses,
  registerHarness,
  registeredHarnesses,
  harnessById,
  findHarness,
  fallbackHarness,
  isHarnessId,
  harnessOf,
  harnessForId,
  harnessIds,
  quotedIds,
  nonFallbackFirst,
  fallbackFirst,
  providerOwners,
  ownsProviders,
  fencePermissionFor,
  fenceSummary,
} from './registry.js'

// harnesses/acp — engines that speak the Agent Client Protocol
// (agentclientprotocol.com): one adapter, as many engines as the operator
// added. Each is an entry of `<dataDir>/added-engines.json` —
//   [{ "id": "gemini", "label": "Gemini CLI", "command": ["npx", "-y", "@google/gemini-cli", "--experimental-acp"] }]
// — and becomes an engine of its own, under its own name: `acpHarness(def)`
// builds it, `registerAcpEngines(dataDir)` registers the file's entries when
// the server starts (index.ts, before the engines boot). An entry whose id
// is taken (a built-in engine's, an earlier entry's) is skipped and said.
//
// - Chat only: the protocol is a conversation over stdio, there is no TUI
//   for Silos to show. `console.command` exists for the contract and is
//   never run (idDiscovery 'reported-by-plugin', no open hooks).
// - The conversation is kept by Silos (records.ts): the agent's own store is
//   opaque, and some agents keep none.
// - It runs on the agent's OWN login. Silos holds no key for it and passes
//   no model: both are the agent's.
// - The fence is PARTIAL (fence.ts): what the agent asks Silos is checked,
//   what it does by itself is not.

import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Harness, HarnessBootContext, HarnessRuntime } from '../contract.js'
import { registerHarness } from '../registry.js'
import { acpFencePermission } from './fence.js'
import { AcpHeadless, acpEngine, type AcpEngineDef, type AcpHeadlessOptions } from './headless.js'
import { idPrefixOf } from './records.js'
import { AcpReader } from './reader.js'

export type { AcpEngineDef } from './headless.js'
export const ACP_ENGINES_FILE = 'added-engines.json'
/** An engine id: what an agent's `framework` names, and part of its session ids. */
const ID_RE = /^[a-z][a-z0-9-]{0,39}$/

/** The file's entries that are well formed; the rest are named in `skipped`. */
export function readAcpEngines(dataDir: string): { engines: AcpEngineDef[]; skipped: string[] } {
  const skipped: string[] = []
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(dataDir, ACP_ENGINES_FILE), 'utf8'))
  } catch {
    return { engines: [], skipped }
  }
  if (!Array.isArray(raw)) return { engines: [], skipped: [`${ACP_ENGINES_FILE} is not a list`] }
  const engines: AcpEngineDef[] = []
  for (const e of raw as unknown[]) {
    const o = (e !== null && typeof e === 'object' ? e : {}) as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id : ''
    const command =
      Array.isArray(o.command) && o.command.length > 0 && o.command.every((x) => typeof x === 'string' && x !== '') ? (o.command as string[]) : null
    const env =
      o.env !== null && typeof o.env === 'object' && !Array.isArray(o.env) && Object.values(o.env).every((v) => typeof v === 'string')
        ? (o.env as Record<string, string>)
        : undefined
    if (!ID_RE.test(id) || command === null || (o.env !== undefined && env === undefined)) {
      skipped.push(`entry ${JSON.stringify(id || e).slice(0, 60)}: it needs an id (a-z, 0-9, -), a command list and, if any, a string env`)
      continue
    }
    if (engines.some((x) => x.id === id)) {
      skipped.push(`entry "${id}": listed twice`)
      continue
    }
    engines.push({ id, label: typeof o.label === 'string' && o.label.trim() !== '' ? o.label.trim().slice(0, 60) : id, command, ...(env ? { env } : {}) })
  }
  return { engines, skipped }
}

/** One ACP engine as a Silos engine. */
export function acpHarness(def: AcpEngineDef): Harness {
  let reader: AcpReader | null = null
  const boot = (ctx: HarnessBootContext): HarnessRuntime => {
    reader = new AcpReader(def.id, join(ctx.dataDir, 'added-engines', def.id))
    const r = reader
    const headlessOptions: AcpHeadlessOptions = { def, fileOf: (id) => r.fileOf(id), agentSessionOf: (id) => r.agentSessionOf(id) }
    return { reader, headlessOptions }
  }
  return {
    id: def.id,
    label: def.label,
    ownsId: (id: string): boolean => id.startsWith(idPrefixOf(def.id)),
    fencePermission: (fence) => acpFencePermission(fence),
    traits: { deletion: 'hide', handover: false, consolePinsModel: false, agentStateDirs: [] },
    // the agent's own login: Silos holds no key for it
    providers: { kinds: ['harness-native'] },
    ui: {
      contextPercent: false,
      models: 'none',
      ownLogin: true,
      territoryFenced: true,
      territoryNote: `${def.label} is an engine you added: Silos refuses the fenced reads, writes and commands it asks for, but not what it does by itself — the fence is partial on this engine.`,
      settingsAbout: `An engine you added: agents run on ${def.label}’s own login, in chat.`,
      loginImport: null,
      providerExport: null,
      consoleColours: false,
      consoleColoursHint: null,
    },
    binary: { command: () => def.command[0]!, installDirs: () => [] },
    boot,
    headless: (ctx) => (ctx.options ? acpEngine(new AcpHeadless(ctx.deps, ctx.hooks, ctx.options as AcpHeadlessOptions), ctx.hooks) : null),
    caps: {
      compaction: false,
      subagents: false,
      skills: false,
      thinking: true,
      costFromHarness: false,
      permissionsAsEvents: false,
      sendToConsole: false,
      outputStyles: false,
      agentAutoMemory: false,
    },
    console: {
      // no console: the agent names its session and nothing reports it
      idDiscovery: 'reported-by-plugin',
      command: () => [...def.command],
      env: (spec) => ({ ...spec.env }),
    },
  }
}

const registered = new Map<string, () => void>()
/** Registers one engine; throws when its id is taken. */
export function registerAcpEngine(def: AcpEngineDef): Harness {
  const h = acpHarness(def)
  registered.set(def.id, registerHarness(h))
  return h
}
/** Takes one engine out of the registry; false when it was not one of these. */
export function unregisterAcpEngine(id: string): boolean {
  const off = registered.get(id)
  if (!off) return false
  off()
  registered.delete(id)
  return true
}

/** Registers the engines the operator added. Returns what it did, for the log. */
export function registerAcpEngines(dataDir: string): { registered: string[]; skipped: string[] } {
  const { engines, skipped } = readAcpEngines(dataDir)
  const done: string[] = []
  for (const def of engines) {
    try {
      registerAcpEngine(def)
      done.push(def.id)
    } catch (e) {
      skipped.push(`entry "${def.id}": ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { registered: done, skipped }
}

/** Writes the operator's list (0600, whole file at once). */
export function writeAcpEngines(dataDir: string, engines: AcpEngineDef[]): void {
  const file = join(dataDir, ACP_ENGINES_FILE)
  writeFileSync(`${file}.tmp`, JSON.stringify(engines, null, 2) + '\n', { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

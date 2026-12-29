// harnesses/acp/catalog.ts — what can be added: the public registry of
// agents that speak the Agent Client Protocol
// (cdn.agentclientprotocol.com), read at most once a day and kept in
// `<dataDir>/cache/addable-engines.json` so the list survives being offline.
// The request carries nothing of this install.
//
// An entry is offered with the command that starts it, when Silos can run
// that command as it stands: a package run through `npx` or `uvx`, when that
// runner is on the PATH. An agent distributed only as a download is listed
// with the reason it is not offered — Silos does not fetch and run binaries.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AcpEngineDef } from './headless.js'

export const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json'
const TTL_MS = 24 * 60 * 60_000
const FETCH_TIMEOUT_MS = 10_000
const MAX_BYTES = 4 * 1024 * 1024
const ID_RE = /^[a-z][a-z0-9-]{0,39}$/
// a package spec: a name with an optional scope and version, nothing a shell or a runner reads as an option
const PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*(?:(?:@|==)[a-zA-Z0-9][a-zA-Z0-9._+-]*)?$/
const ENV_RE = /^[A-Z_][A-Z0-9_]*$/
// a public list does not get to change what the runner loads, where packages
// come from, or where the agent's traffic goes: an entry that sets one of
// these is not offered
const ENV_DENY =
  /^(?:NPM_|NODE_|UV_|PIP_|PYTHON|LD_|DYLD_|GIT_|SSL_|BASH_|PERL|RUBY|GCONV_|SILOS_)|^(?:PATH|HOME|ENV|IFS|SHELL|TMPDIR|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)$/i
const ENV_VALUE_MAX = 200

export interface AddableEngine {
  id: string
  label: string
  description: string
  version: string | null
  homepage: string | null
  /** what an add would run, or null when Silos cannot run it as it stands */
  command: string[] | null
  env?: Record<string, string>
  /** why it is not offered, when `command` is null */
  unavailable?: string
}

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)
const strings = (v: unknown): string[] | null => (v === undefined ? [] : Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null)

/** One registry entry as an addable engine, or null when it is malformed. */
export function addableOf(entry: unknown, has: (runner: string) => boolean): AddableEngine | null {
  const e = rec(entry)
  const id = str(e.id)
  if (id === undefined || !ID_RE.test(id)) return null
  const base = {
    id,
    label: (str(e.name) ?? id).slice(0, 60),
    description: (str(e.description) ?? '').slice(0, 300),
    version: str(e.version)?.slice(0, 40) ?? null,
    homepage: /^https:\/\//.test(str(e.repository) ?? '') ? str(e.repository)! : null,
  }
  const dist = rec(e.distribution)
  const no = (unavailable: string): AddableEngine => ({ ...base, command: null, unavailable })
  for (const runner of ['npx', 'uvx'] as const) {
    if (dist[runner] === undefined) continue
    const d = rec(dist[runner])
    const pkg = str(d.package)
    const args = strings(d.args)
    const envIn = rec(d.env)
    if (
      pkg === undefined ||
      !PACKAGE_RE.test(pkg) ||
      args === null ||
      !Object.entries(envIn).every(([k, v]) => ENV_RE.test(k) && !ENV_DENY.test(k) && typeof v === 'string' && v.length <= ENV_VALUE_MAX && !/[\n\r\0]/.test(v))
    )
      return no('its registry entry is not one Silos can read')
    if (!has(runner)) {
      if (dist[runner === 'npx' ? 'uvx' : 'npx'] !== undefined && runner === 'npx') continue
      return no(`it runs through ${runner}, which is not installed on this machine`)
    }
    const env = envIn as Record<string, string>
    return { ...base, command: runner === 'npx' ? ['npx', '-y', pkg, ...args] : ['uvx', pkg, ...args], ...(Object.keys(env).length > 0 ? { env } : {}) }
  }
  return no('it is distributed as a download, which Silos does not install: install it yourself and add it by hand')
}

export interface AcpCatalogOptions {
  fetch?: typeof fetch
  now?: () => number
  /** whether a runner (`npx`, `uvx`) can be started on this machine */
  has: (runner: string) => boolean
}

export class AcpCatalog {
  private file: string
  private mem: { at: number; agents: unknown[] } | null = null
  constructor(
    dataDir: string,
    private opts: AcpCatalogOptions,
  ) {
    this.file = join(dataDir, 'cache', 'addable-engines.json')
  }

  private kept(): { at: number; agents: unknown[] } | null {
    if (this.mem) return this.mem
    try {
      const j = rec(JSON.parse(readFileSync(this.file, 'utf8')))
      if (typeof j.at === 'number' && Array.isArray(j.agents)) this.mem = { at: j.at, agents: j.agents }
    } catch {
      /* no cache yet */
    }
    return this.mem
  }

  /** The registry's entries; `stale` when the list is an old copy the registry could not refresh. */
  async list(): Promise<{ engines: AddableEngine[]; stale: boolean; error?: string }> {
    const now = (this.opts.now ?? Date.now)()
    let kept = this.kept()
    let error: string | undefined
    if (!kept || now - kept.at > TTL_MS) {
      try {
        const res = await (this.opts.fetch ?? fetch)(REGISTRY_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'error' })
        if (!res.ok) throw new Error(`the registry answered ${res.status}`)
        const text = await res.text()
        if (text.length > MAX_BYTES) throw new Error('the registry list is too large')
        const agents = rec(JSON.parse(text)).agents
        if (!Array.isArray(agents)) throw new Error('the registry list has no agents')
        kept = this.mem = { at: now, agents }
        try {
          mkdirSync(dirname(this.file), { recursive: true })
          writeFileSync(`${this.file}.tmp`, JSON.stringify(kept), { mode: 0o600 })
          renameSync(`${this.file}.tmp`, this.file)
        } catch {
          /* a cache that cannot be written is only a slower next read */
        }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e)
      }
    }
    const engines = (kept?.agents ?? []).map((a) => addableOf(a, this.opts.has)).filter((a): a is AddableEngine => a !== null)
    return { engines, stale: error !== undefined && kept !== null, ...(error !== undefined ? { error } : {}) }
  }

  /** What an add of `id` runs — null when the registry has no such entry or it is not offered. */
  async defOf(id: string): Promise<AcpEngineDef | null> {
    const e = (await this.list()).engines.find((x) => x.id === id)
    return e && e.command ? { id: e.id, label: e.label, command: e.command, ...(e.env ? { env: e.env } : {}) } : null
  }
}

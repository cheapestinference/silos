// self-update.ts — Silos' own upgrade switch (Settings › About): manual,
// auto or pinned, the same three words as an app instance and an engine.
//
//   - manual (the default): a newer published Silos is one quiet Home row
//     (inbox.ts silosUpdateRow) — what it has always been.
//   - auto: Silos takes the new release itself, ONLY where it can do it the
//     documented way: an npm global install running as the service
//     (`silos service install`). It starts `silos update --version <to>`
//     (cli/main.ts: npm installs it, the service restarts on it and is
//     waited for) and, when that fails, `silos update --version <from>`
//     puts the old one back. The next boot reads what happened: still on
//     the old version → that version failed, is never retried by the
//     switch, and one row says so. Anywhere else (a source checkout, an
//     npx copy, an image on Docker or Railway, an install with no service)
//     auto is not offered and the row says how.
//   - pinned: no update, no row.
//
// The switch and the attempt live in <dataDir>/self-update.json; the
// update's own output goes to <dataDir>/logs/self-update.log.
import { readFileSync } from 'node:fs'
import { atomicWriteJson } from './json-store.js'
import { howToUpdate, isNewer, type InstallKind, type UpdateStatus } from './update-check.js'
import type { Origin } from './cli/update.js'
import { LAUNCHD_LABEL, UNIT_NAME } from './cli/service.js'
import type { InboxRow } from './inbox.js'
import { silosUpdateRow } from './inbox.js'

export type SelfMode = 'manual' | 'auto' | 'pinned'

interface Attempt {
  from: string
  to: string
  at: number
}
interface Stored {
  mode?: SelfMode
  pending?: Attempt
  failedVersion?: string
  last?: Attempt & { ok: boolean }
}

export interface SelfUpdateView {
  mode: SelfMode
  /** the modes this install may take: auto only where Silos can update itself */
  offers: SelfMode[]
  /** why auto is not offered, with how this install updates — null when it is */
  autoRefusal: string | null
  failedVersion: string | null
  last: { from: string; to: string; at: string; ok: boolean } | null
}

/** Why this install cannot take its new releases by itself — null when it
 *  can (an npm global install that runs as the service). */
export function autoRefusal(o: { kind: InstallKind; origin: Origin; service: boolean }): string | null {
  if (o.kind === 'docker' || o.kind === 'railway') return `this Silos runs from an image, which Silos does not replace from inside — ${howToUpdate(o.kind)}`
  if (o.kind === 'git' || o.origin === 'source') return `this Silos runs from a source checkout — ${howToUpdate('git')}`
  if (o.origin === 'npx') return 'this Silos was fetched by npx — npx silosplatform@latest runs the newest'
  if (!o.service)
    return 'Silos takes its own updates only when it runs as a service (silos service install), which restarts it on the new version — until then: silos update'
  return null
}

/** This process runs as the service `silos service install` wrote: a
 *  systemd user unit (its cgroup names the unit) or the LaunchAgent (launchd
 *  names its label in XPC_SERVICE_NAME). */
export function underService(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, cgroup: string | null): boolean {
  if (platform === 'darwin') return env.XPC_SERVICE_NAME === LAUNCHD_LABEL
  if (platform === 'linux') return cgroup !== null && cgroup.split('\n').some((l) => l.endsWith(`/${UNIT_NAME}`))
  return false
}

export interface SelfUpdateDeps {
  file: string
  installed: string
  status: (now: number) => UpdateStatus
  /** why auto is refused here (autoRefusal over this install), read live */
  refusal: () => string | null
  /** starts the documented update to `to` (and its way back to `from`); never awaited */
  start: (from: string, to: string) => void
  /** where the update's output goes, said in the failure row */
  logShown: string
  now?: () => number
}

export class SelfUpdateError extends Error {}

export class SelfUpdate {
  private readonly now: () => number
  constructor(private readonly d: SelfUpdateDeps) {
    this.now = d.now ?? Date.now
  }

  private read(): Stored {
    try {
      const raw = JSON.parse(readFileSync(this.d.file, 'utf8')) as Stored
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }

  private write(s: Stored): void {
    atomicWriteJson(this.d.file, s, { mode: 0o600 })
  }

  /** The stored mode, with auto read as manual wherever auto is refused
   *  (an install moved to an image keeps its file, never its auto). */
  mode(): SelfMode {
    const m = this.read().mode
    if (m === 'auto') return this.d.refusal() === null ? 'auto' : 'manual'
    return m === 'pinned' ? 'pinned' : 'manual'
  }

  view(): SelfUpdateView {
    const s = this.read()
    const refusal = this.d.refusal()
    return {
      mode: this.mode(),
      offers: refusal === null ? ['manual', 'auto', 'pinned'] : ['manual', 'pinned'],
      autoRefusal: refusal,
      failedVersion: s.failedVersion ?? null,
      last: s.last ? { from: s.last.from, to: s.last.to, at: new Date(s.last.at).toISOString(), ok: s.last.ok } : null,
    }
  }

  setMode(mode: unknown): SelfUpdateView {
    if (mode !== 'manual' && mode !== 'auto' && mode !== 'pinned') throw new SelfUpdateError('the switch is manual, auto or pinned')
    const refusal = this.d.refusal()
    if (mode === 'auto' && refusal !== null) throw new SelfUpdateError(`auto is not offered: ${refusal}`)
    this.write({ ...this.read(), mode })
    return this.view()
  }

  /** At boot: what the last automatic update came to. Still on its `from`
   *  → its `to` failed (never retried by the switch); on its `to` → done. */
  boot(): void {
    const s = this.read()
    if (!s.pending) return
    const ok = s.pending.to === this.d.installed
    const next: Stored = { ...s, last: { ...s.pending, ok } }
    delete next.pending
    if (ok) delete next.failedVersion
    else next.failedVersion = s.pending.to
    this.write(next)
  }

  /** The switch's turn (the server's periodic tick): auto + a newer
   *  published release that has not failed + nothing in flight → start it. */
  tick(): boolean {
    const now = this.now()
    if (this.mode() !== 'auto') return false
    const s = this.read()
    const u = this.d.status(now)
    if (!u.newer || u.latest === null || u.latest === s.failedVersion) return false
    // one attempt in flight: a process that outlived a failed restart waits
    // an hour before it may try again
    if (s.pending && now - s.pending.at < 60 * 60_000) return false
    this.write({ ...s, pending: { from: this.d.installed, to: u.latest, at: now } })
    this.d.start(this.d.installed, u.latest)
    return true
  }

  /** Home's row: manual → the release is out; auto → only a release that
   *  did not come up; pinned → none. */
  row(now: number): InboxRow | null {
    const mode = this.mode()
    if (mode === 'pinned') return null
    const u = this.d.status(now)
    const s = this.read()
    if (s.failedVersion && s.last && !s.last.ok && s.last.to === s.failedVersion && !(u.latest !== null && isNewer(s.failedVersion, u.latest))) {
      return {
        kind: 'silosUpdate',
        key: `silos-update-failed:${s.failedVersion}`,
        urgency: 'routine',
        at: s.last.at,
        installed: this.d.installed,
        latest: s.failedVersion,
        installKind: u.kind,
        how: u.how,
        voice: `Silos' update to ${s.failedVersion} did not come up — still on ${this.d.installed}; what it said: ${this.d.logShown}`,
        clears: 'a newer release is out, or Silos is updated by hand (silos update)',
      }
    }
    if (mode === 'auto') return null
    return silosUpdateRow(u, now)
  }
}

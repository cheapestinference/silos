// update-check.ts — the rules that break invisibly: the version compare
// (a wrong one nags forever or never), the disabled switch (an install that
// said no must never touch the network), the cached checker's honesty
// (latest stays null until the registry answered), and the inbox row
// (absent unless strictly newer).
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UpdateCheck, detectInstallKind, howToUpdate, isNewer, type UpdateStatus } from '../src/update-check.js'
import { SelfUpdate, SelfUpdateError, autoRefusal, underService } from '../src/self-update.js'
import { silosUpdateRow } from '../src/inbox.js'

describe('isNewer — strictly newer MAJOR.MINOR.PATCH', () => {
  it('compares numerically, never as text', () => {
    expect(isNewer('0.3.0', '0.3.1')).toBe(true)
    expect(isNewer('0.3.1', '0.3.0')).toBe(false)
    expect(isNewer('0.3.0', '0.3.0')).toBe(false)
    expect(isNewer('0.9.0', '0.10.0')).toBe(true) // 10 > 9, not '1' < '9'
    expect(isNewer('0.3.9', '1.0.0')).toBe(true)
    expect(isNewer('1.0.0', '0.9.9')).toBe(false)
  })
  it('an unreadable version is never newer', () => {
    expect(isNewer('0.3.0', 'latest')).toBe(false)
    expect(isNewer('garbage', '0.3.1')).toBe(false)
    expect(isNewer('0.3.0', '')).toBe(false)
  })
})

describe('detectInstallKind — only what the environment honestly says', () => {
  it('Railway by its own vars, a git checkout by the repo, npm otherwise', () => {
    expect(detectInstallKind({ env: { RAILWAY_ENVIRONMENT: 'production' }, rootDir: '/nonexistent' })).toBe('railway')
    const checkout = mkdtempSync(join(tmpdir(), 'upd-'))
    mkdirSync(join(checkout, '.git'))
    expect(detectInstallKind({ env: {}, rootDir: checkout })).toBe('git')
    expect(detectInstallKind({ env: {}, rootDir: '/nonexistent' })).toBe(existsSync('/.dockerenv') ? 'docker' : 'npm')
  })
  it('every kind has its one update line', () => {
    for (const kind of ['npm', 'docker', 'railway', 'git'] as const) expect(howToUpdate(kind)).not.toBe('')
  })
})

describe('UpdateCheck — the cached checker', () => {
  it('answers installed at once and latest only after the registry answered', async () => {
    let calls = 0
    const check = new UpdateCheck({
      installed: '0.3.0',
      kind: 'npm',
      env: {},
      fetchLatest: async () => {
        calls++
        return '0.4.0'
      },
    })
    const first = check.status()
    expect(first).toMatchObject({ installed: '0.3.0', latest: null, newer: false })
    await new Promise((r) => setTimeout(r, 0))
    expect(check.status()).toMatchObject({ latest: '0.4.0', newer: true })
    expect(calls).toBe(1) // within the TTL nothing refetches
  })
  it('SILOS_NO_UPDATE_CHECK never fetches and never claims a version', async () => {
    let calls = 0
    const check = new UpdateCheck({
      installed: '0.3.0',
      kind: 'npm',
      env: { SILOS_NO_UPDATE_CHECK: '1' },
      fetchLatest: async () => {
        calls++
        return '9.9.9'
      },
    })
    expect(check.status()).toMatchObject({ latest: null, newer: false })
    await new Promise((r) => setTimeout(r, 0))
    expect(check.status().newer).toBe(false)
    expect(calls).toBe(0)
  })
  it('a failed fetch stays silent and keeps the last good answer', async () => {
    let fail = false
    const check = new UpdateCheck({ installed: '0.3.0', kind: 'npm', env: {}, ttlMs: 0, fetchLatest: async () => (fail ? null : '0.3.1') })
    check.status()
    await new Promise((r) => setTimeout(r, 0))
    expect(check.status().latest).toBe('0.3.1')
    fail = true
    check.status()
    await new Promise((r) => setTimeout(r, 0))
    expect(check.status().latest).toBe('0.3.1')
  })
})

describe('silosUpdateRow — one routine row, only when strictly newer', () => {
  const base = { installed: '0.3.0', kind: 'npm', how: 'npm install -g silosplatform@latest' }
  it('absent without a checker, an answer, or a newer version', () => {
    expect(silosUpdateRow(null, 1)).toBeNull()
    expect(silosUpdateRow({ ...base, latest: null, newer: false }, 1)).toBeNull()
    expect(silosUpdateRow({ ...base, latest: '0.3.0', newer: false }, 1)).toBeNull()
  })
  it('present and routine when newer, keyed by the version so a new release is a new row', () => {
    const row = silosUpdateRow({ ...base, latest: '0.4.0', newer: true }, 7)
    expect(row).toMatchObject({ kind: 'silosUpdate', key: 'silos-update:0.4.0', urgency: 'routine', installed: '0.3.0', latest: '0.4.0' })
  })
})

describe("Silos' own upgrade switch (self-update.ts)", () => {
  const status = (latest: string | null, installed = '0.6.1'): UpdateStatus => ({
    installed,
    kind: 'npm',
    latest,
    newer: latest !== null && isNewer(installed, latest),
    how: howToUpdate('npm'),
  })
  function make(o: { latest?: string | null; installed?: string; refusal?: string | null; file?: string } = {}) {
    const file = o.file ?? join(mkdtempSync(join(tmpdir(), 'self-update-')), 'self-update.json')
    const started: string[] = []
    const box = { latest: o.latest ?? '0.7.0' }
    let t = 1_000_000
    const s = new SelfUpdate({
      file,
      installed: o.installed ?? '0.6.1',
      status: () => status(box.latest, o.installed ?? '0.6.1'),
      refusal: () => o.refusal ?? null,
      start: (from, to) => started.push(`${from}→${to}`),
      logShown: '/home/user/.silos/logs/self-update.log',
      now: () => t,
    })
    return {
      s,
      started,
      file,
      box,
      later: (ms: number) => {
        t += ms
      },
    }
  }

  it('auto is offered only for an npm global install running as the service; everywhere else it is refused and the words say how', () => {
    expect(autoRefusal({ kind: 'npm', origin: 'installed', service: true })).toBeNull()
    expect(autoRefusal({ kind: 'npm', origin: 'installed', service: false })).toMatch(/silos service install/)
    expect(autoRefusal({ kind: 'npm', origin: 'npx', service: true })).toMatch(/npx silosplatform@latest/)
    expect(autoRefusal({ kind: 'git', origin: 'source', service: true })).toMatch(/git pull/)
    expect(autoRefusal({ kind: 'docker', origin: 'installed', service: true })).toMatch(/docker pull/)
    expect(autoRefusal({ kind: 'railway', origin: 'installed', service: true })).toMatch(/Railway/)
    const { s, started } = make({ refusal: 'this Silos runs from a source checkout — git pull, npm install, npm run build' })
    expect(s.view()).toMatchObject({ mode: 'manual', offers: ['manual', 'pinned'] })
    expect(() => s.setMode('auto')).toThrow(SelfUpdateError)
    expect(s.tick()).toBe(false)
    expect(started).toEqual([])
  })

  it("under the service: the systemd unit's cgroup, or the LaunchAgent's label", () => {
    expect(underService('linux', {}, '0::/user.slice/user-1000.slice/user-manager/app.slice/silos.service')).toBe(true)
    expect(underService('linux', {}, '0::/user.slice/user-1000.slice/session-3.scope')).toBe(false)
    expect(underService('darwin', { XPC_SERVICE_NAME: 'com.silosplatform.silos' }, null)).toBe(true)
    expect(underService('darwin', {}, null)).toBe(false)
  })

  it('the switch persists; manual raises the release row, pinned none, auto none while it takes it', () => {
    const { s, file } = make()
    expect(s.row(0)).toMatchObject({ kind: 'silosUpdate', latest: '0.7.0' })
    s.setMode('pinned')
    expect(make({ file }).s.view().mode).toBe('pinned')
    expect(s.row(0)).toBeNull()
    s.setMode('auto')
    expect(s.row(0)).toBeNull()
    expect(() => s.setMode('weekly')).toThrow(SelfUpdateError)
  })

  it('auto starts the documented update once; a release that did not come up is said once, never retried, and a newer one is taken', () => {
    const { s, started, file, box, later } = make()
    s.setMode('auto')
    expect(s.tick()).toBe(true)
    expect(started).toEqual(['0.6.1→0.7.0'])
    // in flight: no second start
    expect(s.tick()).toBe(false)
    // the next boot is still 0.6.1: 0.7.0 failed
    const after = make({ file })
    after.s.boot()
    expect(after.s.view()).toMatchObject({ failedVersion: '0.7.0', last: { to: '0.7.0', ok: false } })
    expect(after.s.row(0)).toMatchObject({ kind: 'silosUpdate', key: 'silos-update-failed:0.7.0' })
    later(2 * 60 * 60_000)
    expect(after.s.tick()).toBe(false)
    expect(after.started).toEqual([])
    // 0.7.1 is out: taken, and the failure row gives way
    after.box.latest = '0.7.1'
    expect(after.s.row(0)).toBeNull()
    expect(after.s.tick()).toBe(true)
    expect(after.started).toEqual(['0.6.1→0.7.1'])
    // a boot on 0.7.1: done, the failure forgotten
    const done = make({ file, installed: '0.7.1', latest: '0.7.1' })
    done.s.boot()
    expect(done.s.view()).toMatchObject({ failedVersion: null, last: { to: '0.7.1', ok: true } })
    void box
  })
})

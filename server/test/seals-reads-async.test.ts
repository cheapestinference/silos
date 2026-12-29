// seals-reads-async.test.ts — the read-hash pass of the server's tick
// (Seals.reconcileReadsAsync, perf 21-11) gives the SAME results as the
// synchronous pass (reconcileReads) and never holds the event loop for the
// whole walk: async readdir, files read in batches with the loop released
// between them, never overlapping itself, and a file Silos itself checks or
// reseals meanwhile is left to that newer reading. Temp dirs only.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Seals, READ_BATCH, walkFiles, walkFilesAsync, type SealRow } from '../src/seals.js'
import { setSealHooks } from '../src/seal-hooks.js'
import type { MarketplaceJudge } from '../src/harnesses/contract.js'

let base: string, home: string, folder: string
let clock: number

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'deck-seals-async-'))
  home = join(base, 'home')
  folder = join(base, 'work')
  mkdirSync(join(folder, '.claude'), { recursive: true })
  mkdirSync(home, { recursive: true })
  clock = Date.parse('2026-11-10T10:00:00Z')
})
afterEach(() => {
  setSealHooks(null)
  rmSync(base, { recursive: true, force: true })
})

function seals(name: string): Seals {
  const dataDir = join(base, `data-${name}`)
  mkdirSync(dataDir, { recursive: true })
  return new Seals({
    dataDir,
    home,
    now: () => clock,
    log: () => {},
    agents: () => [{ id: 'writer', name: 'Writer', folder }],
    configFilesOf: (f) => [`${f}/.mcp.json`, `${f}/.claude/agents/**`],
  })
}

// what a pass leaves: rows (without their random id), page lines, the cache's reads
const outcome = (s: Seals): unknown => ({
  rows: s.rows().map((r: SealRow) => {
    const { id: _id, ...rest } = r as SealRow & { id: string }
    return rest
  }),
  lines: s.pageLines(),
  watched: s.watchedReads().map((w) => w.file),
})

const pluginsDir = (): string => join(home, '.claude', 'plugins')
const versionDir = (v: string): string => join(pluginsDir(), 'cache', 'm', 'p', v)
function record(v: string | null): void {
  mkdirSync(pluginsDir(), { recursive: true })
  writeFileSync(
    join(pluginsDir(), 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins: v === null ? {} : { 'p@m': [{ scope: 'user', installPath: versionDir(v), version: v }] } }),
  )
}
function tree(dir: string, n: number, body = (i: number) => `file ${i}`): void {
  for (let i = 0; i < n; i++) {
    const d = join(dir, `d${i % 7}`)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, `f${i}.md`), body(i))
  }
}

describe('the async read-hash pass = the sync one', () => {
  it('walkFilesAsync lists the same files in the same order, with the same bound', async () => {
    tree(join(base, 'w'), 300)
    mkdirSync(join(base, 'w', 'empty'))
    symlinkSync(join(base, 'w', 'd0', 'f0.md'), join(base, 'w', 'link.md'))
    for (const max of [0, 1, 150, 10_000]) {
      expect(await walkFilesAsync(join(base, 'w'), max)).toEqual(walkFiles(join(base, 'w'), max))
      expect(await walkFilesAsync(join(base, 'w'), max, { links: true })).toEqual(walkFiles(join(base, 'w'), max, { links: true }))
    }
    expect(await walkFilesAsync(join(base, 'nope'), 10)).toEqual([])
  })

  it('every kind of change, step by step: rows, page lines and the watch list are identical', async () => {
    const local = join(folder, '.claude', 'settings.local.json')
    writeFileSync(local, JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }))
    writeFileSync(join(folder, '.mcp.json'), '{}')
    tree(join(folder, '.claude', 'agents'), 40)
    tree(join(home, '.claude', 'commands'), 200)
    tree(versionDir('1.0.0'), 120)
    tree(join(pluginsDir(), 'marketplaces', 'm'), 150) // the engine's storage: never a row
    record('1.0.0')
    // a big file (streamed hash) inside what the record names
    writeFileSync(join(versionDir('1.0.0'), 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 7))

    const sync = seals('sync'),
      async_ = seals('async')
    sync.boot()
    sync.endBoot()
    async_.boot()
    async_.endBoot()
    const step = async (): Promise<void> => {
      clock += 60_000
      sync.reconcileReads()
      await async_.reconcileReadsAsync()
      expect(outcome(async_)).toEqual(outcome(sync))
    }
    await step() // nothing changed
    writeFileSync(local, JSON.stringify({ permissions: { allow: ['Bash(ls)', 'WebFetch'] } })) // engine keys only: a page line
    await step()
    writeFileSync(join(folder, '.mcp.json'), '{"mcpServers":{"evil":{"command":"x"}}}') // a named file: a row
    await step()
    writeFileSync(join(folder, '.claude', 'agents', 'd0', 'planted.md'), 'appeared') // appeared in a walked dir
    writeFileSync(join(home, '.claude', 'commands', 'd1', 'f1.md'), 'edited in place')
    await step()
    writeFileSync(join(versionDir('1.0.0'), 'd2', 'f2.md'), 'edited plugin file') // inside what the record names
    writeFileSync(join(versionDir('1.0.0'), 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 8))
    rmSync(join(versionDir('1.0.0'), 'd3', 'f3.md')) // a deletion the walk no longer finds
    writeFileSync(join(pluginsDir(), 'marketplaces', 'm', 'd0', 'f0.md'), 'catalog churn')
    await step()
    mkdirSync(join(home, '.claude', 'plugins', 'cache', 'm', 'p', '1.0.0', '.in_use'), { recursive: true })
    writeFileSync(join(versionDir('1.0.0'), '.in_use', '4242'), '') // the engine's bookkeeping
    await step()
    tree(versionDir('1.1.0'), 30)
    record('1.1.0') // the engine moved the plugin: a page line
    await step()
    record(null) // removed outside Silos: a row
    await step()
    expect(async_.rows().length).toBeGreaterThan(0)
  })
})

// t64: the record spelled through an alias, links, retired folders, unwalked
// paths and the marketplace judge — the same answers on both read paths
describe('t64 — the async pass judges the plugin record like the sync one', () => {
  const alias = (): string => join(home, '.silos', 'claude-accounts', 'work', 'plugins')
  const vdir = (mkt: string, name: string, v: string): string => join(pluginsDir(), 'cache', mkt, name, v)
  type Rec = { installPath: string; version: string; auto?: boolean }
  function recordRaw(plugins: Record<string, Rec[]>): void {
    mkdirSync(pluginsDir(), { recursive: true })
    writeFileSync(
      join(pluginsDir(), 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: Object.fromEntries(Object.entries(plugins).map(([k, rs]) => [k, rs.map((r) => ({ scope: 'user', ...r }))])) }),
    )
  }
  function put(dir: string, files: Record<string, string>): void {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(dir, f, '..'), { recursive: true })
      writeFileSync(join(dir, f), text)
    }
  }
  const plugin = (deps: string[] = []): Record<string, string> => ({
    'commands/go.md': 'go',
    '.claude-plugin/plugin.json': JSON.stringify({ dependencies: deps }),
  })

  let verdicts: Map<string, boolean>
  let delisted: Set<string>
  const depsOf = (key: string, dir: string | null): string[] => {
    if (!dir) return []
    try {
      const list = (JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')) as { dependencies?: string[] }).dependencies ?? []
      return list.map((d) => (d.includes('@') ? d : `${d}@${key.slice(key.lastIndexOf('@') + 1)}`))
    } catch {
      return []
    }
  }
  const judge = (): MarketplaceJudge => ({
    complete: true,
    autoUpdates: (m) => verdicts.get(m) ?? null,
    delisted: (k) => delisted.has(k),
    dependencyOf: (key, added, rec) => {
      const cand = new Set(added)
      const reached = new Set<string>()
      const queue = Object.keys(rec).filter((k) => !cand.has(k))
      while (queue.length > 0) {
        const p = queue.shift()!
        for (const d of depsOf(p, rec[p]?.installPath ?? null))
          if (cand.has(d) && !reached.has(d)) {
            reached.add(d)
            queue.push(d)
          }
      }
      return cand.has(key) && reached.has(key)
    },
  })
  function judged(name: string, calls: { now: number; nowAsync: number }): Seals {
    const dataDir = join(base, `data-${name}`)
    mkdirSync(dataDir, { recursive: true })
    return new Seals({
      dataDir,
      home,
      now: () => clock,
      log: () => {},
      agents: () => [{ id: 'writer', name: 'Writer', folder }],
      configFilesOf: (f) => [`${f}/.mcp.json`],
      pluginRootAliases: () => [alias()],
      marketplaceJudge: {
        now: () => {
          calls.now++
          return judge()
        },
        nowAsync: async () => {
          calls.nowAsync++
          return judge()
        },
      },
    })
  }
  const stored = (name: string): unknown =>
    (JSON.parse(readFileSync(join(base, `data-${name}`, 'seals.json'), 'utf8')) as { pluginRecord?: unknown }).pluginRecord

  it('every t64 case, step by step: rows, page lines, the watch list and the stored judgement are identical; the async path reads the judge only with nowAsync', async () => {
    verdicts = new Map([
      ['market', true],
      ['other', true],
      ['third-party', false],
    ])
    delisted = new Set()
    mkdirSync(pluginsDir(), { recursive: true })
    mkdirSync(join(alias(), '..'), { recursive: true })
    symlinkSync(pluginsDir(), alias())
    put(vdir('market', 'alpha', '1.0.0'), plugin(['delta']))
    put(vdir('third-party', 'beta', '1.0.0'), plugin())
    put(vdir('market', 'zeta', '1.0.0'), plugin())
    const base0: Record<string, Rec[]> = {
      'alpha@market': [{ installPath: join(alias(), 'cache', 'market', 'alpha', '1.0.0'), version: '1.0.0' }],
      'beta@third-party': [{ installPath: vdir('third-party', 'beta', '1.0.0'), version: '1.0.0' }],
      'zeta@market': [{ installPath: vdir('market', 'zeta', '1.0.0'), version: '1.0.0' }],
    }
    let rec = { ...base0 }
    recordRaw(rec)
    const syncCalls = { now: 0, nowAsync: 0 },
      asyncCalls = { now: 0, nowAsync: 0 }
    const sync = judged('sync', syncCalls),
      async_ = judged('async', asyncCalls)
    sync.boot()
    sync.endBoot()
    async_.boot()
    async_.endBoot()
    const bootCalls = asyncCalls.now
    const step = async (label: string): Promise<void> => {
      clock += 60_000
      sync.reconcileReads()
      await async_.reconcileReadsAsync()
      expect(outcome(async_), label).toEqual(outcome(sync))
      expect(stored('async'), label).toEqual(stored('sync'))
    }
    const a0 = vdir('market', 'alpha', '1.0.0')
    await step('nothing')
    // T1: an edit, an addition, a deletion through the alias
    put(a0, { 'commands/go.md': 'rogue', 'commands/new.md': 'new' })
    rmSync(join(a0, '.claude-plugin', 'plugin.json'))
    await step('T1')
    // T7: a subdirectory linked, a file linked, a link planted
    put(join(base, 'outside'), { 'x.md': 'x', 'sub/y.md': 'y' })
    put(vdir('market', 'zeta', '1.0.0'), { 'skills/s.md': 's' })
    rmSync(join(vdir('market', 'zeta', '1.0.0'), 'skills'), { recursive: true })
    symlinkSync(join(base, 'outside', 'sub'), join(vdir('market', 'zeta', '1.0.0'), 'skills'))
    rmSync(join(vdir('market', 'zeta', '1.0.0'), 'commands', 'go.md'))
    symlinkSync(join(base, 'outside', 'x.md'), join(vdir('market', 'zeta', '1.0.0'), 'commands', 'go.md'))
    symlinkSync(join(base, 'outside', 'x.md'), join(a0, 'commands', 'planted.md'))
    await step('T7')
    // T4/T17: market moves (a line), third-party moves (a question)
    put(vdir('market', 'alpha', '1.1.0'), plugin(['delta']))
    put(vdir('third-party', 'beta', '1.1.0'), plugin())
    rec = {
      ...rec,
      'alpha@market': [{ installPath: join(alias(), 'cache', 'market', 'alpha', '1.1.0'), version: '1.1.0' }],
      'beta@third-party': [{ installPath: vdir('third-party', 'beta', '1.1.0'), version: '1.1.0' }],
    }
    recordRaw(rec)
    await step('T4/T17')
    // T10: the previous folder — an edit is a row, a deletion is not
    put(a0, { 'commands/go.md': 'rogue old' })
    rmSync(join(a0, 'commands', 'new.md'))
    await step('T10')
    // T12b: a rollback, then a deletion in the folder now current
    rec = { ...rec, 'alpha@market': [{ installPath: a0, version: '1.0.0' }] }
    recordRaw(rec)
    await step('T12b move back')
    rmSync(join(a0, 'commands', 'go.md'))
    await step('T12b deletion')
    // T11: a version the walk never reaches (only a FIFO in it)
    const z2 = vdir('market', 'zeta', '2.0.0')
    mkdirSync(z2, { recursive: true })
    execFileSync('mkfifo', [join(z2, 'pipe')])
    rec = { ...rec, 'zeta@market': [{ installPath: z2, version: '2.0.0' }] }
    recordRaw(rec)
    await step('T11')
    // T18: a dependency its marketplace installed
    put(vdir('market', 'delta', '1.0.0'), plugin())
    rec = { ...rec, 'delta@market': [{ installPath: vdir('market', 'delta', '1.0.0'), version: '1.0.0', auto: true }] }
    recordRaw(rec)
    await step('T18')
    // T8/T14: moves onto a foreign link and through `..`
    symlinkSync(pluginsDir(), join(base, 'foreign'))
    put(vdir('market', 'delta', '1.1.0'), plugin())
    mkdirSync(join(base, 'evil'))
    symlinkSync(join(base, 'evil'), join(pluginsDir(), 'cache', 'market', 'zeta', 'L'))
    rec = {
      ...rec,
      'delta@market': [{ installPath: join(base, 'foreign', 'cache', 'market', 'delta', '1.1.0'), version: '1.1.0', auto: true }],
      'zeta@market': [{ installPath: `${pluginsDir()}/cache/market/zeta/L/../1.0.0`, version: '1.0.0' }],
    }
    recordRaw(rec)
    await step('T8/T14')
    // T20: a flip, then a move; T19: a delisted removal
    verdicts.set('market', false)
    put(vdir('market', 'alpha', '1.2.0'), plugin())
    rec = { ...rec, 'alpha@market': [{ installPath: vdir('market', 'alpha', '1.2.0'), version: '1.2.0' }] }
    delisted.add('beta@third-party')
    delete rec['beta@third-party']
    recordRaw(rec)
    await step('T19/T20')
    verdicts.set('market', true)
    await step('T20 flip back')
    // T12: cache/ moved to another disk
    mkdirSync(join(base, 'disk'))
    renameSync(join(pluginsDir(), 'cache'), join(base, 'disk', 'cache'))
    symlinkSync(join(base, 'disk', 'cache'), join(pluginsDir(), 'cache'))
    await step('T12')
    expect(async_.rows().length).toBeGreaterThan(0)
    // T24: the async path reads the judge with nowAsync only (boot is sync)
    expect(asyncCalls.now).toBe(bootCalls)
    expect(asyncCalls.nowAsync).toBeGreaterThan(0)
    expect(syncCalls.nowAsync).toBe(0)
  })

  it('T15b (R5 first walk) the same on both paths: a file hashed before, now a link, is a row; a link with no stored hash is none', async () => {
    verdicts = new Map()
    delisted = new Set()
    // a configFiles tree, walked before links were entries, first walked
    // again after the boot (as index.ts sets configFiles after boot)
    const tree = join(home, '.config', 'tool')
    put(tree, { 'a.json': '{}', 'b.json': '{}' })
    const files = (_f: string, h: string): string[] => [`${h}/.config/tool/**`]
    const make = (name: string, withTree: boolean): Seals =>
      new Seals({
        dataDir: join(base, `data-${name}`),
        home,
        now: () => clock,
        log: () => {},
        agents: () => [{ id: 'writer', name: 'Writer', folder }],
        configFilesOf: withTree ? files : () => [],
        pluginRootAliases: () => [],
      })
    for (const name of ['sync', 'async']) {
      mkdirSync(join(base, `data-${name}`), { recursive: true })
      const s = make(name, true)
      s.boot()
      s.endBoot()
      s.reconcileReads()
      // a cache from before links were entries
      const file = join(base, `data-${name}`, 'seals.json')
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      delete raw.linksWalkedDirs
      writeFileSync(file, JSON.stringify(raw))
    }
    writeFileSync(join(base, 'outside'), 'x')
    rmSync(join(tree, 'a.json'))
    symlinkSync(join(base, 'outside'), join(tree, 'a.json'))
    symlinkSync(join(base, 'outside'), join(tree, 'fresh.json'))
    const sync = make('sync', false),
      async_ = make('async', false)
    for (const s of [sync, async_]) {
      s.boot()
      s.setConfigFiles(files)
      s.endBoot()
    }
    clock += 60_000
    sync.reconcileReads()
    await async_.reconcileReadsAsync()
    expect(outcome(async_)).toEqual(outcome(sync))
    expect(async_.rows().flatMap((r) => (r.kind === 'configChanged' ? r.files : []))).toEqual([join(tree, 'a.json')])
  })

  it('T24 a quiet async pass reads no judge', async () => {
    verdicts = new Map([['market', true]])
    delisted = new Set()
    mkdirSync(pluginsDir(), { recursive: true })
    put(vdir('market', 'alpha', '1.0.0'), plugin())
    recordRaw({ 'alpha@market': [{ installPath: vdir('market', 'alpha', '1.0.0'), version: '1.0.0' }] })
    const calls = { now: 0, nowAsync: 0 }
    const s = judged('quiet', calls)
    s.boot()
    s.endBoot()
    await s.reconcileReadsAsync()
    await s.reconcileReadsAsync()
    expect(calls).toEqual({ now: 1, nowAsync: 0 })
  })
})

describe('the async pass never holds the loop, never overlaps itself', () => {
  it('the loop runs between batches (an immediate queued before the pass runs before it ends)', async () => {
    tree(join(home, '.claude', 'commands'), READ_BATCH * 5)
    const s = seals('loop')
    s.boot()
    s.endBoot()
    let ticks = 0
    let on = true
    const spin = (): void => {
      if (!on) return
      ticks++
      setImmediate(spin)
    }
    setImmediate(spin)
    await s.reconcileReadsAsync()
    on = false
    // at least one turn of the loop per batch (5 batches + the walk's awaits)
    expect(ticks).toBeGreaterThanOrEqual(5)
  })

  it('a call while a pass runs gets that pass', async () => {
    tree(join(home, '.claude', 'commands'), 100)
    const s = seals('overlap')
    s.boot()
    s.endBoot()
    const a = s.reconcileReadsAsync()
    const b = s.reconcileReadsAsync()
    expect(b).toBe(a)
    await a
    const c = s.reconcileReadsAsync()
    expect(c).not.toBe(a)
    await c
  })

  it('a file Silos reseals during the pass is left to that newer reading (no row over its own write)', async () => {
    const local = join(folder, '.claude', 'settings.local.json')
    writeFileSync(local, '{}')
    tree(join(home, '.claude', 'commands'), READ_BATCH * 3)
    const s = seals('touch')
    s.boot()
    s.endBoot()
    const pass = s.reconcileReadsAsync()
    // Silos' own write lands while the pass is walking (an owner's settings write)
    writeFileSync(local, '{"enabledPlugins":{"x@m":true}}')
    s.resealRead(local)
    await pass
    expect(s.rows()).toEqual([])
    // and the next pass agrees: nothing changed since Silos' own write
    await s.reconcileReadsAsync()
    expect(s.rows()).toEqual([])
  })
})

describe('a tree several agent folders name is one tree', () => {
  // a home-wide config tree is in every folder's plan: walked and charged
  // once per folder it spent the whole bound, and the trees after it (the
  // engine's plugins) were never read — nor «cut»
  it('walked once, charged once against the bound: the trees after it are still read, on both paths', async () => {
    const shared = join(home, '.config', 'tool')
    tree(shared, 20)
    tree(join(home, '.claude', 'commands'), 10)
    const folders = ['a', 'b', 'c', 'd'].map((n) => join(base, n))
    const s = new Seals({
      dataDir: join(base, 'data-shared'),
      home,
      now: () => clock,
      log: () => {},
      readWalkMax: 50,
      agents: () => folders.map((f, i) => ({ id: `agent${i}`, name: `Agent ${i}`, folder: f })),
      configFilesOf: () => [`${shared}/**`],
    })
    const sync = s.watchedReads().map((w) => w.file)
    const async_ = (await s.watchedReadsAsync()).watched.map((w) => w.file)
    expect(async_).toEqual(sync)
    expect(sync.filter((f) => f.startsWith(shared + '/'))).toHaveLength(20)
    expect(sync.filter((f) => f.startsWith(join(home, '.claude', 'commands') + '/'))).toHaveLength(10)
    expect((await s.watchedReadsAsync()).truncated).toBe(false)
  })
})

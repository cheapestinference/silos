import { describe, it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, lstatSync, symlinkSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { claudeMarketplaceJudge, MARKETPLACE_GATE_ENV } from '../src/harnesses/claude-code/marketplace-autoupdate.js'
import { agentFoldersOf } from '../src/seals.js'
import { gitRootAnswer } from '../src/claude-project-key.js'
import type { MarketplaceJudge, MarketplaceJudgeCtx } from '../src/harnesses/contract.js'
import { readClaudeSettings, writeCleanupPeriodDays, CLEANUP_DEFAULT_DAYS } from '../src/harnesses/claude-code/settings.js'

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'deck-claude-settings-'))
}

describe('claude-settings (transcript retention)', () => {
  it('with no file -> default 30 and explicit=false', () => {
    const d = dir()
    const v = readClaudeSettings(join(d, 'settings.json'))
    expect(v).toMatchObject({ cleanupPeriodDays: CLEANUP_DEFAULT_DAYS, explicit: false })
  })

  it('reads the key if it exists and preserves the rest of the file on write (prior backup, atomic)', () => {
    const d = dir()
    const p = join(d, 'settings.json')
    writeFileSync(p, JSON.stringify({ model: 'opus', hooks: { Stop: [] }, cleanupPeriodDays: 30 }, null, 2))
    expect(readClaudeSettings(p)).toMatchObject({ cleanupPeriodDays: 30, explicit: true })
    const backups = join(d, 'backups')
    const r = writeCleanupPeriodDays(p, 3650, backups)
    expect(r.view).toMatchObject({ cleanupPeriodDays: 3650, explicit: true })
    expect(r.backup && existsSync(r.backup)).toBe(true)
    const after = JSON.parse(readFileSync(p, 'utf8'))
    expect(after).toEqual({ model: 'opus', hooks: { Stop: [] }, cleanupPeriodDays: 3650 })
    expect(readdirSync(backups)).toHaveLength(1)
    expect(readdirSync(d).some((f) => f.startsWith('settings.json.tmp'))).toBe(false)
  })

  it('creates the file if it does not exist (no backup) and rejects invalid values', () => {
    const d = dir()
    const p = join(d, 'settings.json')
    const r = writeCleanupPeriodDays(p, 3650, join(d, 'b'))
    expect(r.backup).toBeNull()
    expect(JSON.parse(readFileSync(p, 'utf8'))).toEqual({ cleanupPeriodDays: 3650 })
    expect(() => writeCleanupPeriodDays(p, 0, join(d, 'b'))).toThrow('invalid cleanupPeriodDays')
    expect(() => writeCleanupPeriodDays(p, 1.5, join(d, 'b'))).toThrow()
    expect(() => writeCleanupPeriodDays(p, 99999, join(d, 'b'))).toThrow()
  })

  it('does not overwrite a corrupt settings.json', () => {
    const d = dir()
    const p = join(d, 'settings.json')
    writeFileSync(p, '{ not json')
    expect(() => writeCleanupPeriodDays(p, 3650, join(d, 'b'))).toThrow()
    expect(readFileSync(p, 'utf8')).toBe('{ not json')
  })
})

describe('claude-settings — push notifications + Silos hooks', () => {
  it('reads agentPushNotifEnabled (absent → true) and toggles it preserving the rest', async () => {
    const { readClaudeSettings, writeAgentPushNotif } = await import('../src/harnesses/claude-code/settings.js')
    const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'cs-'))
    const path = join(dir, 'settings.json')
    writeFileSync(path, JSON.stringify({ theme: 'dark', agentPushNotifEnabled: true }))
    expect(readClaudeSettings(path).agentPushNotifEnabled).toBe(true)
    expect(readClaudeSettings(join(dir, 'missing.json')).agentPushNotifEnabled).toBe(true) // absent → default on
    const { view } = writeAgentPushNotif(path, false, join(dir, 'bk'))
    expect(view.agentPushNotifEnabled).toBe(false)
    expect(JSON.parse(readFileSync(path, 'utf8')).theme).toBe('dark') // rest untouched
  })

  it('todoTools: reads env.CLAUDE_CODE_ENABLE_TODO_TOOLS; on sets only that key, off removes only it', async () => {
    const { readClaudeSettings, writeTodoTools } = await import('../src/harnesses/claude-code/settings.js')
    const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'cs-'))
    const path = join(dir, 'settings.json')
    writeFileSync(path, JSON.stringify({ theme: 'dark', env: { OTHER: 'x' } }))
    expect(readClaudeSettings(path).todoTools).toBe(false)
    const on = writeTodoTools(path, true, join(dir, 'bk'))
    expect(on.view.todoTools).toBe(true)
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    expect(saved.env).toEqual({ OTHER: 'x', CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' })
    expect(saved.theme).toBe('dark') // rest untouched
    const off = writeTodoTools(path, false, join(dir, 'bk'))
    expect(off.view.todoTools).toBe(false)
    expect(JSON.parse(readFileSync(path, 'utf8')).env).toEqual({ OTHER: 'x' }) // only its key removed
  })

  it('hooks status reads the wiring (a script that exists); install adds ONLY what is missing, additively', async () => {
    const { readClaudeSettings, installSilosHooks } = await import('../src/harnesses/claude-code/settings.js')
    const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { mkdirSync } = await import('node:fs')
    const dir = mkdtempSync(join(tmpdir(), 'cs-'))
    const path = join(dir, 'settings.json')
    const hooksDir = join(dir, 'plugin', 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    for (const s of ['session-start.sh', 'pre-cron.sh']) writeFileSync(join(hooksDir, s), '#!/bin/sh\n')
    writeFileSync(
      path,
      JSON.stringify({
        hooks: { SessionStart: [{ matcher: 'startup|resume|clear', hooks: [{ type: 'command', command: join(hooksDir, 'session-start.sh') }] }] },
      }),
    )
    const v = readClaudeSettings(path)
    expect(v.hooks).toEqual({ briefing: 'installed', cronGate: 'missing' })
    const { view } = installSilosHooks(path, join(dir, 'bk'), hooksDir)
    expect(view.hooks).toEqual({ briefing: 'installed', cronGate: 'installed' })
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    expect(raw.hooks.SessionStart).toHaveLength(1) // the existing entry was not duplicated
    expect(raw.hooks.PreToolUse[0].matcher).toBe('CronCreate')
    // idempotent: a second install writes nothing new
    expect(installSilosHooks(path, join(dir, 'bk'), hooksDir).backup).toBeNull()
  })

  it('install writes each hook as hooks.json declares it: every source, a timeout, the path quoted for the shell', async () => {
    const { installSilosHooks, SILOS_HOOK_ENTRIES } = await import('../src/harnesses/claude-code/settings.js')
    const { mkdtempSync, mkdirSync, cpSync, readFileSync } = await import('node:fs')
    const { execFileSync } = await import('node:child_process')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const dir = mkdtempSync(join(tmpdir(), 'cs-'))
    // a hooks dir whose path has a space and a quote: the command must stay one word
    const hooksDir = join(dir, "it's a plugin", 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    cpSync(fileURLToPath(new URL('../../plugin/hooks/', import.meta.url)), hooksDir, { recursive: true })
    const path = join(dir, 'settings.json')
    installSilosHooks(path, join(dir, 'bk'), hooksDir)
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    const start = raw.hooks.SessionStart[0]
    expect(start.matcher).toBe(SILOS_HOOK_ENTRIES.SessionStart.matcher)
    expect(start.matcher.split('|').sort()).toEqual(['clear', 'compact', 'fork', 'resume', 'startup'])
    expect(start.hooks[0].timeout).toBe(SILOS_HOOK_ENTRIES.SessionStart.timeout)
    expect(raw.hooks.PreToolUse[0].hooks[0].timeout).toBe(SILOS_HOOK_ENTRIES.PreToolUse.timeout)
    // run as Claude Code runs a command hook (sh -c): the quoted path resolves
    const out = execFileSync('sh', ['-c', raw.hooks.PreToolUse[0].hooks[0].command], {
      input: JSON.stringify({ tool_input: { recurring: true } }),
      env: { PATH: process.env.PATH ?? '', SILOS_AGENT_ID: 'writer', SILOS_API: 'http://127.0.0.1:9' },
      encoding: 'utf8',
    })
    expect(JSON.parse(out).hookSpecificOutput.permissionDecision).toBe('deny')
  })
  it("uninstall removes Silos' two hooks and nothing else; a second uninstall writes nothing", async () => {
    const { installSilosHooks, uninstallSilosHooks } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const path = join(d, 'settings.json')
    const hooksDir = join(d, 'plugin', 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    for (const s of ['session-start.sh', 'pre-cron.sh']) writeFileSync(join(hooksDir, s), '#!/bin/sh\n')
    const theirs = {
      model: 'opus',
      hooks: {
        SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: '/opt/tools/greet.sh' }] }],
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '/opt/tools/audit.sh' }] }],
        Stop: [{ hooks: [{ type: 'command', command: '/opt/tools/bell.sh' }] }],
      },
    }
    writeFileSync(path, JSON.stringify(theirs))
    installSilosHooks(path, join(d, 'bk'), hooksDir)
    // a Silos command that shares an entry with someone else's: only ours leaves it
    const mixed = JSON.parse(readFileSync(path, 'utf8'))
    mixed.hooks.SessionStart[0].hooks.push({ type: 'command', command: join(hooksDir, 'session-start.sh') })
    writeFileSync(path, JSON.stringify(mixed))
    const r = uninstallSilosHooks(path, join(d, 'bk'))
    expect(r.view.hooks).toEqual({ briefing: 'missing', cronGate: 'missing' })
    expect(r.backup && existsSync(r.backup)).toBe(true)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(theirs)
    expect(uninstallSilosHooks(path, join(d, 'bk')).backup).toBeNull()
  })

  it('uninstall of a broken wiring works too, and leaves no empty `hooks` behind', async () => {
    const { uninstallSilosHooks } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const path = join(d, 'settings.json')
    writeFileSync(
      path,
      JSON.stringify({
        theme: 'dark',
        hooks: {
          SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: join(d, 'gone', 'hooks', 'session-start.sh') }] }],
          PreToolUse: [{ matcher: 'CronCreate', hooks: [{ type: 'command', command: join(d, 'gone', 'hooks', 'pre-cron.sh') }] }],
        },
      }),
    )
    uninstallSilosHooks(path, join(d, 'bk'))
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ theme: 'dark' })
  })

  it('a settings.json that is a symlink stays one: every writer goes through to the real file', async () => {
    const { installSilosHooks, uninstallSilosHooks, writeAgentPushNotif } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const real = join(d, 'dotfiles', 'claude-settings.json')
    mkdirSync(join(d, 'dotfiles'))
    mkdirSync(join(d, 'home'))
    writeFileSync(real, JSON.stringify({ theme: 'dark' }))
    const path = join(d, 'home', 'settings.json')
    symlinkSync(join('..', 'dotfiles', 'claude-settings.json'), path) // relative, as dotfile managers write it
    const hooksDir = join(d, 'plugin', 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    for (const s of ['session-start.sh', 'pre-cron.sh']) writeFileSync(join(hooksDir, s), '#!/bin/sh\n')
    const writers: Array<[() => unknown, (o: Record<string, any>) => void]> = [
      [() => installSilosHooks(path, join(d, 'bk'), hooksDir), (o) => expect(o.hooks.PreToolUse[0].matcher).toBe('CronCreate')],
      [() => uninstallSilosHooks(path, join(d, 'bk')), (o) => expect(o.hooks).toBeUndefined()],
      [() => writeAgentPushNotif(path, false, join(d, 'bk')), (o) => expect(o.agentPushNotifEnabled).toBe(false)],
      [() => writeCleanupPeriodDays(path, 90, join(d, 'bk')), (o) => expect(o.cleanupPeriodDays).toBe(90)],
    ]
    for (const [write, check] of writers) {
      write()
      expect(lstatSync(path).isSymbolicLink()).toBe(true)
      const o = JSON.parse(readFileSync(real, 'utf8'))
      expect(o.theme).toBe('dark')
      check(o)
    }
    // a link whose target does not exist yet: the file is created where it points
    const fresh = join(d, 'home', 'fresh.json')
    symlinkSync(join(d, 'dotfiles', 'fresh.json'), fresh)
    writeCleanupPeriodDays(fresh, 90, join(d, 'bk'))
    expect(lstatSync(fresh).isSymbolicLink()).toBe(true)
    expect(JSON.parse(readFileSync(join(d, 'dotfiles', 'fresh.json'), 'utf8'))).toEqual({ cleanupPeriodDays: 90 })
  })
})

// the ONE writer of the user's settings file (spec scopes §8): the five
// older writers and the «This machine» line go through it
describe("editUserSettings — the user file's one writer", () => {
  it('keeps every other key and entry; a no-op writes nothing', async () => {
    const { editUserSettings } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const path = join(d, 'settings.json')
    const hooks = { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: '/x/session-start.sh' }] }] }
    writeFileSync(path, JSON.stringify({ hooks, model: 'opus', enabledPlugins: { a: true } }))
    editUserSettings(path, (o) => {
      ;(o.enabledPlugins as Record<string, boolean>).b = false
      return true
    })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ hooks, model: 'opus', enabledPlugins: { a: true, b: false } })
    const before = readFileSync(path, 'utf8')
    expect(editUserSettings(path, () => false)).toEqual({ changed: false, backup: null })
    expect(readFileSync(path, 'utf8')).toBe(before)
  })

  it("refuses a file that isn't JSON, isn't an object or can't be read — untouched, the file named", async () => {
    const { editUserSettings, UserSettingsError } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const path = join(d, 'settings.json')
    for (const bad of ['{ nope', '"a string"', '[]', 'null']) {
      writeFileSync(path, bad)
      let err: unknown = null
      try {
        editUserSettings(path, (o) => {
          o.x = 1
          return true
        })
      } catch (e) {
        err = e
      }
      expect(err).toBeInstanceOf(UserSettingsError)
      expect((err as Error).message).toContain(path)
      expect(readFileSync(path, 'utf8')).toBe(bad)
    }
    // a directory where the file should be: can't be read
    const asDir = join(d, 'dir-settings.json')
    mkdirSync(asDir)
    expect(() =>
      editUserSettings(asDir, (o) => {
        o.x = 1
        return true
      }),
    ).toThrow(UserSettingsError)
    // absent: created
    const fresh = join(d, 'nested', 'settings.json')
    editUserSettings(fresh, (o) => {
      o.x = 1
      return true
    })
    expect(JSON.parse(readFileSync(fresh, 'utf8'))).toEqual({ x: 1 })
  })

  it("re-applies the change when the file moved before the rename — the other writer's key survives", async () => {
    const { editUserSettings } = await import('../src/harnesses/claude-code/settings.js')
    const d = dir()
    const path = join(d, 'settings.json')
    writeFileSync(path, JSON.stringify({ model: 'opus' }))
    let raced = false
    editUserSettings(
      path,
      (o) => {
        o.enabledPlugins = { a: false }
        return true
      },
      {
        beforeRename: () => {
          if (!raced) {
            raced = true
            writeFileSync(path, JSON.stringify({ model: 'opus', theme: 'light' }))
          }
        },
      },
    )
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ model: 'opus', theme: 'light', enabledPlugins: { a: false } })
    // no temp file left beside it
    expect(readdirSync(d).filter((f) => f.includes('.tmp-'))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// the marketplace judge (seals.ts R8): Claude Code 2.1.332's effective
// autoUpdate per marketplace, emulated from its files (spec t64 §3b/§3c).
// Engine knowledge: the real default names appear here, and only here.
// ---------------------------------------------------------------------------

describe('marketplace judge — effective autoUpdate as Claude Code 2.1.332 computes it', () => {
  type World = { base: string; home: string; dataDir: string; managedDir: string }
  const json = (p: string, v: unknown): void => {
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v))
  }
  function world(): World {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'deck-judge-')))
    const w = { base, home: join(base, 'home'), dataDir: join(base, 'data'), managedDir: join(base, 'managed') }
    mkdirSync(join(w.home, '.claude', 'plugins'), { recursive: true })
    mkdirSync(w.dataDir, { recursive: true })
    return w
  }
  const known = (w: World, v: unknown): void => json(join(w.home, '.claude', 'plugins', 'known_marketplaces.json'), v)
  const user = (w: World, v: unknown): void => json(join(w.home, '.claude', 'settings.json'), v)
  const claudeJson = (w: World, v: unknown): void => json(join(w.home, '.claude.json'), v)
  const ekm = (entries: Record<string, Record<string, unknown>>): { extraKnownMarketplaces: Record<string, unknown> } => ({
    extraKnownMarketplaces: Object.fromEntries(Object.entries(entries).map(([k, e]) => [k, { source: { source: 'github', repo: `example/${k}` }, ...e }])),
  })
  const git = { source: { source: 'git', url: 'https://example.com/m.git' } }
  type Opts = { folders?: Array<{ folder: string | null }> | null; consoleEnv?: Record<string, string> | null }
  const ctx = (w: World, o: Opts = {}): MarketplaceJudgeCtx => ({
    dataDir: w.dataDir,
    home: w.home,
    managedDir: w.managedDir,
    folders: () => (o.folders === undefined ? [] : o.folders),
    consoleEnv: () => (o.consoleEnv === undefined ? {} : o.consoleEnv),
  })
  const judge = (w: World, o: Opts = {}): MarketplaceJudge => claudeMarketplaceJudge(ctx(w, o), 'linux').now()
  const trust = (w: World, key: string, accepted = true): void => claudeJson(w, { projects: { [key]: { hasTrustDialogAccepted: accepted } } })
  const project = (folder: string, v: unknown): void => json(join(folder, '.claude', 'settings.json'), v)
  const gitInit = (dir: string): void => {
    mkdirSync(dir, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', dir])
    execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'])
  }

  it('precedence: a settings entry beats the known entry, which beats the default; the known entry alone decides when no settings declare it', () => {
    const w = world()
    known(w, { 'acme-tools': { ...git, autoUpdate: true }, 'claude-plugins-official': { ...git, autoUpdate: false }, 'other-tools': { ...git } })
    expect(judge(w).autoUpdates('acme-tools')).toBe(true)
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(false)
    user(w, ekm({ 'acme-tools': { autoUpdate: false }, 'claude-plugins-official': { autoUpdate: true } }))
    expect(judge(w).autoUpdates('acme-tools')).toBe(false)
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(true)
    expect(judge(w).autoUpdates('other-tools')).toBe(false)
  })

  it("defaults: the official names on (any case), the off-list, a reserved name and a third party off; a claude.ai or plugin-directory source can't be told", () => {
    const w = world()
    const names = ['claude-plugins-official', 'Claude-Plugins-Official', 'knowledge-work-plugins', 'first-party-plugins', 'healthcare', 'acme-tools']
    known(w, {
      ...Object.fromEntries(names.map((n) => [n, git])),
      'ai-synced': { source: { source: 'claudeai' } },
      'dir-src': { source: { source: 'pluginDirectory' } },
    })
    const j = judge(w)
    expect(names.map((n) => j.autoUpdates(n))).toEqual([true, true, false, false, false, false])
    expect(j.autoUpdates('ai-synced')).toBeNull()
    expect(j.autoUpdates('dir-src')).toBeNull()
    expect(j.complete).toBe(true)
  })

  it("the account's own updater switch (.claude.json), the host pin and an unknown console env", () => {
    const w = world()
    known(w, { 'claude-plugins-official': git })
    claudeJson(w, { autoUpdates: false, installMethod: 'npm' })
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(false)
    claudeJson(w, { autoUpdates: false, installMethod: 'native', autoUpdatesProtectedForNative: true })
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(true)
    expect(judge(w, { consoleEnv: { CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST: '1' } }).autoUpdates('claude-plugins-official')).toBeNull()
    const blind = judge(w, { consoleEnv: null })
    expect(blind.autoUpdates('claude-plugins-official')).toBeNull()
    expect(blind.complete).toBe(false)
  })

  it("the host pin: only an unset value or «false» is no pin — «0» or any other value can't be told, never on", () => {
    const w = world()
    known(w, { 'claude-plugins-official': git })
    const pinned = (v: string): boolean | null =>
      judge(w, { consoleEnv: { CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST: v } }).autoUpdates('claude-plugins-official')
    expect(['0', 'no', 'yes'].map(pinned)).toEqual([null, null, null])
    expect(['false', ''].map(pinned)).toEqual([true, true])
  })

  it("a git call that fails is no «not a repository»: that folder's context can't be told, never trusted or untrusted by guess", () => {
    const w = world()
    known(w, { 'claude-plugins-official': git })
    const repo = join(w.base, 'repo')
    gitInit(repo)
    const sub = join(repo, 'sub')
    // the repository says off, trusted at its root
    project(sub, ekm({ 'claude-plugins-official': { autoUpdate: false } }))
    trust(w, repo)
    expect(gitRootAnswer(sub)).toEqual({ root: repo })
    expect(gitRootAnswer(w.home)).toEqual({ root: null })
    expect(judge(w, { folders: [{ folder: sub }] }).autoUpdates('claude-plugins-official')).toBe(false)
    // no git at all: the trust key is unknown — null, never the default «on»
    vi.stubEnv('PATH', join(w.base, 'no-bin'))
    try {
      expect(gitRootAnswer(sub)).toBeNull()
      expect(judge(w, { folders: [{ folder: sub }] }).autoUpdates('claude-plugins-official')).toBeNull()
    } finally {
      vi.unstubAllEnvs()
    }
    // git answers with an error of its own (a broken .git file)
    const odd = join(w.base, 'odd')
    json(join(odd, '.git'), 'garbage')
    expect(gitRootAnswer(odd)).toBeNull()
    expect(judge(w, { folders: [{ folder: odd }] }).autoUpdates('claude-plugins-official')).toBeNull()
  })

  it('the env gates: off in the console env or a settings env block, the rule again when forced; the host pin «managed» counts a managed true only', () => {
    const w = world()
    known(w, { 'claude-plugins-official': git, 'acme-tools': git })
    expect(judge(w, { consoleEnv: { DISABLE_AUTOUPDATER: '1' } }).autoUpdates('claude-plugins-official')).toBe(false)
    expect(judge(w, { consoleEnv: { DISABLE_AUTOUPDATER: '1', FORCE_AUTOUPDATE_PLUGINS: '1' } }).autoUpdates('claude-plugins-official')).toBe(true)
    user(w, { env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } })
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(false)
    user(w, {})
    json(join(w.managedDir, 'managed-settings.json'), ekm({ 'acme-tools': { autoUpdate: true } }))
    const pinned = judge(w, { consoleEnv: { CLAUDE_CODE_AUTOUPDATER_DISABLED_BY_HOST: 'managed' } })
    expect(pinned.autoUpdates('acme-tools')).toBe(true)
    expect(pinned.autoUpdates('claude-plugins-official')).toBe(false)
  })

  it("the consoles' env comes from tmux's global environment alone; Silos' own env only on a definite «no server» or no tmux; unknown otherwise, retried", async () => {
    const { TerminalService } = await import('../src/terminal-service.js')
    const { AgentRegistry } = await import('../src/agent-registry.js')
    const { claudeSessionIndex } = await import('../src/harnesses/claude-code/reader.js')
    const w = world()
    known(w, { 'claude-plugins-official': git })
    const registry = new AgentRegistry(join(w.base, 'agents.json'))
    registry.load()
    const index = claudeSessionIndex(join(w.base, 'projects'), join(w.base, 'cache.json'))
    const services: Array<InstanceType<typeof TerminalService>> = []
    const service = (runner: () => Promise<string>): InstanceType<typeof TerminalService> => {
      const s = new TerminalService(registry, index, 30 * 60_000, 60_000, {
        tmuxSocket: `judge-fake-${process.pid}`,
        tmuxRunner: runner,
        consoleEnvNames: () => MARKETPLACE_GATE_ENV,
        sessionsDir: join(w.base, 'sessions'),
        appendDir: join(w.base, 'append'),
        envDir: join(w.base, 'env'),
      })
      services.push(s)
      return s
    }
    const fail = (e: Record<string, unknown>) => async (): Promise<string> => {
      throw Object.assign(new Error('tmux failed'), e)
    }
    const verdict = (s: InstanceType<typeof TerminalService>): boolean | null =>
      claudeMarketplaceJudge({ ...ctx(w), consoleEnv: () => s.consoleEnv() }, 'linux')
        .now()
        .autoUpdates('claude-plugins-official')
    vi.stubEnv('DISABLE_AUTOUPDATER', '1')
    try {
      // tmux answers without the switch: the server's own env does not count
      const clean = service(async () => 'PATH=/usr/bin\nHOME=/home/user\n')
      await clean.refreshConsoleEnv()
      expect(verdict(clean)).toBe(true)
      const off = service(async () => 'PATH=/usr/bin\nDISABLE_AUTOUPDATER=1\n')
      await off.refreshConsoleEnv()
      expect(verdict(off)).toBe(false)
      // no server: the next console starts it with Silos' clean env
      const none = service(fail({ status: 1, signal: null, stderr: 'no server running on /tmp/tmux-1000/judge' }))
      await none.refreshConsoleEnv()
      expect(verdict(none)).toBe(false)
      // no tmux at all: definite too
      const missing = service(fail({ code: 'ENOENT' }))
      await missing.refreshConsoleEnv()
      expect(verdict(missing)).toBe(false)
      // a timeout: unknown — and read again next time
      let first = true
      const slow = service(async () => {
        if (first) {
          first = false
          throw Object.assign(new Error('timeout'), { status: null, signal: 'SIGKILL', stderr: '' })
        }
        return 'PATH=/usr/bin\n'
      })
      expect(slow.consoleEnv()).toBeNull()
      await slow.refreshConsoleEnv()
      expect(verdict(slow)).toBeNull()
      await slow.refreshConsoleEnv()
      expect(verdict(slow)).toBe(true)
    } finally {
      vi.unstubAllEnvs()
      for (const s of services) {
        s.killAll()
        s.stopReaper()
      }
    }
  })

  it('trust: a project entry counts only where the account trusts the folder (keyed at the repository root); an unreadable .claude.json makes every marketplace of its contexts undeterminable', () => {
    const w = world()
    const folder = join(w.base, 'work')
    project(folder, ekm({ 'acme-tools': { autoUpdate: true } }))
    known(w, { 'claude-plugins-official': git, 'acme-tools': git })
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('acme-tools')).toBe(false)
    trust(w, folder)
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('acme-tools')).toBe(true)
    trust(w, folder, false)
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('acme-tools')).toBe(false)
    // an unreadable .claude.json: every marketplace of that account's contexts
    claudeJson(w, '{ not json')
    const j = judge(w, { folders: [{ folder }] })
    expect(j.autoUpdates('acme-tools')).toBeNull()
    expect(j.autoUpdates('claude-plugins-official')).toBeNull()
    // inside a repository the key is its root, not the folder
    const repo = join(w.base, 'repo')
    gitInit(repo)
    const sub = join(repo, 'sub')
    project(sub, ekm({ 'acme-tools': { autoUpdate: true } }))
    trust(w, sub)
    expect(judge(w, { folders: [{ folder: sub }] }).autoUpdates('acme-tools')).toBe(false)
    trust(w, repo)
    expect(judge(w, { folders: [{ folder: sub }] }).autoUpdates('acme-tools')).toBe(true)
  })

  it("the local file: at the repository root (a worktree's at its main checkout's); a pre-2.1.211 copy in the folder loses to the root's on the same name", () => {
    const w = world()
    const repo = join(w.base, 'repo')
    gitInit(repo)
    const sub = join(repo, 'sub')
    mkdirSync(sub, { recursive: true })
    json(join(repo, '.claude', 'settings.local.json'), ekm({ 'acme-tools': { autoUpdate: true } }))
    json(join(sub, '.claude', 'settings.local.json'), ekm({ 'acme-tools': { autoUpdate: false }, 'beta-tools': { autoUpdate: true } }))
    trust(w, repo)
    const j = judge(w, { folders: [{ folder: sub }] })
    expect(j.autoUpdates('acme-tools')).toBe(true)
    expect(j.autoUpdates('beta-tools')).toBe(true)
    const wt = join(w.base, 'wt')
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', wt])
    expect(judge(w, { folders: [{ folder: wt }] }).autoUpdates('acme-tools')).toBe(true)
  })

  it('the context set: a folderless agent reads managed + user; a broken project file, a broken agents.json, an archived or other-engine agent', () => {
    const w = world()
    known(w, { 'claude-plugins-official': git, 'acme-tools': git })
    user(w, ekm({ 'acme-tools': { autoUpdate: true } }))
    expect(judge(w, { folders: [{ folder: null }] }).autoUpdates('acme-tools')).toBe(true)
    const broken = join(w.base, 'broken')
    project(broken, '{ nope')
    const j = judge(w, { folders: [{ folder: broken }] })
    expect(j.autoUpdates('acme-tools')).toBeNull()
    expect(j.autoUpdates('claude-plugins-official')).toBeNull()
    // the folders come from agents.json: archived and other-engine agents are no context
    const off = join(w.base, 'off')
    project(off, ekm({ 'acme-tools': { autoUpdate: false } }))
    trust(w, off)
    const agents = Buffer.from(
      JSON.stringify({ agents: [{ id: 'a', folder: off, archived: true }, { id: 'b', folder: off, framework: 'opencode' }, { id: 'c' }] }),
    )
    const folders = agentFoldersOf(agents, (fw) => (fw ?? 'claude-code') === 'claude-code')
    expect(folders).toEqual([{ folder: null }])
    expect(judge(w, { folders }).autoUpdates('acme-tools')).toBe(true)
    expect(agentFoldersOf(null)).toEqual([])
    const unparsable = agentFoldersOf(Buffer.from('{ nope'))
    expect(unparsable).toBeNull()
    const blind = judge(w, { folders: unparsable })
    expect(blind.autoUpdates('acme-tools')).toBeNull()
    expect(blind.complete).toBe(false)
    // no agents: the accounts alone (managed + user)
    expect(judge(w, { folders: [] }).autoUpdates('acme-tools')).toBe(true)
  })

  it("whole-entry merge: a project entry without autoUpdate masks the user's; managed beats both; a later drop-in replaces the managed file's entry whole", () => {
    const w = world()
    known(w, { 'claude-plugins-official': git, 'acme-tools': git })
    const folder = join(w.base, 'work')
    user(w, ekm({ 'acme-tools': { autoUpdate: true }, 'claude-plugins-official': { autoUpdate: false } }))
    project(folder, ekm({ 'acme-tools': {}, 'claude-plugins-official': {} }))
    trust(w, folder)
    const j = judge(w, { folders: [{ folder }] })
    expect(j.autoUpdates('acme-tools')).toBe(false)
    expect(j.autoUpdates('claude-plugins-official')).toBe(true)
    json(join(w.managedDir, 'managed-settings.json'), ekm({ 'acme-tools': { autoUpdate: true } }))
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('acme-tools')).toBe(true)
    json(join(w.managedDir, 'managed-settings.d', '20-x.json'), ekm({ 'acme-tools': {} }))
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('acme-tools')).toBe(false)
  })

  it("contexts: two folders that disagree can't be told, agreeing ones give their value; two accounts the same", () => {
    const w = world()
    known(w, { 'acme-tools': git })
    const a = join(w.base, 'a'),
      b = join(w.base, 'b')
    project(a, ekm({ 'acme-tools': { autoUpdate: true } }))
    project(b, ekm({ 'acme-tools': { autoUpdate: false } }))
    claudeJson(w, { projects: { [a]: { hasTrustDialogAccepted: true }, [b]: { hasTrustDialogAccepted: true } } })
    expect(judge(w, { folders: [{ folder: a }, { folder: b }] }).autoUpdates('acme-tools')).toBeNull()
    project(b, ekm({ 'acme-tools': { autoUpdate: true } }))
    expect(judge(w, { folders: [{ folder: a }, { folder: b }] }).autoUpdates('acme-tools')).toBe(true)
    user(w, ekm({ 'acme-tools': { autoUpdate: true } }))
    const acct = join(w.dataDir, 'claude-accounts', 'work')
    json(join(acct, 'settings.json'), ekm({ 'acme-tools': { autoUpdate: false } }))
    expect(judge(w).autoUpdates('acme-tools')).toBeNull()
    json(join(acct, 'settings.json'), ekm({ 'acme-tools': { autoUpdate: true } }))
    expect(judge(w).autoUpdates('acme-tools')).toBe(true)
  })

  it('undeterminable: server-managed settings cached, a managed allowlist, a seed dir, a name in no file', () => {
    const w = world()
    known(w, { 'claude-plugins-official': git })
    expect(judge(w).autoUpdates('claude-plugins-official')).toBe(true)
    expect(judge(w).autoUpdates('nowhere-tools')).toBeNull()
    expect(judge(w, { consoleEnv: { CLAUDE_CODE_PLUGIN_SEED_DIR: '/opt/seed' } }).autoUpdates('claude-plugins-official')).toBeNull()
    json(join(w.managedDir, 'managed-settings.json'), { strictKnownMarketplaces: [] })
    expect(judge(w).autoUpdates('claude-plugins-official')).toBeNull()
    rmSync(w.managedDir, { recursive: true })
    json(join(w.home, '.claude', 'remote-settings.json'), {})
    expect(judge(w).autoUpdates('claude-plugins-official')).toBeNull()
  })

  it('the plugin directory: a project-scope autoUpdate is ignored, a user-scope one applies', () => {
    const w = world()
    const folder = join(w.base, 'work')
    project(folder, ekm({ 'anthropic-plugin-directory': { autoUpdate: false } }))
    trust(w, folder)
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('anthropic-plugin-directory')).toBeNull()
    user(w, ekm({ 'anthropic-plugin-directory': { autoUpdate: false } }))
    expect(judge(w, { folders: [{ folder }] }).autoUpdates('anthropic-plugin-directory')).toBe(false)
  })

  it('delisted: a key flagged in flagged-plugins.json; nothing on a broken file', () => {
    const w = world()
    const flagged = join(w.home, '.claude', 'plugins', 'flagged-plugins.json')
    json(flagged, { plugins: { 'alpha@acme-tools': { flaggedAt: '2026-11-01T00:00:00Z' } } })
    expect(judge(w).delisted('alpha@acme-tools')).toBe(true)
    expect(judge(w).delisted('beta@acme-tools')).toBe(false)
    json(flagged, '{ nope')
    expect(judge(w).delisted('alpha@acme-tools')).toBe(false)
  })

  it("a parent's dependencies: its manifest's, else its catalog entry's — read where known_marketplaces.json says the catalog is, a local directory included", () => {
    const w = world()
    const local = join(w.base, 'local-mkt')
    json(join(local, '.claude-plugin', 'marketplace.json'), {
      name: 'local-tools',
      plugins: [{ name: 'alpha', source: './alpha', dependencies: ['beta', { name: 'gamma', marketplace: 'other-tools' }] }],
    })
    known(w, { 'local-tools': { source: { source: 'directory', path: local }, installLocation: local } })
    const parent = join(w.base, 'cache', 'alpha')
    json(join(parent, '.claude-plugin', 'plugin.json'), { name: 'alpha' })
    const added = ['beta@local-tools', 'gamma@other-tools', 'gamma@local-tools']
    const rec = { 'alpha@local-tools': { installPath: parent }, ...Object.fromEntries(added.map((k) => [k, { installPath: null }])) }
    const j = judge(w)
    expect(added.map((k) => j.dependencyOf(k, added, rec))).toEqual([true, true, false])
    // the manifest's own list wins over the catalog's
    json(join(parent, '.claude-plugin', 'plugin.json'), { name: 'alpha', dependencies: ['gamma'] })
    const k = judge(w)
    expect(added.map((x) => k.dependencyOf(x, added, rec))).toEqual([false, false, true])
  })

  it('now() and nowAsync() give the same judge over the same files', async () => {
    const w = world()
    const repo = join(w.base, 'repo')
    gitInit(repo)
    project(repo, ekm({ 'acme-tools': { autoUpdate: true }, 'beta-tools': { autoUpdate: false } }))
    trust(w, repo)
    known(w, { 'claude-plugins-official': git, 'knowledge-work-plugins': git, 'ai-synced': { source: { source: 'claudeai' } } })
    json(join(w.home, '.claude', 'plugins', 'flagged-plugins.json'), { plugins: { 'x@acme-tools': {} } })
    const names = ['acme-tools', 'beta-tools', 'claude-plugins-official', 'knowledge-work-plugins', 'ai-synced', 'nowhere-tools']
    const src = claudeMarketplaceJudge(ctx(w, { folders: [{ folder: repo }, { folder: null }] }), 'linux')
    const a = src.now(),
      b = await src.nowAsync()
    expect(names.map((n) => b.autoUpdates(n))).toEqual(names.map((n) => a.autoUpdates(n)))
    expect([b.complete, b.delisted('x@acme-tools')]).toEqual([a.complete, a.delisted('x@acme-tools')])
  })
})

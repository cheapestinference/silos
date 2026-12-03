// pty-helper.test.ts — node-pty's macOS spawn-helper ships without its exec
// bit; without it every console fails with «posix_spawnp failed».
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensurePtyHelpersExecutable, ptyHelpers, ptyPackageDir } from '../src/pty-helper.js'

describe('node-pty spawn-helper', () => {
  let dir: string
  const helper = (rel: string, mode: number): string => {
    const p = join(dir, rel)
    mkdirSync(join(p, '..'), { recursive: true })
    writeFileSync(p, 'bin')
    chmodSync(p, mode)
    return p
  }
  const exec = (p: string): boolean => (statSync(p).mode & 0o111) === 0o111
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pty-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('on macOS every helper without its exec bit is made executable, and only those are reported', () => {
    const arm = helper('prebuilds/darwin-arm64/spawn-helper', 0o644)
    const x64 = helper('prebuilds/darwin-x64/spawn-helper', 0o755)
    const built = helper('build/Release/spawn-helper', 0o600)
    helper('prebuilds/win32-x64/winpty-agent.exe', 0o644)
    expect(ptyHelpers(dir).sort()).toEqual([arm, built, x64].sort())
    const r = ensurePtyHelpersExecutable({ platform: 'darwin', ptyDir: dir })
    expect(r.fixed.sort()).toEqual([arm, built].sort())
    expect(r.refused).toEqual([])
    expect([arm, x64, built].every(exec)).toBe(true)
  })

  it('off macOS nothing is touched', () => {
    const arm = helper('prebuilds/darwin-arm64/spawn-helper', 0o644)
    expect(ensurePtyHelpersExecutable({ platform: 'linux', ptyDir: dir })).toEqual({ fixed: [], refused: [] })
    expect(exec(arm)).toBe(false)
  })

  it('resolves the real node-pty this server loads', () => {
    expect(ptyPackageDir()).toMatch(/node-pty$/)
  })
})

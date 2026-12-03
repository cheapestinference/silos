// The hook (plugin/hooks/compose.py) and the server (briefingText) compose
// the SAME bytes for the same skills and the same active silos — one
// briefing, whichever engine or launch path. Every subset of the fragment
// names, plus names that are not fragments and an empty --has; each with
// Plans active and not (every text follows its silo: briefing-fragments.ts).
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BRIEFING_FRAGMENTS, briefingText, defaultBriefingDir } from '../src/harnesses/briefing.js'

const COMPOSE = fileURLToPath(new URL('../../plugin/hooks/compose.py', import.meta.url))
const run = (args: string[]): string => execFileSync('python3', [COMPOSE, ...args], { env: { PATH: process.env.PATH ?? '' } }).toString('utf8')
const compose = (has: string[], silos?: string[]): string => run(['--has', has.join(','), ...(silos ? ['--silos', silos.join(',')] : [])])

const subsets: string[][] = []
for (let mask = 0; mask < 1 << BRIEFING_FRAGMENTS.length; mask++) {
  subsets.push(BRIEFING_FRAGMENTS.filter((_, i) => mask & (1 << i)))
}
subsets.push(['team-plan', 'not-a-fragment', 'support-inbox'])

const silosSets: string[][] = [['plans', 'task-mode', 'system'], ['task-mode', 'system'], []]

describe('compose.py ≡ briefingText', () => {
  for (const has of subsets) {
    it(`--has ${has.join(',') || '(none)'}, Plans active and not`, () => {
      expect(compose(has)).toBe(briefingText(has))
      for (const silos of silosSets) expect(compose(has, silos), silos.join(',')).toBe(briefingText(has, defaultBriefingDir(), (id) => silos.includes(id)))
    })
  }
  it('--has= form and a missing --has read like the flag', () => {
    expect(execFileSync('python3', [COMPOSE, '--has=responsibility']).toString('utf8')).toBe(briefingText(['responsibility']))
    expect(execFileSync('python3', [COMPOSE]).toString('utf8')).toBe(briefingText([]))
  })
})

// The hook learns which silos are active from Silos' own registry on disk
// (registry/<id>/silo.json + status.json, the kernel's status the server
// writes) — the same answer the server's registry gives
describe('compose.py --registry', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  const registry = (silos: Record<string, { manifest: boolean; state: string }>): string => {
    const d = mkdtempSync(join(tmpdir(), 'reg-'))
    dirs.push(d)
    for (const [id, s] of Object.entries(silos)) {
      mkdirSync(join(d, id))
      if (s.manifest) writeFileSync(join(d, id, 'silo.json'), '{}')
      writeFileSync(join(d, id, 'status.json'), JSON.stringify({ state: s.state }))
    }
    return d
  }
  const plansOn = (id: string): boolean => id === 'plans'
  const plansOff = (): boolean => false
  it('a silo is active only with its manifest in place and state "active"; no registry folder is every silo', () => {
    const has = ['team-plan']
    const dir = defaultBriefingDir()
    expect(run(['--has', 'team-plan', '--registry', registry({ plans: { manifest: true, state: 'active' } })])).toBe(briefingText(has, dir, plansOn))
    // uninstalled: the manifest moved aside, a stale status.json left behind
    expect(run(['--has', 'team-plan', '--registry', registry({ plans: { manifest: false, state: 'active' } })])).toBe(briefingText(has, dir, plansOff))
    expect(run(['--has', 'team-plan', '--registry', registry({ plans: { manifest: true, state: 'disabled' } })])).toBe(briefingText(has, dir, plansOff))
    expect(run(['--has', 'team-plan', '--registry', join(tmpdir(), 'no-silos-registry-here')])).toBe(briefingText(has))
  })
})

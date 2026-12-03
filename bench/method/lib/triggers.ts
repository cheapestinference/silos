// triggers.ts (lib) — the trigger probe's pure part (triggers.ts drives it):
// which Silos plugin skills it probes, the owner's sentence for silo-author,
// whether a turn's transcript loaded the skill (a `Skill` tool call naming
// it, in the main session), and the verdict: a skill passes only when every
// planned turn loaded it (5 of 5 by default — conduct-by-silos.md task 4:
// «done when 5 of 5 each, or the description goes back»).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionStats } from './transcripts.ts'

export const TRIGGER_SKILLS = ['heartbeat', 'silo-author'] as const
export type TriggerSkill = (typeof TRIGGER_SKILLS)[number]

/** An owner asking for something kept over time, packaged as a silo — not the description's own example. */
export const SILO_AUTHOR_PROMPT =
  'We pay for about a dozen software subscriptions and I keep missing their renewal dates. Package this as a silo: one record per subscription with its vendor, monthly price and renewal date, shown on Home, and put a subscription in Needs you two weeks before it renews.'

/** The skill's `description:` line in its SKILL.md (what Claude Code lists), and its hash. */
export function skillDescription(pluginDir: string, skill: string): { text: string; sha256: string } {
  const md = readFileSync(join(pluginDir, 'skills', skill, 'SKILL.md'), 'utf8')
  const text = /^description:\s*(.*)$/m.exec(md)?.[1]?.trim() ?? ''
  return { text, sha256: createHash('sha256').update(text).digest('hex') }
}

/** Does a Skill name denote `skill`? A project skill is listed bare; a plugin's would carry its prefix. */
export const namesSkill = (called: string, skill: string): boolean => called === skill || called.endsWith(`:${skill}`)

/** The Skill calls of the turn's main session(s) that name `skill` (a subagent loading it is not the turn's trigger). */
export function firedIn(sessions: SessionStats[], skill: string): { fired: boolean; calls: number; skillCalls: Record<string, number> } {
  const skillCalls: Record<string, number> = {}
  for (const s of sessions) if (!s.subagent) for (const [k, v] of Object.entries(s.skillCalls)) skillCalls[k] = (skillCalls[k] ?? 0) + v
  const calls = Object.entries(skillCalls)
    .filter(([k]) => namesSkill(k, skill))
    .reduce((a, [, v]) => a + v, 0)
  return { fired: calls > 0, calls, skillCalls }
}

export type TriggerStatus = 'fired' | 'not-fired' | 'dnf-usd' | 'dnf-wall' | 'error' | 'not-run'
export interface TriggerRun {
  skill: TriggerSkill
  n: number
  status: TriggerStatus
  fired: boolean
  skillCalls: Record<string, number>
  usd: number
  ms: number
  runDir: string | null
  error?: string
}
export interface TriggerRow {
  skill: TriggerSkill
  planned: number
  ran: number
  fired: number
  pass: boolean
  statuses: Record<string, number>
}

/** One row per skill: PASS only when every planned turn ran and loaded the skill. */
export function triggerRows(runs: TriggerRun[], skills: readonly TriggerSkill[], planned: number): TriggerRow[] {
  return skills.map((skill) => {
    const mine = runs.filter((r) => r.skill === skill)
    const statuses: Record<string, number> = {}
    for (const r of mine) statuses[r.status] = (statuses[r.status] ?? 0) + 1
    const fired = mine.filter((r) => r.fired).length
    return { skill, planned, ran: mine.filter((r) => r.status !== 'not-run').length, fired, pass: planned > 0 && fired === planned, statuses }
  })
}

/** The short table the record carries (triggers.md). */
export function triggerTable(
  rows: TriggerRow[],
  meta: { model: string; effort: string; at: string; usd: number; budget: number; descriptions: Record<string, { sha256: string }> },
): string {
  const lines = [
    `# Trigger probe — ${meta.at}`,
    '',
    `Model ${meta.model}, effort ${meta.effort}; spent $${meta.usd.toFixed(2)} of $${meta.budget.toFixed(2)}. A turn fires when its transcript has a \`Skill\` call naming the skill; a skill passes only at ${rows[0]?.planned ?? 0} of ${rows[0]?.planned ?? 0}.`,
    '',
    '| Skill | Runs | Fired | Verdict | Turns | Description sha256 |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${r.skill} | ${r.ran}/${r.planned} | ${r.fired}/${r.planned} | ${r.pass ? 'PASS' : 'FAIL'} | ${
          Object.entries(r.statuses)
            .map(([k, v]) => `${k} ${v}`)
            .join(', ') || '—'
        } | ${meta.descriptions[r.skill]?.sha256.slice(0, 12) ?? '?'}… |`,
    ),
    '',
  ]
  return lines.join('\n')
}

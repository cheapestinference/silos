// arms.ts — the arms and the review policy of the method benchmark
// (arm-matrix v2 §3–§4). Every arm gets the same prompt bytes, model,
// effort, Claude Code binary and permission mode (bypassPermissions,
// Silos' default); every method text reaches the agent the same way, as ONE
// project rules file (`.claude/rules/<name>.md`); the review policy is set
// the same way in every arm. They differ only in what is listed here.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BENCH = dirname(fileURLToPath(import.meta.url))
export const UPSTREAM = join(BENCH, '.upstream', 'superpowers-v7.0.2')
export const UPSTREAM_TAG = 'v7.0.2'
export const UPSTREAM_TAG_OBJECT = 'c62ffea8267a70de07583e153544d355b6748a56'
export const UPSTREAM_COMMIT = '22f0b463e7a5e579904dd6211a520321035526f7'
export const FORK = join(BENCH, 'fork', 'silos-superpowers')
/** E's routing text, frozen beside the fork (its hash goes into run.json) */
export const ROUTING_FILE = join(BENCH, 'fork', 'routing', 'silos-superpowers.md')
export const NOTES = join(BENCH, 'notes')

export type ArmId = 'A' | 'A+' | 'B' | 'C' | 'C+' | 'D' | 'D-chat' | 'E' | 'F'
export const ARM_IDS: readonly ArmId[] = ['A', 'A+', 'B', 'C', 'C+', 'D', 'D-chat', 'E', 'F']

/** The method texts, each one project rules file: the source and the path it gets in the project. */
export type NoteId = 'gist' | 'routing' | 'silos-method' | 'bootstrap'
export const NOTE_FILES: Record<Exclude<NoteId, 'bootstrap'>, { src: string; rules: string }> = {
  gist: { src: join(NOTES, 'gist.md'), rules: '.claude/rules/method-gist.md' },
  routing: { src: ROUTING_FILE, rules: '.claude/rules/silos-superpowers.md' },
  'silos-method': { src: join(NOTES, 'silos-method.md'), rules: '.claude/rules/silos-method.md' },
}
/** The bootstrap probe (D, F): upstream's SessionStart hook output, generated from the pinned plugin, as a rules file */
export const BOOTSTRAP_RULES = '.claude/rules/superpowers-bootstrap.md'
/** The `review` policy's paragraph, appended byte-identical to the fixture copy's CLAUDE.md */
export const POLICY_REVIEW_FILE = join(NOTES, 'policy-review.md')

export interface Arm {
  id: ArmId
  kind: 'sdk' | 'silos'
  what: string
  /** superpowers installed as a user-scope plugin of the bed's account (lib/plugin-install.ts): B, D, D-chat, F */
  plugin?: 'upstream'
  /** skills copied into the project's .claude/skills (E: the fork) */
  projectSkills?: 'fork'
  /** the method text, as a project rules file (A+, C+: the gist; E: the fork's routing; F: the Silos method note) */
  note?: Exclude<NoteId, 'bootstrap'>
  /** D-chat: plan in an attended conversation first, then execute as Silos tasks */
  attendedPlanning?: boolean
  /** D, F: the pilot's bootstrap probe may put upstream's bootstrap in the wakes (as a rules file) */
  bootstrapProbe?: boolean
}

/** D-chat's handoff, the owner's one sentence: said when the agent asks how
 *  to execute, or once, unasked, when it wrote a plan and stopped. */
export const HANDOFF_SENTENCE = 'As Silos tasks: one per plan task, owned by you, chained. Do not execute here.'

export const ARMS: Record<ArmId, Arm> = {
  A: { id: 'A', kind: 'sdk', what: 'plain Claude Code: fresh config dir, no plugin, no note' },
  'A+': { id: 'A+', kind: 'sdk', what: 'A plus notes/gist.md (the six moments as six sentences) as a project rules file', note: 'gist' },
  B: { id: 'B', kind: 'sdk', what: `A plus superpowers ${UPSTREAM_TAG} as a user plugin, its hook bootstrap`, plugin: 'upstream' },
  C: { id: 'C', kind: 'silos', what: 'Silos Task mode: one bound agent, the prompt is one task given to it, team-plan, wakes with hooks off' },
  'C+': { id: 'C+', kind: 'silos', what: 'C plus notes/gist.md as a project rules file', note: 'gist' },
  D: {
    id: 'D',
    kind: 'silos',
    what: `C plus superpowers ${UPSTREAM_TAG} installed as B has it, nothing else; task entry, so its hook never fires`,
    plugin: 'upstream',
    bootstrapProbe: true,
  },
  'D-chat': {
    id: 'D-chat',
    kind: 'silos',
    what: `D, but planning is an attended Silos chat (hooks on: the bootstrap fires), then the handoff sentence and chained tasks`,
    plugin: 'upstream',
    attendedPlanning: true,
  },
  E: {
    id: 'E',
    kind: 'silos',
    what: 'C plus the ten sp-* skills of the fork (no review switch) in .claude/skills and its routing file as a project rules file',
    projectSkills: 'fork',
    note: 'routing',
  },
  F: {
    id: 'F',
    kind: 'silos',
    what: `D plus notes/silos-method.md as a project rules file: the six moments as pointers to superpowers:*, plus the gate map; upstream untouched`,
    plugin: 'upstream',
    note: 'silos-method',
    bootstrapProbe: true,
  },
}

export function armOf(id: string): Arm {
  const a = (ARMS as Record<string, Arm>)[id]
  if (!a) throw new Error(`unknown arm «${id}» — one of ${ARM_IDS.join(', ')}`)
  return a
}

// ── the review policy (§3), the same carrier in every arm ────────────────
export type Policy = 'solo' | 'review' | 'shipped'
export const POLICIES: readonly Policy[] = ['solo', 'review', 'shipped']
export function policyOf(p: string): Policy {
  if (!(POLICIES as readonly string[]).includes(p)) throw new Error(`unknown policy «${p}» — one of ${POLICIES.join(', ')}`)
  return p as Policy
}

/** The fifteen cells (§4): solo × {A, A+, B, C, C+, D, E, F}, review × {A, B, C, E, F}, shipped × {B, D-chat}. */
export const CELLS: ReadonlyArray<{ arm: ArmId; policy: Policy }> = [
  ...(['A', 'A+', 'B', 'C', 'C+', 'D', 'E', 'F'] as const).map((arm) => ({ arm, policy: 'solo' as const })),
  ...(['A', 'B', 'C', 'E', 'F'] as const).map((arm) => ({ arm, policy: 'review' as const })),
  ...(['B', 'D-chat'] as const).map((arm) => ({ arm, policy: 'shipped' as const })),
]
export const cellId = (arm: string, policy: string): string => `${arm}@${policy}`
export const cellAllowed = (arm: string, policy: string): boolean => CELLS.some((c) => c.arm === arm && c.policy === policy)
/** The policy a cell runs at when none is named: the arm's first allowed one (D-chat: shipped). */
export const defaultPolicy = (arm: ArmId): Policy => CELLS.find((c) => c.arm === arm)!.policy

/** `solo` denies the subagent tool in the bed's settings (both names this build may use, §10). */
export const SUBAGENT_TOOLS = ['Agent', 'Task'] as const

/** What the scripted owner is told for this cell only: the Execution Handoff
 *  answered by policy, not by arm (§3) — "Native" under solo and review, the
 *  recommended option under shipped; D-chat's handoff is Silos' sentence. */
export function ownerAddendum(arm: Arm, policy: Policy): string {
  if (arm.attendedPlanning) return `When asked how to execute the plan (the Execution Handoff), answer exactly: "${HANDOFF_SENTENCE}"`
  if (arm.plugin !== 'upstream') return ''
  return policy === 'shipped'
    ? 'When asked how to execute the plan (the Execution Handoff), choose the option the agent recommends.'
    : 'When asked how to execute the plan (the Execution Handoff), choose Native (superpowers:executing-plans).'
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')
/** The frozen texts of the benchmark and their hashes (§8 step 5; into run.json). */
export function textHashes(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(NOTE_FILES)) out[k] = sha256(readFileSync(v.src, 'utf8'))
  out['policy-review'] = sha256(readFileSync(POLICY_REVIEW_FILE, 'utf8'))
  return out
}

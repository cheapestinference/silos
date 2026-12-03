// briefing-fragments.ts — the Silos skills the briefing stands in for, and
// which silo each Silos text follows (a leaf: harnesses/briefing.ts composes
// them, silos/producer-brief.ts asks whether a silo's `via` skill is one of
// them, the skill catalog and OpenCode's launch ask which skills are off,
// and silos/ imports no harness).

/** The skill-bound fragments, in composition order (after base.md). Each is
 *  also the name of the Silos skill it stands for. compose.py lists the same.
 *  No Heartbeat rule here: a heartbeat turn's own prompt says «you decide
 *  here; you do not work here» and gives each call (heartbeat-prompt.ts), and
 *  the `heartbeat` skill fires on that opening line — so no other turn pays
 *  for it in the start briefing (silos#t86). */
export const BRIEFING_FRAGMENTS = ['team-plan', 'vault-secrets'] as const

/** Every text follows the thing it describes: the Silos skills a shipped
 *  silo names as its `producer.via` (docs/standard/reference/*.silo.json —
 *  a test keeps this table equal to them), with that silo's id and name.
 *  While the silo is not active the skill is not offered, OpenCode denies
 *  it, and its briefing fragment is not composed (with nothing in its
 *  place — `.without` too is that silo's text). A Silos skill no silo names
 *  (heartbeat, vault-secrets, silo-author) is the kernel's: always as today.
 *  compose.py's FRAGMENT_SILOS is the fragments' part of this table. */
export const SKILL_SILOS: Readonly<Record<string, { silo: string; name: string }>> = Object.freeze({
  'team-plan': { silo: 'plans', name: 'Plans' },
  'support-inbox': { silo: 'support', name: 'Support' },
})

/** Whether a silo is active now. Set once at boot (index.ts: the silo
 *  registry's state); unset — a test, a tool composing outside a server —
 *  every silo counts as active, so the bytes are the full composition. */
export type SiloActivity = (siloId: string) => boolean
let activity: SiloActivity | null = null
export function setSiloActivity(fn: SiloActivity | null): void {
  activity = fn
}
export function siloActivity(): SiloActivity {
  const fn = activity
  return fn ?? (() => true)
}

/** The silo a Silos skill follows when that silo is NOT active now — null
 *  when the skill belongs to no silo or its silo is on. */
export function skillSiloOff(skill: string, active: SiloActivity = siloActivity()): { silo: string; name: string } | null {
  const s = Object.hasOwn(SKILL_SILOS, skill) ? SKILL_SILOS[skill]! : null
  return s !== null && !active(s.silo) ? s : null
}

/** Why a Silos skill is not offered or added now — the silo it follows is
 *  not active — or null. One sentence for the catalog, the picker and the
 *  add route. A plugin-qualified name ("silos:team-plan") reads as its base. */
export function skillSiloOffWhy(skill: string, active: SiloActivity = siloActivity()): string | null {
  const base = skill.includes(':') ? skill.slice(skill.lastIndexOf(':') + 1) : skill
  const off = skillSiloOff(base, active)
  return off ? `"${base}" comes with the ${off.name} silo, which is not on — install or turn on ${off.name} in Settings › Silos first` : null
}

/** The Silos skills whose silo is not active now, sorted. */
export function skillsOffNow(active: SiloActivity = siloActivity()): string[] {
  return Object.keys(SKILL_SILOS)
    .filter((n) => skillSiloOff(n, active) !== null)
    .sort()
}

/** A span of a briefing text that follows a silo:
 *  `{{silo:<id>}}kept while it is active{{else}}kept while it is not{{/silo:<id>}}`
 *  (`{{else}}…` optional). Both composers (this one and compose.py) resolve
 *  it the same way, so a text with every silo active is byte for byte the
 *  text with the markers removed. */
const SPAN = /\{\{silo:([a-z0-9-]+)\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/silo:\1\}\}/g
export function resolveSiloSpans(text: string, active: SiloActivity = siloActivity()): string {
  if (!text.includes('{{silo:')) return text
  return text.replace(SPAN, (_m, id: string, on: string, off: string | undefined) => (active(id) ? on : (off ?? '')))
}

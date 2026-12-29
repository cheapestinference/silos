// slug.ts — the ONE slugifier of names into ids: NFD,
// accents dropped, [a-z0-9-], trimmed of dashes, cut to `max`. An agent's id
// at birth comes from its name here (≤ 32), a role pack's id too (≤ 40), an
// automation template's (≤ 50), a memory note's file (≤ 60).
// '' when the name leaves nothing ("財務"); a name it would cut down to a
// stub is judged by slugWorth, and refused by slugRefusal. The result is always safe ASCII:
// ids and project folder names go into paths, tokens, fence rules, URLs and
// the engine's folder keys (which turn every other character into a dash).
// (agent-registry.ts's `slug` is something else: a normaliser of message
// senders, which keeps accents.)
export function slugify(s: string, max = 40): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '')
}

/** Did the slug keep all of the name — only case, accents and spacing gone?
 *  When not (cut at `max`, punctuation or another script dropped), two
 *  different names can share it, so a taken slug says nothing about the name. */
export function slugKeepsName(name: string, max: number): boolean {
  const said = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return said !== '' && said === slugify(name, max)
}

/** What a name's slug is worth. 'stub': nothing, or no more than half of what
 *  was typed, survives («C++» → c, «!!!») — such a slug is never used: it says
 *  nothing of the name, and the next one would be c-2. 'other-script': the
 *  same, but for its letters — the name is a real one the slug can't spell
 *  («財務»), so it takes the caller's fallback word. Cutting at a length is
 *  not a loss of meaning, and spaces and dashes are not counted. */
export function slugWorth(name: string): 'ok' | 'stub' | 'other-script' {
  const typed = [...new Intl.Segmenter().segment(name.replace(/[\s_-]+/g, ''))].length
  const kept = slugify(name, Infinity).replace(/-/g, '').length
  if (kept * 2 > typed) return 'ok'
  return /[^a-z0-9]/i.test((name.normalize('NFD').match(/[\p{L}\p{Nd}]/gu) ?? []).join('')) ? 'other-script' : 'stub'
}

// what a name is made into, at each door: how the door calls the name, and
// what can't keep symbols
const DOORS = {
  agent: ['name', 'an id'],
  project: ['project name', 'a folder'],
  template: ['template name', 'an id'],
  // «Save as template» with no name typed: the automation's own is taken
  automation: ["automation's name", "a template's id"],
  note: ['title', 'a file name'],
} as const

/** Why a name can't become `as` (an agent's id, a project's folder, a
 *  template's id, a note's file), saying what to type instead, or null. The one refusal of
 *  every door where a name is made into one. A blank name is each door's own
 *  to say. */
export function slugRefusal(name: string, as: keyof typeof DOORS): string | null {
  if (name.trim() === '' || slugWorth(name) !== 'stub') return null
  const [called, into] = DOORS[as]
  return `the ${called} ${name.trim()} is mostly symbols, which ${into} can't keep — write them as words, like “C plus plus” for “C++”`
}

/** The slug nobody has yet for a name, never empty and never a stub: its own,
 *  or `fallback` when too little of it survives (slugWorth); taken → the first free of -2, -3…, still ≤ max. */
export function freeSlug(name: string, o: { max: number; fallback: string; taken: (slug: string) => boolean }): string {
  const base = slugWorth(name) === 'ok' ? slugify(name, o.max) : o.fallback
  for (let n = 1; ; n++) {
    const tail = n === 1 ? '' : `-${n}`
    const slug = base.slice(0, o.max - tail.length).replace(/-+$/, '') + tail
    if (!o.taken(slug)) return slug
  }
}

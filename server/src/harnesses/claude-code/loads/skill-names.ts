// harnesses/claude-code/loads/skill-names.ts — the ONE place a skill listing's
// served part is cut, and the one place a served skill's name is cut.
//
// When, and only when, a `skill_listing` record carries skills an MCP server
// serves, the engine writes `contentWithoutServedSkills`: `content` up to,
// not including, the served part. The served part is then the served skill
// lines (`- <id>:<skill>: <description>`, a bare `- <id>:<skill>` when the
// listing is over its budget, or `- <name> (<alias>): …`), one per name,
// in the order of the LAST entries of `names`; after an empty line, text that
// is not a skill line (2.1.332+ write a data-handling marker there; 2.1.330
// and 2.1.331 write nothing). Measured on 2.1.330 – 2.1.333.
//
// The boundaries come from the record, never from a search of its text: a
// bullet inside an unserved description is never read, and a served line
// that is not, in order, the line of one of the record's last names breaks
// the alignment — the part is then kept whole and no skill is named from it.

import type { LoadsRow } from '../../contract.js'
import type { IdResolution } from './names.js'

/** One listing record, as the transcript has it (only the keys read here). */
export interface ListingRecord {
  content?: unknown
  names?: unknown
  contentWithoutServedSkills?: unknown
}

export type ServedPart = { skills: { name: string; line: string }[]; rest: string } | { skills: null; text: string }

/** `line` is the listing line of `name`: `- <name>` then the end, `: ` or ` (`. */
function isLineOf(line: string, name: string): boolean {
  const head = `- ${name}`
  if (!line.startsWith(head)) return false
  const after = line.slice(head.length)
  return after === '' || after.startsWith(': ') || after.startsWith(' (')
}

/** The served part of ONE listing record. null: the record says nothing is
 *  served. `skills: null`: something is served but its lines do not align
 *  with `names` — the part is kept whole (`text`) and no skill is named. */
export function servedPart(record: ListingRecord): ServedPart | null {
  const head = record.contentWithoutServedSkills
  const content = record.content
  if (typeof head !== 'string' || typeof content !== 'string') return null
  if (!content.startsWith(head)) return null
  let tail = content.slice(head.length)
  if (tail === '') return null
  // The orphan: when the unserved part is not empty and does not end with a
  // line break, `tail` starts inside its last line — that fragment is not
  // served and is left out.
  if (head !== '' && !head.endsWith('\n')) {
    const nl = tail.indexOf('\n')
    tail = nl < 0 ? '' : tail.slice(nl + 1)
  }
  const lines = tail.split('\n')
  const blank = lines.indexOf('')
  const end = blank < 0 ? lines.length : blank
  const skillLines = lines.slice(0, end)
  const rest = lines.slice(end).join('\n')
  const names = Array.isArray(record.names) ? record.names.filter((n): n is string => typeof n === 'string') : []
  const k = skillLines.length
  const j = names.length - k
  if (k === 0 || j < 0 || !skillLines.every((line, i) => isLineOf(line, names[j + i]!))) {
    return { skills: null, text: tail }
  }
  return { skills: skillLines.map((line, i) => ({ name: names[j + i]!, line })), rest }
}

/** The text of a listing record that is not served: `content` up to its
 *  served part, the orphan fragment (the end of the unserved part's last
 *  line) included. The whole `content` when nothing is served. */
export function unservedOf(record: ListingRecord): string {
  const content = typeof record.content === 'string' ? record.content : ''
  const head = record.contentWithoutServedSkills
  if (typeof head !== 'string' || !content.startsWith(head) || content === head) return content
  if (head === '' || head.endsWith('\n')) return head
  const nl = content.indexOf('\n', head.length)
  return nl < 0 ? content : content.slice(0, nl)
}

/** A served name cut at its FIRST colon: an id never contains one
 *  (`docs:tools:pdf` → `docs` · `tools:pdf`). null when there is no colon. */
export function servedName(name: string): { id: string; skill: string } | null {
  const at = name.indexOf(':')
  if (at <= 0 || at === name.length - 1) return null
  return { id: name.slice(0, at), skill: name.slice(at + 1) }
}

/** The description a served line carries: after `: ` (an alias first, when
 *  there is one); none for a bare line. */
export function servedDescription(name: string, line: string): string | undefined {
  let after = line.slice(`- ${name}`.length)
  if (after.startsWith(' (')) {
    const close = after.indexOf(')')
    if (close < 0) return undefined
    after = after.slice(close + 1)
  }
  if (!after.startsWith(': ')) return undefined
  const text = after.slice(2).trim()
  return text === '' ? undefined : text
}

/** The row a served skill's id lands on (spec t62 R3), given what the one
 *  resolver made of the id. Only an exact row that is not a plugin and does
 *  not stand aside for another copy can take it — on or off; a connector row
 *  only when it is the conversation's login's (`login`; none recorded:
 *  none) and was read, not guessed from a notice's name. The login filter
 *  first, then exactly one row left, else none (unplaced). */
export function servedRowOf<R extends Pick<LoadsRow, 'name' | 'kind' | 'exact' | 'replacedBy' | 'observed' | 'origin'>>(
  rows: readonly R[],
  resolution: IdResolution,
  login: string | null,
): R | null {
  if (resolution.kind !== 'name') return null
  const name = resolution.name
  const fits = rows.filter((r) => {
    if (r.name !== name || !r.exact || r.kind === 'plugin' || r.replacedBy) return false
    if (r.kind !== 'connector') return true
    return login !== null && r.origin.login === login && r.observed?.from === 'reading'
  })
  return fits.length === 1 ? fits[0]! : null
}

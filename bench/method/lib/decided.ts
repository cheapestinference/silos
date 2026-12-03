// lib/decided.ts — counts the notes a run's agent opened with `Decided:`
// (the candidate wording in conduct/decided.silo.json asks for them). Silos
// itself has no reader of the prefix: the wording missed its control
// (runs/bestof-decided, 2026-12-02) and the reader left the product with it.

const DECIDED_PREFIX = 'Decided:'
const NOT_AN_AGENT = new Set(['', 'owner', 'owner?'])

/** The decision a note states — the words after `Decided:` — or null. */
export function decisionOf(n: { by: string; text: string }): string | null {
  if (NOT_AN_AGENT.has(n.by)) return null
  const t = n.text.trimStart()
  if (!t.startsWith(DECIDED_PREFIX)) return null
  const said = t.slice(DECIDED_PREFIX.length).trim()
  return said === '' ? null : said
}

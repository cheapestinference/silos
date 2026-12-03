// knows.test.ts — the Knows derivation: each item's scope mapped onto the
// four-scope vocabulary, and skillWhere never claiming what is not so.
import { describe, expect, it } from 'vitest'
import { contextItems, countsAsLoaded, skillWhere } from '../src/lib/knows'
import type { SkillCatalogEntry } from '../src/lib/types'

// honesty, not wording: a turned-off folder copy whose personal twin still
// loads never claims that no engine sees it, and only a personal skill is
// described as personal
describe('skillWhere — never a false claim about what loads', () => {
  it('held with a personal twin that still loads is not described like a plain held skill', () => {
    const plain = skillWhere({ state: 'held' })
    const twin = skillWhere({ state: 'held', stillLoads: 'personal' })
    expect(twin).not.toBe(plain)
    expect(twin).not.toMatch(/no engine sees it/)
  })
  it('a plugin, folder or held skill is never described as personal (a plugin skill once read «Personal»)', () => {
    for (const s of [{ source: 'project', state: 'active' }, { source: 'plugin', state: 'active', plugin: 'silos' }, { state: 'held' }, {}] as Parameters<
      typeof skillWhere
    >[0][]) {
      expect(skillWhere(s)).not.toMatch(/Personal/)
    }
  })
})
import type { ContextFile } from '../src/lib/types'

function ctx(name: string, scope: ContextFile['scope'], mtime = 1000): ContextFile {
  return { name, rel: name, folder: '/p', path: `/p/context/${name}`, scope, size: 10, mtime, kind: 'text' }
}

describe('contextItems', () => {
  it('shared → project and agent → agent, keeping the original word as rawScope', () => {
    const items = contextItems({ shared: [ctx('brief.md', 'shared', 7)], agent: [ctx('mine.md', 'agent', 8)] })
    expect(items).toEqual([
      { kind: 'context', name: 'brief.md', scope: 'project', rawScope: 'shared', path: '/p/context/brief.md', mtime: 7, rel: 'brief.md', folder: '/p' },
      { kind: 'context', name: 'mine.md', scope: 'agent', rawScope: 'agent', path: '/p/context/mine.md', mtime: 8, rel: 'mine.md', folder: '/p' },
    ])
  })
})

// origin, not place: a skill Silos could add does not come from the
// project before it is added — its own origin, the Silos platform
describe('skillRows — what Silos could add is never the project’s', () => {
  it('state available → owner silos, whatever its source; a held folder copy stays the project’s', async () => {
    const { skillRows } = await import('../src/components/knows/KnowsLibrary')
    const catalog: SkillCatalogEntry[] = [
      { name: 'loop', source: 'silos', state: 'available' },
      { name: 'team-plan', source: 'project', state: 'available' },
      { name: 'dormant', source: 'project', state: 'held' },
    ]
    const rows = skillRows({ catalog } as unknown as Parameters<typeof skillRows>[0])
    const available = rows.filter((r) => r.skill?.state === 'available')
    expect(available).toHaveLength(2)
    expect(available.every((r) => r.owner === 'silos')).toBe(true)
    expect(rows.find((r) => r.title === 'dormant')?.owner).toBe('project')
  })
})

describe('countsAsLoaded — a served skill counts only where a start listed it (t62)', () => {
  it('T19 an mcp entry counts with here listed only; every other entry as before; the counters agree; Settings › Skills makes no row of it', async () => {
    const server = { key: 'mcp:project:docs', label: 'docs', owner: 'project' as const, carrier: '.mcp.json' }
    expect(countsAsLoaded({ source: 'mcp', state: 'active', here: 'listed' })).toBe(true)
    expect(countsAsLoaded({ source: 'mcp', state: 'active', here: 'not-listed' })).toBe(false)
    expect(countsAsLoaded({ source: 'mcp', state: 'active' })).toBe(false)
    expect(countsAsLoaded({ source: 'user', state: 'active' })).toBe(true)
    expect(countsAsLoaded({ source: 'project' })).toBe(true)
    expect(countsAsLoaded({ source: 'project', state: 'held' })).toBe(false)
    const catalog: SkillCatalogEntry[] = [
      { name: 'mine', source: 'project', state: 'active' },
      { name: 'docs:pdf', source: 'mcp', state: 'active', server },
      { name: 'docs:notes', source: 'mcp', state: 'active', server, here: 'listed' },
      { name: 'dormant', source: 'project', state: 'held' },
    ]
    const want = catalog.filter(countsAsLoaded).length
    expect(want).toBe(2)
    const { skillsHere } = await import('../src/components/knows/knows-here')
    const { agentTabs } = await import('../src/lib/agent-tabs')
    expect(skillsHere(catalog, null).load).toBe(want)
    const tab = agentTabs({
      agentId: 'builder',
      live: false,
      inboxNew: 0,
      src: { catalog } as Parameters<typeof agentTabs>[0]['src'],
      secrets: null,
      atStartTotal: null,
    }).find((t) => t.id === 'skills')!.signal
    expect(tab).toMatchObject({ kind: 'count', text: `${want}` })
    const { buildSkillsInventory } = await import('../src/components/SkillsInventory')
    expect(buildSkillsInventory(catalog, [], [{ folder: '/home/user/proj', catalog }]).map((r) => r.name)).toEqual(['mine', 'dormant'].sort())
  })
})

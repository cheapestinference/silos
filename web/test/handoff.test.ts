import { describe, expect, it } from 'vitest'
import { base64Of, engineMoved, handoffFileName, handoffMarkdown, handoffTask } from '../src/lib/handoff'
import type { Turn } from '../src/lib/types'

const turn = (t: Partial<Turn>): Turn => ({ index: 0, role: 'user', text: '', tools: [], ts: null, ...t })

describe('carrying a conversation over to another engine', () => {
  it('a conversation moved only when its engine is not its agent’s — an absent one is the default on both sides', () => {
    expect(engineMoved(undefined, undefined, 'a')).toBe(false)
    expect(engineMoved('a', undefined, 'a')).toBe(false)
    expect(engineMoved(undefined, 'b', 'a')).toBe(true)
    expect(engineMoved('b', 'a', 'a')).toBe(true)
    expect(engineMoved('b', 'b', 'a')).toBe(false)
  })
  it('writes what was said, in order, each voice as its own — tools by name, never their output; markers left out', () => {
    const md = handoffMarkdown({
      title: 'Fix the feed',
      agent: 'Builder',
      engine: 'Engine A',
      turns: [
        turn({ text: 'fix the feed' }),
        turn({
          role: 'assistant',
          text: 'Looking.',
          tools: ['read'],
          toolUses: [
            { name: 'read', skill: null, input: 'feed.xml', result: 'SECRET OUTPUT' },
            { name: 'read', skill: null, input: 'x', result: null },
          ],
        }),
        turn({ compact: true }),
        turn({ durationMs: 9000 }),
        turn({ synthetic: true, text: 'limit reached' }),
        turn({ text: 'the tests are red', interSession: { from: 'reviewer' } }),
        turn({ role: 'assistant', text: '' }),
      ],
    })
    expect(md).not.toContain('SECRET OUTPUT')
    expect(md).not.toContain('limit reached')
    expect(md.split('\n').filter((l) => l.startsWith('## '))).toEqual(['## Owner', '## Builder', '## Message from reviewer'])
    expect(md).toContain('_Tools used: read_')
  })
  it('cuts one enormous turn and says so; the rest stays whole', () => {
    const md = handoffMarkdown({ title: '', agent: 'Builder', engine: 'Engine A', turns: [turn({ text: 'x'.repeat(7000) }), turn({ text: 'then this' })] })
    expect(md).toContain('[cut here — 1000 more characters in the original]')
    expect(md).toContain('then this')
  })
  it('the task names the conversation and the file to read', () => {
    const t = handoffTask({ title: 'Fix the feed', engine: 'Engine A', file: '/home/user/proj/context/builder/handoff-abc.md' })
    expect(t.title).toBe('Continue «Fix the feed»')
    expect(t.details).toContain('/home/user/proj/context/builder/handoff-abc.md')
  })
  it('a file name any engine’s id gives, and text that survives the upload’s base64', () => {
    expect(handoffFileName('pi_0b5e9c1a-77')).toBe('handoff-pi0b5e9c1a77.md')
    expect(handoffFileName('///')).toBe('handoff-conversation.md')
    const text = 'añadir «€» ' + 'é'.repeat(40000)
    expect(new TextDecoder().decode(Uint8Array.from(atob(base64Of(text)), (c) => c.charCodeAt(0)))).toBe(text)
  })
})

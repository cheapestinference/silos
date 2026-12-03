// input-channel.ts — an interactive turn's prompt as a stream the owner can
// still write into: the first message starts the turn, a push reaches it at
// its next step (priority 'next'), close ends the stream at the turn's first
// result, and nothing is accepted once closed (the caller queues it). Every
// message is the owner's, unmarked: the exact shape is pinned (t61, R1).
import { describe, it, expect } from 'vitest'
import { inputChannel, promptText } from '../src/harnesses/claude-code/input-channel.js'

async function drain(it: AsyncIterable<{ message: { content: string }; priority?: string }>): Promise<Array<[string, string | undefined]>> {
  const out: Array<[string, string | undefined]> = []
  for await (const m of it) out.push([m.message.content, m.priority])
  return out
}

describe('inputChannel', () => {
  it('starts with the turn text, delivers a push as priority next, and ends on close', async () => {
    const c = inputChannel('build it')
    const read = drain(c.iterable)
    expect(c.push('also add tests')).toBe(true)
    c.close()
    expect(await read).toEqual([
      ['build it', undefined],
      ['also add tests', 'next'],
    ])
  })

  it("yields exactly the owner's unmarked message: no isSynthetic, no origin, no shouldQuery (t61 R1)", async () => {
    const c = inputChannel('build it')
    c.push('also add tests')
    c.close()
    const all: unknown[] = []
    for await (const m of c.iterable) all.push(m)
    expect(all).toEqual([
      { type: 'user', message: { role: 'user', content: 'build it' }, parent_tool_use_id: null },
      { type: 'user', message: { role: 'user', content: 'also add tests' }, parent_tool_use_id: null, priority: 'next' },
    ])
  })

  it('a push waits for the reader: delivered after the stream was already idle', async () => {
    const c = inputChannel('go')
    const seen: string[] = []
    const reading = (async () => {
      for await (const m of c.iterable) seen.push(m.message.content)
    })()
    await new Promise((r) => setTimeout(r, 0))
    expect(seen).toEqual(['go'])
    c.push('steer')
    await new Promise((r) => setTimeout(r, 0))
    expect(seen).toEqual(['go', 'steer'])
    c.close()
    await reading
  })

  it('refuses a push once closed (the caller queues it) and an empty one', () => {
    const c = inputChannel('go')
    expect(c.push('   ')).toBe(false)
    c.close()
    expect(c.closed).toBe(true)
    expect(c.push('late')).toBe(false)
  })

  it('promptText reads the turn text from either prompt shape', () => {
    expect(promptText('plain')).toBe('plain')
    expect(promptText(inputChannel('streamed').iterable)).toBe('streamed')
    expect(promptText({})).toBeNull()
  })
})

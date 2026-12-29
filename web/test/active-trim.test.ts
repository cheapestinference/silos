import { describe, expect, it } from 'vitest'
import { activeTrim, NO_TRIM, steeredStillPending } from '../src/lib/active-trim'
import type { Turn } from '../src/lib/types'

function turn(partial: Partial<Turn> & Pick<Turn, 'index' | 'role' | 'text'>): Turn {
  return { tools: [], ts: null, ...partial }
}

describe('activeTrim (a live transcript with no echo)', () => {
  it('with no echo of the persisted userText, trims nothing', () => {
    const turns = [turn({ index: 0, role: 'user', text: 'something else' })]
    expect(activeTrim(turns, 'hello', 'streamed text')).toEqual(NO_TRIM)
  })

  it('with the persisted echo but no assistant turns yet, only marks it echoed', () => {
    const turns = [turn({ index: 0, role: 'user', text: 'hello' })]
    expect(activeTrim(turns, 'hello', 'strea')).toEqual({ chars: 0, tools: 0, echoed: true })
  })

  it('trims text already persisted and counts tool-turns as chips', () => {
    const turns = [
      turn({ index: 0, role: 'user', text: 'hello' }),
      turn({ index: 1, role: 'assistant', text: 'Let me check the code.' }),
      turn({ index: 2, role: 'assistant', text: '', tools: ['Bash'] }),
      turn({ index: 3, role: 'assistant', text: '', tools: ['Read'] }),
    ]
    const active = 'Let me check the code.\n\nAnd I keep writing this'
    expect(activeTrim(turns, 'hello', active)).toEqual({
      chars: 'Let me check the code.'.length,
      tools: 2,
      echoed: true,
    })
  })

  it('tolerates whitespace between messages when matching the second text turn', () => {
    const turns = [
      turn({ index: 0, role: 'user', text: 'hello' }),
      turn({ index: 1, role: 'assistant', text: 'First.' }),
      turn({ index: 2, role: 'assistant', text: 'Second.' }),
    ]
    const active = 'First.\n\nSecond. and the still-live tail'
    const r = activeTrim(turns, 'hello', active)
    expect(active.slice(r.chars).trimStart()).toBe('and the still-live tail')
  })

  it('on a mismatch (deltas still in flight), stops trimming, staying conservative', () => {
    const turns = [
      turn({ index: 0, role: 'user', text: 'hello' }),
      turn({ index: 1, role: 'assistant', text: "text the WS hasn't streamed yet" }),
      turn({ index: 2, role: 'assistant', text: '', tools: ['Bash'] }),
    ]
    // the tool-turn after the mismatch is NOT counted — trimming chips
    // without having matched the prior text would throw off the correspondence.
    expect(activeTrim(turns, 'hello', 'something else in flight')).toEqual({ chars: 0, tools: 0, echoed: true })
  })

  it('the echo search skips peer messages (interSession) and turns from another exchange do not count', () => {
    const turns = [
      turn({ index: 0, role: 'user', text: 'hello' }),
      turn({ index: 1, role: 'assistant', text: 'Reply.' }),
      turn({ index: 2, role: 'user', text: 'peer notice', interSession: { from: 'x' } }),
    ]
    const r = activeTrim(turns, 'hello', 'Reply.')
    expect(r.echoed).toBe(true)
    expect(r.chars).toBe('Reply.'.length)
  })

  it('a receipt marker (durationMs, no text or tools) does not break the trim', () => {
    const turns = [
      turn({ index: 0, role: 'user', text: 'hello' }),
      turn({ index: 1, role: 'assistant', text: '', durationMs: 1200 }),
      turn({ index: 2, role: 'assistant', text: 'Continuing.' }),
    ]
    expect(activeTrim(turns, 'hello', 'Continuing. and more').chars).toBe('Continuing.'.length)
  })
})

// t61: the owner's messages absorbed mid-turn come back as interjection turns
describe('interjections in a live turn', () => {
  const live = [
    turn({ index: 0, role: 'user', text: 'hello' }),
    turn({ index: 1, role: 'assistant', text: 'First.' }),
    turn({ index: 2, role: 'user', text: 'also the tests', interjection: true }),
    turn({ index: 3, role: 'assistant', text: '', tools: ['Bash'] }),
    turn({ index: 4, role: 'assistant', text: 'Second.' }),
  ]

  it('activeTrim finds the echo past an interjection and trims as without it', () => {
    expect(activeTrim(live, 'hello', 'First.\n\nSecond. and more')).toEqual({ chars: 'First.\n\nSecond.'.length, tools: 1, echoed: true })
  })

  it('a steered message is hidden once its interjection is in the turns (delta or full load alike)', () => {
    expect(steeredStillPending(live, 'hello', ['also the tests'])).toEqual([])
    expect(steeredStillPending(live, 'hello', ['also the tests  \n'])).toEqual([]) // the web keeps it as typed, the server trims
  })

  it('a different text, or the same text steered twice with one turn, stays', () => {
    expect(steeredStillPending(live, 'hello', ['something else'])).toEqual(['something else'])
    expect(steeredStillPending(live, 'hello', ['also the tests', 'also the tests'])).toEqual(['also the tests'])
  })

  it("an interjection before the echo (an earlier turn's) hides nothing; no echo hides nothing", () => {
    const earlier = [
      turn({ index: 0, role: 'user', text: 'old ask' }),
      turn({ index: 1, role: 'user', text: 'also the tests', interjection: true }),
      turn({ index: 2, role: 'assistant', text: 'ok' }),
      turn({ index: 3, role: 'user', text: 'hello' }),
    ]
    expect(steeredStillPending(earlier, 'hello', ['also the tests'])).toEqual(['also the tests'])
    expect(steeredStillPending(live, 'not the echo', ['also the tests'])).toEqual(['also the tests'])
  })
})

describe('a steer the engine answered as a turn of its own (a plain user record, not an interjection)', () => {
  const turns = [
    turn({ index: 0, role: 'user', text: 'build the page' }),
    turn({ index: 1, role: 'assistant', text: 'Built.' }),
    turn({ index: 2, role: 'user', text: 'and make it red' }),
    turn({ index: 3, role: 'assistant', text: 'Red now.' }),
  ]
  it('still belongs to the active turn: its text is trimmed past it and its bubble is absorbed', () => {
    expect(activeTrim(turns, 'build the page', 'Built.Red now. And', ['and make it red'])).toEqual({ chars: 'Built.Red now.'.length, tools: 0, echoed: true })
    expect(steeredStillPending(turns, 'build the page', ['and make it red', 'one more'])).toEqual(['one more'])
  })
  it('a user turn nobody steered is another exchange: nothing is trimmed', () => {
    expect(activeTrim(turns, 'build the page', 'Built.Red now.')).toEqual(NO_TRIM)
  })
  it('the same words sent as the message and as the steer: the last one is the echo', () => {
    const same = [turn({ index: 0, role: 'user', text: 'go' }), turn({ index: 1, role: 'assistant', text: 'A' })]
    expect(activeTrim(same, 'go', 'A', ['go'])).toEqual({ chars: 1, tools: 0, echoed: true })
  })
})

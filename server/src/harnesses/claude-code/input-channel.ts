// input-channel.ts — the prompt of an interactive chat turn as a stream the
// owner can still write into while the turn runs (the SDK's streaming input:
// prompt: AsyncIterable<SDKUserMessage>). The first message is the turn's
// text; a later push is delivered at the turn's next step (priority 'next'),
// as a console delivers what is typed while it works. The stream ends at the
// turn's first `result` (close); a push after close is refused — the caller
// queues it. That is not a guarantee of one engine turn: a push that lands
// when the turn has no step left is answered by the engine as a second turn
// of its own, with a second `result`, before the process exits (measured on
// Claude Code 2.1.332 and 2.1.333 — t61, F3).
//
// Whose words (t61, R1): this channel carries only what the owner sent by
// their own gesture — typed words, or a pick Silos put into words — never
// text Silos or an agent originates. Every message it yields is exactly
// {type, message:{role, content}, parent_tool_use_id} plus priority 'next' on
// a push: no isSynthetic, no origin, no shouldQuery. A relay of someone
// else's text into a running turn is a verb of its own that always marks
// isSynthetic — never this push with an option (the rules: docs/architecture.md,
// «Steering a chat turn»).

export interface StreamedUserMessage {
  type: 'user'
  message: { role: 'user'; content: string }
  parent_tool_use_id: null
  priority?: 'next'
}

export interface InputChannel {
  /** what query() takes as its prompt (`first`: the text the turn starts with) */
  readonly iterable: AsyncIterable<StreamedUserMessage> & { readonly first: string }
  /** the owner's message for the running turn; false once closed */
  push(text: string): boolean
  /** no more input: the stream ends after what is already pushed */
  close(): void
  readonly closed: boolean
  /** how many pushes the stream took — more than none, and the engine may
   *  answer one as a second turn of its own after the first `result` */
  readonly pushes: number
}

export function inputChannel(first: string): InputChannel {
  const pending: StreamedUserMessage[] = [{ type: 'user', message: { role: 'user', content: first }, parent_tool_use_id: null }]
  let closed = false
  let pushes = 0
  let wake: (() => void) | null = null
  const nudge = (): void => {
    const w = wake
    wake = null
    w?.()
  }
  const iterable: AsyncIterable<StreamedUserMessage> & { readonly first: string } = {
    first,
    async *[Symbol.asyncIterator]() {
      for (;;) {
        const next = pending.shift()
        if (next) {
          yield next
          continue
        }
        if (closed) return
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    },
  }
  return {
    iterable,
    push(text: string): boolean {
      if (closed || text.trim() === '') return false
      pending.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, priority: 'next' })
      pushes++
      nudge()
      return true
    },
    close(): void {
      if (closed) return
      closed = true
      nudge()
    },
    get closed() {
      return closed
    },
    get pushes() {
      return pushes
    },
  }
}

/** The text a turn starts with, whichever prompt it was handed — what a
 *  reader of the query's args (a test, a log) asks. */
export function promptText(prompt: unknown): string | null {
  if (typeof prompt === 'string') return prompt
  const first = (prompt as { first?: unknown } | null)?.first
  return typeof first === 'string' ? first : null
}

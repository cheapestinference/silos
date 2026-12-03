// stub-api.ts — a scripted Messages API on loopback for the REAL `claude`
// binary, with no login and no model (scripts/territory-smoke-files.mts
// holds the same pattern for the fence): every turn of the main conversation
// is answered with the next tool call of a fixed script, and what Claude Code
// sends back is kept — the tool results, and the request bodies (what the
// engine put in front of the model: system prompt, skill listing, hook
// context). Requests without tools (titles, side calls) get a plain «ok».
// The claude process gets a fake API key that only this stub sees.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface StubStep {
  name: string
  input: Record<string, unknown>
}
export interface StubResult {
  content: string
  isError: boolean
}
export interface StubApi {
  url: string
  results: StubResult[]
  bodies: string[]
  close(): Promise<void>
}

const textOf = (c: unknown): string => (typeof c === 'string' ? c : JSON.stringify(c))

export async function startStubApi(steps: StubStep[]): Promise<StubApi> {
  const results: StubResult[] = []
  const bodies: string[] = []
  const server: Server = createServer((req, res) => {
    let body = ''
    req.on('data', (d: Buffer) => {
      body += d.toString()
    })
    req.on('end', () => {
      let j: { messages?: Array<{ role: string; content: unknown }>; tools?: unknown[]; stream?: boolean; model?: string } = {}
      try {
        j = JSON.parse(body) as typeof j
      } catch {
        /* not JSON */
      }
      if (!req.url?.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ input_tokens: 1 }))
        return
      }
      const main = Array.isArray(j.tools) && j.tools.length > 0
      const seen: Array<{ content: unknown; is_error?: boolean }> = []
      for (const m of j.messages ?? [])
        if (m.role === 'user' && Array.isArray(m.content))
          for (const c of m.content as Array<{ type: string }>) if (c.type === 'tool_result') seen.push(c as never)
      if (main) {
        bodies.push(body)
        for (const r of seen.slice(results.length)) results.push({ content: textOf(r.content), isError: r.is_error === true })
      }
      const next = main ? steps[seen.length] : undefined
      const id = `toolu_${seen.length}`
      const stop = next ? 'tool_use' : 'end_turn'
      const message = {
        id: `msg_${seen.length}`,
        type: 'message',
        role: 'assistant',
        model: j.model ?? 'claude',
        content: [] as unknown[],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }
      if (!j.stream) {
        const block = next ? { type: 'tool_use', id, name: next.name, input: next.input } : { type: 'text', text: 'done' }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ...message, content: [block], stop_reason: stop }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const ev = (type: string, data: object): void => {
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      }
      ev('message_start', { message })
      if (next) {
        ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id, name: next.name, input: {} } })
        ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(next.input) } })
      } else {
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'done' } })
      }
      ev('content_block_stop', { index: 0 })
      ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } })
      ev('message_stop', {})
      res.end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as AddressInfo).port
  return { url: `http://127.0.0.1:${port}`, results, bodies, close: () => new Promise<void>((r) => server.close(() => r())) }
}

/** A loopback HTTP server answering every request with `text` (a stand-in for a bed's Silos). */
export async function startEcho(text: string): Promise<{ port: number; hits: () => number; close(): Promise<void> }> {
  let n = 0
  const server = createServer((_req, res) => {
    n++
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(text)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  return { port: (server.address() as AddressInfo).port, hits: () => n, close: () => new Promise<void>((r) => server.close(() => r())) }
}

// harnesses/acp/protocol — one connection to an agent that speaks the Agent
// Client Protocol (agentclientprotocol.com): JSON-RPC 2.0, one message per
// line, over the stdio of a child process. Silos is the CLIENT: it calls the
// agent (initialize, session/new, session/load, session/prompt), hears its
// notifications (session/update) and answers what the agent asks of it
// (session/request_permission, fs/read_text_file, fs/write_text_file).
//
// Nothing here knows which agent is on the other end, nor what Silos does
// with a turn: `handlers` are the caller's. Bounded: a line over
// MAX_LINE_BYTES closes the connection; a call the agent never answers is
// the caller's to time out (close() rejects every pending call).

import type { ChildProcess } from 'node:child_process'

export const MAX_LINE_BYTES = 8 * 1024 * 1024
export const PROTOCOL_VERSION = 1

export class AcpError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly data?: unknown,
  ) {
    super(message)
  }
}
/** The agent wants a login before it opens a session (JSON-RPC -32000). */
export const AUTH_REQUIRED = -32000

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v)

export interface AcpHandlers {
  /** A notification from the agent (`session/update`, and any other). */
  notify(method: string, params: Rec): void
  /** A request from the agent: the result, or a thrown AcpError. */
  request(method: string, params: Rec): Promise<unknown>
  /** The connection ended (the child's stdout closed, or a line too long). */
  closed(reason: string | null): void
}

export class AcpConnection {
  private nextId = 1
  private readonly pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  private buf: Buffer = Buffer.alloc(0)
  private ended = false

  constructor(
    private readonly child: ChildProcess,
    private readonly handlers: AcpHandlers,
  ) {
    child.stdout!.on('data', (chunk: Buffer) => this.onData(chunk))
    const end = (): void => this.end(null)
    child.stdout!.on('end', end)
    child.stdout!.on('close', end)
    child.stdin!.on('error', () => {
      /* the agent is gone: its exit says why */
    })
  }

  /** A call to the agent; rejects with AcpError on its error answer. */
  call<T = Rec>(method: string, params: Rec): Promise<T> {
    if (this.ended) return Promise.reject(new Error('the agent’s connection is closed'))
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject })
      this.write({ jsonrpc: '2.0', id, method, params })
    })
  }

  notify(method: string, params: Rec): void {
    if (!this.ended) this.write({ jsonrpc: '2.0', method, params })
  }

  private write(msg: Rec): void {
    try {
      this.child.stdin!.write(`${JSON.stringify(msg)}\n`)
    } catch {
      /* closed under us */
    }
  }

  private onData(chunk: Buffer): void {
    if (this.ended) return
    this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk])
    for (;;) {
      const nl = this.buf.indexOf(0x0a)
      if (nl === -1) {
        if (this.buf.length > MAX_LINE_BYTES) this.end('a line from the agent is too long')
        return
      }
      if (nl > MAX_LINE_BYTES) {
        this.end('a line from the agent is too long')
        return
      }
      const line = this.buf.subarray(0, nl).toString('utf8').trim()
      this.buf = this.buf.subarray(nl + 1)
      if (line.startsWith('{')) this.onMessage(line)
    }
  }

  private onMessage(line: string): void {
    let msg: unknown
    try {
      msg = JSON.parse(line)
    } catch {
      return
    } // not ours to read: a stray log line
    if (!isRec(msg)) return
    const { id, method } = msg
    if (typeof method === 'string') {
      const params = isRec(msg.params) ? msg.params : {}
      if (id === undefined || id === null) {
        try {
          this.handlers.notify(method, params)
        } catch {
          /* a handler never breaks the read */
        }
        return
      }
      this.handlers.request(method, params).then(
        (result) => this.write({ jsonrpc: '2.0', id, result: result ?? null }),
        (e: unknown) =>
          this.write({ jsonrpc: '2.0', id, error: { code: e instanceof AcpError ? e.code : -32603, message: e instanceof Error ? e.message : String(e) } }),
      )
      return
    }
    if (typeof id !== 'number') return
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    if (isRec(msg.error))
      p.reject(
        new AcpError(
          typeof msg.error.message === 'string' ? msg.error.message : 'the agent answered an error',
          typeof msg.error.code === 'number' ? msg.error.code : -32603,
          msg.error.data,
        ),
      )
    else p.resolve(msg.result)
  }

  private end(reason: string | null): void {
    if (this.ended) return
    this.ended = true
    for (const p of this.pending.values()) p.reject(new Error(reason ?? 'the agent closed its connection'))
    this.pending.clear()
    this.handlers.closed(reason)
  }

  /** Stop reading and fail what is pending (the caller kills the child). */
  close(reason: string | null = null): void {
    this.end(reason)
  }
}

// An open websocket lives as long as the credential that opened it. The
// auth hook (server.ts) decides who may upgrade; from then on nothing asked
// again, so a console opened before a sign-out kept reading and typing.
// Here every socket keeps the owner credential it presented and is closed
// the moment that credential stops being valid — signed out, expired, its
// email no longer allowed, the static token rotated: ONE predicate, the same
// the hook asks per request.
//
// Asked at three moments: when the socket opens, on every frame it sends
// (nothing it types after losing the credential is obeyed) and on a sweep —
// run at once by a sign-out, and by the clock for what no request announces.
import type { IncomingMessage } from 'node:http'
import type { WebSocket } from 'ws'

/** «this credential is over»: the web signs in again instead of retrying
 *  (web/src/lib/ws.ts keeps the same number) */
export const WS_SIGNED_OUT = 4401

export class SocketCredentials {
  private readonly presented = new WeakMap<IncomingMessage, string>()
  private readonly open = new Map<WebSocket, string>()

  constructor(private readonly valid: (credential: string) => boolean) {}

  /** the auth hook let this upgrade in with this credential */
  admit(req: IncomingMessage, credential: string): void {
    this.presented.set(req, credential)
  }

  /** A socket just opened — called before its route attaches, so this
   *  listener runs first. One nobody admitted is closed: fail shut. */
  bind(socket: WebSocket, req: IncomingMessage): void {
    const credential = this.presented.get(req)
    if (credential === undefined || !this.valid(credential)) return this.cut(socket)
    this.open.set(socket, credential)
    socket.on('close', () => {
      this.open.delete(socket)
    })
    socket.on('message', () => {
      if (!this.valid(credential)) this.cut(socket)
    })
  }

  /** closes every socket whose credential is over */
  sweep(): void {
    for (const [socket, credential] of this.open) if (!this.valid(credential)) this.cut(socket)
  }

  // From here the socket is CLOSING: routes neither send to it nor obey it
  // (they check readyState), and `ws` destroys it if the peer never answers.
  private cut(socket: WebSocket): void {
    this.open.delete(socket)
    socket.close(WS_SIGNED_OUT, 'signed out')
  }
}

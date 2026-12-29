// apps/door.ts — the door (catalogs.md «Targets», `this-machine`, «The
// door»; conformance.md «The door», «The frame»). An app whose steps declare
// `door` answers on the kernel's OWN address: what arrives at the prefixes
// and exact paths it holds — and, for an app whose page is the root, a GET of
// `/` that the browser marks as a frame's navigation (Sec-Fetch-Dest: iframe)
// — is forwarded, HTTP and WebSocket alike, to the app's loopback port,
// BEFORE the kernel's own authentication and routes. Everything else is the
// kernel's, as before.
//
// Forwarded as it came — method, path, query, body, headers — but for this:
// Host is the app's own loopback name and port; X-Forwarded-Host and
// X-Forwarded-Proto say the host and scheme the request came to the kernel
// under (every other Forwarded / X-Forwarded-… header is dropped); what signs
// a request in to the kernel — its token header, its `?token=`, its own
// cookies, a bearer of its own — is removed. From every answer the kernel
// removes X-Frame-Options and Service-Worker-Allowed and makes
// `frame-ancestors 'self'` the CSP's only framing word; nothing else of the
// answer is touched. An instance that is not running answers one line (503).
// Nothing here logs a request: no body, no cookie, no header.
//
// Also here: the kernel's OWN first segments — read from what really exists
// (the server's routes as they are registered, the files of the built UI,
// the UI's pages) — which no door may hold, and the door's pure helpers the
// validator reads.
import { readdirSync } from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { PAGE_SEGMENTS } from '../page-segments.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

// ── what a door holds ───────────────────────────────────────────────────────

// `mount`: the app's one prefix, taken off what it is asked — an app written to
// own its whole origin, given a corner of the kernel's (also in `prefixes`)
export interface DoorSpec {
  prefixes: string[]
  paths: string[]
  page: string
  mount?: string
}

// the `door` step of a target's steps (null: none)
export function doorOf(steps: unknown): DoorSpec | null {
  const d = isObj(steps) ? steps.door : undefined
  if (!isObj(d)) return null
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isStr) : [])
  const mount = isStr(d.mount) ? d.mount : undefined
  return {
    prefixes: mount !== undefined ? [mount] : list(d.prefixes),
    paths: mount !== undefined ? [] : list(d.paths),
    page: isStr(d.page) ? d.page : '/',
    ...(mount !== undefined ? { mount } : {}),
  }
}

export function firstSegment(addr: string): string {
  return addr.split('/')[1] ?? ''
}

// do two addresses of doors overlap — the same address, or one inside the other?
// (a prefix ends with '/', a path does not)
export function overlaps(a: string, b: string): boolean {
  if (a === b) return true
  if (a.endsWith('/') && b.startsWith(a)) return true
  if (b.endsWith('/') && a.startsWith(b)) return true
  // a path that names a prefix without its slash (/x against /x/) is the same place
  if (a.endsWith('/') && b === a.slice(0, -1)) return true
  if (b.endsWith('/') && a === b.slice(0, -1)) return true
  return false
}

// ── the kernel's own addresses ──────────────────────────────────────────────

const routeSegments = new Set<string>()
let webDistDir: string | null = null

// every route the server registers (server.ts onRoute): its first segment is the kernel's
export function noteRoute(url: string): void {
  const s = firstSegment(url)
  if (s !== '' && !/[:*]/.test(s)) routeSegments.add(s)
}

// the built UI: every name at its top (assets/, sw.js, favicon.svg…) is the kernel's
export function noteWebDist(dir: string | undefined): void {
  webDistDir = dir ?? null
}

// The first segments the kernel uses for itself, read now: its routes, the
// files of its UI as they are on disk, its pages. A door never holds one —
// the validator refuses it, and the door stops serving it for an app should
// the kernel come to use it later (the kernel's own always win).
export function kernelSegments(): Set<string> {
  const out = new Set<string>([...routeSegments, ...PAGE_SEGMENTS])
  if (webDistDir !== null) {
    try {
      for (const n of readdirSync(webDistDir)) out.add(n)
    } catch {
      /* no build: nothing more */
    }
  }
  return out
}

// ── the door at request time ────────────────────────────────────────────────

export interface DoorApp {
  id: string // the instance
  name: string // how it is said («Roam»)
  door: DoorSpec
  // its loopback port while it is started; absent: not running
  port?: number
  // the operator opened it to anyone: the app's own sign-in alone in front
  open?: boolean
}

export interface DoorOptions {
  // the instances whose silo is installed and whose steps declare a door
  apps: () => DoorApp[]
  // the kernel's own first segments, read now (kernelSegments)
  segments?: () => ReadonlySet<string>
  // a bearer of the kernel's own (an agent's token, the owner's, a session)
  isKernelCredential?: (token: string) => boolean
  // may this request reach an app that is not `open`? (the kernel's sign-in in
  // front of the door: server.ts — from this machine, or with the door's pass).
  // Absent: every request may.
  admits?: (req: IncomingMessage) => boolean
  // is this request from this machine itself? One that is not was admitted by
  // a cookie the browser attaches by itself: a write or a socket of it must
  // then come from a page at the address it came to (absent: not asked)
  local?: (req: IncomingMessage) => boolean
}

export type DoorRoute =
  { kind: 'app'; app: DoorApp; via: 'prefix' | 'path' | 'frame' } | { kind: 'down'; app: DoorApp } | { kind: 'refused'; app: DoorApp; why: string }

const pathOf = (url: string): string => {
  const q = url.indexOf('?')
  return q === -1 ? url : url.slice(0, q)
}

// Whose is this request? null: the kernel's. Matched as written: nothing
// decoded, no case folded, the query left out.
export function routeOf(req: Pick<IncomingMessage, 'url' | 'method' | 'headers'>, apps: readonly DoorApp[], segments: ReadonlySet<string>): DoorRoute | null {
  const url = req.url ?? ''
  if (!url.startsWith('/')) return null // an absolute-form target: the kernel's checks take it
  const path = pathOf(url)
  const dest = req.headers['sec-fetch-dest']
  for (const app of apps) {
    for (const p of app.door.prefixes) {
      if (!path.startsWith(p) || segments.has(firstSegment(p))) continue
      return app.port === undefined ? { kind: 'down', app } : { kind: 'app', app, via: 'prefix' }
    }
    for (const p of app.door.paths) {
      if (path !== p || segments.has(firstSegment(p))) continue
      if (app.port === undefined) return { kind: 'down', app }
      // a worker controls every page under its scope: never from an exact path
      if (dest === 'serviceworker') return { kind: 'refused', app, why: `${app.name}: a worker is served from under one of its prefixes only` }
      return { kind: 'app', app, via: 'path' }
    }
  }
  // the frame rule: the root is the app's for the kernel's frame alone
  if (path === '/' && req.method === 'GET' && dest === 'iframe') {
    const app = apps.find((a) => a.door.page === '/')
    if (app) return app.port === undefined ? { kind: 'down', app } : { kind: 'app', app, via: 'frame' }
  }
  return null
}

const firstValue = (v: string | string[] | undefined): string | undefined => {
  const s = Array.isArray(v) ? v[0] : v
  return s === undefined ? undefined : s.split(',')[0]!.trim()
}

// Where the request came to the kernel: the host a proxy in front says it
// was asked under (X-Forwarded-Host), else the request's own Host; the
// scheme the proxy says (X-Forwarded-Proto, or Cloudflare's CF-Visitor),
// else plain http — the kernel itself only ever listens on plain http.
export function cameTo(headers: IncomingMessage['headers']): { host: string; proto: 'http' | 'https' } {
  const host = (firstValue(headers['x-forwarded-host']) ?? firstValue(headers.host) ?? '').toLowerCase()
  let proto = firstValue(headers['x-forwarded-proto'])?.toLowerCase()
  if (proto === undefined && isStr(headers['cf-visitor'])) {
    try {
      const v = JSON.parse(headers['cf-visitor']) as { scheme?: unknown }
      if (isStr(v.scheme)) proto = v.scheme.toLowerCase()
    } catch {
      /* not JSON */
    }
  }
  return { host: /^[a-z0-9.:[\]-]{1,255}$/.test(host) ? host : '127.0.0.1', proto: proto === 'https' ? 'https' : 'http' }
}

// that address as an origin: what a browser there calls this Silos
export function originOf(headers: IncomingMessage['headers']): string {
  const c = cameTo(headers)
  return `${c.proto}://${c.host}`
}

const HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-authorization',
  'proxy-authenticate',
])

// the request's target with the kernel's `token` query parameter removed
export function withoutToken(url: string): string {
  const q = url.indexOf('?')
  if (q === -1) return url
  const kept = url
    .slice(q + 1)
    .split('&')
    .filter((part) => part !== '' && part.split('=')[0] !== 'token')
  return kept.length === 0 ? url.slice(0, q) : `${url.slice(0, q)}?${kept.join('&')}`
}

// the address the app itself is asked at: a mounted one without its mount
export function askedAt(url: string, door: DoorSpec): string {
  const u = withoutToken(url)
  return door.mount !== undefined && u.startsWith(door.mount) ? u.slice(door.mount.length - 1) : u
}

// an answer that sends the browser to an address of the app's own root: put
// back under its mount (nothing else of the answer is touched)
function mounted(raw: readonly string[], door: DoorSpec): string[] {
  if (door.mount === undefined) return [...raw]
  const at = door.mount
  return raw.map((v, i) =>
    i % 2 === 1 && raw[i - 1]!.toLowerCase() === 'location' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith(at) ? `${at}${v.slice(1)}` : v,
  )
}

// The headers the app is asked with (flat [name, value] pairs).
export function forwardHeaders(
  req: Pick<IncomingMessage, 'rawHeaders' | 'headers'>,
  port: number,
  o: { upgrade: boolean; mount?: string; isKernelCredential?: (t: string) => boolean },
): Array<[string, string]> {
  const came = cameTo(req.headers)
  const out: Array<[string, string]> = []
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i]!
    const value = req.rawHeaders[i + 1]!
    const lower = name.toLowerCase()
    if (lower === 'host' || lower === 'forwarded' || lower.startsWith('x-forwarded-')) continue
    if (lower === 'x-token') continue
    if (lower === 'authorization') {
      const m = /^Bearer\s+(.+)$/i.exec(value.trim())
      if (m && o.isKernelCredential?.(m[1]!.trim())) continue
    }
    if (lower === 'cookie') {
      const kept = value
        .split(';')
        .map((c) => c.trim())
        .filter((c) => c !== '' && !c.toLowerCase().startsWith('silos_'))
      if (kept.length > 0) out.push([name, kept.join('; ')])
      continue
    }
    // hop-by-hop words are the door's own to say (below); an upgrade has no body
    if (HOP.has(lower) || (o.upgrade && lower === 'content-length')) continue
    out.push([name, value])
  }
  if (o.upgrade) out.push(['Connection', 'Upgrade'], ['Upgrade', 'websocket'])
  // a chunked body stays framed whatever the method: Node frames none by
  // itself on a GET or a DELETE, and its bytes would read as another request
  else if (req.headers['transfer-encoding'] !== undefined) out.push(['Transfer-Encoding', 'chunked'])
  out.push(['Host', `127.0.0.1:${port}`], ['X-Forwarded-Host', came.host], ['X-Forwarded-Proto', came.proto])
  if (o.mount !== undefined) out.push(['X-Forwarded-Prefix', o.mount.slice(0, -1)])
  return out
}

// The answer's headers (flat, as writeHead takes them): framed by the kernel alone.
export function framingHeaders(raw: readonly string[]): string[] {
  const out: string[] = []
  let sawPolicy = false
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i]!
    let value = raw[i + 1]!
    const lower = name.toLowerCase()
    if (HOP.has(lower) || lower === 'x-frame-options' || lower === 'service-worker-allowed') continue
    if (lower === 'content-security-policy') {
      sawPolicy = true
      const kept = value
        .split(';')
        .map((d) => d.trim())
        .filter((d) => d !== '' && !/^frame-ancestors(\s|$)/i.test(d))
      kept.push("frame-ancestors 'self'")
      value = kept.join('; ')
    }
    out.push(name, value)
  }
  if (!sawPolicy) out.push('Content-Security-Policy', "frame-ancestors 'self'")
  return out
}

function oneLine(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "frame-ancestors 'self'" })
  res.end(`${text}\n`)
}

// a person arriving (an address opened, a reload), not a request a page made
function arriving(req: IncomingMessage): boolean {
  if (req.method !== 'GET') return false
  const dest = req.headers['sec-fetch-dest']
  return dest !== undefined ? dest === 'document' || dest === 'iframe' : String(req.headers.accept ?? '').includes('text/html')
}

const escaped = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// the same word with the way on from it: a person gets a page with the doors
// into Silos, anything else the one line
function deadEnd(req: IncomingMessage, res: ServerResponse, status: number, text: string, doors: Array<{ to: string; says: string }>): void {
  if (!arriving(req)) return oneLine(res, status, text)
  const links = doors.map((d) => `<a href="${escaped(d.to)}" target="_top">${escaped(d.says)}</a>`).join('')
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
  })
  res.end(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped(text)}</title><style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:15vh 24px;text-align:center}h1{font:400 24px/1.25 Georgia,serif;margin:0 0 20px}a{display:inline-block;margin:0 10px;color:#b4562f}</style><h1>${escaped(text)}</h1><p>${links}</p></html>\n`,
  )
}

// the app's page in Silos, where it is started (its instance is silo~app~target)
function pageOf(app: DoorApp): string {
  const [silo = '', name = ''] = app.id.split('~')
  return `/app/${encodeURIComponent(silo)}/${encodeURIComponent(name)}`
}

// how long an app has to answer an upgrade before the door gives up on it
const UPGRADE_ANSWER_MS = 30_000

// a response's status line and headers, as written on a raw socket
function headOf(status: number, message: string | undefined, raw: readonly string[]): string {
  const lines = [`HTTP/1.1 ${status} ${message ?? ''}`]
  for (let i = 0; i < raw.length; i += 2) lines.push(`${raw[i]!}: ${raw[i + 1]!}`)
  return `${lines.join('\r\n')}\r\n\r\n`
}

// once what is being written is out, the socket goes; what the client still
// sends is read and dropped (left unread, the close could cut the answer short)
function closeAfter(socket: Duplex): void {
  socket.resume()
  socket.once('finish', () => {
    setTimeout(() => socket.destroy(), 1000).unref()
  })
}

function refuseSocket(socket: Duplex, status: number, text: string): void {
  const word = http.STATUS_CODES[status] ?? ''
  try {
    closeAfter(socket)
    socket.end(
      `HTTP/1.1 ${status} ${word}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text) + 1}\r\nConnection: close\r\n\r\n${text}\n`,
    )
  } catch {
    /* gone */
  }
}

export interface Door {
  // true: the door took the request (the kernel must not answer it)
  request(req: IncomingMessage, res: ServerResponse): boolean
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean
  // closes what is still open (a stream, a terminal's socket) for the
  // requests that match: a sign-in that ended
  cut(match: (req: IncomingMessage) => boolean): void
  // …and every open one that would not be let in now: a pass that ran out or
  // lost its session, an app no longer open to anyone
  sweep(): void
}

export function createDoor(o: DoorOptions): Door {
  const segments = o.segments ?? kernelSegments
  const route = (req: IncomingMessage): DoorRoute | null => {
    let apps: DoorApp[]
    try {
      apps = o.apps()
    } catch {
      return null
    }
    if (apps.length === 0) return null
    return routeOf(req, apps, segments())
  }
  const notRunning = (app: DoorApp): string => `${app.name} is not running.`
  const shut = (req: IncomingMessage, app: DoorApp): boolean => app.open !== true && o.admits !== undefined && !o.admits(req)
  // A page elsewhere (a sibling subdomain is the same SITE, so the cookie
  // goes) never writes to an app or opens its socket with the owner's pass. An
  // app opened to anyone asks nothing of the kernel.
  const foreign = (req: IncomingMessage, app: DoorApp, writes: boolean): boolean => {
    const origin = req.headers.origin
    if (!writes || app.open === true || origin === undefined || o.local === undefined || o.local(req)) return false
    try {
      const from = new URL(origin)
      return from.host !== new URL(`${from.protocol}//${cameTo(req.headers).host}`).host
    } catch {
      return true
    }
  }
  const elsewhere = (app: DoorApp): string => `${app.name} takes this from its own page only.`
  const signIn = (app: DoorApp): string => `Sign in to Silos to open ${app.name}.`
  const open = new Map<Duplex | ServerResponse, IncomingMessage>()
  const hold = (what: Duplex | ServerResponse, req: IncomingMessage): void => {
    open.set(what, req)
    what.once('close', () => {
      open.delete(what)
    })
  }
  return {
    cut(match) {
      for (const [what, req] of open) if (match(req)) what.destroy()
    },
    sweep() {
      for (const [what, req] of open) {
        const r = route(req)
        if (r !== null && shut(req, r.app)) what.destroy()
      }
    },
    request(req, res) {
      const r = route(req)
      if (r === null) return false
      if (shut(req, r.app)) {
        deadEnd(req, res, 401, signIn(r.app), [{ to: '/', says: 'Sign in to Silos' }])
        return true
      }
      if (foreign(req, r.app, !['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? ''))) {
        oneLine(res, 403, elsewhere(r.app))
        return true
      }
      if (r.kind === 'down') {
        deadEnd(req, res, 503, notRunning(r.app), [
          { to: pageOf(r.app), says: `Start it in Silos` },
          { to: '/', says: 'Back to Home' },
        ])
        return true
      }
      if (r.kind === 'refused') {
        oneLine(res, 403, r.why)
        return true
      }
      const port = r.app.port!
      const flat: string[] = []
      for (const [n, v] of forwardHeaders(req, port, {
        upgrade: false,
        ...(r.app.door.mount !== undefined ? { mount: r.app.door.mount } : {}),
        ...(o.isKernelCredential ? { isKernelCredential: o.isKernelCredential } : {}),
      }))
        flat.push(n, v)
      const up = http.request(
        { host: '127.0.0.1', port, method: req.method, path: askedAt(req.url ?? '/', r.app.door), headers: flat, setHost: false, agent: false },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.statusMessage, framingHeaders(mounted(answer.rawHeaders, r.app.door)))
          answer.pipe(res)
          answer.on('error', () => res.destroy())
        },
      )
      up.on('error', () => {
        if (!res.headersSent) oneLine(res, 503, `${r.app.name} is not answering.`)
        else res.destroy()
      })
      req.on('error', () => up.destroy())
      res.on('close', () => {
        if (!res.writableFinished) up.destroy()
      })
      hold(res, req)
      req.pipe(up)
      return true
    },
    upgrade(req, socket, head) {
      const r = route(req)
      if (r === null) return false
      if (shut(req, r.app)) {
        refuseSocket(socket, 401, signIn(r.app))
        return true
      }
      if (foreign(req, r.app, true)) {
        refuseSocket(socket, 403, elsewhere(r.app))
        return true
      }
      if (r.kind === 'down') {
        refuseSocket(socket, 503, notRunning(r.app))
        return true
      }
      if (r.kind === 'refused') {
        refuseSocket(socket, 403, r.why)
        return true
      }
      // a WebSocket and nothing else ever becomes a tunnel
      if (req.method !== 'GET' || (req.headers.upgrade ?? '').trim().toLowerCase() !== 'websocket') {
        refuseSocket(socket, 400, `${r.app.name}: only a WebSocket upgrade is forwarded.`)
        return true
      }
      const port = r.app.port!
      const flat: string[] = []
      for (const [n, v] of forwardHeaders(req, port, {
        upgrade: true,
        ...(r.app.door.mount !== undefined ? { mount: r.app.door.mount } : {}),
        ...(o.isKernelCredential ? { isKernelCredential: o.isKernelCredential } : {}),
      }))
        flat.push(n, v)
      let answered = false
      hold(socket, req)
      const up = http.request({
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: askedAt(req.url ?? '/', r.app.door),
        headers: flat,
        setHost: false,
        agent: false,
      })
      // nothing the client sends reaches the app until the app itself says 101
      up.on('upgrade', (answer, upstream, upstreamHead) => {
        answered = true
        up.setTimeout(0)
        upstream.setTimeout(0)
        upstream.on('error', () => socket.destroy())
        upstream.on('close', () => socket.destroy())
        socket.on('close', () => upstream.destroy())
        if (answer.statusCode !== 101 || socket.destroyed) {
          upstream.destroy()
          socket.destroy()
          return
        }
        socket.write(headOf(101, answer.statusMessage, answer.rawHeaders))
        if (upstreamHead.length > 0) socket.write(upstreamHead)
        if (head.length > 0) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      // any other answer: that ONE response, then the client's socket ends —
      // what it sends meanwhile is dropped, never forwarded
      up.on('response', (answer) => {
        answered = true
        up.setTimeout(0)
        socket.write(headOf(answer.statusCode ?? 502, answer.statusMessage, [...framingHeaders(mounted(answer.rawHeaders, r.app.door)), 'Connection', 'close']))
        closeAfter(socket)
        answer.on('error', () => socket.destroy())
        answer.pipe(socket)
      })
      up.setTimeout(UPGRADE_ANSWER_MS, () => up.destroy())
      up.on('error', () => {
        if (!answered) refuseSocket(socket, 503, `${r.app.name} is not answering.`)
        else socket.destroy()
      })
      socket.on('error', () => up.destroy())
      socket.on('close', () => up.destroy())
      up.end()
      return true
    },
  }
}

// The kernel's listener, with the door in front of everything it answers:
// a request or an upgrade the door takes never reaches the kernel's own
// handlers (its auth hook, its routes, its websocket endpoints).
export function frontDoor(server: http.Server, door: () => Door | null): http.Server {
  const emit = server.emit.bind(server) as (event: string, ...args: unknown[]) => boolean
  server.emit = ((event: string, ...args: unknown[]): boolean => {
    const d = door()
    if (d !== null) {
      if (event === 'request' && d.request(args[0] as IncomingMessage, args[1] as ServerResponse)) return true
      if (event === 'upgrade' && d.upgrade(args[0] as IncomingMessage, args[1] as Duplex, args[2] as Buffer)) return true
    }
    return emit(event, ...args)
  }) as typeof server.emit
  return server
}

// apps-door.test.ts — the door (apps/door.ts; catalogs.md «Targets», the
// door; conformance.md «The door», «The frame») and the steps that make it:
// the validator's door and `add` rules (apps/steps.ts, check 14), the proxy
// in front of the kernel against a fake app on a real loopback port, and the
// `add` step laying a package the kernel ships (apps/instances.ts).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import http from 'node:http'
import { connect, createServer as createTcpServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { DoorPass, PASS_COOKIE, PASS_MS } from '../src/apps/door-pass.js'
import { appsIssues, heldDoors } from '../src/apps/steps.js'
import { createDoor, frontDoor, type DoorApp } from '../src/apps/door.js'
import { validateSilo } from '../src/silos/validator.js'

type J = Record<string, any>
const REF = join(import.meta.dirname, '..', '..', 'docs', 'standard', 'reference', 'roam.silo.json')
const roam = (): J => JSON.parse(readFileSync(REF, 'utf8')) as J
const doorOfRoam = (m: J): J => m.spec.apps[0].targets['this-machine'].door
const KERNEL = new Set(['api', 'ws', 'healthz', 'assets', 'sw.js', 'manifest.webmanifest', 'agent', 'silo', 'app'])
const issues = (m: J, ctx: Parameters<typeof appsIssues>[1] = {}): string[] =>
  appsIssues(m.spec, { segments: KERNEL, ...ctx }).map((i) => `${i.where}: ${i.message}`)

describe("check 14 — the door's addresses, closed", () => {
  it('Roam validates as written', () => {
    expect(issues(roam())).toEqual([])
    expect(validateSilo(roam(), { kernelSegments: KERNEL }).errors).toEqual([])
  })

  it('refuses the root, a pattern, a query, an encoded character, a malformed prefix or path, with the address named', () => {
    for (const [key, bad] of [
      ['prefixes', '/'],
      ['prefixes', '/x*/'],
      ['paths', '/chord?x=1'],
      ['paths', '/%63hord'],
      ['prefixes', '/nope'],
      ['paths', '/trailing/'],
      ['prefixes', '/.hidden/'],
    ] as const) {
      const m = roam()
      doorOfRoam(m)[key] = [bad]
      const out = issues(m)
      expect(
        out.some((l) => l.includes(`door.${key}[0]`)),
        `${key} ${bad}`,
      ).toBe(true)
    }
  })

  it('refuses an address under a first segment the kernel uses — its API, its sockets, a file of its UI, a page of its own', () => {
    for (const bad of ['/api/', '/ws/', '/assets/', '/agent/', '/app/']) {
      const m = roam()
      doorOfRoam(m).prefixes.push(bad)
      expect(issues(m).find((l) => l.includes(bad))).toMatch(/is Silos' own/)
    }
    const m = roam()
    doorOfRoam(m).paths.push('/sw.js')
    expect(issues(m).find((l) => l.includes('/sw.js'))).toMatch(/is Silos' own/)
  })

  it('refuses an overlap inside the same door: a path under its prefix, a prefix inside another', () => {
    const a = roam()
    doorOfRoam(a).paths.push('/x/app')
    expect(issues(a).some((l) => l.includes('/x/app overlaps /x/'))).toBe(true)
    const b = roam()
    doorOfRoam(b).prefixes.push('/x/inner/')
    expect(issues(b).some((l) => l.includes('/x/inner/ overlaps /x/'))).toBe(true)
  })

  it("refuses what another installed silo's app holds — the same address or one inside it — naming it and both ways out; and a second root page", () => {
    const held = heldDoors([{ id: 'roam', manifest: roam() }], null)
    const other = roam()
    other.metadata.id = 'other'
    doorOfRoam(other).prefixes = ['/x/sub/']
    doorOfRoam(other).paths = ['/tools.css']
    const out = issues(other, { held })
    expect(out.find((l) => l.includes('/x/sub/'))).toMatch(/already belongs to Roam \(silo roam\).*uninstall that silo, or run this app on a target of its own/)
    expect(out.find((l) => l.includes('door.page'))).toMatch(/already has its page at the root/)
    // an update is checked against every installed silo but the one it replaces
    expect(issues(roam(), { held: heldDoors([{ id: 'roam', manifest: roam() }], 'roam') })).toEqual([])
  })

  it("the page is the root or one of the door's own addresses", () => {
    const m = roam()
    doorOfRoam(m).page = '/elsewhere/'
    expect(issues(m).some((l) => l.includes('door.page'))).toBe(true)
    const ok = roam()
    doorOfRoam(ok).page = '/x/home'
    expect(issues(ok)).toEqual([])
  })

  it("door and add are the package form's alone; a host name or port is not a key", () => {
    const m = roam()
    m.spec.apps[0].targets.railway.door = { prefixes: ['/y/'], page: '/' }
    doorOfRoam(m).host = 'roam.example.com'
    const out = issues(m)
    expect(out.some((l) => l.includes('railway.door'))).toBe(true)
    expect(out.some((l) => l.includes('door.host'))).toBe(true)
  })

  it('add: one closed source — a package Silos ships, or an exact registry release — into a folder of {data}', () => {
    const add = (v: unknown): string[] => {
      const m = roam()
      m.spec.apps[0].targets['this-machine'].add = v
      return issues(m)
    }
    expect(add([{ bundled: 'roam/door', into: 'roam/plugins/silos-door' }])).toEqual([])
    expect(add([{ npm: 'example-plugin@1.2.0', into: 'plugins/example' }])).toEqual([])
    expect(add([{ bundled: 'no/such-package', into: 'p' }]).join()).toMatch(/ships no package no\/such-package/)
    expect(add([{ npm: 'example-plugin@^1.2.0', into: 'p' }]).join()).toMatch(/exact stable release/)
    expect(add([{ bundled: 'roam/door', npm: 'example-plugin@1.2.0', into: 'p' }]).join()).toMatch(/ONE source/)
    expect(add([{ bundled: 'roam/door', into: '../out' }]).join()).toMatch(/into is a relative path/)
    expect(add([{ bundled: 'roam/door', into: '/abs' }]).join()).toMatch(/into is a relative path/)
    expect(
      add([
        { bundled: 'roam/door', into: 'a' },
        { npm: 'example-plugin@1.2.0', into: 'a/b' },
      ]).join(),
    ).toMatch(/share a place/)
  })
})

// ── the proxy ────────────────────────────────────────────────────────────────

interface Seen {
  method: string
  url: string
  headers: http.IncomingHttpHeaders
  body: string
}

describe('the door in front of the kernel', () => {
  let appServer: http.Server
  let wss: WebSocketServer
  let kernel: http.Server
  let appPort = 0
  let kernelPort = 0
  let seen: Seen[] = []
  let kernelSaw: string[] = []
  let running = true
  let appAnswer: Record<string, string> = {}
  let mount = false
  let open = false
  let admitted = true
  const apps = (): DoorApp[] => [
    {
      id: 'roam~roam~this-machine',
      name: 'Roam',
      door: mount
        ? { prefixes: ['/m/'], paths: [], page: '/m/', mount: '/m/' }
        : { prefixes: ['/_pi-roam/', '/x/'], paths: ['/chord', '/tokens.css'], page: '/' },
      ...(running ? { port: appPort } : {}),
      ...(open ? { open: true } : {}),
    },
  ]

  beforeEach(async () => {
    seen = []
    kernelSaw = []
    running = true
    mount = false
    open = false
    admitted = true
    appAnswer = {
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; frame-ancestors 'none'; script-src 'self'",
      'service-worker-allowed': '/',
    }
    appServer = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => {
        body += c.toString()
      })
      req.on('end', () => {
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body })
        res.writeHead(200, { 'content-type': 'text/plain', ...appAnswer })
        res.end('from the app')
      })
    })
    wss = new WebSocketServer({ server: appServer })
    wss.on('connection', (ws, req) => {
      seen.push({ method: 'UPGRADE', url: req.url ?? '', headers: req.headers, body: '' })
      ws.on('message', (m) => ws.send(`echo:${m.toString()}`))
    })
    await new Promise<void>((done) => appServer.listen(0, '127.0.0.1', done))
    appPort = (appServer.address() as AddressInfo).port
    const door = createDoor({ apps, segments: () => new Set(['api', 'ws']), isKernelCredential: (t) => t === 'kernel-bearer', admits: () => admitted })
    kernel = frontDoor(
      http.createServer((req, res) => {
        kernelSaw.push(`${req.method} ${req.url}`)
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<h1>kernel home</h1>')
      }),
      () => door,
    )
    kernel.on('upgrade', (req, socket) => {
      kernelSaw.push(`UPGRADE ${req.url}`)
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    })
    await new Promise<void>((done) => kernel.listen(0, '127.0.0.1', done))
    kernelPort = (kernel.address() as AddressInfo).port
  })
  afterEach(async () => {
    wss.close()
    await new Promise((done) => appServer.close(done))
    await new Promise((done) => kernel.close(done))
  })

  const ask = (
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> =>
    new Promise((done, fail) => {
      const req = http.request({ host: '127.0.0.1', port: kernelPort, path, method: init.method ?? 'GET', headers: init.headers ?? {} }, (res) => {
        let body = ''
        res.on('data', (c: Buffer) => {
          body += c.toString()
        })
        res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body }))
      })
      req.on('error', fail)
      req.end(init.body)
    })

  it('admitted by the pass, a write or a socket is taken from the address it came to alone — never from a sibling page; from this machine nothing is asked', async () => {
    const door = createDoor({ apps, segments: () => new Set(['api']), admits: () => true, local: (req) => req.headers['x-forwarded-for'] === undefined })
    const front = frontDoor(
      http.createServer((_q, res) => res.end('kernel')),
      () => door,
    )
    front.on('upgrade', (_q, socket) => socket.destroy())
    await new Promise<void>((done) => front.listen(0, '127.0.0.1', done))
    const was = kernelPort
    kernelPort = (front.address() as AddressInfo).port
    try {
      const away = { host: 'silos.example.com', 'x-forwarded-for': '203.0.113.7', 'x-forwarded-proto': 'https' }
      const sibling = 'https://other.example.com'
      const status = async (method: string, headers: Record<string, string>): Promise<number> => (await ask('/x/a', { method, headers })).status
      expect(await status('POST', { ...away, origin: sibling })).toBe(403)
      expect(await status('DELETE', { ...away, origin: 'null' })).toBe(403)
      expect(await status('POST', { ...away, origin: 'https://silos.example.com' })).toBe(200)
      expect(await status('POST', away)).toBe(200) // no browser page sends none
      expect(await status('GET', { ...away, origin: sibling })).toBe(200)
      expect(await status('POST', { origin: sibling })).toBe(200) // from this machine
      const socket = (origin: string): Promise<string> =>
        new Promise((done) => {
          const ws = new WebSocket(`ws://127.0.0.1:${kernelPort}/x/socket`, { headers: { ...away, origin } })
          ws.on('open', () => {
            done('open')
            ws.close()
          })
          ws.on('unexpected-response', (_q, res) => done(String(res.statusCode)))
          ws.on('error', () => done('error'))
        })
      expect(await socket(sibling)).toBe('403')
      expect(await socket('https://silos.example.com')).toBe('open')
    } finally {
      kernelPort = was
      front.closeAllConnections()
      await new Promise((done) => front.close(done))
    }
  })

  it('a request the kernel does not admit never reaches an app — page, file or socket — unless the operator opened that app to anyone', async () => {
    admitted = false
    for (const p of ['/x/page', '/chord', '/tokens.css']) {
      const r = await ask(p)
      expect(r.status, p).toBe(401)
      expect(r.body).not.toContain('from the app')
    }
    const refused = await new Promise<number>((done) => {
      const ws = new WebSocket(`ws://127.0.0.1:${kernelPort}/chord`)
      ws.on('unexpected-response', (_q, res) => done(res.statusCode ?? 0))
      ws.on('open', () => done(101))
      ws.on('error', () => done(0))
    })
    expect(refused).toBe(401)
    expect(seen).toHaveLength(0)
    // what is not an app's stays the kernel's, admitted or not
    expect((await ask('/settings')).body).toContain('kernel home')
    open = true
    expect((await ask('/x/page')).body).toBe('from the app')
  })

  it("a mounted app is asked WITHOUT its mount and told where it is; its redirects come back under it; outside the mount is the kernel's", async () => {
    mount = true
    appAnswer = { location: '/next?x=1' }
    const r = await ask('/m/api/thing?a=1', { method: 'POST', body: 'hello' })
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/api/thing?a=1', body: 'hello' })
    expect(seen[0]!.headers['x-forwarded-prefix']).toBe('/m')
    expect(r.headers.location).toBe('/m/next?x=1')
    await ask('/m/')
    expect(seen[1]!.url).toBe('/')
    for (const p of ['/m', '/', '/api/thing', '/mm/x', '/M/x', '/%6d/x']) expect((await ask(p)).body, p).toContain('kernel home')
    expect(seen).toHaveLength(2)
    const ws = new WebSocket(`ws://127.0.0.1:${kernelPort}/m/live?x=1`)
    const got = await new Promise<string>((done, fail) => {
      ws.on('open', () => ws.send('hi'))
      ws.on('message', (m) => done(m.toString()))
      ws.on('error', fail)
    })
    ws.close()
    expect(got).toBe('echo:hi')
    expect(seen.at(-1)).toMatchObject({ method: 'UPGRADE', url: '/live?x=1' })
  })

  it("a prefix or an exact path reaches the app — method, path, query and body as they came; anything else is the kernel's", async () => {
    const r = await ask('/_pi-roam/api/thing?a=1&b=2', { method: 'POST', body: 'hello', headers: { 'content-type': 'text/plain' } })
    expect(r.body).toBe('from the app')
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/_pi-roam/api/thing?a=1&b=2', body: 'hello' })
    expect((await ask('/tokens.css')).body).toBe('from the app')
    for (const p of ['/', '/tokens.css/more', '/chordx', '/_PI-ROAM/x', '/%5Fpi-roam/x', '/_pi-roam', '/settings'])
      expect((await ask(p)).body, p).toContain('kernel home')
    expect(seen).toHaveLength(2)
  })

  it("the root is the app's for the kernel's frame alone: GET with Sec-Fetch-Dest: iframe, whatever the query", async () => {
    expect((await ask('/?app=notes', { headers: { 'sec-fetch-dest': 'iframe' } })).body).toBe('from the app')
    for (const dest of ['document', 'empty', undefined])
      expect((await ask('/', { headers: dest ? { 'sec-fetch-dest': dest } : {} })).body).toContain('kernel home')
    expect((await ask('/', { method: 'POST', headers: { 'sec-fetch-dest': 'iframe' } })).body).toContain('kernel home')
  })

  it("an address the kernel uses is never the app's, even if the app holds it", async () => {
    const door = createDoor({
      apps: () => [{ id: 'a', name: 'A', door: { prefixes: ['/api/'], paths: [], page: '/api/' }, port: appPort }],
      segments: () => new Set(['api']),
    })
    const res = { writeHead: () => res, end: () => res } as unknown as http.ServerResponse
    expect(door.request({ url: '/api/agents', method: 'GET', headers: {}, rawHeaders: [] } as unknown as http.IncomingMessage, res)).toBe(false)
  })

  it("Host is the app's loopback name; X-Forwarded-Host/Proto say where it came to the kernel; foreign forwarded headers and the kernel's credentials are dropped", async () => {
    await ask('/x/page?token=kernel-secret&keep=1', {
      headers: {
        host: 'silos.example.com',
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '203.0.113.7',
        forwarded: 'for=203.0.113.7',
        'x-forwarded-port': '443',
        'cf-connecting-ip': '203.0.113.7',
        'x-token': 'kernel-secret',
        cookie: 'silos_id_bind=abc; app_session=keep-me',
        authorization: 'Bearer kernel-bearer',
      },
    })
    const h = seen[0]!.headers
    expect(seen[0]!.url).toBe('/x/page?keep=1')
    expect(h.host).toBe(`127.0.0.1:${appPort}`)
    expect(h['x-forwarded-host']).toBe('silos.example.com')
    expect(h['x-forwarded-proto']).toBe('https')
    expect(h['x-forwarded-for']).toBeUndefined()
    expect(h['x-forwarded-port']).toBeUndefined()
    expect(h.forwarded).toBeUndefined()
    expect(h['x-token']).toBeUndefined()
    expect(h.authorization).toBeUndefined()
    expect(h.cookie).toBe('app_session=keep-me')
    // the app's own bearer is the app's
    await ask('/x/page', { headers: { authorization: 'Bearer app-own' } })
    expect(seen[1]!.headers.authorization).toBe('Bearer app-own')
    expect(seen[1]!.headers['x-forwarded-host']).toBe(`127.0.0.1:${kernelPort}`)
    expect(seen[1]!.headers['x-forwarded-proto']).toBe('http')
  })

  it("the app's answer is framed by the kernel alone, the rest of its policy byte for byte; no worker reach", async () => {
    const r = await ask('/x/page')
    expect(r.headers['x-frame-options']).toBeUndefined()
    expect(r.headers['service-worker-allowed']).toBeUndefined()
    expect(r.headers['content-security-policy']).toBe("default-src 'self'; script-src 'self'; frame-ancestors 'self'")
    appAnswer = {}
    expect((await ask('/x/page')).headers['content-security-policy']).toBe("frame-ancestors 'self'")
    // a worker's script from an exact path is refused; from under a prefix it is served
    expect((await ask('/chord', { headers: { 'sec-fetch-dest': 'serviceworker' } })).status).toBe(403)
    expect((await ask('/x/sw.js', { headers: { 'sec-fetch-dest': 'serviceworker' } })).body).toBe('from the app')
  })

  it("a stopped instance answers 503 — at its addresses and at the frame's root — never the kernel's page: one line to a request, a way to start it to a person", async () => {
    running = false
    for (const p of ['/x/page', '/chord']) {
      const r = await ask(p)
      expect(r.status).toBe(503)
      expect(r.body.trim().split('\n')).toHaveLength(1)
    }
    for (const [p, h] of [
      ['/x/page', { 'sec-fetch-dest': 'document' }],
      ['/', { 'sec-fetch-dest': 'iframe' }],
    ] as const) {
      const r = await ask(p, { headers: h })
      expect(r.status).toBe(503)
      expect(r.body).toContain('href="/app/roam/roam"')
    }
    expect(kernelSaw).toEqual([])
  })

  it("a WebSocket upgrade at an exact path reaches the app with the same headers rule and passes through; elsewhere it is the kernel's", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${kernelPort}/chord`, { headers: { 'x-token': 'kernel-secret', 'x-forwarded-for': '203.0.113.7' } })
    const echoed = await new Promise<string>((done, fail) => {
      ws.on('open', () => ws.send('ping'))
      ws.on('message', (m) => done(m.toString()))
      ws.on('error', fail)
    })
    ws.close()
    expect(echoed).toBe('echo:ping')
    const up = seen.find((x) => x.method === 'UPGRADE')!
    expect(up.headers.host).toBe(`127.0.0.1:${appPort}`)
    expect(up.headers['x-token']).toBeUndefined()
    expect(up.headers['x-forwarded-for']).toBeUndefined()
    expect(up.headers['x-forwarded-host']).toBe(`127.0.0.1:${kernelPort}`)
    const other = new WebSocket(`ws://127.0.0.1:${kernelPort}/ws`)
    await new Promise<void>((done) => {
      other.on('error', () => done())
      other.on('close', () => done())
    })
    expect(kernelSaw).toContain('UPGRADE /ws')
  })
})

describe('the door tunnels only what the app itself accepted', () => {
  let door: ReturnType<typeof createDoor>
  // an app that records every byte it is sent and answers what the test says
  let got = ''
  let sockets = 0
  let answer = ''
  const app = createTcpServer((s) => {
    sockets += 1
    s.on('error', () => {})
    s.on('data', (d) => {
      const first = got === ''
      got += d.toString('latin1')
      if (first) s.write(answer)
    })
  })
  let kernel: http.Server
  const portOf = (s: { address(): unknown }): number => (s.address() as AddressInfo).port
  beforeEach(async () => {
    got = ''
    sockets = 0
    await new Promise<void>((done) => app.listen(0, '127.0.0.1', done))
    door = createDoor({
      apps: () => [{ id: 'a', name: 'Example', door: { prefixes: ['/x/'], paths: [], page: '/x/' }, port: portOf(app) }],
      segments: () => new Set(),
    })
    kernel = frontDoor(
      http.createServer((_q, res) => res.end('kernel')),
      () => door,
    )
    // as Silos' own server: Node hands out upgrades only to a server that listens for them
    kernel.on('upgrade', (_q, s) => s.destroy())
    await new Promise<void>((done) => kernel.listen(0, '127.0.0.1', done))
  })
  afterEach(async () => {
    kernel.closeAllConnections()
    await new Promise((done) => kernel.close(done))
    await new Promise((done) => app.close(done))
  })

  // `first` at once, `later` when the door has answered; resolves with all of it once the door closes
  const raw = (first: string, later = ''): Promise<string> =>
    new Promise((done, fail) => {
      let back = ''
      const s = connect(portOf(kernel), '127.0.0.1', () => s.write(first))
      s.on('data', (d) => {
        if (back === '' && later !== '') s.write(later)
        back += d.toString('latin1')
      })
      s.on('error', fail)
      s.on('end', () => {
        s.end()
        done(back)
      })
    })
  const SMUGGLED = 'GET /inside HTTP/1.1\r\nHost: x\r\n\r\n'
  const upgrade = (kind: string, method = 'GET'): string =>
    `${method} /x/socket HTTP/1.1\r\nHost: silos.example.com\r\nConnection: Upgrade\r\nUpgrade: ${kind}\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\n\r\n`

  it('any answer but 101 is relayed once and the socket closed: no further client byte reaches the app', async () => {
    answer = 'HTTP/1.1 403 Forbidden\r\nContent-Length: 2\r\nX-Frame-Options: DENY\r\n\r\nno'
    const back = await raw(upgrade('websocket') + SMUGGLED, SMUGGLED)
    expect(back).toMatch(/^HTTP\/1\.1 403 Forbidden\r\n/)
    expect(back).toMatch(/\r\nConnection: close\r\n/)
    expect(back).toMatch(/frame-ancestors 'self'\r\n[^]*\r\n\r\nno$/)
    expect(got).toContain('/x/socket')
    expect(got).not.toContain('/inside')
  })

  it('an upgrade to anything but a WebSocket, or not a GET, is refused without asking the app', async () => {
    answer = 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: h2c\r\n\r\n'
    for (const u of [upgrade('h2c'), upgrade('websocket, h2c'), upgrade('websocket', 'POST')]) expect(await raw(u + SMUGGLED)).toMatch(/^HTTP\/1\.1 400 /)
    expect(sockets).toBe(0)
  })

  it('a 101 opens the tunnel: bytes sent with the handshake, on either side, are not lost', async () => {
    answer = 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: abc\r\n\r\nfrom-app'
    const back = await new Promise<string>((done, fail) => {
      let all = ''
      const s = connect(portOf(kernel), '127.0.0.1', () => s.write(`${upgrade('websocket')}from-client`))
      s.on('error', fail)
      s.on('data', (d) => {
        all += d.toString('latin1')
        if (all.endsWith('from-app')) s.write('-more')
      })
      const timer = setInterval(() => {
        if (got.endsWith('from-client-more')) {
          clearInterval(timer)
          s.destroy()
          done(all)
        }
      }, 10)
    })
    expect(back).toMatch(/^HTTP\/1\.1 101 [^]*Sec-WebSocket-Accept: abc\r\n\r\nfrom-app$/)
  })

  it('cutting a sign-in closes the sockets still open for it, and no other', async () => {
    answer = 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: abc\r\n\r\n'
    const s = connect(portOf(kernel), '127.0.0.1', () => s.write(upgrade('websocket')))
    let closed = false
    s.on('error', () => {})
    s.on('close', () => {
      closed = true
    })
    await new Promise<void>((done) => s.once('data', () => done()))
    door.cut(() => false)
    s.write('still-open')
    await new Promise<void>((done) => {
      const t = setInterval(() => {
        if (got.endsWith('still-open')) {
          clearInterval(t)
          done()
        }
      }, 10)
    })
    expect(closed).toBe(false)
    door.cut((req) => req.url === '/x/socket')
    await new Promise<void>((done) => s.once('close', () => done()))
    expect(closed).toBe(true)
  })

  it('a chunked body stays the body of its request on any method, never a second request', async () => {
    answer = 'HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'
    for (const method of ['GET', 'DELETE', 'POST']) {
      got = ''
      await raw(
        `${method} /x/a HTTP/1.1\r\nHost: x\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n${SMUGGLED.length.toString(16)}\r\n${SMUGGLED}\r\n0\r\n\r\n`,
      )
      expect(got.toLowerCase(), method).toContain('transfer-encoding: chunked')
    }
  })
})

// ── `add`: a package the kernel ships, laid before run ──────────────────────

describe('add lays a bundled package in {data}, and never over a folder it did not lay', () => {
  let base: string
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'silos-door-add-'))
  })
  afterEach(() => {
    rmSync(base, { recursive: true, force: true })
  })

  it("laid at the first start, laid again when changed, refused over a stranger's folder", async () => {
    const { InstanceRecords } = await import('../src/apps/instances.js')
    const bundled = join(base, 'bundled')
    mkdirSync(join(bundled, 'pkg', 'one'), { recursive: true })
    writeFileSync(join(bundled, 'pkg', 'one', 'plugin.json'), '{"name":"example"}')
    let spawned = 0
    let pid = 700
    const host = {
      runtime: async () => ({ node: '/rt/bin/node', npmCli: '/rt/npm-cli.js', binDir: '/rt/bin', version: '26.3.0' }),
      newest: async () => '1.0.0',
      install: async (o: { dir: string }) => {
        mkdirSync(join(o.dir, 'node_modules', 'example-app'), { recursive: true })
        writeFileSync(join(o.dir, 'node_modules', 'example-app', 'package.json'), '{}')
        return { ok: true as const }
      },
      binOf: (dir: string) => join(dir, 'bin.js'),
      freePort: async () => 41000,
      launch: async () => {
        spawned += 1
        pid += 1
        return { pid, startTicks: pid, onLine: () => {}, onExit: () => {} }
      },
      alive: async () => true,
      groupAlive: async () => false,
      signal: () => {},
      listens: async () => ['127.0.0.1:41000'],
      healthy: async () => true,
      sleep: async () => {},
    }
    const app = {
      id: 'example',
      name: 'Example',
      upstream: { npm: 'example-app' },
      targets: {
        'this-machine': {
          install: { npm: '{upstream}@{version}', node: '26' },
          run: { command: 'example' },
          port: 'http',
          health: { http: '/' },
          data: 'keep',
          add: [{ bundled: 'pkg/one', into: 'plugins/one' }],
        },
      },
    }
    const e = new InstanceRecords({
      file: join(base, 'store.json'),
      appsDir: join(base, 'apps'),
      trashDir: join(base, 'trash'),
      hosts: { 'this-machine': host },
      appsOf: () => [app],
      secret: () => null,
      bundledRoot: bundled,
      runtimeRoot: join(base, 'run'),
    })
    e.approved('example-silo', { spec: { apps: [app] } })
    const id = 'example-silo~example~this-machine'
    const laid = join(base, 'apps', 'example-silo', 'example', 'this-machine', 'data', 'plugins', 'one', 'plugin.json')
    expect((await e.start(id)).ok).toBe(true)
    await e.settled(id)
    expect(readFileSync(laid, 'utf8')).toBe('{"name":"example"}')
    // changed in place: laid again at the next start
    writeFileSync(laid, 'tampered')
    await e.stop(id)
    expect((await e.start(id)).ok).toBe(true)
    await e.settled(id)
    expect(readFileSync(laid, 'utf8')).toBe('{"name":"example"}')
    expect(existsSync(join(base, 'trash'))).toBe(true)
    // a folder Silos did not lay: that start fails, nothing replaced
    await e.stop(id)
    rmSync(join(base, 'apps', 'example-silo', 'example', 'this-machine', 'added.json'))
    writeFileSync(laid, "the owner's own")
    await e.start(id)
    await e.settled(id)
    expect(e.get(id)).toMatchObject({ state: 'failed', why: expect.stringContaining('did not lay') })
    expect(readFileSync(laid, 'utf8')).toBe("the owner's own")
    expect(spawned).toBe(2)
  })
})

const ANA = { email: 'ana@example.com', session: 'a'.repeat(32), until: Number.MAX_SAFE_INTEGER }

describe("the door's pass — the kernel's sign-in in front of the apps", () => {
  it('a pass is good until it runs out, for the key that signed it alone; anything else is refused', () => {
    let now = 1_000_000
    let token = 'owner-token-one'
    const a = new DoorPass(
      () => token,
      () => now,
    )
    const pass = a.mint()
    expect(a.valid(pass)).toBe(true)
    // the same owner's token after a restart keeps the browser's pass; rotating it ends it
    expect(
      new DoorPass(
        () => 'owner-token-one',
        () => now,
      ).valid(pass),
    ).toBe(true)
    token = 'owner-token-two'
    expect(a.valid(pass)).toBe(false)
    token = 'owner-token-one'
    // a longer life claimed, a cut signature, nothing
    const [exp, sig] = pass.split('.') as [string, string]
    expect(a.valid(`${Number(exp) + 1}.${sig}`)).toBe(false)
    expect(a.valid(`${exp}.${sig.slice(0, 63)}`)).toBe(false)
    for (const bad of ['', null, undefined, 'x.y', `${exp}.`, `.${sig}`]) expect(a.valid(bad)).toBe(false)
    now += PASS_MS
    expect(a.valid(pass)).toBe(false)
    // handed as a cookie a page's script cannot read, read back by name alone
    const cookie = a.cookie(true)
    expect(cookie).toMatch(/; HttpOnly; SameSite=Strict; Secure$/)
    expect(a.cookie(false)).not.toMatch(/Secure/)
    expect(a.valid(DoorPass.of(`other=1; ${cookie.split(';')[0]}; more=2`))).toBe(true)
    expect(DoorPass.of(`x${PASS_COOKIE}=abc`)).toBeNull()
  })

  it('a pass handed to a signed-in email names it, and admits only while that email may sign in', () => {
    const a = new DoorPass(() => 'owner-token')
    const pass = a.mint(ANA)
    expect(a.who(pass)).toBe('ana@example.com')
    expect(a.valid(pass, (e, session) => e === 'ana@example.com' && session === ANA.session)).toBe(true)
    expect(a.valid(pass, () => false)).toBe(false)
    // the name cannot be swapped for another, nor taken off
    const [exp, , session, sig] = pass.split('.') as [string, string, string, string]
    expect(a.valid(`${exp}.${Buffer.from('bo@example.com').toString('base64url')}.${session}.${sig}`, () => true)).toBe(false)
    expect(a.valid(`${exp}.${sig}`, () => true)).toBe(false)
  })

  it('a pass never outlives the session it was handed under', () => {
    let now = 1_000
    const a = new DoorPass(
      () => 'owner-token',
      () => now,
    )
    const holder = { ...ANA, until: 60_000 }
    const pass = a.mint(holder)
    expect(a.cookie(false, holder)).toContain('Max-Age=59;')
    now = 60_001
    expect(a.valid(pass, () => true)).toBe(false)
  })

  it('a pass past its date admits nobody, and still names whose it was', () => {
    // a connection admitted while the pass was good outlives it: removing its
    // person must still find it
    let now = 1_000
    const a = new DoorPass(
      () => 'owner-token',
      () => now,
    )
    const pass = a.mint(ANA)
    now += PASS_MS + 1
    expect(a.valid(pass, () => true)).toBe(false)
    expect(a.who(pass)).toBe('ana@example.com')
    expect(a.who(`${pass.slice(0, -1)}${pass.endsWith('0') ? '1' : '0'}`)).toBeNull()
  })
})

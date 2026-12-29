// The auth guard: local vs. remote per request, the static token hatch,
// login sessions (minted by the Silos ID callback — silos-id.test.ts runs
// that round trip against the real broker) and the sign-in rate limit.
// Network-free: the Silos ID client here is never asked to fetch.
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { ipInRanges } from '../src/ip-range.js'
import { LoginRateLimiter, SilosIdClient, signInClientKey } from '../src/silos-id.js'
import { SessionTokenStore, SESSION_TTL_MS } from '../src/session-tokens.js'
import { claudeSessionIndex } from '../src/harnesses/claude-code/reader.js'
import { AgentRegistry } from '../src/agent-registry.js'
import { SessionStore } from '../src/session-store.js'
import { NativeStore } from '../src/native-store.js'
import { ChatService } from '../src/chat-service.js'
import { ExecService } from '../src/exec-service.js'
import { CompleteService } from '../src/complete-service.js'
import { PrefsStore } from '../src/prefs-store.js'
import { MemoryService } from '../src/memory-service.js'
import { buildServer } from '../src/server.js'
import { PlatformSettingsStore, trustedProxiesError } from '../src/platform-settings.js'
import { AgentTokens } from '../src/agent-tokens.js'

const NOW = 1_700_000_000_000
const OWNER = 'owner@example.com'

describe('LoginRateLimiter', () => {
  it('cuts off past the max within the window and recovers once outside it', () => {
    let t = 0
    const rl = new LoginRateLimiter(3, 60_000, () => t)
    expect(rl.allow('ip')).toBe(true)
    expect(rl.allow('ip')).toBe(true)
    expect(rl.allow('ip')).toBe(true)
    expect(rl.allow('ip')).toBe(false)
    expect(rl.allow('other-ip')).toBe(true) // per IP, not global
    t = 61_000
    expect(rl.allow('ip')).toBe(true)
  })

  it('forgets the clients whose window passed — a flood of addresses never piles up', () => {
    let t = 0
    const rl = new LoginRateLimiter(3, 60_000, () => t)
    for (let i = 0; i < 500; i++) rl.allow(`client-${i}`)
    t = 61_000
    rl.allow('last')
    expect(rl.size).toBe(1)
  })
})

describe('signInClientKey — who a sign-in attempt is counted against', () => {
  const PROXIES = ['172.18.0.0/16', '2001:db8:aa::/48']
  it('a loopback peer: CF-Connecting-IP, else the last hop that is no proxy — a hop the visitor wrote on the left is never read', () => {
    const key = (headers: Record<string, string | string[]>): string => signInClientKey('127.0.0.1', [], headers)
    expect(key({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' })).toBe('203.0.113.7')
    expect(key({ 'cf-connecting-ip': '2001:DB8::1' })).toBe('2001:db8:0:0::/64')
    expect(key({ 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).toBe('203.0.113.7')
    expect(key({ 'x-forwarded-for': '198.51.100.1, 203.0.113.7, 127.0.0.1' })).toBe('203.0.113.7')
    expect(key({ 'cf-connecting-ip': 'junk', 'x-forwarded-for': '198.51.100.1' })).toBe('198.51.100.1')
    expect(key({ 'cf-connecting-ip': 'junk' })).toBe('127.0.0.1')
    expect(key({})).toBe('127.0.0.1')
  })

  it.each<[string, string | string[] | undefined, string]>([
    ['one hop', '203.0.113.7', '203.0.113.7'],
    ['a forged left hop', '198.51.100.1, 203.0.113.7', '203.0.113.7'],
    ['a forged left hop naming a proxy', '172.18.0.9, 203.0.113.7', '203.0.113.7'],
    ['junk on the left', 'junk, , 203.0.113.7', '203.0.113.7'],
    ['a chain of declared proxies', '198.51.100.1, 203.0.113.7, 172.18.0.3, 172.18.0.2', '203.0.113.7'],
    ['a chain through loopback and a mapped v4', '203.0.113.7, 127.0.0.1, ::ffff:172.18.0.3', '203.0.113.7'],
    ['a chain with a proxy nobody declared', '203.0.113.7, 198.51.100.200, 172.18.0.2', '198.51.100.200'],
    ['a v6 client behind a v6 proxy', '2001:db8:ff::1, 2001:db8:1:2::9, 2001:db8:aa::5', '2001:db8:1:2::/64'],
    ['the header sent twice', ['198.51.100.1', '203.0.113.7'], '203.0.113.7'],
    ['absent', undefined, '172.18.0.1'],
    ['empty', '', '172.18.0.1'],
    ['every hop a proxy', '172.18.0.4, 127.0.0.1', '172.18.0.1'],
    ['a malformed last hop', '203.0.113.7, unknown', '172.18.0.1'],
    ['a malformed hop inside the chain', '203.0.113.7, 198.51.100.1:443, 172.18.0.2', '172.18.0.1'],
  ])('a declared proxy, X-Forwarded-For with %s', (_, list, client) => {
    const headers = list === undefined ? {} : { 'x-forwarded-for': list }
    expect(signInClientKey('172.18.0.1', PROXIES, headers)).toBe(client)
    // a single-value header is the visitor's to forge through a generic proxy
    expect(
      signInClientKey('172.18.0.1', PROXIES, {
        ...headers,
        'cf-connecting-ip': '198.51.100.99',
        'x-real-ip': '198.51.100.99',
        'true-client-ip': '198.51.100.99',
      }),
    ).toBe(client)
  })

  it('a proxy declared on loopback is read as a declared one', () => {
    expect(signInClientKey('127.0.0.1', ['127.0.0.1'], { 'cf-connecting-ip': '198.51.100.99', 'x-forwarded-for': '203.0.113.7' })).toBe('203.0.113.7')
  })

  it('an IPv6 client is its /64; a v4 carried in a v6 is that v4', () => {
    const key = (ip: string): string => signInClientKey('127.0.0.1', [], { 'x-forwarded-for': ip })
    expect(key('2001:db8:1:2::1')).toBe(key('2001:db8:1:2:ffff:ffff:ffff:ffff'))
    expect(key('2001:db8:1:2::1')).not.toBe(key('2001:db8:1:3::1'))
    expect(key('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(key('::ffff:cb00:7107')).toBe('203.0.113.7')
    // a direct peer is counted the same way
    expect(signInClientKey('2001:db8:1:2::9', [], {})).toBe(key('2001:db8:1:2::1'))
    expect(signInClientKey('::ffff:203.0.113.7', [], {})).toBe('203.0.113.7')
  })

  it('any other peer is itself, whatever headers it sends', () => {
    expect(signInClientKey('10.0.0.5', PROXIES, { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' })).toBe('10.0.0.5')
  })
})

describe('trusted proxies — which peers are in the declared ranges', () => {
  it.each<[string, string, boolean]>([
    ['203.0.113.7', '203.0.113.7', true],
    ['203.0.113.7', '203.0.113.8', false],
    ['203.0.113.0/24', '203.0.113.255', true],
    ['203.0.113.0/24', '203.0.114.0', false],
    ['203.0.113.77/24', '203.0.113.1', true], // host bits: the network it is in
    ['203.0.113.128/25', '203.0.113.127', false],
    ['203.0.113.7/32', '203.0.113.6', false],
    ['128.0.0.0/1', '203.0.113.7', true],
    ['128.0.0.0/1', '127.255.255.255', false],
    ['203.0.113.0/24', '::ffff:203.0.113.7', true], // what a dual-stack socket reports
    ['::ffff:203.0.113.0/120', '203.0.113.7', true],
    ['2001:db8::/32', '2001:DB8:ffff::1', true],
    ['2001:db8::/32', '2001:db9::1', false],
    ['2001:db8::1/128', '2001:db8::2', false],
    ['fe80::/10', 'fe80::1%eth0', true],
    ['::/1', '10.0.0.5', false], // a v6 range never holds a v4
    ['203.0.113.0/24', '', false],
    ['203.0.113.0/24', 'junk', false],
  ])('%s, peer %s: %s', (range, peer, inside) => {
    expect(trustedProxiesError([range])).toBeNull()
    expect(ipInRanges(peer, [range])).toBe(inside)
  })

  it('anything that is not an IP or a CIDR range is refused, and so is every address', () => {
    for (const bad of [
      '',
      'proxy.example.com',
      '203.0.113',
      '203.0.113.256',
      '203.0.113.7:443',
      '203.0.113.0/',
      '203.0.113.0/33',
      '203.0.113.0/-1',
      '203.0.113.0/08',
      '203.0.113.0/2 4',
      '203.0.113.0/24/8',
      '2001:db8::/129',
      '::ffff:203.0.113.0/64',
      'fe80::1%eth0',
      '*',
    ]) {
      expect(trustedProxiesError([bad]), bad).toMatch(/not an IP address/)
    }
    for (const all of ['0.0.0.0/0', '203.0.113.7/0', '::/0', '2001:db8::/0', '::ffff:0.0.0.0/96'])
      expect(trustedProxiesError(['203.0.113.7', all]), all).toMatch(/every address/)
    for (const shape of [null, '203.0.113.7', { 0: '203.0.113.7' }, [42]]) expect(trustedProxiesError(shape)).toMatch(/must be a list/)
  })
})

// ——— /api/auth/* routes on a real server (inject, no network) ———
const TOKEN = 'local-test-token'

// the "no token -> 401" assertions must look REMOTE — a genuinely local
// request no longer requires auth (see isLocalRequest, server.ts).
const REMOTE = { host: 'silos.example.com' }

const neverFetch = (async () => {
  throw new Error('no network should happen')
}) as unknown as typeof fetch
/** a Silos ID client that is never asked to reach its broker */
const silosIdClient = (): SilosIdClient =>
  new SilosIdClient(
    { brokerUrl: 'https://id.example.com', publicOrigin: 'https://silos.example.com', ownerEmails: [OWNER] },
    { fetchImpl: neverFetch, now: () => NOW },
  )

async function server(
  silosId: SilosIdClient | null,
  extra?: { sessions?: SessionTokenStore; allowlist?: () => string[]; trustedProxies?: string[]; agentTokens?: AgentTokens },
): Promise<FastifyInstance> {
  const base = mkdtempSync(join(tmpdir(), 'deck-fb-api-'))
  const root = join(base, 'projects')
  const dataDir = join(base, 'data')
  mkdirSync(root, { recursive: true })
  mkdirSync(join(dataDir, 'trash'), { recursive: true })
  const index = claudeSessionIndex(root, join(dataDir, 'cache.json'))
  await index.init()
  const registry = new AgentRegistry(join(dataDir, 'agents.json'))
  registry.load()
  if (extra?.agentTokens) registry.create({ id: 'builder', name: 'Builder', folder: join(base, 'work') })
  const platformSettings = new PlatformSettingsStore(dataDir)
  if (extra?.trustedProxies) platformSettings.setTrustedProxies(extra.trustedProxies)
  return buildServer({
    platformSettings,
    ...(extra?.agentTokens ? { agentTokens: extra.agentTokens } : {}),
    index,
    registry,
    store: new SessionStore(root, dataDir),
    native: new NativeStore(join(dataDir, 'native.json')),
    chat: new ChatService({
      registry,
      native: new NativeStore(join(dataDir, 'native2.json')),
      queryFn: () => ({
        async *[Symbol.asyncIterator]() {},
        async interrupt() {
          return undefined
        },
      }),
    }),
    exec: new ExecService(registry),
    complete: new CompleteService(registry, index),
    prefs: new PrefsStore(dataDir),
    memory: new MemoryService(root, dataDir, registry),
    token: TOKEN,
    liveMs: 120_000,
    silosId,
    authNow: () => NOW,
    ...(extra?.sessions ? { sessions: extra.sessions } : {}),
    ...(extra?.allowlist ? { allowlist: extra.allowlist } : {}),
  })
}

describe('/api/auth/config', () => {
  it('with Silos ID: public, names the mode and leaks neither the allowed emails nor the token', async () => {
    const app = await server(silosIdClient())
    const res = await app.inject({ url: '/api/auth/config', headers: REMOTE }) // no x-token
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ enabled: true, mode: 'silos-id' })
  })

  it('without Silos ID: {enabled:false}, there is no other login route, and remote requests need the token', async () => {
    const app = await server(null)
    expect((await app.inject({ url: '/api/auth/config' })).json()).toEqual({ enabled: false })
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { idToken: 'x' } })).statusCode).toBe(404)
    expect((await app.inject({ url: '/api/auth/silos-id/start', headers: REMOTE })).statusCode).toBe(404)
    expect((await app.inject({ url: '/api/overview', headers: REMOTE })).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': TOKEN } })).statusCode).toBe(200)
  })

  it('the ?token= hatch (the static token) works with Silos ID on — local AND remote', async () => {
    const app = await server(silosIdClient())
    expect((await app.inject({ url: `/api/overview?token=${TOKEN}` })).statusCode).toBe(200)
    expect((await app.inject({ url: `/api/overview?token=${TOKEN}`, headers: REMOTE })).statusCode).toBe(200)
  })
})

// ——— local vs. remote, PER REQUEST ———
// the owner serves Silos through cloudflared: the server still binds to
// 127.0.0.1 and the tunnel forwards over loopback — that's why "local" can
// never be inferred from the binding: it's per-request (a loopback Host AND
// zero forwarding headers).
describe('isLocalRequest (per-request guard)', () => {
  let app: FastifyInstance

  beforeEach(async () => {
    app = await server(silosIdClient())
  })

  it('genuinely local (a loopback Host, no forwarding headers) with no token -> the web app, nothing under /api', async () => {
    // inject defaults to Host localhost:80 — pure loopback
    expect((await app.inject({ url: '/' })).statusCode).not.toBe(401)
    expect((await app.inject({ url: '/', headers: { host: '127.0.0.1:3210' } })).statusCode).not.toBe(401)
    // every read needs an identity — local or not (any process on the
    // machine, an agent's shell included, can make a local request)
    for (const url of [
      '/api/agents',
      '/api/tasks/by-session?session=x',
      '/api/overview',
      '/api/file/raw?path=/home/user/.silos/token',
      '/api/file/meta?path=/etc/passwd',
      '/api/agents/builder',
      '/api/vault',
      '/api/%61gents/x',
      '/api/agents/',
      '/api/tasks/by-session/x',
    ]) {
      expect((await app.inject({ url })).statusCode, url).toBe(401)
      expect((await app.inject({ url, headers: { 'x-token': TOKEN } })).statusCode, `${url} with the owner token`).not.toBe(401)
    }
  })

  it('any tunnel/forwarding header forces auth even with a loopback Host (cloudflared)', async () => {
    // x-real-ip and true-client-ip included — an nginx-only proxy that
    // sends only X-Real-IP + a loopback Host must not be classified as local.
    const headers = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'cf-connecting-ip', 'cf-ray', 'forwarded', 'x-real-ip', 'true-client-ip']
    for (const h of headers) {
      const without = await app.inject({ url: '/api/overview', headers: { host: '127.0.0.1:3210', [h]: 'x' } })
      expect(without.statusCode, `header ${h} must force auth`).toBe(401)
      const withToken = await app.inject({ url: '/api/overview', headers: { host: '127.0.0.1:3210', [h]: 'x', 'x-token': TOKEN } })
      expect(withToken.statusCode, `header ${h} + a valid token`).toBe(200)
    }
  })

  it('a loopback Host from a non-loopback peer (0.0.0.0 binding, a forged Host) -> auth required', async () => {
    for (const remoteAddress of ['172.17.0.1', '10.0.0.5', 'fd12::1']) {
      const forged = await app.inject({ url: '/api/agents', remoteAddress, headers: { host: '127.0.0.1:3210' } })
      expect(forged.statusCode, `peer ${remoteAddress}`).toBe(401)
      const withToken = await app.inject({ url: '/api/overview', remoteAddress, headers: { host: '127.0.0.1:3210', 'x-token': TOKEN } })
      expect(withToken.statusCode, `peer ${remoteAddress} + a valid token`).toBe(200)
    }
    for (const remoteAddress of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      // a loopback peer with no identity is answered nothing under /api either
      expect((await app.inject({ url: '/api/agents', remoteAddress, headers: { host: '127.0.0.1:3210' } })).statusCode, `peer ${remoteAddress}`).toBe(401)
      expect(
        (await app.inject({ url: '/api/agents', remoteAddress, headers: { host: '127.0.0.1:3210', 'x-token': TOKEN } })).statusCode,
        `peer ${remoteAddress} + a valid token`,
      ).toBe(200)
    }
  })

  it('a public Host -> auth required; with ?token= (the manual hatch) it gets in', async () => {
    expect((await app.inject({ url: '/api/overview', headers: REMOTE })).statusCode).toBe(401)
    expect((await app.inject({ url: `/api/overview?token=${TOKEN}`, headers: REMOTE })).statusCode).toBe(200)
  })

  it('with no sign-in configured the local/remote guard is the same (the rule does not depend on login)', async () => {
    const noLogin = await server(null)
    expect((await noLogin.inject({ url: '/api/agents' })).statusCode).toBe(401) // local
    expect((await noLogin.inject({ url: '/api/agents', headers: REMOTE })).statusCode).toBe(401)
    expect((await noLogin.inject({ url: '/api/agents', headers: { 'x-token': TOKEN } })).statusCode).toBe(200)
    expect((await noLogin.inject({ url: '/api/overview' })).statusCode).toBe(401)
  })
})

// ——— login sessions (never a single god token) ———
// (a session is what the Silos ID callback mints — sessions.issue — so the
// tests issue it straight from the store the server uses)
describe('login sessions', () => {
  it('a session is never the static token and works only while Silos ID is configured', async () => {
    const sessions = new SessionTokenStore()
    const session = sessions.issue(OWNER)
    expect(session).not.toBe(TOKEN)
    expect(session).toMatch(/^[0-9a-f]{64}$/)
    const on = await server(silosIdClient(), { sessions })
    expect((await on.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(200)
    const off = await server(null, { sessions })
    expect((await off.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(401)
  })

  it('an expired session (a fixed 7 days) -> 401 on the next remote request', async () => {
    let t = NOW
    const sessions = new SessionTokenStore({ now: () => t })
    const app = await server(silosIdClient(), { sessions })
    const session = sessions.issue(OWNER)
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(200)
    t = NOW + SESSION_TTL_MS + 1
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(401)
  })

  it('removing the email from the allowlist revokes the session on the NEXT request (a fresh allowlist per request)', async () => {
    const allow = [OWNER]
    const sessions = new SessionTokenStore()
    const app = await server(silosIdClient(), { sessions, allowlist: () => allow })
    const session = sessions.issue('Owner@Example.com') // case-insensitive
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(200)
    allow.length = 0 // the email leaves the allowed set — no restart
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(401)
    // the static token does NOT depend on the allowlist (the escape hatch)
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': TOKEN } })).statusCode).toBe(200)
  })

  it('logout revokes the session server-side; the static token is never revoked that way', async () => {
    const sessions = new SessionTokenStore()
    const app = await server(silosIdClient(), { sessions })
    const session = sessions.issue(OWNER)
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(200)
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { 'x-token': session } })).statusCode).toBe(200)
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': session } })).statusCode).toBe(401)
    // trying to "revoke" the static one is a no-op: it keeps working
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { 'x-token': TOKEN } })
    expect((await app.inject({ url: '/api/overview', headers: { ...REMOTE, 'x-token': TOKEN } })).statusCode).toBe(200)
  })

  it('persistence: a new store on the same file keeps the session; a corrupt file -> starts from scratch', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deck-sess-'))
    const file = join(dir, 'sessions.json')
    const a = new SessionTokenStore({ file })
    const token = a.issue('owner@example.com')
    const b = new SessionTokenStore({ file }) // a server "restart" (tsx watch)
    expect(b.validate(token)).toEqual({ email: 'owner@example.com' })
    b.revoke(token)
    const c = new SessionTokenStore({ file })
    expect(c.validate(token)).toBeNull()
    writeFileSync(file, 'not json')
    const d = new SessionTokenStore({ file })
    expect(d.validate(token)).toBeNull() // corrupt = empty, never crashes
  })
})

// ——— the sign-in rate limit, per visitor behind the tunnel ———
describe('sign-in rate limit on the routes', () => {
  const LIMITED = /too many/
  const errorOf = (res: { headers: Record<string, unknown> }): string =>
    new URLSearchParams(String(res.headers.location).split('#')[1]).get('silos-id-error') ?? ''
  const hit = async (app: FastifyInstance, route: 'start' | 'callback', headers: Record<string, string>, remoteAddress = '127.0.0.1'): Promise<string> =>
    errorOf(await app.inject({ url: `/api/auth/silos-id/${route}`, remoteAddress, headers: { ...REMOTE, ...headers } }))
  const spend = async (
    app: FastifyInstance,
    route: 'start' | 'callback',
    headers: (i: number) => Record<string, string>,
    remoteAddress?: string,
  ): Promise<void> => {
    for (let i = 0; i < 10; i++) expect(await hit(app, route, headers(i), remoteAddress)).not.toMatch(LIMITED)
  }

  for (const header of ['cf-connecting-ip', 'x-forwarded-for']) {
    it(`a stranger who spends their attempts never locks out another visitor (${header})`, async () => {
      const app = await server(silosIdClient())
      const stranger = { [header]: '198.51.100.9' }
      await spend(app, 'start', () => stranger)
      expect(await hit(app, 'start', stranger)).toMatch(LIMITED)
      expect(await hit(app, 'start', { [header]: '203.0.113.7' })).not.toMatch(LIMITED)
    })
  }

  it('start and callback have their own budgets, and the callback is limited too', async () => {
    const app = await server(silosIdClient())
    const me = { 'cf-connecting-ip': '203.0.113.7' }
    await spend(app, 'start', () => me)
    expect(await hit(app, 'start', me)).toMatch(LIMITED)
    await spend(app, 'callback', () => me)
    expect(await hit(app, 'callback', me)).toMatch(LIMITED)
  })

  it('a peer that is not loopback cannot buy attempts by rewriting the headers', async () => {
    const app = await server(silosIdClient())
    await spend(app, 'start', (i) => ({ 'cf-connecting-ip': `203.0.113.${i}` }), '10.0.0.5')
    expect(await hit(app, 'start', { 'cf-connecting-ip': '203.0.113.99' }, '10.0.0.5')).toMatch(LIMITED)
  })

  const PROXY = '172.18.0.1'
  it('a declared proxy: each visitor it reports has their own budget; what it does not report is counted as the proxy', async () => {
    const app = await server(silosIdClient(), { trustedProxies: ['172.18.0.0/16'] })
    for (const peer of [PROXY, `::ffff:${PROXY}`]) {
      const [stranger, other] = peer === PROXY ? ['198.51.100.9', '203.0.113.7'] : ['198.51.100.10', '203.0.113.8']
      await spend(app, 'start', () => ({ 'x-forwarded-for': stranger! }), peer)
      expect(await hit(app, 'start', { 'x-forwarded-for': stranger! }, peer)).toMatch(LIMITED)
      expect(await hit(app, 'start', { 'x-forwarded-for': other! }, peer)).not.toMatch(LIMITED)
    }
    // nor does a forged left hop or another header, through the same proxy
    await spend(app, 'start', (i) => ({ 'cf-connecting-ip': `192.0.2.${i}`, 'x-forwarded-for': `192.0.2.${i}, 198.51.100.77` }), PROXY)
    expect(await hit(app, 'start', { 'cf-connecting-ip': '192.0.2.99', 'x-forwarded-for': '192.0.2.99, 198.51.100.77' }, PROXY)).toMatch(LIMITED)
    // a malformed address buys nothing: they all count as the proxy itself
    await spend(app, 'start', (i) => ({ 'cf-connecting-ip': `junk-${i}`, 'x-forwarded-for': `203.0.113.${i}:443` }), PROXY)
    expect(await hit(app, 'start', { 'x-forwarded-for': 'unknown' }, PROXY)).toMatch(LIMITED)
  })

  it('a peer outside the declared ranges is still itself: forged headers buy nothing', async () => {
    const app = await server(silosIdClient(), { trustedProxies: ['172.18.0.0/16'] })
    await spend(app, 'start', (i) => ({ 'cf-connecting-ip': `203.0.113.${i}`, 'x-forwarded-for': PROXY }), '172.19.0.1')
    expect(await hit(app, 'start', { 'cf-connecting-ip': '203.0.113.99' }, '172.19.0.1')).toMatch(LIMITED)
    expect(await hit(app, 'start', { 'x-forwarded-for': '203.0.113.99' }, PROXY)).not.toMatch(LIMITED)
  })

  it('a declared proxy is trusted for counting only: a loopback Host or a reported loopback through it is still remote', async () => {
    const app = await server(silosIdClient(), { trustedProxies: [PROXY] })
    for (const headers of [{}, { 'x-forwarded-for': '127.0.0.1' }, { 'cf-connecting-ip': '::1' }]) {
      const h = { host: '127.0.0.1:3210', ...headers }
      expect((await app.inject({ url: '/api/overview', remoteAddress: PROXY, headers: h })).statusCode).toBe(401)
      expect((await app.inject({ method: 'PATCH', url: '/api/settings', remoteAddress: PROXY, headers: h, payload: { trustedProxies: [] } })).statusCode).toBe(
        401,
      )
    }
  })

  it('only the owner declares it, all or nothing, and it counts from the next request', async () => {
    const agentTokens = new AgentTokens(mkdtempSync(join(tmpdir(), 'deck-proxy-')))
    const app = await server(silosIdClient(), { agentTokens })
    const patch = (headers: Record<string, string>, trustedProxies: unknown) =>
      app.inject({ method: 'PATCH', url: '/api/settings', headers, payload: { trustedProxies } })
    const owner = { 'x-token': TOKEN }
    expect((await patch({}, [PROXY])).statusCode).toBe(401)
    expect((await patch({ authorization: `Bearer ${agentTokens.tokenFor('builder')}` }, [PROXY])).statusCode).toBe(403)
    expect((await patch(owner, [PROXY, '0.0.0.0/0'])).statusCode).toBe(400)
    expect((await app.inject({ url: '/api/settings', headers: owner })).json().trustedProxies).toEqual([])
    await spend(app, 'start', (i) => ({ 'x-forwarded-for': `198.51.100.${i}` }), PROXY)
    expect(await hit(app, 'start', { 'x-forwarded-for': '203.0.113.7' }, PROXY)).toMatch(LIMITED)
    expect((await patch(owner, [PROXY])).json().trustedProxies).toEqual([PROXY])
    expect(await hit(app, 'start', { 'x-forwarded-for': '203.0.113.7' }, PROXY)).not.toMatch(LIMITED)
    expect((await patch(owner, [])).json().trustedProxies).toEqual([])
    expect(await hit(app, 'start', { 'x-forwarded-for': '203.0.113.8' }, PROXY)).toMatch(LIMITED)
  })

  it('the declared proxies survive a restart; a hand-edited stray value is dropped, never trusted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deck-proxy-'))
    new PlatformSettingsStore(dir).setTrustedProxies([' 2001:DB8::/48 ', '203.0.113.7', '203.0.113.7'])
    const again = new PlatformSettingsStore(dir)
    again.load()
    expect(again.trustedProxies()).toEqual(['2001:db8::/48', '203.0.113.7'])
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ trustedProxies: ['0.0.0.0/0', 7, 'junk', '203.0.113.7'] }))
    again.load()
    expect(again.trustedProxies()).toEqual(['203.0.113.7'])
  })

  it('the reported address decides nothing else: claiming loopback is still remote', async () => {
    const app = await server(silosIdClient())
    for (const h of ['cf-connecting-ip', 'x-forwarded-for']) {
      expect((await app.inject({ url: '/api/overview', headers: { host: '127.0.0.1:3210', [h]: '127.0.0.1' } })).statusCode).toBe(401)
    }
  })
})

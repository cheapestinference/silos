// apps/machine.ts — the `this-machine` target's hands (catalogs.md «Targets»,
// `this-machine`): the pieces that touch the real machine, behind one
// interface (MachineHost) so the instance engine (instances.ts) is tested
// with a fake host, a fake npm and a fake clock — never a real install.
//
//   runtime   a Node that satisfies the step's `node`: one already on the
//             machine, or a copy of the kernel's own (node-runtime.ts) —
//             the machine's Node is never replaced
//   newest    the upstream's newest stable release inside the line — an
//             anonymous read of the public npm registry
//   install   `npm install <pkg>@<version>` into the release's own folder,
//             lifecycle scripts OFF, the public registry only, no user or
//             global npmrc, the kernel's environment left out
//   binOf     the bin the installed package ITSELF provides (realpath
//             confined to the package)
//   spawn     ONE process — the runtime running that bin with the resolved
//             argv, no shell — in its own process group (detached: it
//             survives a kernel restart), its output through a small pump of
//             the kernel's that masks secrets and the sign-in match before
//             the capped log touches disk and forwards the raw lines to the
//             kernel while the kernel lives (so the app never writes into a
//             pipe that broke when the kernel restarted)
//   once      one short command of the package beside the running app
//             (`signin.mint`), its output to memory alone, its time bounded
//   alive     pid AND start time (a reused pid is a stranger)
//   listens   what the instance's process group really listens on
//   healthy   GET on the loopback address, an answer below 400
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { readdir, readFile, readlink } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { findRuntime, type Runtime } from './node-runtime.js'
import { layRelease, newestRelease } from './github-release.js'
import { upstreamNewest, type ReleaseAsset } from './steps.js'

export type { Runtime } from './node-runtime.js'

export interface SpawnSpec {
  node: string // the runtime
  script: string // the package's bin
  args: string[] // resolved, one element each
  cwd: string // {data}
  env: Record<string, string> // the whole environment the app gets
  log: string // the capped log of its output
  masks: Array<{ name: string; value: string }> // secret values, masked in the log
  choices?: string // the folder of the engines' choices (engines.ts): a key chosen while the app runs is masked too
  signinMatch?: string // the sign-in match, masked in the log
}

export interface Spawned {
  pid: number
  startTicks: number
  // its output, line by line, raw — for the kernel's memory only
  onLine(cb: (line: string) => void): void
  onExit(cb: () => void): void
}

// how a bounded command ended: its output is the caller's memory only
// `output`: all it printed; `stdout`: what it printed there alone
export type OnceResult = { ok: true; output: string; stdout: string } | { ok: false; why: string }

export interface MachineHost {
  runtime(want: string): Promise<Runtime | { missing: string }>
  newest(pkg: string, line?: string): Promise<string | null>
  install(o: { runtime: Runtime; spec: string; dir: string; home: string; signal?: AbortSignal }): Promise<{ ok: true } | { ok: false; output: string }>
  // the files of a repository's published release laid in `dir`, each checked
  // (optional: a host without it refuses such an install)
  // `onProgress`: bytes fetched of the bytes those files are
  layRelease?(o: {
    repo: string
    version: string
    assets: readonly ReleaseAsset[]
    dir: string
    signal?: AbortSignal
    onProgress?: (done: number, total: number) => void
  }): Promise<{ ok: true } | { ok: false; output: string }>
  binOf(dir: string, pkg: string, command: string): string | null
  freePort(prefer?: number): Promise<number>
  launch(o: SpawnSpec): Promise<Spawned>
  // one command run to its end (no shell, its own process group), killed past
  // `timeoutMs` or when aborted; nothing of its output is written or repeated
  // in `why` (optional: a host without it mints no sign-in link and reads no machines)
  once?(o: Pick<SpawnSpec, 'node' | 'script' | 'args' | 'cwd' | 'env'> & { timeoutMs: number; signal: AbortSignal }): Promise<OnceResult>
  alive(pid: number, startTicks: number): Promise<boolean>
  // the process group led by `pid` (a member still in it)
  groupAlive(pid: number): Promise<boolean>
  // processes of the kernel's user that run with `home` as their HOME — an
  // instance's data directory, which nothing else has: what the app started
  // and moved out of its group (a daemon of its own, a session of its own)
  strays?(home: string): Promise<number[]>
  // one of those, signalled alone — only if it still runs with that HOME
  signalStray?(pid: number, home: string, sig: 'SIGTERM' | 'SIGKILL'): Promise<void>
  signal(pid: number, sig: 'SIGTERM' | 'SIGKILL'): void
  // the addresses the group listens on («127.0.0.1:41820»); null = unknown
  listens(pid: number): Promise<string[] | null>
  // a GET below 400; `headers` rides along (an app with a door is asked as the door asks)
  healthy(url: string, headers?: Record<string, string>): Promise<boolean>
  // `add` from the registry: the package ALONE at that exact release, its
  // files unpacked into `dir` — no dependency, no script (optional: a host
  // without it refuses such a step)
  fetchAlone?(o: { runtime: Runtime; spec: string; dir: string; home: string; signal?: AbortSignal }): Promise<{ ok: true } | { ok: false; output: string }>
  sleep(ms: number): Promise<void>
}

const LOG_CAP = 256 * 1024
const ONCE_CAP = 64 * 1024 // of a bounded command's output, kept in memory

// The pump: kernel code, run by the kernel's own Node (`node -e`), between
// the app's output and the kernel. CommonJS, no dependency.
const PUMP_SOURCE = String.raw`
const fs = require('fs')
const log = process.env.PUMP_LOG
const cap = Number(process.env.PUMP_CAP) || 262144
// the values to mask come down a pipe of their own, never in the environment
// (/proc/<pid>/environ keeps that for as long as the pump lives)
let masks = []
{
  const parts = []
  const b = Buffer.alloc(65536)
  for (;;) {
    let n = 0
    try { n = fs.readSync(3, b, 0, b.length, null) } catch (e) {
      if (e.code !== 'EAGAIN') break
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5) // not written yet
      continue
    }
    if (!n) break
    parts.push(Buffer.from(b.subarray(0, n)))
  }
  try { masks = JSON.parse(Buffer.concat(parts).toString('utf8') || '[]') } catch {}
}
let match = null
try { if (process.env.PUMP_MATCH) match = new RegExp(process.env.PUMP_MATCH, 'g') } catch {}
// the keys the choices' files name now; one seen stays masked
function chosen() {
  const dir = process.env.PUMP_CHOICES
  if (!dir) return
  let files = []
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.env')) } catch { return }
  for (const f of files) {
    let lines = []
    try { lines = fs.readFileSync(dir + '/' + f, 'utf8').split('\n') } catch { continue }
    for (const l of lines) if (l.startsWith('# key-file ')) {
      let value = ''
      try { value = fs.readFileSync(dir + '/' + f.slice(0, -4) + '/' + l.slice(11), 'utf8') } catch { continue }
      if (value && !masks.some((m) => m.value === value)) masks.push({ name: 'provider key', value })
    }
    const names = lines.filter((l) => l.startsWith('# key ')).map((l) => l.slice(6) + '=')
    for (const l of lines) for (const n of names) if (l.startsWith(n)) {
      const value = l.slice(n.length)
      if (!masks.some((m) => m.value === value)) masks.push({ name: 'provider key', value })
    }
  }
}
let fd = fs.openSync(log, 'a', 0o600)
let size = fs.fstatSync(fd).size
let forward = true
process.stdout.on('error', () => { forward = false })
process.on('SIGTERM', () => {})
process.on('SIGHUP', () => {})
let buf = ''
function line(l) {
  let t = l.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\r/g, '').slice(0, 4096)
  for (const m of masks) if (m.value.length >= 4) t = t.split(m.value).join('[' + m.name + ']')
  if (match) t = t.replace(match, '[sign-in link]')
  const b = Buffer.from(t + '\n')
  if (size + b.length > cap) { fs.closeSync(fd); try { fs.renameSync(log, log + '.1') } catch {} fd = fs.openSync(log, 'w', 0o600); size = 0 }
  fs.writeSync(fd, b); size += b.length
}
process.stdin.on('data', (chunk) => {
  if (forward) { try { process.stdout.write(chunk) } catch { forward = false } }
  buf += chunk.toString('utf8')
  chosen()
  let i
  while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1) }
  if (buf.length > 8192) { line(buf); buf = '' }
})
process.stdin.on('end', () => { if (buf) line(buf); process.exit(0) })
`

// /proc/<pid>/stat after the LAST ')': state ppid pgrp … starttime (field 22)
function statOf(raw: string): { state: string; pgrp: number; startTicks: number } | null {
  const close = raw.lastIndexOf(')')
  if (close < 0) return null
  const f = raw
    .slice(close + 2)
    .trim()
    .split(/\s+/)
  const pgrp = Number(f[2])
  const startTicks = Number(f[19])
  if (!Number.isFinite(pgrp) || !Number.isFinite(startTicks)) return null
  return { state: f[0] ?? '', pgrp, startTicks }
}

async function readStat(pid: number, procRoot: string): Promise<{ state: string; pgrp: number; startTicks: number } | null> {
  try {
    return statOf(await readFile(join(procRoot, String(pid), 'stat'), 'utf8'))
  } catch {
    return null
  }
}

// a /proc/net/tcp{,6} local address → «127.0.0.1:41820» / «[::1]:41820»
export function decodeAddress(hex: string, v6: boolean): string | null {
  const [a, p] = hex.split(':')
  if (!a || !p) return null
  const port = Number.parseInt(p, 16)
  if (!v6) {
    if (a.length !== 8) return null
    const b = [0, 2, 4, 6].map((i) => Number.parseInt(a.slice(i, i + 2), 16)).reverse()
    return `${b.join('.')}:${port}`
  }
  if (a.length !== 32) return null
  const words: string[] = []
  for (let w = 0; w < 4; w++) {
    const chunk = a.slice(w * 8, w * 8 + 8)
    const bytes = [0, 2, 4, 6]
      .map((i) => chunk.slice(i, i + 2))
      .reverse()
      .join('')
    words.push(bytes.slice(0, 4), bytes.slice(4, 8))
  }
  const v4mapped = words.slice(0, 5).every((x) => x === '0000') && words[5]!.toLowerCase() === 'ffff'
  if (v4mapped) {
    const hi = Number.parseInt(words[6]!, 16)
    const lo = Number.parseInt(words[7]!, 16)
    return `[::ffff:${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}]:${port}`
  }
  const text = words
    .map((x) => Number.parseInt(x, 16).toString(16))
    .join(':')
    .replace(/(^|:)0(:0)+(:|$)/, '::')
  return `[${text}]:${port}`
}

// loopback only: 127.0.0.0/8, ::1, ::ffff:127.x
export function isLoopbackAddress(addr: string): boolean {
  const host = addr.startsWith('[') ? addr.slice(1, addr.indexOf(']')) : addr.slice(0, addr.lastIndexOf(':'))
  return /^127\./.test(host) || host === '::1' || /^::ffff:127\./i.test(host)
}

export interface LinuxMachineOptions {
  runtimesDir: string // the kernel's own Node copies
  cacheDir: string // npm's cache for app installs
  home?: string // the kernel's HOME (where a version manager keeps Nodes)
  procRoot?: string
  fetch?: typeof fetch
  download?: boolean // may it fetch a Node of its own (default true)
  // the npm registry asked and installed from (default the public one) —
  // one place for both, so what is checked is what is installed
  registry?: string
}

export const PUBLIC_NPM_REGISTRY = 'https://registry.npmjs.org/'

export function linuxMachine(o: LinuxMachineOptions): MachineHost {
  const proc = o.procRoot ?? '/proc'
  const f = o.fetch ?? fetch
  const registry = (o.registry ?? PUBLIC_NPM_REGISTRY).replace(/\/?$/, '/')
  // the HOME a live process runs with (null: gone, a zombie, or not ours to read)
  const homeOf = async (pid: number): Promise<string | null> => {
    const s = await readStat(pid, proc)
    if (!s || s.state === 'Z' || s.state === 'X') return null
    try {
      for (const v of (await readFile(join(proc, String(pid), 'environ'), 'utf8')).split('\0')) if (v.startsWith('HOME=')) return v.slice(5)
    } catch {
      /* another user's, or gone */
    }
    return null
  }
  const members = async (pgid: number): Promise<number[]> => {
    const out: number[] = []
    let names: string[] = []
    try {
      names = (await readdir(proc)).filter((n) => /^\d+$/.test(n))
    } catch {
      return out
    }
    for (const n of names) {
      const s = await readStat(Number(n), proc)
      if (s && s.pgrp === pgid && s.state !== 'Z' && s.state !== 'X') out.push(Number(n))
    }
    return out
  }
  return {
    runtime: (want) => findRuntime(want, { runtimesDir: o.runtimesDir, ...(o.home ? { home: o.home } : {}), fetch: f, download: o.download !== false }),

    layRelease: (r) => layRelease({ ...r, fetch: f }),

    async newest(pkg, line) {
      if (pkg.startsWith('github:')) return newestRelease(pkg.slice('github:'.length), line, f)
      try {
        // anonymous: a plain GET, nothing of the install in it
        const res = await f(`${registry}${pkg.replace('/', '%2f')}`, {
          headers: { accept: 'application/vnd.npm.install-v1+json' },
          signal: AbortSignal.timeout(15_000),
        })
        if (!res.ok) return null
        return upstreamNewest((await res.json()) as { versions?: Record<string, unknown>; 'dist-tags'?: Record<string, unknown> }, line)
      } catch {
        return null
      }
    },

    install({ runtime, spec, dir, home, signal }) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      mkdirSync(o.cacheDir, { recursive: true, mode: 0o700 })
      // no user or global npmrc: the public registry, no token of anyone's
      // (two files: npm refuses to load one file as both)
      const userRc = join(dirname(o.cacheDir), 'npmrc-user-empty')
      const globalRc = join(dirname(o.cacheDir), 'npmrc-global-empty')
      for (const rc of [userRc, globalRc]) if (!existsSync(rc)) writeFileSync(rc, '', { mode: 0o600 })
      const args = [
        runtime.npmCli,
        'install',
        spec,
        '--prefix',
        dir,
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--no-update-notifier',
        '--omit=dev',
        '--no-package-lock',
        `--registry=${registry}`,
        '--userconfig',
        userRc,
        '--globalconfig',
        globalRc,
        '--cache',
        o.cacheDir,
        '--loglevel=error',
      ]
      const env = { PATH: [runtime.binDir, '/usr/local/bin', '/usr/bin', '/bin'].join(':'), HOME: home }
      return new Promise((done) => {
        execFile(
          runtime.node,
          args,
          { env, cwd: dir, timeout: 15 * 60_000, maxBuffer: 8 * 1024 * 1024, ...(signal ? { signal } : {}) },
          (err, stdout, stderr) => {
            if (!err) return done({ ok: true })
            done({ ok: false, output: `${String(stdout)}\n${String(stderr)}\n${err.message}`.trim() })
          },
        )
      })
    },

    fetchAlone({ runtime, spec, dir, home, signal }) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      mkdirSync(o.cacheDir, { recursive: true, mode: 0o700 })
      const userRc = join(dirname(o.cacheDir), 'npmrc-user-empty')
      const globalRc = join(dirname(o.cacheDir), 'npmrc-global-empty')
      for (const rc of [userRc, globalRc]) if (!existsSync(rc)) writeFileSync(rc, '', { mode: 0o600 })
      const env = { PATH: [runtime.binDir, '/usr/local/bin', '/usr/bin', '/bin'].join(':'), HOME: home }
      const packDir = `${dir}.pack`
      mkdirSync(packDir, { recursive: true, mode: 0o700 })
      const args = [
        runtime.npmCli,
        'pack',
        spec,
        '--pack-destination',
        packDir,
        '--ignore-scripts',
        '--json',
        `--registry=${registry}`,
        '--userconfig',
        userRc,
        '--globalconfig',
        globalRc,
        '--cache',
        o.cacheDir,
        '--loglevel=error',
      ]
      return new Promise((done) => {
        execFile(
          runtime.node,
          args,
          { env, cwd: packDir, timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024, ...(signal ? { signal } : {}) },
          (err, stdout, stderr) => {
            if (err) return done({ ok: false, output: `${String(stdout)}\n${String(stderr)}\n${err.message}`.trim() })
            const tgz = readdirSync(packDir).find((n) => n.endsWith('.tgz'))
            if (!tgz) return done({ ok: false, output: 'npm pack wrote no tarball' })
            execFile(
              'tar',
              ['-xzf', join(packDir, tgz), '-C', dir, '--strip-components=1', '--no-same-owner', '--no-same-permissions'],
              { timeout: 60_000 },
              (e2, _o, se) => {
                try {
                  rmSync(packDir, { recursive: true, force: true })
                } catch {
                  /* left beside it */
                }
                done(e2 ? { ok: false, output: `${String(se)}\n${e2.message}`.trim() } : { ok: true })
              },
            )
          },
        )
      })
    },

    binOf(dir, pkg, command) {
      try {
        const pkgDir = join(dir, 'node_modules', pkg)
        const pj = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { name?: string; bin?: unknown }
        const bin: Record<string, unknown> =
          typeof pj.bin === 'string'
            ? { [basename(pj.name ?? pkg)]: pj.bin }
            : typeof pj.bin === 'object' && pj.bin !== null
              ? (pj.bin as Record<string, unknown>)
              : {}
        const rel = bin[command]
        if (typeof rel !== 'string') return null
        const real = realpathSync(resolve(pkgDir, rel))
        const realPkg = realpathSync(pkgDir)
        return real.startsWith(realPkg + sep) ? real : null
      } catch {
        return null
      }
    },

    freePort(prefer) {
      const tryPort = (p: number): Promise<number | null> =>
        new Promise((done) => {
          const srv = createServer()
          srv.once('error', () => done(null))
          srv.listen({ port: p, host: '127.0.0.1', exclusive: true }, () => {
            const a = srv.address()
            const got = typeof a === 'object' && a !== null ? a.port : null
            srv.close(() => done(got))
          })
        })
      return (async () => (prefer !== undefined ? await tryPort(prefer) : null) ?? (await tryPort(0)) ?? Promise.reject(new Error('no free loopback port')))()
    },

    async launch(s) {
      mkdirSync(dirname(s.log), { recursive: true, mode: 0o700 })
      // the pump first: the app's output goes into its stdin
      const pump = spawn(process.execPath, ['-e', PUMP_SOURCE], {
        detached: true,
        stdio: ['pipe', 'pipe', 'ignore', 'pipe'],
        env: {
          PUMP_LOG: s.log,
          PUMP_CAP: String(LOG_CAP),
          ...(s.choices ? { PUMP_CHOICES: s.choices } : {}),
          ...(s.signinMatch ? { PUMP_MATCH: s.signinMatch } : {}),
        },
      })
      // a pump that cannot start fails the app's own spawn below (its stdin is gone): never an unhandled 'error'
      pump.on('error', () => {})
      const down = pump.stdio[3] as import('node:stream').Writable
      down.on('error', () => {})
      down.end(JSON.stringify(s.masks))
      const app = spawn(s.node, [s.script, ...s.args], { detached: true, cwd: s.cwd, env: s.env, stdio: ['ignore', pump.stdin!, pump.stdin!] })
      pump.stdin!.destroy() // the app holds the write end now: its exit is the pump's EOF
      await new Promise<void>((done, fail) => {
        app.once('spawn', () => done())
        app.once('error', (e) => fail(e))
      })
      const pid = app.pid!
      const st = await readStat(pid, proc)
      const lines: Array<(l: string) => void> = []
      const exits: Array<() => void> = []
      let buf = ''
      pump.stdout!.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8')
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = buf.slice(0, i)
          buf = buf.slice(i + 1)
          for (const cb of lines) cb(l)
        }
        if (buf.length > 8192) {
          const l = buf
          buf = ''
          for (const cb of lines) cb(l)
        }
      })
      pump.stdout!.on('error', () => {
        /* the pump went: nothing more to read */
      })
      app.once('exit', () => {
        for (const cb of exits) cb()
      })
      app.unref()
      pump.unref()
      ;(pump.stdout as unknown as { unref?: () => void }).unref?.()
      return {
        pid,
        startTicks: st?.startTicks ?? -1,
        onLine: (cb) => {
          lines.push(cb)
        },
        onExit: (cb) => {
          exits.push(cb)
        },
      }
    },

    once(s) {
      return new Promise((done) => {
        if (s.signal.aborted) return done({ ok: false, why: 'was cut short' })
        const child = spawn(s.node, [s.script, ...s.args], { detached: true, cwd: s.cwd, env: s.env, stdio: ['ignore', 'pipe', 'pipe'] })
        const out: Record<'stdout' | 'stderr', Buffer[]> = { stdout: [], stderr: [] }
        const size = { stdout: 0, stderr: 0 }
        let ended = false
        const killGroup = (): void => {
          if (child.pid !== undefined) {
            try {
              process.kill(-child.pid, 'SIGKILL')
            } catch {
              /* gone */
            }
          }
        }
        const end = (r: OnceResult): void => {
          if (ended) return
          ended = true
          clearTimeout(timer)
          s.signal.removeEventListener('abort', onAbort)
          killGroup() // nothing it left in its group stays
          child.stdout.destroy()
          child.stderr.destroy()
          done(r)
        }
        const onAbort = (): void => end({ ok: false, why: 'was cut short' })
        const timer = setTimeout(() => end({ ok: false, why: `did not end within ${s.timeoutMs / 1000} seconds` }), s.timeoutMs)
        s.signal.addEventListener('abort', onAbort)
        for (const k of ['stdout', 'stderr'] as const) {
          child[k].on('error', () => {})
          child[k].on('data', (c: Buffer) => {
            if (size[k] < ONCE_CAP) {
              out[k].push(c)
              size[k] += c.length
            }
          })
        }
        child.once('error', () => end({ ok: false, why: 'could not be run' }))
        child.once('exit', (code) => {
          if (code !== 0) return end({ ok: false, why: code === null ? 'was killed' : `ended with code ${code}` })
          const read = (): void => {
            const [stdout, stderr] = (['stdout', 'stderr'] as const).map((k) => Buffer.concat(out[k]).toString('utf8')) as [string, string]
            end({ ok: true, output: `${stdout}\n${stderr}`, stdout })
          }
          // the pipes drain — a process it left behind may hold them open
          child.once('close', read)
          setTimeout(read, 500)
        })
      })
    },

    async alive(pid, startTicks) {
      const s = await readStat(pid, proc)
      return s !== null && s.startTicks === startTicks && s.state !== 'Z' && s.state !== 'X'
    },

    async groupAlive(pid) {
      return (await members(pid)).length > 0
    },

    signal(pid, sig) {
      try {
        process.kill(-pid, sig)
      } catch {
        /* the group is gone */
      }
    },

    async strays(home) {
      const out: number[] = []
      let names: string[] = []
      try {
        names = (await readdir(proc)).filter((n) => /^\d+$/.test(n))
      } catch {
        return out
      }
      for (const n of names) if (Number(n) !== process.pid && (await homeOf(Number(n))) === home) out.push(Number(n))
      return out
    },

    async signalStray(pid, home, sig) {
      // read again at the moment of the signal: a pid given to another process since is never touched
      if (pid === process.pid || (await homeOf(pid)) !== home) return
      try {
        process.kill(pid, sig)
      } catch {
        /* gone */
      }
    },

    async listens(pid) {
      const pids = await members(pid)
      if (pids.length === 0) return null
      const inodes = new Set<number>()
      for (const p of pids) {
        let fds: string[] = []
        try {
          fds = await readdir(join(proc, String(p), 'fd'))
        } catch {
          continue
        }
        for (const fd of fds) {
          const t = await readlink(join(proc, String(p), 'fd', fd)).catch(() => '')
          const m = /^socket:\[(\d+)\]$/.exec(t)
          if (m) inodes.add(Number(m[1]))
        }
      }
      const out: string[] = []
      for (const [file, v6] of [
        ['tcp', false],
        ['tcp6', true],
      ] as const) {
        let raw = ''
        try {
          raw = await readFile(join(proc, 'net', file), 'utf8')
        } catch {
          continue
        }
        for (const line of raw.split('\n').slice(1)) {
          const c = line.trim().split(/\s+/)
          if (c.length < 10 || c[3] !== '0A' || !inodes.has(Number(c[9]))) continue
          const a = decodeAddress(c[1]!, v6)
          if (a && !out.includes(a)) out.push(a)
        }
      }
      return out
    },

    async healthy(url, headers) {
      try {
        const res = await f(url, { redirect: 'manual', signal: AbortSignal.timeout(5_000), ...(headers ? { headers } : {}) })
        await res.body?.cancel().catch(() => undefined)
        return res.status < 400
      } catch {
        return false
      }
    },

    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  }
}

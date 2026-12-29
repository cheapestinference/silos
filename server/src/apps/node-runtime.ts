// apps/node-runtime.ts — the runtime of an app's `install` step on
// `this-machine` (catalogs.md «Steps», `install`; «Targets», `this-machine`):
// «a Node the kernel provides for the instance — one already on the machine
// that satisfies the step, or a copy of its own; the machine's Node is never
// replaced or upgraded».
//
// Found, in order: the kernel's own copies (<dataDir>/apps/runtimes), the
// Node the kernel itself runs on, the ones a version manager keeps under the
// kernel's HOME (~/.nvm/versions/node), the PATH. Each must carry its npm
// beside it (<prefix>/lib/node_modules/npm). None satisfies → the newest
// release of the declared major at or above the declared one is fetched from
// nodejs.org, checked against the release's published SHA-256 sums, and
// unpacked into the kernel's runtimes folder — its own copy, used by its
// apps alone. When none can be had, the answer says what is missing.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { nodeSatisfies } from './steps.js'

export interface Runtime {
  node: string // the node binary
  npmCli: string // npm's own CLI script beside it
  binDir: string // its bin folder — the head of the app's PATH
  version: string // «26.15.1»
}

const NODE_DIST = 'https://nodejs.org/dist'

function versionOf(node: string): Promise<string | null> {
  return new Promise((done) => {
    execFile(node, ['--version'], { timeout: 5_000, env: {} }, (err, out) => {
      const v = String(out).trim().replace(/^v/, '')
      done(!err && /^\d+\.\d+\.\d+$/.test(v) ? v : null)
    })
  })
}

function npmBeside(node: string): string | null {
  const cli = join(dirname(dirname(node)), 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  return existsSync(cli) ? cli : null
}

function dirsIn(dir: string): string[] {
  try {
    return readdirSync(dir).map((n) => join(dir, n))
  } catch {
    return []
  }
}

function platformTag(): { os: string; file: string } | null {
  const arch = process.arch === 'x64' ? 'x64' : process.arch === 'arm64' ? 'arm64' : null
  if (!arch) return null
  if (process.platform === 'linux') return { os: `linux-${arch}`, file: `linux-${arch}` }
  if (process.platform === 'darwin') return { os: `darwin-${arch}`, file: `osx-${arch}-tar` }
  return null
}

export async function findRuntime(
  want: string,
  o: { runtimesDir: string; home?: string; pathEnv?: string; fetch?: typeof fetch; download?: boolean },
): Promise<Runtime | { missing: string }> {
  const candidates: string[] = []
  for (const d of dirsIn(o.runtimesDir)) candidates.push(join(d, 'bin', 'node'))
  candidates.push(process.execPath)
  if (o.home) for (const d of dirsIn(join(o.home, '.nvm', 'versions', 'node'))) candidates.push(join(d, 'bin', 'node'))
  for (const p of (o.pathEnv ?? process.env.PATH ?? '').split(delimiter)) if (p !== '') candidates.push(join(p, 'node'))
  const seen = new Set<string>()
  for (const node of candidates) {
    if (seen.has(node) || !existsSync(node)) continue
    seen.add(node)
    const v = await versionOf(node)
    const npmCli = v !== null && nodeSatisfies(v, want) ? npmBeside(node) : null
    if (v !== null && npmCli) return { node, npmCli, binDir: dirname(node), version: v }
  }
  if (o.download === false) return { missing: `Node ${want} or newer of that major — none on this machine` }
  return provide(want, o.runtimesDir, o.fetch ?? fetch)
}

// a copy of the kernel's own: the newest release of the major ≥ `want`
async function provide(want: string, runtimesDir: string, f: typeof fetch): Promise<Runtime | { missing: string }> {
  const tag = platformTag()
  if (!tag) return { missing: `Node ${want}: Silos cannot fetch one for ${process.platform}-${process.arch}` }
  const missing = (why: string): { missing: string } => ({
    missing: `Node ${want} or newer of that major — none on this machine, and Silos could not fetch one (${why})`,
  })
  let version: string
  try {
    const res = await f(`${NODE_DIST}/index.json`, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return missing(`nodejs.org answered ${res.status}`)
    const list = (await res.json()) as Array<{ version?: string; files?: string[] }>
    const ok = list
      .filter(
        (r) => typeof r.version === 'string' && /^v\d+\.\d+\.\d+$/.test(r.version) && nodeSatisfies(r.version, want) && (r.files ?? []).includes(tag.file),
      )
      .map((r) => r.version!.slice(1))
      .sort((a, b) => {
        const pa = a.split('.').map(Number)
        const pb = b.split('.').map(Number)
        return pa[0]! - pb[0]! || pa[1]! - pb[1]! || pa[2]! - pb[2]!
      })
    if (ok.length === 0) return missing('no published release satisfies it')
    version = ok[ok.length - 1]!
  } catch (e) {
    return missing(e instanceof Error ? e.message : String(e))
  }
  const name = `node-v${version}-${tag.os}`
  // one fetch per runtime at a time, whoever asks: every caller gets the same
  const dest = join(runtimesDir, name)
  let pending = fetching.get(dest)
  if (!pending) {
    pending = fetchRuntime(name, version, runtimesDir, f, missing).finally(() => {
      fetching.delete(dest)
    })
    fetching.set(dest, pending)
  }
  return pending
}

const fetching = new Map<string, Promise<Runtime | { missing: string }>>()

// unpacked in a folder of its own and moved to its name only once whole
async function fetchRuntime(
  name: string,
  version: string,
  runtimesDir: string,
  f: typeof fetch,
  missing: (why: string) => { missing: string },
): Promise<Runtime | { missing: string }> {
  const dest = join(runtimesDir, name)
  try {
    const sums = await f(`${NODE_DIST}/v${version}/SHASUMS256.txt`, { signal: AbortSignal.timeout(20_000) })
    if (!sums.ok) return missing(`its checksums answered ${sums.status}`)
    const line = (await sums.text()).split('\n').find((l) => l.trim().endsWith(`  ${name}.tar.gz`))
    const expected = line?.trim().split(/\s+/)[0]
    if (!expected) return missing('its checksums do not list the archive')
    const res = await f(`${NODE_DIST}/v${version}/${name}.tar.gz`, { signal: AbortSignal.timeout(10 * 60_000) })
    if (!res.ok) return missing(`the archive answered ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (createHash('sha256').update(buf).digest('hex') !== expected) return missing('the archive does not match its published checksum')
    mkdirSync(runtimesDir, { recursive: true, mode: 0o700 })
    // what an earlier run left half unpacked (none is in flight: see above)
    for (const n of readdirSync(runtimesDir)) if (n.startsWith(`.${name}.partial-`)) rmSync(join(runtimesDir, n), { recursive: true, force: true })
    const tmp = mkdtempSync(join(runtimesDir, `.${name}.partial-`))
    try {
      const archive = join(tmp, `${name}.tar.gz`)
      writeFileSync(archive, buf, { mode: 0o600 })
      await new Promise<void>((done, fail) =>
        execFile('tar', ['-xzf', archive, '-C', tmp], { timeout: 5 * 60_000, env: { PATH: '/usr/bin:/bin' } }, (err) => (err ? fail(err) : done())),
      )
      if (!existsSync(dest)) renameSync(join(tmp, name), dest)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    } // our own download
  } catch (e) {
    return missing(e instanceof Error ? e.message : String(e))
  }
  const node = join(dest, 'bin', 'node')
  const npmCli = npmBeside(node)
  if (!npmCli) return missing('the archive carries no npm')
  return { node, npmCli, binDir: dirname(node), version }
}

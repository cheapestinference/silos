// apps/github-release.ts — an app whose upstream is a GitHub repository
// (catalogs.md «Steps», `install.release`): which stable release is the
// newest of its line, and the files of one release laid in a folder.
//
//   newest   the repository's own «latest» when it is stable and inside the
//            line, else the newest stable release of the line — an anonymous
//            read of the public API
//   lay      each declared file fetched to disk, checked against the sha256
//            GitHub publishes for it (a file with none is refused), and the
//            declared folder of the archive — or all of it — moved to its
//            place. Archives are read with `tar`; a .deb's data member is
//            taken out of it here, so no package manager runs and none of
//            the package's own scripts ever does.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { inLine, newestInLine, type ReleaseAsset } from './steps.js'

export const GITHUB_API = 'https://api.github.com'
const HEADERS = { accept: 'application/vnd.github+json', 'user-agent': 'silos' }
const FILE_CAP = 1024 * 1024 * 1024 // one file of a release, at most

interface ApiAsset {
  name?: string
  size?: number
  digest?: string | null
  browser_download_url?: string
}
interface ApiRelease {
  tag_name?: string
  draft?: boolean
  prerelease?: boolean
  assets?: ApiAsset[]
}

const versionOfTag = (r: ApiRelease): string | null =>
  r.draft !== true && r.prerelease !== true ? (/^v?(\d+\.\d+\.\d+)$/.exec(r.tag_name ?? '')?.[1] ?? null) : null

export async function newestRelease(repo: string, line: string | undefined, f: typeof fetch, api = GITHUB_API): Promise<string | null> {
  const get = async (path: string): Promise<unknown> => {
    const res = await f(`${api}/repos/${repo}/${path}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
    return res.ok ? await res.json() : null
  }
  try {
    const latest = (await get('releases/latest')) as ApiRelease | null
    const v = latest ? versionOfTag(latest) : null
    if (v !== null && inLine(v, line)) return v
    const list = await get('releases?per_page=100')
    return Array.isArray(list)
      ? newestInLine(
          (list as ApiRelease[]).map(versionOfTag).filter((x): x is string => x !== null),
          line,
        )
      : null
  } catch {
    return null
  }
}

function run(cmd: string, args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((done, fail) =>
    execFile(
      cmd,
      args,
      { timeout: 5 * 60_000, env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, maxBuffer: 1024 * 1024, ...(signal ? { signal } : {}) },
      (e, _o, se) => (e ? fail(new Error(String(se).trim().split('\n').slice(-3).join(' ') || e.message)) : done()),
    ),
  )
}

// The data member of a .deb (an `ar` archive: a 60-byte header per member),
// copied to its own file. Answers its name (data.tar.xz, data.tar.zst…).
export async function debData(deb: string, dir: string): Promise<string> {
  const fh = await open(deb, 'r')
  try {
    const magic = Buffer.alloc(8)
    await fh.read(magic, 0, 8, 0)
    if (magic.toString('latin1') !== '!<arch>\n') throw new Error('it is not a .deb archive')
    let at = 8
    const head = Buffer.alloc(60)
    while ((await fh.read(head, 0, 60, at)).bytesRead === 60) {
      const name = head.toString('latin1', 0, 16).trim().replace(/\/$/, '')
      const size = Number(head.toString('latin1', 48, 58).trim())
      if (!Number.isSafeInteger(size) || size < 0) throw new Error('its archive is damaged')
      if (/^data\.tar(\.(gz|xz|zst))?$/.test(name)) {
        if (size === 0) throw new Error('its data is empty')
        const out = join(dir, name)
        await pipeline(createReadStream(deb, { start: at + 60, end: at + 60 + size - 1 }), createWriteStream(out, { mode: 0o600 }))
        return out
      }
      at += 60 + size + (size % 2)
    }
    throw new Error('it holds no data')
  } finally {
    await fh.close()
  }
}

// one file to disk, its sha256 as it goes by
async function fetchTo(url: string, file: string, f: typeof fetch, got: (bytes: number) => void, signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(15 * 60_000)
  const res = await f(url, { headers: { 'user-agent': 'silos' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!res.ok || !res.body) throw new Error(`GitHub answered ${res.status}`)
  const hash = createHash('sha256')
  let size = 0
  const count = new Transform({
    transform(chunk: Buffer, _e, next) {
      size += chunk.length
      hash.update(chunk)
      got(chunk.length)
      next(size > FILE_CAP ? new Error('it is larger than 1 GB') : null, chunk)
    },
  })
  await pipeline(
    Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
    count,
    createWriteStream(file, { mode: 0o600 }),
    signal ? { signal } : {},
  )
  return hash.digest('hex')
}

export async function layRelease(o: {
  repo: string
  version: string
  assets: readonly ReleaseAsset[]
  dir: string
  fetch: typeof fetch
  api?: string
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}): Promise<{ ok: true } | { ok: false; output: string }> {
  const { repo, version, dir } = o
  const work = join(dir, '.fetch')
  let what = `release ${version} of ${repo}`
  try {
    mkdirSync(work, { recursive: true, mode: 0o700 })
    let found: ApiRelease | null = null
    for (const tag of [`v${version}`, version]) {
      const res = await o.fetch(`${o.api ?? GITHUB_API}/repos/${repo}/releases/tags/${tag}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
      if (res.ok) {
        found = (await res.json()) as ApiRelease
        break
      }
      if (res.status !== 404) throw new Error(`GitHub answered ${res.status}`)
    }
    if (!found) throw new Error('GitHub has no such release')
    // the sizes GitHub lists for the files to fetch: one total, or none told
    const sizes = o.assets.map((a) => (found.assets ?? []).find((x) => x.name === a.asset)?.size)
    const total = sizes.every((s): s is number => typeof s === 'number' && s > 0) ? sizes.reduce((n, s) => n + s, 0) : null
    let done = 0
    const got = (bytes: number): void => {
      done += bytes
      if (total !== null) o.onProgress?.(done, total)
    }
    for (const [i, a] of o.assets.entries()) {
      what = a.asset
      const listed = (found.assets ?? []).find((x) => x.name === a.asset)
      if (!listed?.browser_download_url?.startsWith('https://')) throw new Error(`the release ${version} publishes no such file`)
      const want = /^sha256:([0-9a-f]{64})$/.exec(listed.digest ?? '')?.[1]
      if (!want) throw new Error('GitHub publishes no checksum for it')
      const box = join(work, String(i))
      const tree = join(box, 'tree')
      mkdirSync(tree, { recursive: true, mode: 0o700 })
      const file = join(box, 'file')
      if ((await fetchTo(listed.browser_download_url, file, o.fetch, got, o.signal)) !== want)
        throw new Error('it does not match the checksum GitHub publishes')
      const archive = a.asset.endsWith('.deb') ? await debData(file, box) : file
      // a .deb writes its members as ./opt/…, a tarball as it likes: both asked
      const names = a.take === undefined ? [[]] : a.asset.endsWith('.deb') ? [[`./${a.take}`], [a.take]] : [[a.take], [`./${a.take}`]]
      let last: Error | null = null
      for (const only of names) {
        try {
          await run('tar', ['-xf', archive, '-C', tree, '--no-same-owner', '--no-same-permissions', '--', ...only], o.signal)
          last = null
          break
        } catch (e) {
          last = e as Error
        }
      }
      if (last) throw last
      const from = a.take === undefined ? tree : join(tree, ...a.take.split('/'))
      if (!existsSync(from) || !lstatSync(from).isDirectory()) throw new Error(`it holds no folder ${a.take}`)
      if (!inside(tree, from)) throw new Error(`its folder ${a.take} leads out of the archive`)
      renameSync(from, join(dir, a.into))
      rmSync(box, { recursive: true, force: true }) // our own download, nobody's data
    }
    rmSync(work, { recursive: true, force: true })
    return { ok: true }
  } catch (e) {
    return { ok: false, output: `${what}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

function inside(root: string, path: string): boolean {
  try {
    const r = realpathSync(root)
    const p = realpathSync(path)
    return p === r || p.startsWith(r + sep)
  } catch {
    return false
  }
}

// a script of an installed release: the declared path, confined to its folder
export function scriptIn(dir: string, rel: string): string | null {
  const p = resolve(dir, rel)
  return inside(dir, p) ? realpathSync(p) : null
}

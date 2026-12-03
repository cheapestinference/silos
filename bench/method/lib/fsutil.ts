// fsutil.ts — small file helpers of the bench rig (no dependencies).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/** Copies a tree, leaving out `.git`, `node_modules` and anything `skip` names (relative paths). */
export function copyTree(from: string, to: string, skip: string[] = []): void {
  mkdirSync(to, { recursive: true })
  cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      const rel = relative(from, src)
      if (rel === '') return true
      const top = rel.split('/')
      if (top.includes('.git') || top.includes('node_modules')) return false
      return !skip.some((s) => rel === s || rel.startsWith(`${s}/`))
    },
  })
}

export function removeTree(p: string): void {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true })
}

export function writeText(p: string, text: string, mode = 0o600): void {
  mkdirSync(dirname(p), { recursive: true, mode: 0o700 })
  writeFileSync(p, text, { mode })
}

export function readJson<T>(p: string): T {
  return JSON.parse(readFileSync(p, 'utf8')) as T
}

/** Every file under `dir`, as paths relative to it. */
export function listFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) out.push(relative(dir, p))
    }
  }
  if (existsSync(dir) && statSync(dir).isDirectory()) walk(dir)
  return out.sort()
}

export interface Patch {
  file: string
  find: string
  replace: string
}

/** Applies literal replacements; each `find` must occur exactly once. */
export function applyPatches(root: string, patches: Patch[]): void {
  for (const p of patches) {
    const path = join(root, p.file)
    const text = readFileSync(path, 'utf8')
    const n = text.split(p.find).length - 1
    if (n !== 1) throw new Error(`patch on ${p.file}: expected the text once, found it ${n} times: ${p.find.slice(0, 80)}`)
    writeFileSync(
      path,
      text.replace(p.find, () => p.replace),
    )
  }
}

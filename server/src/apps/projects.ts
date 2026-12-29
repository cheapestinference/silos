// apps/projects.ts — the step `projects` (catalogs.md «Steps»): the project
// folders the operator has in this kernel, shown to an app as links in a
// folder of its own home. Links and nothing else: the kernel copies no
// project, and a file, a folder or a link it did not lay is never touched —
// a name already taken there is left to whoever took it, and the project
// takes the next one (`app`, `app-2`). What it laid is noted in its corner of
// the data, name → folder, so a project that is gone takes its link with it.
import { lstatSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { outermost } from '../machine-sampler.js'
import { foldersOf, inProjects, sameProject, type Member } from '../project-scope.js'
import { insideDir, KERNEL_DATA_DIR, writePrivate } from './providers.js'

// The operator's projects: the folders of the agents in play, folders that
// nest being ONE project (project-scope.ts), its outermost. `main`: a
// worktree's main checkout. A folder that holds one of `never` (the
// operator's home, the kernel's data) is no project to show an app.
export function projectFolders(agents: readonly Member[], o: { main?: (folder: string) => string; never?: readonly string[] } = {}): string[] {
  const all = agents
    .filter(inProjects)
    .flatMap((a) => foldersOf(a))
    .map((f) => (o.main ? o.main(f) : f))
  return outermost(all.filter((f) => !(o.never ?? []).some((n) => sameProject(f, n) && (n === f || n.startsWith(`${f}/`))))).sort()
}

const NOTE = 'projects.json'
type Links = Record<string, string> // the link's name → the folder it leads to
interface Note {
  into: string
  links: Links
}

function readNote(data: string): Note | null {
  try {
    const n = JSON.parse(readFileSync(join(data, KERNEL_DATA_DIR, NOTE), 'utf8')) as Partial<Note> | null
    if (typeof n?.into !== 'string' || typeof n.links !== 'object' || n.links === null) return null
    // the app can write there: a name that is not one is not followed
    return {
      into: n.into,
      links: Object.fromEntries(Object.entries(n.links).filter(([k, v]) => k !== '' && k !== '.' && k !== '..' && !k.includes(sep) && typeof v === 'string')),
    }
  } catch {
    return null
  }
}

const linkAt = (path: string): string | null => {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null
  } catch {
    return null
  }
}
const taken = (path: string): boolean => {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}
const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

// the folders worth a link now: the ones that are there
export const linkable = (projects: readonly string[]): string[] => projects.filter(isFolder)

// `rel` (from `data`) as the folder it is, when it is there and inside
function standing(data: string, rel: string): string | null {
  try {
    const dir = join(data, rel)
    const inside = relative(realpathSync(data), realpathSync(dir))
    return inside === '..' || inside.startsWith(`..${sep}`) ? null : dir
  } catch {
    return null
  }
}

// The step carried out: `into`, the folder from the data's root (null: the
// approved steps have none — the links an earlier version laid go).
export function layProjects(o: { data: string; into: string | null; projects: readonly string[] }): void {
  const note = readNote(o.data)
  if (note !== null && note.into !== o.into) takeProjectsAway(o.data)
  if (o.into === null) return
  const dir = insideDir(o.data, o.into)
  const mine = note !== null && note.into === o.into ? note.links : {}
  const want = new Set(linkable(o.projects))
  // a project keeps the name it has while its link stands as it was laid
  const links: Links = {}
  for (const [name, folder] of Object.entries(mine)) {
    if (linkAt(join(dir, name)) !== folder) continue // gone, or another's now
    if (want.delete(folder)) links[name] = folder
    else unlinkSync(join(dir, name))
  }
  const fresh: Links = {}
  for (const folder of want) {
    const stem = basename(folder)
    let name = stem
    for (let n = 2; name in links || name in fresh || taken(join(dir, name)); n++) name = `${stem}-${n}`
    fresh[name] = folder
  }
  // noted before it is laid: a link is never there without the kernel knowing it as its own
  writePrivate(join(insideDir(o.data, KERNEL_DATA_DIR), NOTE), `${JSON.stringify({ into: o.into, links: { ...links, ...fresh } })}\n`)
  for (const [name, folder] of Object.entries(fresh)) symlinkSync(folder, join(dir, name))
}

// every link the kernel laid, and its note: at retire, or when the steps no longer ask
export function takeProjectsAway(data: string): void {
  const note = readNote(data)
  if (note === null) return
  const dir = standing(data, note.into)
  if (dir !== null) for (const [name, folder] of Object.entries(note.links)) if (linkAt(join(dir, name)) === folder) unlinkSync(join(dir, name))
  rmSync(join(data, KERNEL_DATA_DIR, NOTE), { force: true })
}

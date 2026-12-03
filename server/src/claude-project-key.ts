// claude-project-key.ts — which entry of the operator's ~/.claude.json
// `projects` map describes a folder. Claude Code (verified 2.1.316) keys
// that map by the folder's CANONICAL GIT ROOT: inside a repo, the repo's
// top level — for a linked worktree, the MAIN checkout's top level (the
// directory holding the common .git) —; outside any repo, the folder
// itself. So a conversation started in <repo>/web reads the entry keyed at
// <repo>, and a worktree of <repo> reads <repo>'s too. Looking the folder up
// by its own path showed a server the operator had disabled as active, and
// left the operator's per-project servers out.
//
// Display only: ~/.claude.json is the operator's file, READ, never written
// (invariant 3). Every reader of a per-project entry goes through
// claudeJsonProjectOf, so none of them looks the folder up its own way.
// git is asked once per call (callers compute the entry once and reuse it);
// a missing git binary, a folder that isn't there, or a timeout fall back to
// the folder's own path — never a throw.
import { execFile, execFileSync } from 'node:child_process'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { canonicalFolder } from './folder-identity.js'

function withoutGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(env)) if (!k.startsWith('GIT_')) out[k] = v
  return out
}

/** The folder's canonical git root as Claude Code computes it, or null when
 *  the folder is in no repo (or git can't say). */
export function canonicalGitRoot(folder: string): string | null {
  return gitRootAnswer(folder)?.root ?? null
}

/** The git root with the failure told apart: `{ root }` (null root = git
 *  said the folder is in no repository), or null when git could not answer
 *  (a timeout, no git binary, any other error) — a caller that must not
 *  guess treats that as unknown, never as «not a repo». */
export type GitRootAnswer = { root: string | null } | null

const NOT_A_REPO = /not a git repository/i
// an inherited GIT_DIR / GIT_WORK_TREE (a server started from a git hook)
// would answer for THAT repo, not the folder's
const gitEnv = (): NodeJS.ProcessEnv => ({ ...withoutGitEnv(process.env), GIT_OPTIONAL_LOCKS: '0' })

export function gitRootAnswer(folder: string): GitRootAnswer {
  try {
    const out = execFileSync('git', gitRootArgs(folder), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 3000, env: gitEnv() })
    return { root: gitRootOf(out) }
  } catch (err) {
    return answerOfFailure(err)
  }
}

/** gitRootAnswer without blocking the event loop: the same question, the
 *  same answer. */
export function gitRootAnswerAsync(folder: string): Promise<GitRootAnswer> {
  return new Promise((done) => {
    execFile('git', gitRootArgs(folder), { encoding: 'utf8', timeout: 3000, env: gitEnv() }, (err, out, stderr) => {
      done(err ? answerOfFailure(Object.assign(err, { stderr })) : { root: gitRootOf(out) })
    })
  })
}

// git's own «not a git repository» (exit 128, not killed) is an answer;
// anything else is not
function answerOfFailure(err: unknown): GitRootAnswer {
  const e = err as { status?: unknown; code?: unknown; signal?: unknown; killed?: unknown; stderr?: unknown } | null
  const status = typeof e?.status === 'number' ? e.status : typeof e?.code === 'number' ? e.code : null
  if (status === 128 && !e?.signal && !e?.killed && NOT_A_REPO.test(String(e?.stderr ?? ''))) return { root: null }
  return null
}

const gitRootArgs = (folder: string): string[] => ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel']

function gitRootOf(out: string): string | null {
  const [common, top] = out.split('\n').map((l) => l.trim())
  if (!common || !isAbsolute(common)) return null
  // a normal checkout or a linked worktree: the common dir is <main>/.git,
  // and the main checkout is its parent; anything else (a submodule's
  // modules dir, a bare repo) keys at the work tree's own top level
  const root = basename(common) === '.git' ? dirname(common) : top
  return root && isAbsolute(root) ? canonicalFolder(root) : null
}

/** The keys to try. Inside a repo: ONLY the canonical git root — Claude
 *  Code 2.1.316 reads nothing else there, so an entry under a subfolder's
 *  own path is stale and never applies (fourth review round: answering it
 *  showed a disable list Claude ignores). Outside any repo (or when git
 *  can't say): the folder itself, realpath before the path as given.
 *  Deduplicated. */
export function claudeJsonProjectKeys(folder: string): string[] {
  const root = canonicalGitRoot(folder)
  if (root) return [root]
  const out: string[] = []
  for (const k of [canonicalFolder(folder), resolve(folder), folder]) {
    if (k && !out.includes(k)) out.push(k)
  }
  return out
}

type Json = Record<string, unknown>
const asObject = (v: unknown): Json | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : null)
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/** The folder's per-project entry inside a parsed ~/.claude.json, or null.
 *  Keys are data: looked up by OWN property only. */
export function claudeJsonProjectOf(claudeJson: unknown, folder: string): Json | null {
  const projects = asObject(asObject(claudeJson)?.projects)
  if (!projects) return null
  for (const k of claudeJsonProjectKeys(folder)) {
    const p = own(projects, k) ? asObject(projects[k]) : null
    if (p) return p
  }
  return null
}

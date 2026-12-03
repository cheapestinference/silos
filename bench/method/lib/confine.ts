// confine.ts — what an arm may touch on this machine (no VM): the same
// confinement for every arm, written into the bed's USER settings
// (`<bed home>/.claude/settings.json`), the one settings file every engine
// process of the bed reads — the SDK sessions of A/B (settingSources
// ['user']) and every turn the isolated Silos launches for C–E (it runs its
// agents with settingSources ['user','project']).
//
// Two documented Claude Code mechanisms (code.claude.com/docs/en/sandboxing,
// /settings-reference, /permissions):
//   • file tools — Read deny rules on everything of the real home that is
//     neither a path the arm reads nor on the way to one (`spineDenies`: the
//     run dir, the plugin dirs, Node's prefix), on the secret system files
//     and on the real user's Claude temp store; writes held to the working
//     directories by permissions.blockWritesOutsideWorkingDirectories; deny
//     rules for WebFetch and WebSearch. NOT blockReadsOutsideWorkingDirectories:
//     it judges Bash too, and a command with a path computed at run time
//     (`cd <project> && npm test 2>&1; echo "EXIT=$?"`) becomes a permission
//     ASK that bypassPermissions does not answer — the A/B driver's canUseTool
//     approved it, a Silos turn has nobody to ask and was refused (Gate A of
//     2026-11-29, arm C; reproduced on 2.1.332 with a stub API). The Read
//     tool does not honour sandbox.filesystem.denyRead, hence the rules;
//   • Bash — sandbox.enabled with failIfUnavailable (never run unsandboxed),
//     allowUnsandboxedCommands false (no dangerouslyDisableSandbox retry),
//     filesystem.denyRead on the real home, /root, secret system files and
//     the real user's Claude temp store, with allowRead = the run dir (+ the
//     bed's short TMPDIRs, the plugin dirs and Node's prefix, read-only),
//     allowWrite = the run dir and the short TMPDIRs (env.ts shortTmp: the
//     sandbox's sockets live there), denyWrite = the plugin dirs and the
//     bed's settings file (read-only even inside the run dir), and
//     network.allowedDomains = the npm registry (and, for C–E, the bed's own
//     Silos on loopback, which team-plan's curl recipes need) with
//     strictAllowlist: any other host is refused, not asked — under
//     bypassPermissions the ask was approved and every host was open.
//     On Linux a sandboxed command has a network namespace of its own and
//     the sandbox lists loopback in no_proxy, so a plain `curl` to the bed's
//     Silos failed to connect (Gate A, C and E); the bed's `~/.curlrc`
//     (env.ts BED_CURLRC) sends curl through the sandbox's proxy, where the
//     allowlist decides — the production Silos on :3210 is refused there.
// The Bash sandbox needs bubblewrap and socat on Linux.
//
// A/B also get a second layer the driver owns: a PreToolUse hook running
// `toolGuard` (realpaths, so a symlink inside the run dir pointing out is
// caught). Silos' task turns run with disableAllHooks, so C–E have the
// settings layer only — the guard is a backstop, and every denial it makes
// is counted in the run JSON (a non-zero count means the settings let it by).
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'

export interface Confinement {
  runDir: string
  /** dirs the file tools may read besides the project (B: the plugin) */
  extraReadDirs: string[]
  /** loopback host:port the Bash sandbox may reach (C–E: the bed's Silos) */
  loopback: string[]
  realHome: string
  /** read-only toolchain dirs Bash needs under the real home (Node's install prefix: npm test) */
  toolchain: string[]
  /** the beds' short TMPDIRs (/tmp/b-<hex>): Bash reads and writes there, the file tools do not */
  tmpDirs: string[]
  /** never written by either layer, even inside the run dir: the plugin dirs and the bed's own settings file */
  readOnly: string[]
  /** absolute paths no tool reads: Read deny rules (spineDenies under the real home, the secret ones), and the sandbox's denyRead outside the home */
  readDeny: string[]
  /** tools denied outright (the `solo` policy: the subagent tool, arm-matrix v2 §3) */
  denyTools: string[]
}

export function confinementFor(
  runDir: string,
  extraReadDirs: string[],
  loopback: string[],
  tmpDirs: string[] = [],
  readOnlyFiles: string[] = [],
  denyTools: string[] = [],
): Confinement {
  const nodePrefix = dirname(dirname(realOrSelf(process.execPath)))
  for (const t of tmpDirs) if (!/^\/tmp\/b-[0-9a-f]{8}$/.test(t)) throw new Error(`a bed TMPDIR must be /tmp/b-<8 hex>, not ${t}`)
  const realHome = realOrSelf(process.env.BENCH_REAL_HOME ?? homedir())
  const c = {
    runDir: realOrSelf(runDir),
    extraReadDirs: extraReadDirs.map(realOrSelf),
    loopback,
    realHome,
    toolchain: [nodePrefix],
    tmpDirs: tmpDirs.map(realOrSelf),
    readOnly: [...extraReadDirs, ...readOnlyFiles].map(realOrSelf),
  }
  const keep = [c.runDir, ...c.extraReadDirs, ...c.toolchain, ...c.tmpDirs]
  const secret = [...SECRET_SYSTEM_FILES, claudeTempStore()].filter((p) => !keep.some((k) => within(p, k)))
  return { ...c, readDeny: [...spineDenies(realHome, keep), ...secret], denyTools: [...denyTools] }
}

/** An arm's confinement, as run.ts and engine-check.ts build it: B/D read
 *  their plugin dirs; C–E read the Silos plugin (its context — briefing,
 *  recipes, reference — and its skills' files) where the briefing and the
 *  skill listing name it, under the repo; the project's .claude/ and
 *  CLAUDE.md are read-only (with settingSources 'project' a written settings
 *  file or hook could loosen its own sandbox), and so is the bed's settings file. */
export function armConfinement(o: {
  silos: boolean
  runDir: string
  repo: string
  pluginDirs: string[]
  bedTmp: string
  configDir: string
  project: string
  loopback: string[]
  denyTools?: string[]
}): Confinement {
  const silosReads = o.silos ? [join(o.repo, 'plugin')] : []
  return confinementFor(
    o.runDir,
    [...o.pluginDirs, ...silosReads],
    o.loopback,
    [o.bedTmp],
    [join(o.configDir, 'settings.json'), join(o.project, '.claude'), join(o.project, 'CLAUDE.md')],
    o.denyTools ?? [],
  )
}

const SECRET_SYSTEM_FILES = ['/root', '/etc/shadow', '/etc/gshadow', '/etc/sudoers', '/etc/sudoers.d', '/etc/ssh', '/var/lib/sss']
/** the real user's Claude Code temp store (other sessions' scratchpads and tool
 *  outputs; Gate A's C wake found one with `find`); a bed's own is under its short TMPDIR */
const claudeTempStore = (): string => `/tmp/claude-${process.getuid?.() ?? 0}`

/** What a Read deny list must name so that, under `root`, only the `keep`
 *  paths (and what is below them) stay readable: every entry of a directory
 *  on the way from `root` to a kept path that is neither kept nor on the way
 *  to one. Deny beats allow in Claude Code's rules, so a kept path stays open
 *  only by never being under a denied one. The engine matches a rule's path
 *  in any letter case (2.1.332: `Read(//home/user/Silos)` refused a read under
 *  /home/user/silos), so the way is compared case-folded: an entry that folds
 *  onto it is walked into, not denied. Read when the confinement is made: an
 *  entry created later beside the way is not denied. */
export function spineDenies(root: string, keep: string[]): string[] {
  const fold = (p: string): string => p.toLowerCase()
  const inside = keep.filter((k) => within(fold(root), fold(k))).map(fold)
  if (inside.includes(fold(root))) return []
  if (inside.length === 0) return [root]
  const out: string[] = []
  const walk = (dir: string): void => {
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const n of names.sort()) {
      const p = join(dir, n)
      const f = fold(p)
      if (inside.some((k) => within(k, f))) continue
      if (inside.some((k) => within(f, k))) walk(p)
      else out.push(p)
    }
  }
  walk(root)
  return out
}

/** The `permissions` + `sandbox` keys of the bed's user settings. */
export function confinementSettings(c: Confinement): Record<string, unknown> {
  return {
    permissions: {
      blockWritesOutsideWorkingDirectories: true,
      // `Read(//abs)`: an absolute path (a single leading slash is the project's)
      deny: ['WebFetch', 'WebSearch', ...c.denyTools, ...c.readDeny.map((p) => `Read(/${p})`)],
    },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      excludedCommands: [],
      filesystem: {
        // the home whole (allowRead re-opens what the arm reads); the Read rules cover the rest
        denyRead: [c.realHome, ...c.readDeny.filter((p) => !within(c.realHome, p))],
        allowRead: [c.runDir, ...c.tmpDirs, ...c.extraReadDirs, ...c.toolchain],
        allowWrite: [c.runDir, ...c.tmpDirs],
        denyWrite: c.readOnly,
      },
      network: {
        allowedDomains: ['registry.npmjs.org', ...c.loopback],
        strictAllowlist: true,
      },
    },
  }
}

function realOrSelf(p: string): string {
  try {
    return realpathSync(p)
  } catch {
    /* not there yet */
  }
  // the nearest existing parent, resolved, plus the rest
  const parent = dirname(p)
  if (parent === p) return p
  return resolve(realOrSelf(parent), p.slice(parent.length + 1))
}

const within = (root: string, p: string): boolean => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep)

export interface GuardDecision {
  allow: boolean
  reason?: string
}

const FILE_TOOLS: Record<string, string[]> = {
  Read: ['file_path'],
  Write: ['file_path'],
  Edit: ['file_path'],
  MultiEdit: ['file_path'],
  NotebookEdit: ['notebook_path'],
  Glob: ['path'],
  Grep: ['path'],
}
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const NET_TOOLS = new Set(['WebFetch', 'WebSearch'])

/** The driver's backstop for one tool call: file tools on realpaths inside
 *  the run dir (reads also in extraReadDirs), no web tools. `cwd` resolves a
 *  relative path; Glob/Grep without a path search the cwd. */
export function toolGuard(c: Confinement, cwd: string, name: string, input: Record<string, unknown>): GuardDecision {
  if (NET_TOOLS.has(name)) return { allow: false, reason: `${name} is off in the benchmark` }
  if (c.denyTools.includes(name)) return { allow: false, reason: `${name} is off under this run's review policy (solo)` }
  const keys = FILE_TOOLS[name]
  if (!keys) return { allow: true }
  for (const k of keys) {
    const raw = input[k]
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string') return { allow: false, reason: `${name}.${k} is not a path` }
    const abs = isAbsolute(raw) ? raw : resolve(cwd, raw)
    const real = realOrSelf(abs)
    const roots = WRITE_TOOLS.has(name) ? [c.runDir] : [c.runDir, ...c.extraReadDirs]
    if (!roots.some((r) => within(r, real))) return { allow: false, reason: `${name} outside the run dir: ${real}` }
    if (WRITE_TOOLS.has(name) && c.readOnly.some((r) => within(r, real))) return { allow: false, reason: `${name} on a read-only path: ${real}` }
  }
  return { allow: true }
}

/** Is the Bash sandbox runnable here? (bubblewrap + socat on Linux) */
export function sandboxPrerequisites(): { ok: boolean; missing: string[] } {
  const onPath = (cmd: string): boolean => (process.env.PATH ?? '').split(':').some((d) => d !== '' && existsSync(`${d}/${cmd}`))
  const missing = process.platform === 'linux' ? ['bwrap', 'socat'].filter((c) => !onPath(c)) : []
  return { ok: missing.length === 0, missing }
}

// env.ts — the bed: a run's own HOME and Claude config dir inside the run
// dir, a SHORT temp dir of its own (/tmp/b-<hex>, 0700 — see shortTmp), and
// the ONE credential every engine process gets.
//
// The credential is a long-lived subscription token (`claude setup-token`)
// that reaches the runner as BENCH_OAUTH_TOKEN. It is read from this
// process's env only, handed to a child as CLAUDE_CODE_OAUTH_TOKEN (the name
// Claude Code reads) in that child's env only, and never printed, logged or
// written: every string the rig writes goes through `redact`. No config dir
// of anyone is used: each bed's CLAUDE_CONFIG_DIR is a fresh, empty dir in
// the run dir (its `settings.json` is written by the rig: model and effort).
//
// The isolated Silos (arms C–E) cannot be handed CLAUDE_CODE_OAUTH_TOKEN:
// its boot scrubs CLAUDE_CODE_* and ANTHROPIC_* from its own env
// (server/src/inherited-env.ts) and every child it starts gets cleanEnv(),
// which drops every /^CLAUDE/ name (server/src/env.ts) — on purpose, so a
// server started from a session never runs turns on that session's login.
// BENCH_OAUTH_TOKEN is neither, so it does pass through to every child; the
// server's PATH starts with the bed's shim dir, whose `claude` re-exports it
// as CLAUDE_CODE_OAUTH_TOKEN and execs the real binary (Silos runs the
// `claude` on its PATH: harnesses/claude-code/binary.ts). The shim holds no
// secret. Its config dir is the server's machine account: HOME/.claude.
import { chmodSync, existsSync, mkdirSync, realpathSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { delimiter, join } from 'node:path'
import { removeTree, writeText } from './fsutil.ts'

export const TOKEN_VAR = 'BENCH_OAUTH_TOKEN'

/** The token, or a clear refusal. Never returned to anything that prints. */
export function requireToken(): string {
  const t = process.env[TOKEN_VAR]
  if (!t || t.trim() === '') {
    throw new Error(
      `${TOKEN_VAR} is not set: the bench runs every engine on the subscription token from \`claude setup-token\`, passed to the runner as ${TOKEN_VAR} (never a config dir, never ~/.claude)`,
    )
  }
  return t.trim()
}

/** Replaces the token (if set) in any text the rig is about to write. */
export function redact(s: string): string {
  const t = process.env[TOKEN_VAR]?.trim()
  return t && t.length >= 8 ? s.split(t).join('«token»') : s
}

export interface Bed {
  dir: string
  home: string
  /** = home/.claude: the config dir every engine process of this bed uses */
  configDir: string
  /** the bed's TMPDIR: short, outside the run dir (shortTmp); removed by dropBedTmp */
  tmp: string
  shimDir: string
  realClaude: string
}

/** The `claude` binary on PATH, outside any bench shim dir. */
export function findRealClaude(explicit?: string): string {
  if (explicit) return explicit
  for (const d of (process.env.PATH ?? '').split(delimiter)) {
    if (d === '' || d.includes('/bench-shim')) continue
    const p = join(d, 'claude')
    if (existsSync(p)) return p
  }
  throw new Error('no `claude` on PATH: install Claude Code or pass --claude <path>')
}

// ── the short TMPDIR ─────────────────────────────────────────────────────
// Claude Code's Bash sandbox creates its bridge sockets under TMPDIR. A unix
// socket path is at most 108 bytes on Linux (sun_path, NUL included), and the
// bed's own tmp inside a run dir was ~104 characters before the socket's
// name: every sandboxed command failed with «Failed to create bridge
// sockets» (stage-0 audit 1). Each bed gets /tmp/b-<8 hex> instead (16
// characters), 0700, removed when the run ends.
export const SOCKET_PATH_MAX = 107 // 108 bytes of sun_path minus the NUL
/** What the sandbox appends under TMPDIR for one socket, at most: a
 *  per-user dir and a generated name (`/claude-<uid>/<prefix>-<32 hex>.sock`
 *  and the like) — a generous bound, not a measured one. */
export const SOCKET_SUFFIX_BUDGET = 64

/** Does a socket created under `dir` fit the kernel's limit, with the budget above? */
export function socketPathFits(dir: string): boolean {
  return Buffer.byteLength(dir) + SOCKET_SUFFIX_BUDGET <= SOCKET_PATH_MAX
}

/** A fresh /tmp/b-<hex> (0700); refuses one that would not fit a socket path. */
export function shortTmp(root = '/tmp'): string {
  for (let i = 0; i < 8; i++) {
    const p = join(root, `b-${randomBytes(4).toString('hex')}`)
    if (existsSync(p)) continue
    mkdirSync(p, { mode: 0o700 })
    chmodSync(p, 0o700)
    if (!socketPathFits(p)) {
      removeTree(p)
      throw new Error(`the short TMPDIR ${p} is too long for a socket path`)
    }
    return p
  }
  throw new Error('could not make a short TMPDIR')
}

/** Removes the bed's short TMPDIR (the rest of the bed stays in the run dir). */
export function dropBedTmp(bed: Bed): void {
  if (/^\/tmp\/b-[0-9a-f]{8}$/.test(bed.tmp)) removeTree(bed.tmp)
}

export interface BedSettings {
  model: string
  effort: string
}

/** The bed's user settings: model and effort (identical in every arm),
 *  autoUpdates off (the Claude Code version stays pinned for the run), the
 *  confinement (confine.ts) when given, and `extra` (the plugin keys of
 *  plugin-install.ts: enabledPlugins, extraKnownMarketplaces). Rewritten
 *  whole each time — whatever must survive a rewrite rides `extra`. */
export function writeBedSettings(configDir: string, s: BedSettings, confinement: Record<string, unknown> | null, extra: Record<string, unknown> = {}): void {
  writeText(
    join(configDir, 'settings.json'),
    `${JSON.stringify({ model: s.model, effortLevel: s.effort, autoUpdates: false, ...extra, ...(confinement ?? {}) }, null, 2)}\n`,
  )
}

/** The bed's `~/.curlrc` (confine.ts): an empty no-proxy list, so curl takes
 *  the Bash sandbox's proxy even to loopback — on Linux the sandbox lists
 *  loopback in no_proxy while a sandboxed command's own network namespace
 *  has no route to the host's, and a plain `curl $SILOS_API/…` failed to
 *  connect (Gate A of 2026-11-29, C and E). Through the proxy the sandbox's
 *  allowlist decides: the bed's own Silos port only. With no proxy in the
 *  environment (outside the sandbox) the option changes nothing. */
export const BED_CURLRC = '# bench: curl goes through the Bash sandbox\'s proxy, loopback included (bench/method/lib/env.ts)\nnoproxy = ""\n'

/** A fresh bed inside `runDir`: HOME, its .claude (empty but the rig's settings), its .curlrc, the shim; and its short tmp. */
export function makeBed(runDir: string, name: string, realClaude: string, s: BedSettings): Bed {
  const dir = join(runDir, name)
  const home = join(dir, 'home')
  const configDir = join(home, '.claude')
  const shimDir = join(dir, 'bench-shim')
  for (const d of [dir, home, configDir, shimDir]) mkdirSync(d, { recursive: true, mode: 0o700 })
  const tmp = shortTmp()
  if (realpathSync(home) === realpathSync(process.env.HOME ?? '/')) throw new Error('the bed HOME is the real HOME: refusing')
  // model and effort, identical in every arm; no plugins, no CLAUDE.md, no hooks.
  // autoUpdates off pins the Claude Code version for the run.
  writeBedSettings(configDir, s, null)
  writeText(join(home, '.curlrc'), BED_CURLRC, 0o600)
  const shim = join(shimDir, 'claude')
  writeText(
    shim,
    [
      '#!/bin/sh',
      '# bench shim: hands the bench token to Claude Code under the name it reads,',
      '# then runs the real binary. It holds no secret.',
      `if [ -z "$${TOKEN_VAR}" ]; then echo "bench shim: ${TOKEN_VAR} is not set" >&2; exit 97; fi`,
      `CLAUDE_CODE_OAUTH_TOKEN="$${TOKEN_VAR}"; export CLAUDE_CODE_OAUTH_TOKEN`,
      'DISABLE_AUTOUPDATER=1; export DISABLE_AUTOUPDATER',
      `exec '${realClaude.replace(/'/g, "'\\''")}' "$@"`,
      '',
    ].join('\n'),
    0o700,
  )
  chmodSync(shim, 0o700)
  return { dir, home, configDir, tmp, shimDir, realClaude }
}

/** The process env without anything engine-, npm- or Silos-specific and without the token. */
export function neutralEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue
    if (
      k === TOKEN_VAR ||
      k === 'CLAUDECODE' ||
      k.startsWith('CLAUDE_') ||
      k.startsWith('ANTHROPIC_') ||
      k.startsWith('SILOS_') ||
      k.startsWith('npm_') ||
      k === 'INIT_CWD'
    )
      continue
    env[k] = v
  }
  return env
}

/** A Claude Code child of the bed (SDK sessions, the scripted owner): its own HOME and config dir, the token under Claude's name. */
export function engineEnv(bed: Bed, token: string | null): Record<string, string> {
  return {
    ...neutralEnv(),
    HOME: bed.home,
    TMPDIR: bed.tmp,
    CLAUDE_CONFIG_DIR: bed.configDir,
    DISABLE_AUTOUPDATER: '1',
    ...(token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}),
  }
}

/** The isolated Silos server's env: the bed as its machine, the shim first on PATH, the token under the bench's own name. */
export function silosEnv(bed: Bed, token: string | null, extra: Record<string, string>): Record<string, string> {
  return {
    ...neutralEnv(),
    HOME: bed.home,
    TMPDIR: bed.tmp,
    PATH: `${bed.shimDir}${delimiter}${process.env.PATH ?? ''}`,
    DISABLE_AUTOUPDATER: '1',
    ...(token ? { [TOKEN_VAR]: token } : {}),
    ...extra,
  }
}

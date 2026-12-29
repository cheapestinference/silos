// harnesses/pi-coding-agent/paths — where Pi keeps its own things, and the
// binary Silos runs. Pi's agent directory (settings, logins, sessions) is
// `$PI_CODING_AGENT_DIR` › `~/.pi/agent` (Pi's docs, configuration.md); an
// empty variable counts as unset. Silos runs every agent on the operator's
// own agent directory — their logins and models — and never writes it.

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function piAgentDir(home: string = homedir()): string {
  return process.env.PI_CODING_AGENT_DIR || join(home, '.pi', 'agent')
}

/** `$PI_CODING_AGENT_SESSION_DIR` › `<agent dir>/sessions`: one folder per
 *  working directory, one `<timestamp>_<id>.jsonl` per session. */
export function piSessionsDir(home: string = homedir()): string {
  return process.env.PI_CODING_AGENT_SESSION_DIR || join(piAgentDir(home), 'sessions')
}

/** Saved API keys and OAuth credentials, and its MCP servers' tokens. */
export function piSecretFiles(home: string): string[] {
  const dir = piAgentDir(home)
  return [join(dir, 'auth.json'), join(dir, 'mcp-auth.json')]
}

/** Pi's own login holds nothing to run on: no saved login (`auth.json`
 *  absent, unreadable or `{}`) and no models of its own (`models.json`).
 *  Keys in the operator's shell never count: a launch does not get them. */
export function piOwnLoginEmpty(home: string): boolean {
  const dir = piAgentDir(home)
  if (existsSync(join(dir, 'models.json'))) return false
  try {
    const auth: unknown = JSON.parse(readFileSync(join(dir, 'auth.json'), 'utf8'))
    return typeof auth !== 'object' || auth === null || Object.keys(auth).length === 0
  } catch {
    return true
  }
}

/** `$SILOS_PI_BIN` › `pi` (on the console's PATH). */
export function piBin(): string {
  return process.env.SILOS_PI_BIN || 'pi'
}

/** Silos' extension (extension.ts), loaded with `-e` by every launch: the
 *  source file under tsx, its compiled sibling in a built server. */
export function piExtensionPath(): string {
  const ts = fileURLToPath(new URL('./extension.ts', import.meta.url))
  return existsSync(ts) ? ts : fileURLToPath(new URL('./extension.js', import.meta.url))
}

/** Where Pi's documented installer (https://pi.dev/install.sh, read 22-12)
 *  links `pi`: its agent directory's `bin`, or `~/.local/bin` when that is
 *  already on PATH. An npm install lands on npm's own prefix, which is on
 *  PATH or the user's to add. */
export function piInstallDirs(home: string): string[] {
  return [join(home, '.pi', 'agent', 'bin'), join(home, '.local', 'bin')]
}

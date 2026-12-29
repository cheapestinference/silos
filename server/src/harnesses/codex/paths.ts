// harnesses/codex/paths — where Codex keeps its own things, and the binary
// Silos runs. Codex's home (config.toml, logins, sessions, its SQLite state)
// is `$CODEX_HOME` › `~/.codex` (its `--help`: «$CODEX_HOME/<name>.config.toml»).
// Silos runs every agent on the operator's own home — their logins, their
// providers — and never writes it.

import { homedir } from 'node:os'
import { join } from 'node:path'

export function codexHome(home: string = homedir()): string {
  return process.env.CODEX_HOME || join(home, '.codex')
}

/** One rollout file per session:
 *  `<home>/sessions/YYYY/MM/DD/rollout-<local time>-<thread id>.jsonl`. */
export function codexSessionsDir(home: string = homedir()): string {
  return join(codexHome(home), 'sessions')
}

/** Its saved logins (ChatGPT tokens or an API key). */
export function codexSecretFiles(home: string): string[] {
  return [join(codexHome(home), 'auth.json')]
}

/** `$SILOS_CODEX_BIN` › `codex` (on the launch's PATH). */
export function codexBin(): string {
  return process.env.SILOS_CODEX_BIN || 'codex'
}

/** An npm install (`npm i -g @openai/codex`) lands on npm's own prefix,
 *  which is on PATH or the user's to add; these are the usual user-level ones. */
export function codexInstallDirs(home: string): string[] {
  return [join(home, '.local', 'bin'), join(home, '.npm-global', 'bin')]
}

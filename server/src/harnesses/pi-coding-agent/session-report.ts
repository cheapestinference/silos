// harnesses/pi-coding-agent/session-report — which session a Pi console is on.
//
// Pi's `/new`, `/resume`, `/fork` and `/clone` change the session inside a
// running console. Its session files say that a session exists, not which
// console writes it, so two consoles in one folder could not be told apart.
// Pi's `session_start` event does (its docs, extensions.md: fired at startup
// and after each of those, with the new session's id in `ctx.sessionManager`):
// Silos' extension (extension.ts) writes that id to the file named here,
// one per console, and the server reads it (HarnessConsole.sessionNow).
//
// The folder is the one the consoles' own markers live in: Silos' data dir,
// 0700, closed to every agent (territory.ts DATA_DIR_DENIED).

import { join } from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { silosIdOf } from './map.js'

const KEY = /^[\w-]+$/
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** Where the console `key` reports its session; null: not a key a file can carry. */
export function reportFile(dataDir: string, key: string): string | null {
  return KEY.test(key) ? join(dataDir, 'console-rotations', `${key}.pi-session`) : null
}

/** The session console `key` reported last (Silos' id for it). A report
 *  older than the console is an earlier console's under the same key. */
export function reportedSession(dataDir: string, key: string, createdMs: number): string | null {
  const file = reportFile(dataDir, key)
  if (file === null) return null
  try {
    if (statSync(file).mtimeMs < createdMs) return null
    const id = readFileSync(file, 'utf8').trim()
    return SESSION_ID.test(id) ? silosIdOf(id) : null
  } catch {
    return null // nothing reported yet
  }
}

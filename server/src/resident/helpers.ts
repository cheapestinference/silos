// resident/helpers.ts — the resident's small pure helpers and its default
// process probes (moved verbatim from resident.ts).
import { timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import type { Run } from '../automations-types.js'
import { CHECK_OUTPUT_MAX_BYTES } from './constants.js'

export function contextWindowFor(model?: string): number {
  // Cheap heuristic: "[1m]" models (Fable 5 with a 1M window) vs. the 200k
  // standard — enough for the 85% threshold, no need for an exact
  // per-model catalog.
  if (model && /1m/i.test(model)) return 1_000_000
  return 200_000
}

export function looksLikeTooLong(text: string): boolean {
  return text.toLowerCase().includes('prompt is too long')
}

// The most recent instant a Run shows activity, for the mission watchdog's
// min-interval check — the latest of whichever of endedAt/startedAt/at are
// present (rather than a fixed preference order) so a run with an unusual
// or partial shape (e.g. 'skipped'/'waiting_approval', which never got a
// startedAt/endedAt) still yields its truest last-activity instant instead
// of NaN. `at` alone is guaranteed present on every Run, so this only
// returns null when there's no run at all.
export function lastRunActivityMs(run: Run | null): number | null {
  if (!run) return null
  const candidates = [run.endedAt, run.startedAt, run.at]
    .filter((s): s is string => typeof s === 'string')
    .map((s) => Date.parse(s))
    .filter((n) => !Number.isNaN(n))
  return candidates.length > 0 ? Math.max(...candidates) : null
}

// Constant-time comparison of the webhook secret. `timingSafeEqual`
// requires equal-length buffers (or it throws) — that's why each string is
// PADDED to the same max length BEFORE comparing (so not even the secret's
// real length leaks via an early return), and the real length equality is
// checked separately with a normal boolean (it isn't secret: anyone
// looking at the body/headers already knows it).
export function secretsMatch(expected: string, actual: string): boolean {
  const maxLen = Math.max(expected.length, actual.length, 1)
  const a = Buffer.alloc(maxLen)
  const b = Buffer.alloc(maxLen)
  a.write(expected, 'utf8')
  b.write(actual, 'utf8')
  return timingSafeEqual(a, b) && expected.length === actual.length
}

// Minimal glob (chokidar 5 doesn't accept them — same criterion as
// harnesses/claude-code/watcher.ts): supports '*' (anything but '/'), '**' (anything incl. '/')
// and '?'.
export function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*'
      i += 1
      if (glob[i + 1] === '/') i += 1
    } else if (c === '*') {
      re += '[^/]*'
    } else if (c === '?') {
      re += '[^/]'
    } else if ('.+^$()|{}[]\\'.includes(c)) {
      re += '\\' + c
    } else {
      re += c
    }
  }
  return new RegExp('^' + re + '$')
}

export interface CheckResult {
  fingerprint: string
  summary: string
  exitCode?: number
  matchedText?: string
}

export function defaultIsPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A watch's check command, in the shell. It leads its own process group, so
 *  ending it — `signal`, or an output over the cap — kills everything it
 *  started. Those two throw: the check failed, it has no exit code. */
export function defaultExecFn(command: string, cwd: string, signal: AbortSignal, maxBytes = CHECK_OUTPUT_MAX_BYTES): Promise<{ stdout: string; code: number }> {
  return new Promise((ok, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const out: Buffer[] = []
    const err: Buffer[] = []
    let size = 0
    const child = spawn(command, { cwd, shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const kill = (why: unknown): void => {
      signal.removeEventListener('abort', onAbort)
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* already gone */
      }
      // a grandchild that left the group may hold the pipes open
      child.stdout.destroy()
      child.stderr.destroy()
      reject(why)
    }
    const onAbort = (): void => kill(signal.reason)
    const keep =
      (into: Buffer[]) =>
      (b: Buffer): void => {
        size += b.length
        if (size > maxBytes) kill(new Error(`its output is over ${maxBytes} bytes`))
        else into.push(b)
      }
    const done = (code: number): void => {
      signal.removeEventListener('abort', onAbort)
      const stdout = Buffer.concat(out).toString('utf8')
      ok({ stdout: code === 0 ? stdout : stdout + Buffer.concat(err).toString('utf8'), code })
    }
    signal.addEventListener('abort', onAbort)
    child.stdout.on('data', keep(out))
    child.stderr.on('data', keep(err))
    child.on('error', () => done(1)) // never started (its folder is gone)
    child.on('close', (code) => done(code ?? 1))
  })
}

/** An answer's text, never more than `maxBytes` of it in memory. */
export async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = res.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxBytes) {
      void reader.cancel().catch(() => {})
      throw new Error(`the answer is over ${maxBytes} bytes`)
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

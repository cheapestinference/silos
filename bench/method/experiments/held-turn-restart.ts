// held-turn-restart.ts — what a Silos server restart does to an SDK chat
// turn that the engine HOLDS open because a background shell it launched
// still runs (native-background findings §2, «not verified»: the SDK's
// claude is a child of the server; does it, and its shell, outlive the
// server, and does the conversation still wake on the exit notification?).
//
//   node bench/method/experiments/held-turn-restart.ts
//        [--engine sdk|fake] [--sleep-sec 180] [--restart-after-sec 45]
//        [--out <dir>] [--claude <path>] [--model claude-haiku-5-5]
//
// sdk (default): needs BENCH_OAUTH_TOKEN (the bench shim hands it to Claude
//   Code, lib/env.ts) — run it from a Silos command automation that
//   provides it. One isolated Silos (lib/silos-bed.ts startSilos: its own
//   HOME, data dir, root, port ≠ 3210, tmux socket), one agent told (no
//   mission: no heartbeat, no round), one SDK chat turn on Haiku asked to
//   run `sleep <N> && echo <marker>` with run_in_background and end its
//   turn. Once the shell runs and the turn is still held, the server is
//   restarted the way a reload does it — SIGTERM to the server process
//   only, not its group — and a fresh server boots on the same data. Cost:
//   a few cents of Haiku.
// fake: no token, no model call — the same bed, server, agent and restart,
//   with the rig itself standing in for the engine's shell (a detached
//   `sleep` carrying the marker, in the bed's HOME): checks the plumbing
//   (boot, restart, process lookup, the JSON) for free. Turn and
//   notification answers are null there.
//
// Recorded (JSON, never a transcript line nor the token): before the
// restart — the turn alive (GET /api/chat/:turnId/alive), the engine and
// the shell processes alive; after it — the old server's exit, both
// processes, what the new server serves for the conversation (shellSince,
// live, shellAlive, its background rows); at the end — whether the shell's
// marker ran to its end, a <task-notification> reached the transcript and
// an assistant message followed it (the conversation woke). Written to
// $SILOS_AGENT_STATE/bench/runs/experiments/held-turn-restart-<stamp>.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dropBedTmp, findRealClaude, makeBed, redact, requireToken } from '../lib/env.ts'
import { api, startSilos, stopSilos, type Silos } from '../lib/silos-bed.ts'
import { mungePath } from '../lib/transcripts.ts'

const argv = process.argv.slice(2)
const flag = (name: string, def?: string): string | undefined => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : def
}
const ENGINE = flag('engine', 'sdk') as 'sdk' | 'fake'
if (ENGINE !== 'sdk' && ENGINE !== 'fake') throw new Error('--engine is sdk or fake')
const SLEEP_SEC = Number(flag('sleep-sec', ENGINE === 'fake' ? '40' : '180'))
const RESTART_AFTER_SEC = Number(flag('restart-after-sec', ENGINE === 'fake' ? '5' : '45'))
const MODEL = flag('model', 'claude-haiku-5-5')!
const STATE = process.env.SILOS_AGENT_STATE ?? '/home/ubuntu/.silos/agent-state/silos'
const OUT = flag('out', join(STATE, 'bench', 'runs', 'experiments'))!
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const RUN_DIR = join(OUT, `held-turn-restart-${stamp}`)
const MARKER = `held-${randomBytes(4).toString('hex')}`
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const log = (s: string): void => {
  console.error(`[held-turn-restart] ${redact(s)}`)
}

// ── processes of the bed, by /proc (never the environ's values printed) ──
interface Proc {
  pid: number
  argv: string[]
}
function bedProcs(home: string): Proc[] {
  const mark = `HOME=${home}`
  const out: Proc[] = []
  for (const p of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      if (!readFileSync(`/proc/${p}/environ`, 'latin1').split('\0').includes(mark)) continue
      out.push({
        pid: Number(p),
        argv: readFileSync(`/proc/${p}/cmdline`, 'latin1')
          .split('\0')
          .filter((a) => a !== ''),
      })
    } catch {
      /* gone, or not ours */
    }
  }
  return out
}
const alive = (pid: number | null): boolean => {
  if (pid === null) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** the engine: the bed's claude (the shim execs the real binary, a native one or node + cli.js) */
const isEngine = (p: Proc): boolean => /(^|\/)claude$/.test(p.argv[0] ?? '') || (p.argv[1] ?? '').endsWith('/cli.js')
const enginePid = (home: string): number | null => bedProcs(home).find(isEngine)?.pid ?? null
/** the shell: a process, not the engine, whose command line carries the marker */
const shellPid = (home: string): number | null => bedProcs(home).find((p) => !isEngine(p) && p.argv.join(' ').includes(MARKER))?.pid ?? null

// ── the conversation's transcript: markers only, never its text ──────────
function transcriptOf(configDir: string, project: string): string | null {
  const dir = join(configDir, 'projects', mungePath(project))
  if (!existsSync(dir)) return null
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
  return files[0] ? join(dir, files[0].f) : null
}
interface Marks {
  sessionId: string | null
  notified: boolean
  wokeAfter: boolean
  results: number
}
function marksOf(file: string | null): Marks {
  if (!file) return { sessionId: null, notified: false, wokeAfter: false, results: 0 }
  let notified = false,
    wokeAfter = false,
    results = 0
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    let o: { type?: string; message?: { content?: unknown } }
    try {
      o = JSON.parse(line) as typeof o
    } catch {
      continue
    }
    const text = JSON.stringify(o.message?.content ?? '')
    if (o.type === 'user' && text.includes('task-notification')) notified = true
    else if (o.type === 'assistant' && notified) wokeAfter = true
    if (o.type === 'result') results++
  }
  return { sessionId: file.slice(file.lastIndexOf('/') + 1).replace(/\.jsonl$/, ''), notified, wokeAfter, results }
}

async function servedView(s: Silos, project: string, sessionId: string | null): Promise<Record<string, unknown> | null> {
  if (!sessionId) return null
  const r = await api(s, 'GET', `/api/sessions/${encodeURIComponent(mungePath(project))}/${sessionId}?since=999999`)
  if (r.status !== 200) return { status: r.status }
  const meta = (r.json.meta ?? {}) as Record<string, unknown>
  const ctx = (r.json.context ?? {}) as { background?: unknown[] }
  return {
    status: 200,
    shellSince: meta.shellSince ?? null,
    live: meta.live ?? null,
    shellAlive: meta.shellAlive ?? null,
    turnOpen: meta.turnOpen ?? null,
    background: Array.isArray(ctx.background) ? ctx.background.length : 0,
  }
}

/** A reload's restart: SIGTERM to the server process alone (its group — the SDK's claude children included — is left as a reload leaves it). */
async function restartLikeAReload(s: Silos): Promise<{ exited: boolean; ms: number }> {
  const t = Date.now()
  try {
    if (s.child.pid) process.kill(s.child.pid, 'SIGTERM')
  } catch {
    /* gone */
  }
  while (s.child.exitCode === null && s.child.signalCode === null && Date.now() - t < 20_000) await sleep(200)
  return { exited: s.child.exitCode !== null || s.child.signalCode !== null, ms: Date.now() - t }
}

async function main(): Promise<void> {
  const token = ENGINE === 'sdk' ? requireToken() : null
  const realClaude = ENGINE === 'fake' ? '/bin/false' : findRealClaude(flag('claude'))
  mkdirSync(RUN_DIR, { recursive: true, mode: 0o700 })
  const project = join(RUN_DIR, 'project')
  mkdirSync(project, { recursive: true })
  spawnSync('git', ['init', '-q'], { cwd: project })
  const bed = makeBed(RUN_DIR, 'bed', realClaude, { model: MODEL, effort: 'low' })
  const result: Record<string, unknown> = {
    experiment: 'held-turn-restart',
    engine: ENGINE,
    model: ENGINE === 'sdk' ? MODEL : null,
    sleepSec: SLEEP_SEC,
    restartAfterSec: RESTART_AFTER_SEC,
    startedAt: new Date().toISOString(),
    silosSha: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim() || null,
  }
  let s: Silos | null = null
  let fakeShell: ReturnType<typeof spawn> | null = null
  try {
    s = await startSilos(bed, REPO, token, { noWakes: true })
    log(`isolated Silos up at ${s.url}`)
    const made = await api(s, 'POST', '/api/agents', { name: 'Builder', folder: project })
    if (made.status !== 200 && made.status !== 201) throw new Error(`agent: ${made.status} ${JSON.stringify(made.json).slice(0, 200)}`)
    const agentId = String((made.json.agent as { id?: string } | undefined)?.id ?? made.json.id ?? 'builder')
    if (ENGINE === 'sdk') await api(s, 'PATCH', `/api/agents/${agentId}`, { model: MODEL })

    let turnId: string | null = null
    if (ENGINE === 'sdk') {
      const text = [
        `Use the Bash tool once, with run_in_background set to true and timeout ${(SLEEP_SEC + 300) * 1000}, to run exactly: sleep ${SLEEP_SEC} && echo ${MARKER}`,
        'Then end your turn at once with one short line — do not wait for it, do not check on it.',
        'When you are told it finished, reply with the single word FINISHED.',
      ].join('\n')
      const r = await api(s, 'POST', `/api/agents/${agentId}/chat`, { text })
      if (r.status !== 202) throw new Error(`chat turn: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
      turnId = String(r.json.turnId)
    } else {
      // the rig stands in for the engine's shell: detached, in the bed's HOME
      fakeShell = spawn('bash', ['-c', `sleep ${SLEEP_SEC} && echo ${MARKER}`], {
        cwd: project,
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: bed.home },
        detached: true,
        stdio: 'ignore',
      })
      fakeShell.unref()
    }

    // the shell starts (the model has 120 s to call it)
    const t0 = Date.now()
    let shell: number | null = null
    while (shell === null && Date.now() - t0 < 120_000) {
      await sleep(1000)
      shell = shellPid(bed.home)
    }
    result.shellStarted = shell !== null
    if (shell === null) throw new Error('the background shell never started')
    const shellAt = Date.now()
    await sleep(RESTART_AFTER_SEC * 1000)
    const engine = enginePid(bed.home)
    const marksBefore = marksOf(transcriptOf(bed.configDir, project))
    result.before = {
      turnAlive: turnId ? (await api(s, 'GET', `/api/chat/${turnId}/alive`)).json.alive === true : null,
      engineAlive: ENGINE === 'sdk' ? alive(engine) : null,
      shellAlive: alive(shell),
      served: await servedView(s, project, marksBefore.sessionId),
    }
    log(`before the restart: ${JSON.stringify(result.before)}`)

    const stop = await restartLikeAReload(s)
    await sleep(3000)
    // tsx relays the signal to the server it runs: nothing of the old one may linger
    result.oldServer = { ...stop, processesLeft: bedProcs(bed.home).filter((p) => p.argv.some((a) => a.endsWith('server/src/index.ts'))).length }
    result.afterStop = { engineAlive: ENGINE === 'sdk' ? alive(engine) : null, shellAlive: alive(shell) }
    log(`old server stopped: ${JSON.stringify(stop)} · ${JSON.stringify(result.afterStop)}`)
    s = await startSilos(bed, REPO, token, { noWakes: true })
    log(`fresh server up at ${s.url}`)
    const marksAfter = marksOf(transcriptOf(bed.configDir, project))
    result.afterRestart = {
      engineAlive: ENGINE === 'sdk' ? alive(engine) : null,
      shellAlive: alive(shell),
      served: await servedView(s, project, marksAfter.sessionId),
    }

    // to the shell's end and a margin for the notification and the wake
    const until = shellAt + SLEEP_SEC * 1000 + 120_000
    let marks = marksAfter
    while (Date.now() < until) {
      await sleep(5000)
      marks = marksOf(transcriptOf(bed.configDir, project))
      if (!alive(shell) && (ENGINE === 'fake' || marks.wokeAfter)) break
    }
    result.end = {
      shellRanToEnd: !alive(shell) && Date.now() - shellAt >= SLEEP_SEC * 1000 - 2000,
      shellGoneAtSec: Math.round((Date.now() - shellAt) / 1000),
      notified: ENGINE === 'sdk' ? marks.notified : null,
      wokeByNotification: ENGINE === 'sdk' ? marks.wokeAfter : null,
      engineAlive: ENGINE === 'sdk' ? alive(engine) : null,
      served: await servedView(s, project, marks.sessionId),
    }
    result.verdict =
      ENGINE === 'sdk'
        ? {
            turnSurvived: (result.afterStop as { engineAlive: boolean }).engineAlive,
            shellSurvived: (result.afterRestart as { shellAlive: boolean }).shellAlive,
            wokeByNotification: marks.wokeAfter,
          }
        : { plumbing: 'ok' }
  } catch (e) {
    result.error = redact(e instanceof Error ? e.message : String(e))
  } finally {
    if (s) await stopSilos(s, bed)
    try {
      if (fakeShell?.pid) process.kill(-fakeShell.pid, 'SIGKILL')
    } catch {
      /* gone */
    }
    dropBedTmp(bed)
    result.finishedAt = new Date().toISOString()
    const file = join(OUT, `held-turn-restart-${stamp}.json`)
    writeFileSync(file, `${redact(JSON.stringify(result, null, 2))}\n`, { mode: 0o600 })
    console.log(file)
  }
  process.exit(result.error ? 1 : 0)
}

void main()

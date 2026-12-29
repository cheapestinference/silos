// resident/schedule.ts — the clock-driven automations: the startup
// reconcile (orphaned runs, the crash-loop cap, missed runs), cron / once /
// watch dispatch with its rescheduling, the waiting_reset retry, and the
// watch heartbeat (a cheap check, no LLM, that only fires a run when its
// runWhen matches). Moved verbatim from resident.ts; Resident's tick calls it.
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { stat } from 'node:fs/promises'
import { nextRun } from '../cron.js'
import type { Automation, Run, WatchTrigger, WatchCheck, CronTrigger, OnceTrigger, PeriodTrigger } from '../automations-types.js'
import { ownerPaused } from '../automations-types.js'
import { isHeartbeat } from '../heartbeat.js'
import { nextSlot } from '../period.js'
import { SIX_HOURS_MS, RESTART_INTERRUPTED, CRASH_LOOP_CAP, WATCH_PROMPT_CAP, CHECK_COMMAND_DEADLINE_MS } from './constants.js'
import { defaultExecFn, readCapped, type CheckResult } from './helpers.js'
import { REARM_CAUSE } from './heartbeat.js'
import { ResidentPart, type ResidentCore } from './core.js'
import { guardedFetch, FETCH_DEADLINE_MS, FETCH_MAX_BYTES } from '../net-guard.js'
import type { RunEngine } from './runs.js'

// why a check ends when the resident stops: nothing is recorded or fired
const STOPPED = new Error('the server stopped')
// …nor when its automation stopped being the one it was started for
const SUPERSEDED = new Error('the automation changed')

export class Schedule extends ResidentPart {
  private fetchFn: typeof fetch
  private guardedFetchFn: NonNullable<ResidentCore['deps']['guardedFetchFn']>
  private execFn: NonNullable<ResidentCore['deps']['execFn']>
  // the check in flight of each watch, by automation id, and the trigger it
  // was started for: never two at once for one definition
  private checks = new Map<string, { ctl: AbortController; trig: WatchTrigger }>()

  constructor(
    core: ResidentCore,
    private runs: RunEngine,
  ) {
    super(core)
    const deps = core.deps
    this.fetchFn = deps.fetchFn ?? fetch
    this.guardedFetchFn = deps.guardedFetchFn ?? guardedFetch
    this.execFn = deps.execFn ?? defaultExecFn
  }

  private executeRun(
    a: Automation,
    opts?: { promptOverride?: string; cause?: string; onDispatch?: () => void; retryOf?: string; chain?: string[] },
  ): Promise<boolean> {
    return this.runs.executeRun(a, opts)
  }

  // ---- startup: orphaned runs + missed-run policy ------------------

  reconcileStaleRuns(): void {
    // The union of LIVE automations + any id with run history on disk —
    // so a 'running' orphan from an automation deleted BETWEEN a crash and
    // this restart also gets reconciled, instead of staying a ghost
    // forever (store.list() alone no longer sees it).
    const ids = new Set([...this.deps.store.list().map((a) => a.id), ...this.deps.store.automationIdsWithRuns()])
    for (const id of ids) {
      // EVERY run left running with no live turn — not only the last line:
      // a skip row written after a heartbeat's round must not leave the
      // round `running` forever, unaudited
      for (const open of this.deps.store.openRuns(id)) {
        if (open.status !== 'running' && open.status !== 'queued') continue
        if (this.runs.liveRunIds.get(id) === open.id) continue
        const closed = { ...open, status: 'failed' as const, error: RESTART_INTERRUPTED, endedAt: this.now().toISOString() }
        this.appendRun(id, closed)
        // the audit at boot: the interrupted turn's transcript is on disk
        // — it is AUDITED and judged like any finished turn, by the regime
        // ITS run sealed, never undone unconditionally (a restart is no
        // infraction)
        const a = this.deps.store.get(id)
        if (a && closed.sessionKey !== undefined) this.track(this.runs.auditRun(a, closed))
      }
      // The leading interrupted STREAK — newest first, over 'skipped' rows
      // (so a suppressed catch-up doesn't reset the count at the next
      // boot), up to the first run that really finished.
      let streak = 0
      let head: Run | undefined
      for (const r of this.deps.store.listRuns(id)) {
        if (r.status === 'skipped') continue
        if (r.status === 'failed' && r.error === RESTART_INTERRUPTED) {
          streak++
          head ??= r
          continue
        }
        break
      }
      if (streak === 0) continue
      // a heartbeat never resumes and never catches up:
      // its next slot comes on its own (checkMissedOnStart)
      const beat = this.deps.store.get(id)
      if (beat && isHeartbeat(beat)) continue
      if (streak < CRASH_LOOP_CAP) {
        // a retry cut mid-turn: the run it took up waits again, so its
        // payload (and the go it already had) is not lost with it
        if (head) this.core.waitAgain(id, head.id)
        // chat-init had happened: the session exists and holds what the
        // cut run did — the next dispatch continues it (see
        // resumeAfterRestart). The row may have been closed by THIS boot
        // just above, or by shutdown() when the stop was clean: same row,
        // same continuation. A row with no endedAt is treated as stale.
        if (head?.sessionKey)
          this.resumeAfterRestart.set(id, { sessionKey: head.sessionKey, runId: head.id, at: head.endedAt ? new Date(head.endedAt).getTime() : 0 })
        continue
      }
      // CRASH_LOOP_CAP reached: no resume hint, and the overdue catch-up
      // (checkMissedOnStart leaves anything <6h for tick to fire NOW) is
      // skipped with an honest row. The next scheduled occurrence runs
      // normally — this caps the tight boot→relaunch→crash loop, it is
      // not a kill switch; Run now (the owner's gesture) always works.
      const a = this.deps.store.get(id)
      if (!a || a.paused || this.core.archivedWhy(a) !== null) continue
      if (!a.nextRunAt || new Date(a.nextRunAt) > this.now()) continue
      // a `once` has no next one: its slot ends here, and the owner is told
      if (a.trigger.kind === 'once') {
        this.core.loseSlot(a, `interrupted by server restarts ${streak} times in a row — it won't start again by itself; Run now always works`)
        continue
      }
      this.recordSkippedRun(
        a,
        `interrupted by server restarts ${streak} times in a row — skipping the catch-up run; the next scheduled one goes ahead, and Run now always works`,
      )
      if (a.trigger.kind === 'cron') this.setNextRunAt(a, (a.trigger as CronTrigger).expr, this.now())
      else if (a.trigger.kind === 'watch') this.setNextRunAt(a, (a.trigger as WatchTrigger).every, this.now())
      else if (a.trigger.kind === 'period') this.setNextSlot(a, this.now())
    }
  }

  checkMissedOnStart(): void {
    const now = this.now()
    for (const a of this.deps.store.list()) {
      // checkMissedOnStart runs SYNCHRONOUSLY in start() — a throw here
      // (e.g. an automation with an unexpected shape that still passed
      // load(), or a disk race) would bring down the whole process's
      // startup. load() already filters invalid shapes, but this is belt
      // and suspenders: a broken automation must never stop the others
      // from starting.
      try {
        if (a.paused || this.core.archivedWhy(a) !== null) continue
        // a run waiting for its reset IS the pending run: nothing was missed
        if (!isHeartbeat(a) && this.deps.store.waitingRuns(a.id).length > 0) continue
        if (a.trigger.kind === 'cron' || a.trigger.kind === 'watch') {
          const expr = a.trigger.kind === 'cron' ? (a.trigger as CronTrigger).expr : (a.trigger as WatchTrigger).every
          if (!a.nextRunAt) {
            this.setNextRunAt(a, expr, now)
            continue
          }
          const due = new Date(a.nextRunAt)
          if (due > now) continue
          if (now.getTime() - due.getTime() < SIX_HOURS_MS) continue // tick() picks it up: overdue, runs right away
          this.recordSkippedRun(a, 'missed the scheduled run (more than 6h)')
          this.setNextRunAt(a, expr, now)
        } else if (a.trigger.kind === 'period') {
          // a heartbeat recovers no slot: nextSlot(now)
          if (isHeartbeat(a)) {
            if (!a.nextRunAt || new Date(a.nextRunAt) <= now) this.setNextSlot(a, now)
            continue
          }
          // an owner's: cron's recovery rule, at most one run
          if (!a.nextRunAt) {
            this.setNextSlot(a, now)
            continue
          }
          const due = new Date(a.nextRunAt)
          if (due > now) continue
          if (now.getTime() - due.getTime() < SIX_HOURS_MS) continue // tick() picks it up: one run, right away
          this.recordSkippedRun(a, 'missed the scheduled run (more than 6h)')
          this.setNextSlot(a, now)
        } else if (a.trigger.kind === 'once') {
          const trig = a.trigger as OnceTrigger
          if (!a.nextRunAt) {
            this.deps.store.update(a.id, { nextRunAt: trig.at })
            continue
          }
          // missed = the slot never produced a run. One that did goes on
          // from that run: ended → spent; cut by a restart, held by a skip
          // or waiting for the owner's go → still its own
          if (this.core.settleOnce(a.id) || this.core.slotRuns(a).length > 0) continue
          const due = new Date(trig.at)
          if (due > now) continue
          if (now.getTime() - due.getTime() < SIX_HOURS_MS) continue
          this.core.loseSlot(a, 'missed the scheduled run (more than 6h)')
        }
      } catch (err) {
        console.error(`resident: checkMissedOnStart failed for automation ${a.id}:`, err)
      }
    }
  }

  setNextRunAt(a: Automation, expr: string, after: Date): void {
    try {
      // a cron reads its wall clock in trigger.tz when set; a watch's `every` in local time
      const tz = a.trigger.kind === 'cron' ? (a.trigger as CronTrigger).tz : undefined
      const next = nextRun(expr, after, tz)
      this.deps.store.update(a.id, { nextRunAt: next.toISOString() })
    } catch {
      this.deps.store.update(a.id, { nextRunAt: undefined, paused: true }) // the cron stopped being valid — shouldn't happen (validated at creation)
    }
  }

  /** A period's next slot after `after` (period.ts) — never a backlog: at
   *  most one slot is ever due. A period no slot
   *  falls in (only a hand-edited file) pauses, like a cron that stopped
   *  being valid. */
  setNextSlot(a: Automation, after: Date): void {
    const next = a.trigger.kind === 'period' ? nextSlot((a.trigger as PeriodTrigger).period, after.getTime()) : null
    if (next === null) {
      this.deps.store.update(a.id, { nextRunAt: undefined, paused: true })
      return
    }
    this.deps.store.update(a.id, { nextRunAt: new Date(next).toISOString() })
  }

  /** `a` belongs to an archived agent: nothing fires. A recurring clock goes
   *  on past the slots that pass, unsaid, so a restored agent starts at its
   *  next one, never with a backlog. What has a single go — a `once`'s slot, a
   *  run waiting for its reset — stays due. */
  passArchived(a: Automation, now: Date): void {
    if (a.paused || !a.nextRunAt || new Date(a.nextRunAt) > now || this.deps.store.waitingRuns(a.id).length > 0) return
    if (a.trigger.kind === 'cron') this.setNextRunAt(a, a.trigger.expr, now)
    else if (a.trigger.kind === 'watch') this.setNextRunAt(a, a.trigger.every, now)
    else if (a.trigger.kind === 'period') this.setNextSlot(a, now)
  }

  /** The waiting runs of `a` drive their own retries, each with its own
   *  payload — whatever ran after them, and whether or not `a` is spent. Only
   *  a pause holds them (inbox.ts retryRow says so). One per tick, oldest
   *  first. True while any waits: it is the pending run, so the clock of `a`
   *  does not fire beside it. A heartbeat never waits for a reset. */
  retryWaiting(a: Automation, now: Date): boolean {
    if (isHeartbeat(a)) return false
    const waiting = this.deps.store.waitingRuns(a.id)
    if (waiting.length === 0) return false
    if (ownerPaused(a)) return true
    const due = waiting.find((r) => !(Date.parse(r.retryAt ?? r.resetsAt ?? '') > now.getTime()))
    if (due) this.track(this.retryWaitingReset(a, due, now))
    return true
  }

  // The retry carries the run's effective promptOverride (the webhook
  // payload, the watch fingerprint) and its cause, then reschedules the clock
  // as a normal fire would — a `once` is settled by its run (settleOnce).
  private async retryWaitingReset(a: Automation, waiting: Run, now: Date): Promise<void> {
    // a period moves on when its retry STARTS, never when it ends
    const onDispatch = a.trigger.kind === 'period' ? { onDispatch: () => this.setNextSlot(this.deps.store.get(a.id) ?? a, now) } : {}
    const executed = await this.executeRun(a, {
      retryOf: waiting.id,
      ...(waiting.promptOverride !== undefined ? { promptOverride: waiting.promptOverride } : {}),
      ...(waiting.cause !== undefined ? { cause: waiting.cause } : {}),
      ...(waiting.chain ? { chain: waiting.chain } : {}),
      ...onDispatch,
    })
    // a no-op (a run in flight, no room, a skip's cause): it still waits
    if (!executed) return
    const fresh = this.deps.store.get(a.id)
    if (!fresh || this.deps.store.waitingRuns(a.id).length > 0) return
    if (fresh.trigger.kind === 'cron') this.setNextRunAt(fresh, fresh.trigger.expr, now)
    else if (fresh.trigger.kind === 'watch') this.setNextRunAt(fresh, fresh.trigger.every, now)
    else if (fresh.trigger.kind !== 'once' && fresh.trigger.kind !== 'period') this.deps.store.update(a.id, { nextRunAt: undefined })
  }

  // a heartbeat's re-armed think (resident/heartbeat.ts rearm): a
  // cron fire for every purpose (the budget check, counted by status) that
  // leaves the cron's own next fire where it is
  async runRearmed(a: Automation): Promise<void> {
    await this.executeRun(a, { cause: REARM_CAUSE })
  }

  fireCronIfDue(a: Automation, now: Date): void {
    const trig = a.trigger as CronTrigger
    if (!a.nextRunAt) {
      this.setNextRunAt(a, trig.expr, now)
      return
    }
    if (new Date(a.nextRunAt) > now) return
    this.track(this.runCronScheduled(a, trig.expr, now))
  }

  private async runCronScheduled(a: Automation, expr: string, now: Date): Promise<void> {
    const executed = await this.executeRun(a)
    // A concurrent tick while a previous run of THIS automation is still
    // in flight makes executeRun a no-op (the `running` lock) — without
    // touching nextRunAt here, the next tick simply tries again (another
    // no-op if it's still in flight, or a real reschedule once the real
    // run finishes).
    if (!executed) return
    // if the run ended in waiting_reset, runNow() ALREADY left nextRunAt
    // pointing at the exact resetsAt (keepAlive) — don't overwrite it with the normal cadence.
    if (this.deps.store.waitingRuns(a.id).length > 0) return
    this.setNextRunAt(this.deps.store.get(a.id) ?? a, expr, now)
  }

  /** The free period's clock — never cron's:
   *  nothing piles up, at most one slot is due. A heartbeat moves to its
   *  next slot at every slot, run or skipped (a think that waits for room
   *  keeps its slot due: queued, never lost); an owner's automation moves
   *  only when a run STARTS — until then it stays due (that IS its one
   *  pending run, and it survives a restart), and its end touches nothing. */
  firePeriodIfDue(a: Automation, now: Date): void {
    if (!a.nextRunAt) {
      this.setNextSlot(a, now)
      return
    }
    if (new Date(a.nextRunAt) > now) return
    this.track(this.executeRun(a, { onDispatch: () => this.setNextSlot(this.deps.store.get(a.id) ?? a, now) }))
  }

  fireOnceIfDue(a: Automation, now: Date): void {
    const trig = a.trigger as OnceTrigger
    if (!a.nextRunAt) {
      this.deps.store.update(a.id, { nextRunAt: trig.at })
      return
    }
    if (new Date(a.nextRunAt) > now) return
    if (this.core.settleOnce(a.id)) return
    // its run settles it (settleOnce, before the run's lock is released): a
    // tick while it is in flight, a skip or a wait decides nothing here
    this.track(this.executeRun(a))
  }

  fireWatchIfDue(a: Automation, now: Date): void {
    const trig = a.trigger as WatchTrigger
    if (!a.nextRunAt) {
      this.setNextRunAt(a, trig.every, now)
      return
    }
    if (new Date(a.nextRunAt) > now) return
    // its engine refused: the check waits too — run now it would spend the
    // change it saw on a run that can't happen; due, it runs once when ok
    if (this.runs.engineHeld(a) !== null) return
    if (this.checks.has(a.id)) return // still in flight: it reschedules when it ends
    this.track(this.runWatchScheduled(a, trig, now))
  }

  private async runWatchScheduled(a: Automation, trig: WatchTrigger, now: Date): Promise<void> {
    // Unlike once/cron, this setNextRunAt reschedules the check's
    // HEARTBEAT (cheap, no LLM, no `running` lock of its own) — not the
    // result of the LLM run the check might trigger downstream
    // (runWatchCheck → executeRun, conditional on `fires`). The check
    // re-evaluates on every normal cadence even while a previous RUN is
    // still going (executeRun will simply no-op if needed) — deliberately
    // without runCronScheduled's `executed` guard. Only another CHECK of the
    // same automation holds it (`checks`, fireWatchIfDue).
    if (!(await this.runWatchCheck(a, trig))) return
    // Same criterion as runCronScheduled: if the run the watch triggered
    // ended in waiting_reset, its nextRunAt (=resetsAt) is already set correctly.
    if (this.deps.store.waitingRuns(a.id).length > 0) return
    this.setNextRunAt(this.deps.store.get(a.id) ?? a, trig.every, now)
  }

  // ---- watch: heartbeat WITH NO LLM — only creates a run if runWhen matches ----

  /** Ends every check in flight (the resident stops): a command it started
   *  would outlive the server. */
  stopChecks(): void {
    for (const { ctl } of this.checks.values()) ctl.abort(STOPPED)
  }

  /** Whether `trig` is still what automation `id` checks: not deleted, paused
   *  or given another trigger, its agent not archived. */
  private stillChecks(id: string, trig: WatchTrigger): boolean {
    const a = this.deps.store.get(id)
    return a !== null && !a.paused && this.core.archivedWhy(a) === null && isDeepStrictEqual(a.trigger, trig)
  }

  /** Ends every check whose definition is no longer its automation's and frees
   *  its place at once — even when the work can't be cancelled: the next check
   *  is another one. Called on every change of an automation or an agent. */
  dropStaleChecks(): void {
    for (const [id, { ctl, trig }] of this.checks) {
      if (this.stillChecks(id, trig)) continue
      this.checks.delete(id)
      ctl.abort(SUPERSEDED)
    }
  }

  /** One check, with its total deadline. It answers at the deadline whatever
   *  the work does; the automation's place in `checks` frees when the work
   *  itself ends — a read of a dead mount can't be cancelled, and must not
   *  pile up — or when its definition changes (dropStaleChecks). */
  private boundedCheck(id: string, trig: WatchTrigger): Promise<CheckResult> {
    const { check } = trig
    const ms = check.type === 'command' ? CHECK_COMMAND_DEADLINE_MS : FETCH_DEADLINE_MS
    const ctl = new AbortController()
    const ended = new Promise<never>((_, reject) => ctl.signal.addEventListener('abort', () => reject(ctl.signal.reason), { once: true }))
    this.checks.set(id, { ctl, trig })
    const timer = setTimeout(() => ctl.abort(new Error(`not finished in ${ms / 60_000} min`)), ms)
    const work = this.performCheck(check, ctl.signal).finally(() => {
      clearTimeout(timer)
      if (this.checks.get(id)?.ctl === ctl) this.checks.delete(id)
    })
    return Promise.race([ended, work])
  }

  /** False: the check decided nothing (the server stopped, or it is no
   *  longer what the automation checks — stillChecks) — its clock
   *  stays where it is. */
  private async runWatchCheck(aIn: Automation, trig: WatchTrigger): Promise<boolean> {
    let result: CheckResult
    let failure: string | null = null
    try {
      result = await this.boundedCheck(aIn.id, trig)
    } catch (err) {
      if (err === STOPPED || err === SUPERSEDED) return false
      const why = err instanceof Error ? err.message : String(err)
      failure = `the check failed: ${why}`
      result = { fingerprint: 'error:' + why, summary: failure }
    }
    const a = this.deps.store.get(aIn.id)
    if (!a || !this.stillChecks(a.id, trig)) return false
    // said in the history whatever runWhen makes of it, once while this
    // definition's checks repeat it
    if (failure !== null) {
      const last = this.deps.store.latestRun(a.id)
      if (a.lastCheckFailure !== failure || last?.status !== 'skipped' || last.reason !== failure) this.recordSkippedRun(a, failure)
    }
    const prevFingerprint = a.lastFingerprint
    const prevSummary = a.lastRun?.summary ?? '(no previous data)'

    let fires = false
    let reason = ''
    switch (trig.runWhen) {
      case 'changed':
        fires = prevFingerprint !== undefined && prevFingerprint !== result.fingerprint
        reason = 'changed'
        break
      case 'nonzero':
        fires = result.exitCode !== undefined && result.exitCode !== 0
        reason = `exit code ${result.exitCode ?? '?'}`
        break
      case 'zero':
        fires = result.exitCode !== undefined && result.exitCode === 0
        reason = `exit code ${result.exitCode ?? '?'}`
        break
      case 'matches':
        // Runtime guard: validateTrigger now rejects a bad pattern at creation,
        // but an automation persisted before that check could still hold one.
        // A throw here would abort the reschedule and busy-loop the check every
        // tick — degrade to "does not fire" and log instead.
        try {
          fires = trig.pattern !== undefined && result.matchedText !== undefined && new RegExp(trig.pattern).test(result.matchedText)
        } catch (err) {
          console.error('[watch] automation', a.id, 'has an invalid regex pattern', JSON.stringify(trig.pattern), '—', err instanceof Error ? err.message : err)
          fires = false
        }
        reason = `matches /${trig.pattern ?? ''}/`
        break
    }

    this.deps.store.update(a.id, { lastFingerprint: result.fingerprint, ...(failure !== null ? { lastCheckFailure: failure } : {}) })
    if (!fires) return true

    const watchBlock = `Watch ${a.name} fired: ${reason}\n\nPrevious: ${prevSummary}\nNow: ${result.summary}`.slice(0, WATCH_PROMPT_CAP)
    const promptOverride = `${a.prompt}\n\n---\n${watchBlock}`
    await this.executeRun(this.deps.store.get(a.id) ?? a, { promptOverride })
    return true
  }

  private async performCheck(check: WatchCheck, signal: AbortSignal): Promise<CheckResult> {
    if (check.type === 'path') {
      const st = await stat(check.path).catch(() => null)
      if (!st) return { fingerprint: 'missing', summary: 'the file does not exist' }
      return { fingerprint: `${st.mtimeMs}:${st.size}`, summary: `mtime=${st.mtimeMs} size=${st.size}` }
    }
    if (check.type === 'command') {
      const { stdout, code } = await this.execFn(check.command, check.cwd, signal)
      return {
        fingerprint: createHash('sha1').update(stdout).digest('hex'),
        summary: stdout.slice(0, 500),
        exitCode: code,
        matchedText: stdout,
      }
    }
    // a url an agent wrote goes through the address guard on EVERY fetch
    // (net-guard.ts); the owner's own urls are theirs to point anywhere
    const body =
      check.publicOnly === true
        ? (await this.guardedFetchFn(check.url, { method: check.method, headers: check.headers, signal })).body
        : await readCapped(await this.fetchFn(check.url, { method: check.method ?? 'GET', headers: check.headers, signal }), FETCH_MAX_BYTES)
    return { fingerprint: createHash('sha1').update(body).digest('hex'), summary: body.slice(0, 500), matchedText: body }
  }
}

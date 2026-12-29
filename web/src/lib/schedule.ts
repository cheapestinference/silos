// schedule.ts — the automation editor's "When it runs", as sentences.
// A saved trigger is PARSED into a draft the builder can
// show as one of six sentences — "Every day at 09:00", "Weekdays at 09:00",
// "Every week on Monday at 09:00", "Every 2 hours at minute :58 (between
// 00 and 22)", "Once, on 21 Oct at 06:30", or the raw cron expression —
// and serialized back into the trigger the server stores. Parsing never
// fails and never loses anything: what the presets can't say lands in
// 'custom' with the owner's expression verbatim.
//
// Plus the "next runs" of the preview line, read by the server's own parser
// and scheduler (server/src/cron.ts): the preview never says another time.
import { isValidCron, nextRun } from '../../../server/src/cron'
import type { CronTrigger, OnceTrigger } from './types'

export type ScheduleKind = 'daily' | 'weekdays' | 'weekly' | 'hourly' | 'once' | 'custom'

// ONE draft holds every sentence's values, so switching sentence keeps
// what was typed in the others (the time carries from "every day" to
// "weekdays" untouched).
export interface ScheduleDraft {
  kind: ScheduleKind
  time: string // "HH:MM" — daily, weekdays, weekly
  weekday: number // 0 (Sunday) … 6 — weekly
  everyHours: number // hourly: every N hours (1–23)
  minute: number // hourly: at minute :MM
  window: { from: number; to: number } | null // hourly: only between these hours
  onceDate: string // "YYYY-MM-DD" — local
  onceTime: string // "HH:MM" — local
  custom: string // the raw 5-field expression
  // the IANA zone a cron's wall clock is read in; '' = not set (the
  // server's own clock — what every automation saved before tz existed has)
  tz: string
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const pad = (n: number): string => String(n).padStart(2, '0')

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// a local "YYYY-MM-DD" + "HH:MM" one hour from now, on the minute
function inAnHour(nowMs: number): { date: string; time: string } {
  const d = new Date(nowMs + 3_600_000)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

export function defaultDraft(opts: { tz?: string; nowMs?: number } = {}): ScheduleDraft {
  const once = inAnHour(opts.nowMs ?? Date.now())
  return {
    kind: 'daily',
    time: '09:00',
    weekday: 1,
    everyHours: 2,
    minute: 0,
    window: null,
    onceDate: once.date,
    onceTime: once.time,
    custom: '0 9 * * *',
    tz: opts.tz ?? browserTimeZone(),
  }
}

const int = (s: string): number => Number.parseInt(s, 10)

// a 5-field cron → the sentence that says the same thing, or 'custom'
// carrying the expression untouched. Every match is range-checked: "70 9
// * * *" is not "every day at 09:70".
export function draftFromCron(expr: string, base: ScheduleDraft): ScheduleDraft {
  const e = expr.trim().replace(/\s+/g, ' ')
  const custom: ScheduleDraft = { ...base, kind: 'custom', custom: expr }
  const okM = (m: number) => m >= 0 && m <= 59
  const okH = (h: number) => h >= 0 && h <= 23

  let m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-7])$/.exec(e)
  if (m) {
    const mm = int(m[1]!)
    const hh = int(m[2]!)
    if (!okM(mm) || !okH(hh)) return custom
    const time = `${pad(hh)}:${pad(mm)}`
    const dow = m[3]!
    if (dow === '*') return { ...base, kind: 'daily', time }
    if (dow === '1-5') return { ...base, kind: 'weekdays', time }
    return { ...base, kind: 'weekly', time, weekday: int(dow) % 7 }
  }
  // every N hours: "58 * * * *" (N=1) · "0 */4 * * *"
  m = /^(\d{1,2}) \*(?:\/(\d{1,2}))? \* \* \*$/.exec(e)
  if (m) {
    const mm = int(m[1]!)
    const n = m[2] ? int(m[2]) : 1
    if (!okM(mm) || n < 1 || n > 23) return custom
    return { ...base, kind: 'hourly', minute: mm, everyHours: n, window: null }
  }
  // every N hours within a window: "58 0-22/2 * * *" · "0 8-18 * * *"
  m = /^(\d{1,2}) (\d{1,2})-(\d{1,2})(?:\/(\d{1,2}))? \* \* \*$/.exec(e)
  if (m) {
    const mm = int(m[1]!)
    const from = int(m[2]!)
    const to = int(m[3]!)
    const n = m[4] ? int(m[4]) : 1
    if (!okM(mm) || !okH(from) || !okH(to) || from > to || n < 1 || n > 23) return custom
    return { ...base, kind: 'hourly', minute: mm, everyHours: n, window: { from, to } }
  }
  return custom
}

function localParts(iso: string): { date: string; time: string } | null {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const d = new Date(ms)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

// a saved once/cron trigger → the draft the builder opens with. An
// existing cron keeps ITS tz (none = '' — the server's clock); only a new
// automation starts in the browser's zone (defaultDraft).
export function draftFromTrigger(t: OnceTrigger | CronTrigger, opts: { nowMs?: number } = {}): ScheduleDraft {
  const base = defaultDraft({ tz: t.kind === 'cron' ? (t.tz ?? '') : browserTimeZone(), nowMs: opts.nowMs })
  if (t.kind === 'once') {
    const p = localParts(t.at)
    return p ? { ...base, kind: 'once', onceDate: p.date, onceTime: p.time } : base
  }
  return draftFromCron(t.expr, base)
}

// the cron a sentence draft says (null for 'once')
export function cronOfDraft(d: ScheduleDraft): string | null {
  const [hh, mm] = d.time.split(':').map((x) => int(x))
  switch (d.kind) {
    case 'daily':
      return `${mm ?? 0} ${hh ?? 9} * * *`
    case 'weekdays':
      return `${mm ?? 0} ${hh ?? 9} * * 1-5`
    case 'weekly':
      return `${mm ?? 0} ${hh ?? 9} * * ${d.weekday}`
    case 'hourly': {
      const step = d.everyHours > 1 ? `/${d.everyHours}` : ''
      if (d.window) return `${d.minute} ${d.window.from}-${d.window.to}${step} * * *`
      return `${d.minute} *${step} * * *`
    }
    case 'custom':
      return d.custom.trim().replace(/\s+/g, ' ')
    case 'once':
      return null
  }
}

// the draft → the trigger to save. A once is an instant (the local date
// and time read in the browser's zone, as the input shows them).
export function triggerOfDraft(d: ScheduleDraft): OnceTrigger | CronTrigger {
  if (d.kind === 'once') {
    const ms = Date.parse(`${d.onceDate}T${d.onceTime}`)
    return { kind: 'once', at: Number.isNaN(ms) ? '' : new Date(ms).toISOString() }
  }
  const expr = cronOfDraft(d) ?? ''
  return d.tz ? { kind: 'cron', expr, tz: d.tz } : { kind: 'cron', expr }
}

// what's wrong with the draft, in words for under the field — null = fine
export function draftProblem(d: ScheduleDraft, nowMs: number = Date.now()): string | null {
  if (d.kind === 'once') {
    const ms = Date.parse(`${d.onceDate}T${d.onceTime}`)
    if (Number.isNaN(ms)) return 'Pick a date and a time.'
    if (ms <= nowMs) return 'That moment has already passed — pick one in the future.'
    return null
  }
  if (d.kind === 'hourly') {
    if (!Number.isInteger(d.everyHours) || d.everyHours < 1 || d.everyHours > 23) return 'Every 1 to 23 hours.'
    if (!Number.isInteger(d.minute) || d.minute < 0 || d.minute > 59) return 'The minute goes from 00 to 59.'
    if (d.window && d.window.from > d.window.to) return 'The window starts before it ends — e.g. between 08 and 20.'
  }
  if (d.kind !== 'custom' && !/^\d{1,2}:\d{2}$/.test(d.time)) return 'Pick a time.'
  if (d.kind === 'custom') {
    const expr = d.custom.trim()
    if (!expr) return 'Write a cron expression: minute hour day month weekday.'
    if (!isValidCron(expr)) return 'Not a cron expression the scheduler understands — five fields: minute hour day month weekday.'
  }
  if (d.tz && !isValidTimeZone(d.tz)) return `“${d.tz}” isn’t a time zone — use one like Europe/Madrid.`
  return null
}

// the next `count` instants a cron fires at, read in `tz`
export function nextRuns(expr: string, tz: string, afterMs: number, count = 3): number[] {
  if (!isValidCron(expr) || !isValidTimeZone(tz)) return []
  const out: number[] = []
  try {
    for (let t = afterMs; out.length < count;) out.push((t = nextRun(expr, new Date(t), tz).getTime()))
  } catch {
    /* no further run within the scheduler's horizon */
  }
  return out
}

// "Tue 21 Oct 06:30 · Wed 22 · Thu 23" — the first in full, the rest only
// as much as differs: the same time on another day says the day; another
// time on the same day says the time.
export function formatNextRuns(times: number[], tz: string): string {
  if (times.length === 0) return ''
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || undefined,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts = times.map((t) => {
    const o: Record<string, string> = {}
    for (const p of fmt.formatToParts(new Date(t))) o[p.type] = p.value
    return { wd: o.weekday!, day: o.day!, mon: o.month!, hm: `${o.hour}:${o.minute}` }
  })
  const first = parts[0]!
  const out = [`${first.wd} ${first.day} ${first.mon} ${first.hm}`]
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i]!
    const prev = parts[i - 1]!
    const sameDay = p.day === prev.day && p.mon === prev.mon
    if (sameDay) out.push(p.hm)
    else if (p.hm === first.hm) out.push(p.mon === first.mon ? `${p.wd} ${p.day}` : `${p.wd} ${p.day} ${p.mon}`)
    else out.push(`${p.wd} ${p.day} ${p.hm}`)
  }
  return out.join(' · ')
}

// every IANA zone the browser knows, for the zone field's suggestions
export function knownTimeZones(): string[] {
  try {
    const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
    return f ? f('timeZone') : []
  } catch {
    return []
  }
}

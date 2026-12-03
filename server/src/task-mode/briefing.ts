// task-mode/briefing.ts — the first words of a task-mode turn (task-view
// phase 3, «the wake briefing»). Two shapes, one voice:
//
//   wakeBriefing   Silos woke the owner for ONE task: «this turn is about
//                  plan#t4; don't switch tasks», why (each reason in plain
//                  words), the owner's new notes, and «acknowledge the latest
//                  note first and say how it changes your next action».
//   workBriefing   the owner pressed «Work on this»: the same scope, the task
//                  as it stands, its latest notes, and whatever wakes were
//                  waiting for this conversation.
//
// Plain text, capped (BRIEFING_MAX): it travels as the console's first
// prompt (one argv element) or as a headless turn's text. Over the cap the
// OLDEST notes give way first, and the briefing says how many it left out;
// the lines after the notes (where the task lives, the unattended line, the
// disposition) are never cut — they are how the turn must behave. Notes are the
// owner's and the agents' words, quoted as notes — never instructions above
// the task.
//
// The METHOD words are a silo's (catalogs.md «Conduct slots»): the wake's
// body after «This turn is unattended…» and the last line come from the
// unit in force for the agent (conduct/resolve.ts turnConduct — task-turn
// when Silos wakes it, tasks otherwise), passed in as `conduct`. Absent,
// they are Silos' own, read from task-mode.silo.json and plans.silo.json —
// the first line, the frames and the recipes stay the kernel's.
import { UNVERIFIED_OWNER, type TaskNote, type TaskSnap } from './evaluate.js'
import { builtinText } from '../conduct/catalog.js'
import type { TurnConduct } from '../conduct/resolve.js'

export const BRIEFING_MAX = 4000
const NOTE_MAX = 600

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
// a note signed "owner" that the owner did not write in Silos is an agent's:
// never «the owner» in a briefing
const who = (by: string, nameOf: (id: string) => string): string =>
  by === 'owner'
    ? 'the owner'
    : by === UNVERIFIED_OWNER
      ? 'an agent (signed «owner» — not written by the owner in Silos)'
      : by === 'agent' || by === ''
        ? 'an agent'
        : nameOf(by)
const noteLine = (n: TaskNote, nameOf: (id: string) => string): string =>
  `- ${who(n.by, nameOf)}${n.at ? ` (${n.at})` : ''}: ${clip(n.text.replace(/\s+/g, ' ').trim(), NOTE_MAX)}${n.readOutside && n.readOutside.length > 0 ? ` — written after reading the web (${n.readOutside.join(', ')})` : ''}`

function where(t: Pick<TaskSnap, 'file' | 'id'>): string {
  return t.file
    ? `The task lives in ${t.file} (task ${t.id}). Read the plan before you write, and read it back after.`
    : `Task ${t.id} — read its plan before you write, and read it back after.`
}

// The LAST line (R6 — the feed recognises a briefing by its FIRST): an agent
// bound to Task mode has the protocol (task-turn · disposition); one that is
// not is told the dispositions in so many words (tasks · disposition).
// Silos' own, read from their manifests.
export const DISPOSITION_BOUND = builtinText('task-turn', 'disposition')
export const DISPOSITION_UNBOUND = builtinText('tasks', 'disposition')
// Silos' own words for a turn about one task — what a composer says when
// no resolver is given
export const builtinTurn = (bound: boolean): TurnConduct =>
  bound ? { wake: builtinText('task-turn', 'wake'), disposition: DISPOSITION_BOUND } : { wake: null, disposition: DISPOSITION_UNBOUND }
const disposition = (bound: boolean | undefined, conduct: TurnConduct | undefined): string | null => (conduct ?? builtinTurn(bound !== false)).disposition

// The line of an UNATTENDED wake (spec B.3 piece 3), just before the
// disposition: nobody is there to answer inside the turn. `capMinutes` is the
// wall cap resolved for THAT turn (limits-store.ts) — null: none, and the
// line says no cut. An attended claim, «Work on this» and a heartbeat never
// carry it. The kernel's frame («This turn is unattended…: never wait for a
// person inside it.») is followed by the task-turn unit's `wake` text.
export function unattendedLine(capMinutes: number | null, wake: string | null = builtinText('task-turn', 'wake')): string {
  return `This turn is unattended${capMinutes === null ? '' : ` and is cut at ${capMinutes} minutes`}: never wait for a person inside it.${wake ? ` ${wake}` : ''}`
}

// `before` + the note lines + `after`: drop the oldest notes until it fits,
// in their place a line with how many; should the head alone still not fit
// (a title, the reasons), the head is clipped — `after` stays whole.
const droppedLine = (n: number): string => `- (${n} older note${n === 1 ? '' : 's'} not shown here — read ${n === 1 ? 'it' : 'them'} in the plan)`
function cap(before: string[], notes: string[], after: string[] = []): string {
  const join = (kept: string[]): string => [...before, ...kept, ...after].join('\n')
  let kept = notes
  for (let dropped = 1; join(kept).length > BRIEFING_MAX && dropped <= notes.length; dropped++) kept = [droppedLine(dropped), ...notes.slice(dropped)]
  const text = join(kept)
  if (text.length <= BRIEFING_MAX) return text
  const tail = ['', ...kept, ...after].join('\n')
  const room = BRIEFING_MAX - tail.length
  if (room < 2) return `${text.slice(0, BRIEFING_MAX - 1)}…`
  return `${before.join('\n').slice(0, room - 1)}…${tail}`
}

export function wakeBriefing(
  t: Pick<TaskSnap, 'ref' | 'title' | 'file' | 'id'> & { key?: string },
  reasons: ReadonlyArray<{ says: string }>,
  notes: readonly TaskNote[],
  nameOf: (id: string) => string = (id) => id,
  opts: { unattended?: { capMinutes: number | null }; conduct?: TurnConduct } = {},
): string {
  const conduct = opts.conduct ?? builtinTurn(true)
  const lines = [
    `Silos woke you for ONE task — this turn is about ${t.ref} «${t.title}». Don't switch tasks: your other tasks get turns of their own.`,
    `Why: ${[...new Set(reasons.map((r) => r.says))].join('; ')}.`,
  ]
  const after: string[] = []
  if (notes.length > 0) {
    lines.push('', 'New notes on it:')
    after.push('', 'Acknowledge the latest note first and say how it changes your next action.')
  }
  // what a task this turn creates must say it answers: the exact form the
  // server matches
  after.push(
    '',
    where(t),
    ...(t.key
      ? [`A task you create in this turn says "signal":"task:${t.key}" — that is this task's key in Silos, copied as it is; it is not a path on disk.`]
      : []),
    ...(opts.unattended ? [unattendedLine(opts.unattended.capMinutes, conduct.wake)] : []),
    ...(conduct.disposition ? [conduct.disposition] : []),
  )
  return cap(
    lines,
    notes.map((n) => noteLine(n, nameOf)),
    after,
  )
}

// claimBriefing — the answer to an agent's own claim:
// the same scope as the work briefing, in the agent's voice of the
// gesture («you claimed»), its latest notes, and who else worked it — the
// conversations of its thread outside this one, said by agent, title and
// how long ago they moved. `queued`: the wakes of a bound owner that were
// waiting for it (TaskModeEngine.claimWakes) — they reach it here; `bound`
// picks the last line (R6).
export function claimBriefing(
  t: Pick<TaskSnap, 'ref' | 'title' | 'file' | 'id' | 'notes'>,
  others: ReadonlyArray<{ says: string }>,
  opts: {
    linked: boolean
    tookOver: boolean
    queued?: ReadonlyArray<{ says: string; notes: readonly TaskNote[] }>
    bound?: boolean
    state?: string
    kept?: boolean
    conduct?: TurnConduct
  },
  nameOf: (id: string) => string = (id) => id,
): string {
  // the state the claim left (`kept`: the verb's keep held it — still waiting)
  const state = (opts.state ?? 'in_progress').replace(/_/g, ' ')
  const lines = [
    `You claimed ONE task — ${t.ref} «${t.title}». It ${opts.kept ? `stays ${state} (what it waits on is still open)` : `is ${state}`}${opts.linked ? ' and this conversation is linked to it' : ''}. Stay on it; your other tasks get turns of their own.`,
  ]
  if (others.length > 0) lines.push('', `${opts.tookOver ? 'You took it over from' : 'Also worked by'}: ${others.map((o) => o.says).join('; ')}.`)
  const queued = opts.queued ?? []
  if (queued.length > 0) lines.push('', `Waiting for you on it: ${[...new Set(queued.map((q) => q.says))].join('; ')}.`)
  const waiting = queued.flatMap((q) => q.notes)
  const latest = waiting.length > 0 ? waiting : t.notes.slice(-3)
  if (latest.length > 0) lines.push('', waiting.length > 0 ? 'New notes on it:' : 'Its latest notes:')
  const last = disposition(opts.bound, opts.conduct)
  return cap(
    lines,
    latest.map((n) => noteLine(n, nameOf)),
    ['', where(t), ...(last ? [last] : [])],
  )
}

export function workBriefing(
  t: Pick<TaskSnap, 'ref' | 'title' | 'file' | 'id' | 'state' | 'notes'>,
  queued: ReadonlyArray<{ says: string; notes: readonly TaskNote[] }>,
  nameOf: (id: string) => string = (id) => id,
  opts: { bound?: boolean; conduct?: TurnConduct } = {},
): string {
  const lines = [
    `The owner opened this conversation to work ONE task — ${t.ref} «${t.title}» (${t.state.replace('_', ' ')}). Stay on it; your other tasks get turns of their own.`,
  ]
  const waiting = queued.flatMap((q) => q.notes)
  if (queued.length > 0) lines.push(`Waiting for you on it: ${[...new Set(queued.map((q) => q.says))].join('; ')}.`)
  const latest = waiting.length > 0 ? waiting : t.notes.slice(-3)
  const after: string[] = []
  if (latest.length > 0) {
    lines.push('', waiting.length > 0 ? 'New notes on it:' : 'Its latest notes:')
    if (waiting.length > 0 || latest.some((n) => n.by === 'owner')) after.push('', 'Acknowledge the latest note first and say how it changes your next action.')
  }
  const last = disposition(opts.bound, opts.conduct)
  after.push('', where(t), ...(last ? [last] : []))
  return cap(
    lines,
    latest.map((n) => noteLine(n, nameOf)),
    after,
  )
}

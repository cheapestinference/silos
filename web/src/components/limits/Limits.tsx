// Limits.tsx — how much an agent may do without you, said and set at the
// place you look at (spec metodo-silos B.3 piece 9): Settings (your
// defaults), a project, an agent, a task, an automation. ONE shape
// everywhere: each limit says its value and where it comes from — «set
// here», «follows the project ›», «follows Builder ›», «follows your
// defaults ›» (each a door to that wider place) — and «change» opens three
// choices: follow the wider place (its value said before the click), no
// limit, or a number. Following is clearing: the place lets the value go.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../../store'
import { api } from '../../lib/api'
import { openAgentControl } from '../agent/doors'
import {
  UNIT_OF,
  keyAt,
  originWords,
  valueOfChoice,
  valueWords,
  type Choice,
  type LimitResolved,
  type LimitUnit,
  type LimitValue,
  type LimitsChain,
  type LimitsPlace,
  type LimitsRead,
  type PlaceKind,
  type ResolvedKey,
} from '../../lib/limits'

/** The place's read, and its writes (each answered with the new read). */
export interface LimitsHandle {
  read: LimitsRead | null
  error: string | null
  save: (key: ResolvedKey, value: LimitValue | null) => Promise<void>
}

export function useLimits(place: LimitsPlace | null, chain: LimitsChain): LimitsHandle {
  const [read, setRead] = useState<LimitsRead | null>(null)
  const [error, setError] = useState<string | null>(null)
  const q = JSON.stringify(chain)
  const on = place !== null
  useEffect(() => {
    if (!on) return
    let live = true
    // a page whose api lacks the limits (an older server's test double) draws none
    Promise.resolve(api.limits?.get?.(JSON.parse(q) as LimitsChain))
      .then((r) => {
        if (live && r) {
          setRead(r)
          setError(null)
        }
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      live = false
    }
  }, [q, on])
  const save = useCallback(
    async (key: ResolvedKey, value: LimitValue | null): Promise<void> => {
      if (!place) return
      // throws the server's words: the editor says them and stays open
      const r = await api.limits.set(place, { [keyAt(place.kind, key)]: value }, JSON.parse(q) as LimitsChain)
      setRead((cur) => ({ ...r, class: cur?.class ?? null }))
    },
    [place, q],
  )
  return { read, error, save }
}

/** Whose names a line says, and where its doors go. */
export interface LimitsAt {
  kind: PlaceKind
  agent?: { id: string; name: string } | null
  folder?: string | null
}

function OriginDoor({ r, at, testId }: { r: LimitResolved; at: LimitsAt; testId?: string }) {
  const changePage = useStore((s) => s.changePage)
  const o = originWords(r.from, at.kind, at.agent?.name)
  const open =
    o.door === 'settings'
      ? () => changePage({ kind: 'settings', tab: 'engines', section: 'unattended-turns' })
      : o.door === 'project' && at.folder
        ? () => changePage({ kind: 'project', folder: at.folder! })
        : o.door === 'agent' && at.agent
          ? () => openAgentControl(at.agent!.id)
          : null
  if (!open)
    return (
      <span data-testid={testId} data-from={r.from} className={o.words === 'set here' ? 'text-ink-2' : 'text-ink-3'}>
        {o.words}
      </span>
    )
  return (
    <button
      type="button"
      data-testid={testId}
      data-from={r.from}
      onClick={open}
      className="text-ink-3 underline-offset-2 hover:text-terracotta-strong hover:underline"
    >
      {o.words} ›
    </button>
  )
}

/** «Follow the project: 30 min» — what clearing returns to, before the click. */
function followWords(wider: LimitResolved, at: PlaceKind, agentName: string | undefined, key: ResolvedKey): string {
  const v = valueWords(wider.value, UNIT_OF[key])
  if (at === 'global') return `The default: ${v}`
  const o = originWords(wider.from, at, agentName).words
  const whom = o.startsWith('follows ') ? o.slice('follows '.length) : 'the wider place'
  return `Follow ${whom}: ${v}`
}

const unitAfter: Record<LimitUnit, string> = { minutes: 'min', starts: 'a day', usd: 'a day' }

/** The three choices of one limit. */
function Editor({
  k,
  r,
  wider,
  at,
  own,
  onSave,
  onDone,
  label,
}: {
  k: ResolvedKey
  r: LimitResolved
  wider: LimitResolved
  at: LimitsAt
  own: boolean
  label: string
  onSave: (v: LimitValue | null) => Promise<void>
  onDone: () => void
}) {
  const here = r.from === at.kind
  const [choice, setChoice] = useState<Choice>(!here ? 'follow' : r.value === 'none' ? 'none' : 'number')
  const [typed, setTyped] = useState(typeof r.value === 'number' ? String(r.value) : typeof wider.value === 'number' ? String(wider.value) : '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const unit = UNIT_OF[k]
  async function submit(): Promise<void> {
    const v = valueOfChoice(choice, typed)
    if (v === 'invalid') {
      setErr(unit === 'usd' ? 'Type a number of dollars.' : unit === 'starts' ? 'Type a whole number.' : 'Type a number of minutes.')
      return
    }
    setBusy(true)
    try {
      await onSave(v)
      onDone()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const seg = (c: Choice): string =>
    `limit-choice inline-flex items-center gap-1.5 px-3 py-1 text-[12px] transition-colors ${choice === c ? 'bg-terracotta-soft text-ink' : 'text-ink-2 hover:text-ink'}`
  const dot = (c: Choice): ReactNode => <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${choice === c ? 'bg-terracotta' : 'bg-line'}`} />
  return (
    <form
      className="limit-editor col-span-full mb-1 mt-1 flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onDone()
        }
      }}
    >
      <div
        role="radiogroup"
        aria-label={label}
        className="flex w-full flex-col divide-y divide-line overflow-hidden rounded-[10px] border border-line bg-canvas sm:w-fit sm:max-w-full sm:flex-row sm:divide-x sm:divide-y-0"
      >
        <button type="button" role="radio" aria-checked={choice === 'follow'} onClick={() => setChoice('follow')} className={seg('follow')}>
          {dot('follow')}
          {followWords(wider, at.kind, at.agent?.name, k)}
        </button>
        <button type="button" role="radio" aria-checked={choice === 'none'} onClick={() => setChoice('none')} className={seg('none')}>
          {dot('none')}No limit
        </button>
        <div
          role="radio"
          aria-checked={choice === 'number'}
          aria-label="A limit of its own here"
          className={`${seg('number')} cursor-text`}
          onClick={() => setChoice('number')}
        >
          {dot('number')}
          {unit === 'usd' ? <span aria-hidden="true">$</span> : unit === 'starts' ? <span>up to</span> : null}
          <input
            type="number"
            inputMode={unit === 'usd' ? 'decimal' : 'numeric'}
            min={1}
            step={unit === 'usd' ? 'any' : 1}
            value={typed}
            aria-label={`${label} — ${unit === 'minutes' ? 'minutes' : unit === 'usd' ? 'dollars a day' : 'starts a day'}`}
            onFocus={() => setChoice('number')}
            onChange={(e) => {
              setTyped(e.target.value)
              setChoice('number')
            }}
            className="w-14 rounded-md border border-line bg-canvas px-1.5 py-0 text-[12px] tabular-nums text-ink outline-none focus:border-terracotta"
          />
          <span>{unitAfter[unit]}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-terracotta-strong px-3 py-0.5 text-[12px] font-medium text-on-terracotta hover:opacity-90 disabled:opacity-60"
        >
          Save
        </button>
        <button type="button" onClick={onDone} className="text-[12px] text-ink-2 hover:text-terracotta-strong">
          Cancel
        </button>
        {choice === 'none' && own ? <span className="text-[11.5px] text-ink-3">Nothing stops its own work then but you.</span> : null}
        {err ? (
          <span role="alert" className="text-[12px] text-terracotta-strong">
            {err}
          </span>
        ) : null}
      </div>
    </form>
  )
}

/** One limit: its label, its value, where it comes from, «change». */
export function LimitRow({
  k,
  label,
  read,
  at,
  save,
  testId,
  own = false,
}: {
  k: ResolvedKey
  label: string
  read: LimitsRead
  at: LimitsAt
  save: LimitsHandle['save']
  testId: string
  own?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const r = read.resolved[k],
    wider = read.wider[k]
  return (
    <div className="contents" data-testid={testId}>
      <span className="mt-1 pt-px text-[12px] text-ink-2 sm:mt-0">{label}</span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[12.5px]">
        <span data-testid={`${testId}-value`} data-value={String(r.value)} className="font-medium tabular-nums text-ink">
          {valueWords(r.value, UNIT_OF[k])}
        </span>
        <OriginDoor r={r} at={at} testId={`${testId}-from`} />
        {editing ? null : (
          <span className="text-ink-2">
            <span aria-hidden="true" className="mr-2">
              ·
            </span>
            <button
              type="button"
              data-limit={k}
              onClick={() => setEditing(true)}
              aria-label={`Change — ${label}`}
              className="text-ink-2 hover:text-terracotta-strong"
            >
              change
            </button>
          </span>
        )}
      </span>
      {editing ? <Editor k={k} r={r} wider={wider} at={at} own={own} label={label} onSave={(v) => save(k, v)} onDone={() => setEditing(false)} /> : null}
    </div>
  )
}

/** The limits of a wide place (your defaults, a project, an agent), in
 *  three groups: how long one turn without you may run, by who asked for
 *  it — what the agent may start and spend on its own in a day — and how
 *  long a command its conversations leave running in the background may
 *  run (no value: the engine's own; the harness passes nothing then). */
export function LimitsTable({ handle, at, testId, groupClass = '' }: { handle: LimitsHandle; at: LimitsAt; testId: string; groupClass?: string }) {
  const { read, error, save } = handle
  if (!read)
    return error ? (
      <p role="alert" className="text-[12px] text-terracotta-strong">
        {error}
      </p>
    ) : (
      <p className="text-[12px] text-ink-3">Reading the limits…</p>
    )
  // a phone stacks each label over its value: the value line keeps its width
  const grid = 'grid grid-cols-1 items-baseline gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(7.5rem,auto)_1fr] sm:gap-y-1'
  const head = 'col-span-full mt-2 text-[12px] font-medium text-ink first:mt-0'
  return (
    <div className={`${grid} ${groupClass}`} data-testid={testId}>
      <p className={head}>Time limit of a turn without you</p>
      <LimitRow k="turnMinutesAsked" label="What you asked for" read={read} at={at} save={save} testId={`${testId}-asked`} />
      <LimitRow k="turnMinutesOwn" label="Its own initiative" read={read} at={at} save={save} testId={`${testId}-own`} own />
      <p className={head}>On its own initiative, each day</p>
      <LimitRow k="ownTurnsPerDay" label="Starts" read={read} at={at} save={save} testId={`${testId}-turns`} own />
      <LimitRow k="ownSpendPerDay" label="Spend" read={read} at={at} save={save} testId={`${testId}-spend`} own />
      <p className={head}>A command left running in the background</p>
      <LimitRow k="shellMinutes" label="May run for" read={read} at={at} save={save} testId={`${testId}-shell`} />
    </div>
  )
}

/** A task's or an automation's one time limit, as one line: which cap its
 *  turn runs under (asked or own), the value and where it comes from. */
export function TurnLimitLine({
  handle,
  at,
  lead,
  testId,
  stack = false,
}: {
  handle: LimitsHandle
  at: LimitsAt
  lead: (cls: 'asked' | 'own' | null) => string
  testId: string
  stack?: boolean
}) {
  const { read, save } = handle
  if (!read) return null
  // the class decides which cap the turn reads; unread, it is own (the server's rule)
  const k: ResolvedKey = read.class === 'asked' ? 'turnMinutesAsked' : 'turnMinutesOwn'
  return (
    <div
      className={`grid items-baseline gap-x-3 ${stack ? 'grid-cols-1 gap-y-0.5' : 'grid-cols-[auto_1fr] gap-y-1'}`}
      data-testid={testId}
      data-class={read.class ?? ''}
    >
      <LimitRow k={k} label={lead(read.class)} read={read} at={at} save={save} testId={`${testId}-turn`} own={read.class !== 'asked'} />
      <LimitRow k="shellMinutes" label="A background command may run for" read={read} at={at} save={save} testId={`${testId}-shell`} />
    </div>
  )
}

/** The project's quiet line, for the whole place: what is set here, said
 *  by name, and that the rest follows your defaults. */
export function placeSummary(read: LimitsRead, at: LimitsAt): string {
  const keys: ResolvedKey[] = ['turnMinutesAsked', 'turnMinutesOwn', 'ownTurnsPerDay', 'ownSpendPerDay', 'shellMinutes']
  const here = keys.filter((k) => read.resolved[k].from === at.kind)
  if (here.length === 0) return 'follows your defaults'
  const said = here
    .map((k) => {
      const v = read.resolved[k].value
      if (k === 'turnMinutesAsked') return `what you asked for: ${valueWords(v, 'minutes')}`
      if (k === 'turnMinutesOwn') return `its own initiative: ${valueWords(v, 'minutes')}`
      if (k === 'ownTurnsPerDay') return v === 'none' ? 'no limit on starts' : `${valueWords(v, 'starts')} starts a day`
      if (k === 'shellMinutes') return `a background command: ${valueWords(v, 'minutes')}`
      return v === 'none' ? 'no limit on spend' : `${valueWords(v, 'usd')} a day`
    })
    .join(', ')
  return here.length === keys.length ? said : `${said} — the rest follows your defaults`
}

// AutomationsList.tsx — the Automations page: which automations exist,
// whose, on what schedule, and what each one did last time — so a long list
// full of dead probes still says what each one does. One list, no Board
// lens: an automation is a standing
// thing, not a task moving through columns — on the Board every healthy one
// sat in "Done today" next to the ones that had failed.
//
// Read top to bottom:
//   Needs a look — only when something is off: an armed automation whose
//                  last run failed (said in plain words) or a run waiting
//                  for the owner's go. Terracotta is spent here and on the
//                  same word in its row, nowhere else.
//   per agent    — each automation in
//                  two lines: name (+ its state when not simply armed) and
//                  what its last run did — or why it failed, or, before its
//                  first run, the prompt's first sentence; at the right, in
//                  mono, the cadence and next / last in words a person
//                  plans with, and what it runs on when that is not its
//                  agent's default.
//   Ended · N    — at the bottom, folded: every `once` that has run and
//                  will not fire again (isEnded), whoever's it is, with
//                  one action to clear them all.
//
// The agent's heartbeat (heartbeat-<id>) is NOT enumerated here: its
// rhythm lives on the agent's Now (the control block's Heartbeat
// row), its runs on its own page — both doors in the page's beat row
// (AutomationsListPage BeatRow) and on that Now row.
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { CollapseIcon, CommandIcon, ExpandIcon } from '../lib/icons'
import { useStore } from '../store'
import { api } from '../lib/api'
import { MASTER_ID } from '../lib/constants'
import { heldByArchive } from '../lib/beat-home'
import { relTime } from '../lib/rel-time'
import { automationRunsOnLabel } from '../lib/runs-on'
import {
  argvLine,
  argvShort,
  commandOf,
  endedLabel,
  isEnded,
  isPaused,
  lastRunLine,
  needsALook,
  nextRunWhen,
  promptGist,
  triggerSummary,
} from '../lib/automations'
import { isBeatAutomation } from '../lib/automations-signal'
import type { AgentView, Automation } from '../lib/types'
import { Tile, TileGrid, PREVIEW_MAX } from './Tile'
import { UsageSpark, monthMeta } from './automation/AutomationUsage'
import { agentNameIn } from '../lib/agent-name'

function agentLabel(agents: readonly AgentView[], agentId: string): { name: string; emoji: string } {
  const a = agents.find((x) => x.id === agentId)
  if (!a) return { name: agentNameIn(agents, agentId), emoji: '❔' }
  return agentId === MASTER_ID ? { name: 'Anywhere', emoji: '✳' } : { name: a.name, emoji: a.emoji }
}

// the plain word after the name — only when the row is not simply armed.
// An ended once has none: it sits under «Ended», which says it once.
function stateWord(a: Automation, pending: boolean, live: boolean, archived: boolean): { word: string; alert: boolean } | null {
  if (archived && !live) return { word: 'archived', alert: false }
  if (pending) return { word: 'needs your approval', alert: true }
  if (live) return { word: 'running', alert: false }
  if (isPaused(a)) return { word: 'paused', alert: false }
  if (a.lastRun?.status === 'failed') return { word: 'failed', alert: true }
  if (a.approval) return { word: 'asks first', alert: false }
  return null
}

// "next tomorrow 06:30 · ran 8h ago" / "never ran" — nothing for an ended
// once: its outcome and day (endedLabel) already say when it ran
function whenLine(a: Automation, nowMs: number, done: boolean, archived: boolean): string {
  if (done) return ''
  // a once's trigger already says when; `next` would repeat it
  const next = a.paused || archived || a.trigger.kind === 'once' ? null : nextRunWhen(a, nowMs)
  const last = a.lastRun ? `ran ${relTime(Date.parse(a.lastRun.at), nowMs)}` : 'never ran'
  return [next ? `next ${next}` : null, last].filter(Boolean).join(' · ')
}

// `whose`: the agent named on the row — only where rows of several agents
// share one list (the Ended fold)
function Row({ automation, pending, nowMs, whose }: { automation: Automation; pending: boolean; nowMs: number; whose?: string }) {
  const openAutomation = useStore((s) => s.openAutomation)
  const providers = useStore((s) => s.providers)
  const catalog = useStore((s) => s.catalog)
  const live = useStore((s) => s.automationsLive[automation.id] !== undefined)
  const done = isEnded(automation, nowMs, live)
  const archived = useStore((s) => heldByArchive(s.agents, automation.agentId, automation.agentArchived))
  const state = done ? null : stateWord(automation, pending, live, archived)
  const did = lastRunLine(automation)
  // a command reads what it runs (paths by their last name), never a prompt
  // it may not even have; and it runs on no model — a terminal glyph stands
  // where the model would
  const command = commandOf(automation)
  const gist = did ? null : command ? argvShort(command.argv, 80) : promptGist(automation.prompt)
  // what it runs on, only when it is not its agent's default
  const on = command ? null : automationRunsOnLabel(automation.runsOn, providers, catalog)
  return (
    <li data-testid={`automation-row-${automation.id}`} className="border-b border-line/60 last:border-b-0">
      <button
        type="button"
        onClick={() => openAutomation(automation.id)}
        className="flex w-full flex-col items-start gap-1 px-1 py-2.5 text-left hover:bg-panel/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta sm:flex-row sm:gap-4"
      >
        <div className="w-full min-w-0 flex-1 sm:w-auto">
          <div className="flex items-baseline gap-2">
            <span className={`min-w-0 text-sm max-md:line-clamp-2 md:truncate ${done ? 'text-ink-2' : 'text-ink'}`}>{automation.name}</span>
            {whose ? <span className="shrink-0 text-xs text-ink-3">{whose}</span> : null}
            {state ? <span className={`shrink-0 text-xs ${state.alert ? 'text-terracotta-strong' : 'text-ink-2'}`}>{state.word}</span> : null}
          </div>
          {did ? (
            <p data-testid="automation-row-did" className="mt-0.5 max-w-[62ch] truncate text-xs leading-relaxed text-ink-2" title={did.text}>
              {did.text}
            </p>
          ) : gist ? (
            <p
              data-testid="automation-row-gist"
              className={`mt-0.5 max-w-[62ch] truncate text-xs leading-relaxed text-ink-3 ${command ? 'font-mono' : ''}`}
              title={command ? argvLine(command.argv) : automation.prompt}
            >
              {gist}
            </p>
          ) : null}
        </div>
        {/* its month: whole weeks as a spark, the tokens in quiet mono */}
        <div className="shrink-0 self-start sm:self-center">
          <UsageSpark automation={automation} nowMs={nowMs} />
        </div>
        <div className="shrink-0 font-mono text-[11px] leading-5 text-ink-2 tabular-nums sm:text-right">
          <div className="flex items-center gap-1.5 sm:justify-end">
            {command ? (
              <span title="Runs a command — no Claude" className="flex shrink-0">
                <CommandIcon size={12} role="img" aria-label="Runs a command" data-testid="automation-row-command" className="text-ink-3" />
              </span>
            ) : null}
            <span>
              {done ? endedLabel(automation) : triggerSummary(automation.trigger)}
              {on ? <span data-testid="automation-row-runs-on"> · on {on}</span> : null}
            </span>
          </div>
          <div>{whenLine(automation, nowMs, done, archived)}</div>
        </div>
      </button>
    </li>
  )
}

function Group({ agentId, standing, pendingIds, nowMs }: { agentId: string; standing: Automation[]; pendingIds: ReadonlySet<string>; nowMs: number }) {
  const agents = useStore((s) => s.agents)
  const { name, emoji } = agentLabel(agents, agentId)
  const paused = standing.filter((a) => a.paused).length
  return (
    <section data-testid={`automations-group-${agentId}`} className="mb-7">
      <header className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
        <h2 className="flex items-baseline gap-2 font-display text-base text-ink">
          <span aria-hidden="true">{emoji}</span>
          <span>{name}</span>
        </h2>
        <span className="font-mono text-[11px] text-ink-2 tabular-nums">
          {standing.length} {standing.length === 1 ? 'automation' : 'automations'}
          {paused > 0 ? ` · ${paused} paused` : ''}
        </span>
      </header>
      <ul>
        {standing.map((a) => (
          <Row key={a.id} automation={a} pending={pendingIds.has(a.id)} nowMs={nowMs} />
        ))}
      </ul>
    </section>
  )
}

// The once automations that have run, folded at the bottom of the list —
// whoever's they are. Closed by default: «Ended · N» says they exist, a
// tap shows them, «Clear ended» removes them in one go after a confirm that
// says what that does (the owner's DELETE moves each to the trash; «Undo»
// right after brings them back through the restore route; the conversations
// their runs started stay where they are).
function EndedFold({ ended, nowMs, named }: { ended: Automation[]; nowMs: number; named: boolean }) {
  const agents = useStore((s) => s.agents)
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  // what the last clear moved to the trash, for its «Undo»
  const [cleared, setCleared] = useState<string[]>([])
  const n = ended.length

  async function clearEnded(): Promise<void> {
    setClearing(true)
    setFailed(null)
    let left = 0
    try {
      const gone: string[] = []
      for (const a of ended) {
        try {
          await api.automations.delete(a.id)
          gone.push(a.id)
        } catch {
          left++
        }
      }
      setCleared(gone)
      await useStore.getState().loadAutomations()
    } finally {
      setClearing(false)
      setConfirming(false)
      if (left > 0) setFailed(`${left} could not be cleared — try again in a moment.`)
    }
  }

  async function undo(): Promise<void> {
    const ids = cleared
    setCleared([])
    let left = 0
    for (const id of ids) {
      try {
        await api.initiative.restore(id)
      } catch {
        left++
      }
    }
    await useStore.getState().loadAutomations()
    if (left > 0) setFailed(`${left} could not be brought back — they are in ~/.silos/trash/automations.`)
  }

  // what the last clear did, with its «Undo»: said even when the fold empties
  const said =
    cleared.length > 0 ? (
      <p role="status" data-testid="automations-ended-cleared" className="mt-1.5 px-1 text-xs text-ink-2">
        {`${cleared.length} ended ${cleared.length === 1 ? 'automation' : 'automations'} moved to the trash.`}
        <button type="button" onClick={() => void undo()} data-testid="automations-ended-undo" className="ml-2 text-terracotta-strong hover:underline">
          Undo
        </button>
      </p>
    ) : null
  const alert = failed ? (
    <p role="alert" className="mt-1.5 px-1 text-xs text-terracotta-strong">
      {failed}
    </p>
  ) : null
  if (n === 0)
    return said || alert ? (
      <div className="mb-7">
        {said}
        {alert}
      </div>
    ) : null

  return (
    <section data-testid="automations-ended" aria-label="Ended" className="mb-7">
      <header className="flex items-center justify-between gap-3 border-b border-line pb-1.5">
        <button
          type="button"
          aria-expanded={open}
          data-testid="automations-ended-toggle"
          onClick={() => setOpen((v) => !v)}
          className="group flex items-center gap-1.5 text-ink-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta"
        >
          {open ? (
            <CollapseIcon size={12} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-ink-2" />
          ) : (
            <ExpandIcon size={12} aria-hidden="true" className="shrink-0 text-ink-3 group-hover:text-ink-2" />
          )}
          <span className="font-display text-base">Ended</span>
          <span className="font-mono text-[11px] tabular-nums text-ink-3">· {n}</span>
        </button>
        {confirming ? null : (
          <button
            type="button"
            data-testid="automations-ended-clear"
            disabled={clearing}
            onClick={() => setConfirming(true)}
            className="text-xs text-ink-2 hover:text-terracotta-strong disabled:opacity-50"
          >
            {clearing ? 'Clearing…' : 'Clear ended'}
          </button>
        )}
      </header>
      {confirming ? (
        <div
          role="alertdialog"
          aria-label="Clear ended automations"
          data-testid="automations-ended-confirm"
          className="mt-2 flex flex-col gap-2 rounded-lg border border-terracotta/30 bg-terracotta-soft/40 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-xs leading-relaxed text-ink-2">
            Move {n === 1 ? 'this ended automation' : `these ${n} ended automations`} to the trash? You can undo it right after. The conversations{' '}
            {n === 1 ? 'it' : 'they'} ran stay.
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={clearing}
              onClick={() => void clearEnded()}
              data-testid="automations-ended-clear-confirm"
              className="rounded-full border border-terracotta/40 bg-terracotta-soft px-2.5 py-0.5 text-[11px] font-medium text-terracotta-strong hover:border-terracotta disabled:opacity-50"
            >
              {clearing ? 'Clearing…' : `Move ${n} to trash`}
            </button>
            <button
              type="button"
              disabled={clearing}
              onClick={() => setConfirming(false)}
              className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-ink-2 hover:border-ink-2 hover:text-ink disabled:opacity-50"
            >
              Keep
            </button>
          </div>
        </div>
      ) : null}
      {said}
      {alert}
      {open ? (
        <ul>
          {ended.map((a) => {
            const who = named ? agentLabel(agents, a.agentId) : null
            return <Row key={a.id} automation={a} pending={false} nowMs={nowMs} {...(who ? { whose: `${who.emoji} ${who.name}` } : {})} />
          })}
        </ul>
      ) : null}
    </section>
  )
}

// an agent's automations as a tile: how many, what is off, and the first
// few with when they run next — the door to that agent's list
function AgentTile({
  agentId,
  standing,
  pendingIds,
  liveIds,
  nowMs,
}: {
  agentId: string
  standing: Automation[]
  pendingIds: ReadonlySet<string>
  liveIds: Readonly<Record<string, string>>
  nowMs: number
}) {
  const agents = useStore((s) => s.agents)
  const changePage = useStore((s) => s.changePage)
  const { name, emoji } = agentLabel(agents, agentId)
  const paused = standing.filter((a) => a.paused).length
  const st = (a: Automation) => stateWord(a, pendingIds.has(a.id), liveIds[a.id] !== undefined, heldByArchive(agents, a.agentId, a.agentArchived))
  const off = standing.filter((a) => st(a)?.alert).length
  const counts = [
    `${standing.length} ${standing.length === 1 ? 'automation' : 'automations'}`,
    off > 0 ? `${off} need${off === 1 ? 's' : ''} a look` : null,
    paused > 0 ? `${paused} paused` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Tile
      testId={`automations-group-${agentId}`}
      name={counts}
      accent={off > 0}
      door="All"
      onOpen={() => changePage({ kind: 'automations', agent: agentId })}
      lead={
        <span className="flex items-center gap-2">
          <span aria-hidden="true">{emoji}</span>
          {name}
        </span>
      }
      lines={standing.map((a) => {
        const word = st(a)
        // its month beside when it runs next, only when it spent
        const when = a.paused ? 'paused' : (nextRunWhen(a, nowMs) ?? '')
        const month = monthMeta(a)
        return {
          key: a.id,
          text: (
            <>
              {a.name}
              {word ? <span className={word.alert ? 'text-terracotta-strong' : 'text-ink-2'}> · {word.word}</span> : null}
            </>
          ),
          meta: month ? (
            <>
              {when ? `${when} · ` : ''}
              <span title="tokens this month" className="text-ink-2">
                {month}
              </span>
            </>
          ) : (
            when
          ),
        }
      })}
      more={standing.length > PREVIEW_MAX ? `${standing.length - PREVIEW_MAX} more` : null}
    />
  )
}

// what the page leads with — only when something is off
function NeedsALook({ automations, pendingIds, nowMs }: { automations: readonly Automation[]; pendingIds: ReadonlySet<string>; nowMs: number }) {
  const agents = useStore((s) => s.agents)
  const openAutomation = useStore((s) => s.openAutomation)
  const items = needsALook(
    automations.filter((a) => !heldByArchive(agents, a.agentId, a.agentArchived)),
    pendingIds,
  )
  if (items.length === 0) return null
  return (
    <section
      aria-label="Needs a look"
      data-testid="automations-needs-a-look"
      className="mb-7 rounded-lg border border-terracotta/30 bg-terracotta-soft/40 px-3 pb-1 pt-2"
    >
      <h2 className="text-xs font-medium text-terracotta-strong">Needs a look</h2>
      <ul>
        {items.map(({ automation: a, text, at }) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => openAutomation(a.id)}
              className="flex w-full flex-col items-start gap-0.5 py-1.5 text-left text-sm hover:text-terracotta-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta sm:flex-row sm:items-baseline sm:gap-3"
            >
              <span className="min-w-0 max-w-full flex-1 max-sm:line-clamp-3 sm:truncate">
                <span className="text-ink">{a.name}</span>
                <span className="text-ink-2"> · {agentLabel(agents, a.agentId).name}</span>
                <span className="text-ink-2"> — {text}</span>
              </span>
              {at ? <span className="shrink-0 font-mono text-[11px] text-ink-2 tabular-nums">failed {relTime(Date.parse(at), nowMs)}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function AutomationsList({ automations, filter = null }: { automations: readonly Automation[]; filter?: ReactNode }) {
  const agents = useStore((s) => s.agents)
  const pending = useStore((s) => s.automationsPending)
  const nowTick = useStore((s) => s.nowTick)
  const pendingIds = useMemo(() => new Set(pending.map((r) => r.automationId)), [pending])
  const liveIds = useStore((s) => s.automationsLive)

  // beats out, HERE in the lens (one shared predicate, automations-signal.ts):
  // the server's GET /api/automations stays complete and honest.
  const visible = useMemo(() => automations.filter((a) => !isBeatAutomation(a)), [automations])

  // groups in the sidebar's agent order; an automation of an agent not in
  // the registry (archived) still shows, last, under its id.
  // the ended onces leave their agent's group for the one fold at the
  // bottom; an agent with nothing else standing has no group at all.
  const { groups, ended } = useMemo(() => {
    const order = new Map(agents.map((a, i) => [a.id, i]))
    const byAgent = new Map<string, Automation[]>()
    const ended: Automation[] = []
    for (const a of visible) {
      if (isEnded(a, nowTick, liveIds[a.id] !== undefined)) {
        ended.push(a)
        continue
      }
      byAgent.set(a.agentId, [...(byAgent.get(a.agentId) ?? []), a])
    }
    // the most recently ended first
    ended.sort((x, y) => Date.parse(y.lastRun?.at ?? '') - Date.parse(x.lastRun?.at ?? ''))
    return { groups: [...byAgent.entries()].sort(([x], [y]) => (order.get(x) ?? 1e9) - (order.get(y) ?? 1e9)), ended }
  }, [agents, visible, nowTick, liveIds])
  // ended rows name their agent unless the whole list is that one agent's
  const endedAgents = new Set(ended.map((a) => a.agentId))
  const named = endedAgents.size > 1 || groups.length > 1 || (groups.length === 1 && !endedAgents.has(groups[0]![0]))

  return (
    <div data-testid="automations-list" className="flex-1 overflow-y-auto">
      <div className={`mx-auto w-full px-4 py-5 ${groups.length > 1 ? 'max-w-5xl' : 'max-w-3xl'}`}>
        {filter}
        <NeedsALook automations={visible} pendingIds={pendingIds} nowMs={nowTick} />
        {/* one agent: its list. Several: a tile each (never
            lists stacked one under another) — the tile opens that agent's
            list, narrowed by its ?agent= chip */}
        {groups.length === 1 ? (
          groups.map(([agentId, standing]) => <Group key={agentId} agentId={agentId} standing={standing} pendingIds={pendingIds} nowMs={nowTick} />)
        ) : groups.length > 1 ? (
          <div className="mb-7">
            <TileGrid cols={2}>
              {groups.map(([agentId, standing]) => (
                <AgentTile key={agentId} agentId={agentId} standing={standing} pendingIds={pendingIds} liveIds={liveIds} nowMs={nowTick} />
              ))}
            </TileGrid>
          </div>
        ) : null}
        {/* stays mounted when emptied: its «Undo» outlives the clear */}
        <EndedFold ended={ended} nowMs={nowTick} named={named} />
      </div>
    </div>
  )
}

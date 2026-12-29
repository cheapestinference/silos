// EngineMoved — the strip a conversation shows when it ran on an engine its
// agent no longer runs on. The conversation stays where it is and still
// opens on the engine that wrote it; its one way out carries the work over:
// what was said is written out among the agent's files and the agent gets
// a task that names it, opened on the engine it runs on now (lib/handoff.ts).
// Same family as Chat's strips: a status line with one action.
import { useState } from 'react'
import { ArrowRightLeft } from 'lucide-react'
import { api } from '../lib/api'
import { useStore } from '../store'
import { defaultHarnessId, useHarness } from '../lib/harnesses'
import { base64Of, engineMoved, handoffFileName, handoffMarkdown, handoffTask } from '../lib/handoff'
import { refreshTasks } from '../hooks/useTasks'
import { STANDING_PLAN } from '../lib/tasks'
import { surfaceOfAgent } from '../lib/give'
import { OpeningLine, useTaskOpen } from './tasks/TaskMode'
import type { AgentView, SessionView } from '../lib/types'

export function EngineMovedStrip({ session, agent }: { session: SessionView; agent: AgentView }) {
  const was = useHarness(session.harness ?? defaultHarnessId())
  const now = useHarness(agent.framework ?? defaultHarnessId())
  const opener = useTaskOpen({ taskKey: '', name: agent.name, onDone: () => refreshTasks() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!agent.folder || !engineMoved(session.harness, agent.framework, defaultHarnessId())) return null

  async function carryOver(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      // the whole conversation, read now — not the window the pane holds
      const whole = await api.sessionDetail(session.folder, session.id)
      const text = handoffMarkdown({ title: whole.meta.title, agent: agent.name, engine: was.label, turns: whole.turns })
      const file = await api.context.upload(agent.id, 'agent', handoffFileName(session.id), base64Of(text))
      const task = handoffTask({ title: whole.meta.title, engine: was.label, file: file.path })
      const r = await api.tasksNew({ folder: agent.folder!, plan: STANDING_PLAN, title: task.title, owner: agent.id, details: task.details })
      refreshTasks()
      const fresh = useStore.getState().agents.find((a) => a.id === agent.id) ?? agent
      await opener.go(surfaceOfAgent(fresh), r.key)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="engine-moved" className="mx-4 mb-2 mt-2 shrink-0 rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-ink-2">
      <div className="flex items-center gap-2">
        <ArrowRightLeft size={13} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          This conversation ran on {was.label}; {agent.name} runs on {now.label} now.
        </span>
        <button type="button" onClick={() => void carryOver()} disabled={busy} className="shrink-0 text-terracotta-strong hover:underline disabled:opacity-50">
          {busy ? 'Carrying it over…' : `Continue on ${now.label} ›`}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-terracotta-strong">
          {error}
        </p>
      ) : null}
      <OpeningLine opener={opener} />
    </div>
  )
}

// WaitingDock.tsx — what this conversation waits on the owner for, when the
// context column is not on screen (below `lg`, or folded away): the question
// with its options, its agent's automation approvals, what the agent
// proposed here — and, first, why the conversation will not run or runs on
// something nobody chose. The column's OWN blocks, docked between the transcript and
// the composer — where the answer is given — and never beside the column:
// AgentPage mounts one or the other, so each thing has one place per width.
// A plan to approve is not here: its sheet closes the transcript right above
// and carries its own door (PlanProposal.tsx).
import { useStore } from '../store'
import type { AgentView } from '../lib/types'
import { AutomationApprovalsBlock, NeedsYou, ProposalsBlock, RunAlert } from './ContextColumn'

export function WaitingDock({ agent }: { agent: AgentView }) {
  const detail = useStore((s) => s.detail)
  const consoleShown = useStore((s) => s.consoleShown)
  const automations = useStore((s) => s.automations)
  const automationsPending = useStore((s) => s.automationsPending)
  // a new conversation has no detail yet: only what it would run on can wait
  const meta = detail?.meta
  const pending = detail?.context?.pending
  const key = meta ? `${meta.folder}/${meta.id}` : 'new'
  const approvals = !meta ? [] : automationsPending.filter((r) => automations.find((a) => a.id === r.automationId)?.agentId === meta.agentId)
  return (
    // `empty:hidden`: the proposals read themselves, so only the rendered
    // blocks know whether anything waits. The column's pills are sized for a
    // pointer; here they take a thumb.
    <section
      key={key}
      aria-label="Waiting for you"
      data-testid="waiting-dock"
      className="mx-auto mb-2 max-h-[45dvh] w-[calc(100%-2rem)] max-w-[46rem] shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-line bg-canvas empty:hidden [&>details:last-child]:border-b-0 [&_button.rounded-full]:px-3 [&_button.rounded-full]:py-1.5 [&_button.rounded-full]:text-xs"
    >
      <RunAlert agent={agent} className="w-full border-line px-3 py-3 [&:not(:last-child)]:border-b" />
      {/* in a console the question is answered in the engine's own dialog */}
      {meta && pending && consoleShown !== key ? <NeedsYou pending={pending} folder={meta.folder} id={meta.id} /> : null}
      {approvals.length > 0 ? <AutomationApprovalsBlock pending={approvals} automations={automations} /> : null}
      {meta ? <ProposalsBlock sessionId={meta.id} tick={meta.mtime} waitingOnly /> : null}
    </section>
  )
}

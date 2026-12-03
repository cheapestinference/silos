// OwnLimits.tsx — the agent's place of the limits on what happens without
// you (components/limits/Limits.tsx): how long one turn may run, by who
// asked for it, and what it may start and spend a day on its own
// initiative. A row of the control block on its Automations tab, beside
// the ladder they bound and the day's count they are measured against
// («Started N times today · max C ›», whose «Raise ›» opens the starts).
// Each value says where it comes from — set here, «follows the project ›»,
// «follows your defaults ›» — and following again is clearing it here.
import { useMemo } from 'react'
import type { AgentView } from '../../lib/types'
import { LimitsTable, useLimits } from '../limits/Limits'
import type { LimitsPlace } from '../../lib/limits'

export function OwnLimits({ agent, testId }: { agent: AgentView; testId: string }) {
  const place = useMemo<LimitsPlace>(() => ({ kind: 'agent', agent: agent.id }), [agent.id])
  const handle = useLimits(place, { agent: agent.id })
  return <LimitsTable handle={handle} testId={testId} at={{ kind: 'agent', agent: { id: agent.id, name: agent.name }, folder: agent.folder ?? null }} />
}

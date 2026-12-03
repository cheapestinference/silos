// AutomationLimit.tsx — an automation's place of the limits (Limits.tsx),
// on its page (/automation/:id, its one house), beside its daily ceiling:
// «At most N runs a day · Time limit per run: 30 min, follows Builder ›».
// A run of what you set up runs under the cap of what you asked for; a run
// of the agent's own recurring work or of a heartbeat, under its own
// initiative's — the line names which. A command's own stop («Stop it
// after N min») is its editor's: a run with no agent turn has no time
// limit here.
import { useMemo } from 'react'
import type { Automation, AgentView } from '../../lib/types'
import type { LimitsPlace } from '../../lib/limits'
import { TurnLimitLine, useLimits } from './Limits'
import { DEFAULT_MAX_RUNS_PER_DAY } from '../../../../server/src/automations-types'

export function AutomationLimit({ automation, agent }: { automation: Automation; agent: AgentView | undefined }) {
  const place = useMemo<LimitsPlace>(() => ({ kind: 'automation', automation: automation.id }), [automation.id])
  const handle = useLimits(place, { automation: automation.id, agent: automation.agentId })
  if (!handle.read) return null
  const max = automation.maxRunsPerDay ?? DEFAULT_MAX_RUNS_PER_DAY
  return (
    <section
      aria-label="Its limits"
      data-testid="automation-limits"
      className="flex shrink-0 flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-line px-4 py-2.5"
    >
      <p data-testid="automation-limits-max" className="text-[12.5px] text-ink-2">
        At most <span className="font-medium tabular-nums text-ink">{max}</span> runs a day
      </p>
      <TurnLimitLine
        handle={handle}
        testId="automation-limit"
        at={{ kind: 'automation', agent: agent ? { id: agent.id, name: agent.name } : null, folder: agent?.folder ?? null }}
        lead={(cls) => (cls === 'asked' ? 'Time limit per run' : 'Time limit per run — its own initiative')}
      />
    </section>
  )
}

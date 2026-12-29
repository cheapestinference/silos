// agent-name.ts — how an agent is named on screen, in play or not. The store
// lists only the agents in play (the overview), but a task, a message, a key
// or an old conversation can name an archived one: the overview answers their
// names apart (`archived`), and every surface that has only an id asks here.
// Never an id for an agent Silos still knows. An automation carries its
// agent's name in its own answer (automationAgentName).
import { ANYWHERE_LABEL, MASTER_ID } from './constants'
import type { AgentView, ArchivedAgentName, Automation } from './types'

type Named = Pick<AgentView, 'id' | 'name'>
let archived: ReadonlyMap<string, ArchivedAgentName> = new Map()

/** Set by the store beside `agents`, from the same overview answer. */
export function setArchivedAgents(list: readonly ArchivedAgentName[]): void {
  archived = new Map(list.map((a) => [a.id, a]))
}

/** The archived agent an id is, when it is one (one in play is not). */
export function archivedAgent(agents: readonly Named[], id: string): ArchivedAgentName | undefined {
  return agents.some((a) => a.id === id) ? undefined : archived.get(id)
}

/** The agent's name, or undefined when the id is no agent Silos knows. */
export function knownAgentName(agents: readonly Named[], id: string | null | undefined): string | undefined {
  return id ? (agents.find((a) => a.id === id)?.name ?? archived.get(id)?.name) : undefined
}

/** The agent's name, or the id itself (a person, a removed agent). */
export function agentNameIn(agents: readonly Named[], id: string): string {
  return knownAgentName(agents, id) ?? id
}

/** Whose an automation is: the roster's name (a rename shows at once), else
 *  the one its own answer carries. */
export function automationAgentName(a: Pick<Automation, 'agentId' | 'agentName'>, agents: readonly Named[]): string {
  if (a.agentId === MASTER_ID) return ANYWHERE_LABEL
  return knownAgentName(agents, a.agentId) ?? a.agentName ?? a.agentId
}

// store/selectors.ts — pure reads over the store's state. Re-exported from
// ../store.ts.
import type { AgentView, SessionView } from '../lib/types'
import type { State } from './state'
import type { ChatTurnState, QueueItem } from './types'

// the overview's view of a session (its sidebar row): title, folder, cwd —
// known BEFORE the transcript fetch. Opening a known conversation must never
// show anything it isn't: the header and the subtitle read
// this while `detail` is still null, and only the transcript shows a loader.
export function sessionViewOf(agents: readonly AgentView[], sel: { folder: string; id: string } | null): SessionView | null {
  if (!sel) return null
  for (const a of agents) {
    const s = a.sessions.find((x) => x.folder === sel.folder && x.id === sel.id)
    if (s) return s
  }
  return null
}

// the composer draft's key (State.drafts): the open conversation, or the
// agent's new chat.
export function draftKeyOf(sel: { folder: string; id: string } | null, agentId: string | null): string {
  return sel ? `${sel.folder}/${sel.id}` : `new:${agentId ?? ''}`
}

// WHAT IS OPEN, as an identity: the conversation, or this one new chat.
// Unlike draftKeyOf it tells two new chats of the same agent apart
// (newChatSeq moves whenever the open conversation changes), so a result that
// lands late can tell the new chat it was sent from from one opened since.
export type ViewState = Pick<State, 'selected' | 'selectedAgentId' | 'newChatSeq'>
export function viewKeyOf(s: ViewState): string {
  const key = draftKeyOf(s.selected, s.selectedAgentId)
  return s.selected ? key : `${key}#${s.newChatSeq}`
}

// does this turn belong to what is open? THE guard for every late result: only
// then may it move or change the open conversation. A turn whose conversation
// is not known yet is found by the view it was sent from.
export function turnInView(turn: Pick<ChatTurnState, 'agentId' | 'sessionKey' | 'target'>, s: ViewState): boolean {
  const target = turn.sessionKey ?? turn.target
  return target ? target === viewKeyOf(s) : turn.agentId === s.selectedAgentId
}

// the !command output that belongs to what is open
export function execOutHere(s: ViewState & Pick<State, 'execOuts'>): State['execOuts'][string] | null {
  return s.execOuts[viewKeyOf(s)] ?? null
}

// is this queued message for what is open?
export function queuedInView(item: QueueItem, s: ViewState): boolean {
  if (item.agentId !== s.selectedAgentId) return false
  if (item.session === null && item.target !== undefined) return item.target === viewKeyOf(s)
  return draftKeyOf(item.session, item.agentId) === draftKeyOf(s.selected, s.selectedAgentId)
}

// the messages queued for what is open, each with its index in the real queue
// (removeFromQueue takes that one)
export function queuedHere(s: ViewState & Pick<State, 'queue'>): { item: QueueItem; i: number }[] {
  return s.queue.map((item, i) => ({ item, i })).filter(({ item }) => queuedInView(item, s))
}

// is the streaming turn's conversation ON SCREEN?
// The global Esc cancels a turn only then: the agent page of the turn's
// agent, with the conversation view mounted (a selected conversation, or
// the new chat), and the selected conversation IS the turn's one (a new
// chat's turn has no sessionKey until chat-init).
export function turnOnScreen(s: Pick<State, 'active' | 'page' | 'newChatOpen'> & ViewState): boolean {
  const a = s.active
  if (!a || a.status !== 'streaming') return false
  if (s.page && s.page.kind !== 'agent') return false
  if (s.selected) return a.sessionKey === `${s.selected.folder}/${s.selected.id}`
  // no page yet: AgentPage's cold-start fallback IS the chat (Chat.tsx)
  if (s.page === null) return true
  return s.newChatOpen && !a.sessionKey && a.agentId === s.page.id && turnInView(a, s)
}

// task-brief.ts — a turn Silos wrote to put a conversation on ONE task
// (server/src/task-mode/briefing.ts: workBriefing, wakeBriefing). Its role
// in the transcript is 'user', but the owner did not type it: the
// transcript draws it as a note that names the task, the whole text folded
// under it. Recognised by its FIRST line, the way the server's own feed
// does (task-mode/feed.ts) — pure.
import { stripAgentContext } from './agent-context'

export interface TaskBrief {
  kind: 'work' | 'wake'
  ref: string
  title: string
  text: string
}

const WORK = /^The owner opened this conversation to work ONE task — (\S+) «([\s\S]+?)» \(/
const WAKE = /^Silos woke you for ONE task — this turn is about (\S+) «([\s\S]+?)»\. /

export function taskBriefOf(raw: string): TaskBrief | null {
  const text = stripAgentContext(raw).trimStart()
  const work = WORK.exec(text)
  const m = work ?? WAKE.exec(text)
  if (!m) return null
  return { kind: work ? 'work' : 'wake', ref: m[1]!, title: m[2]!, text }
}

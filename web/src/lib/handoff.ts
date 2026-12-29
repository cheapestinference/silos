// handoff.ts — carrying a conversation over to the engine its agent runs
// on NOW. An engine's transcript is its own (one a file per session,
// another a database): nothing is converted. Silos writes what was said as
// one markdown file among the agent's own files, and the agent — on its
// new engine — gets a task that names it. Pure; components/EngineMoved.tsx
// calls.
import type { Turn } from './types'

/** The engine a conversation ran on is not the one its agent runs on now. */
export function engineMoved(sessionHarness: string | undefined, agentHarness: string | undefined, fallback: string): boolean {
  return (sessionHarness ?? fallback) !== (agentHarness ?? fallback)
}

export const handoffFileName = (sessionId: string): string => `handoff-${sessionId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) || 'conversation'}.md`

// what a tool result or a long paste adds is weight, not the thread: the
// words are kept whole up to this, then cut and said so
const TURN_MAX = 6000

/** What was said, in order: the owner's words, the agent's, the tools it
 *  used by name (never their output), other agents' messages as theirs.
 *  Markers (compaction, receipts, notices) carry no words and are left out. */
export function handoffMarkdown(input: { title: string; agent: string; engine: string; turns: readonly Turn[] }): string {
  const out: string[] = [
    `# ${input.title.trim() || 'A conversation'}`,
    '',
    `What ${input.agent} and its owner said in an earlier conversation on ${input.engine}, written out by Silos so the work can go on in a new one. Tool output is not here — the files are where that work left them.`,
  ]
  for (const t of input.turns) {
    if (t.compact || t.synthetic || t.durationMs !== undefined) continue
    const text = t.text.trim()
    const tools = t.role === 'assistant' ? [...new Set(t.toolUses?.map((u) => u.name) ?? t.tools)] : []
    if (text === '' && tools.length === 0) continue
    const who = t.interSession ? `Message from ${t.interSession.from}` : t.role === 'user' ? 'Owner' : input.agent
    out.push('', `## ${who}${t.ts ? ` · ${t.ts}` : ''}`, '')
    if (text !== '')
      out.push(text.length > TURN_MAX ? `${text.slice(0, TURN_MAX)}\n\n[cut here — ${text.length - TURN_MAX} more characters in the original]` : text)
    if (tools.length > 0) out.push('', `_Tools used: ${tools.join(', ')}_`)
  }
  return out.join('\n') + '\n'
}

/** The task that carries the work over: its title names the conversation,
 *  its details say where the words are and what to do with them. */
export function handoffTask(input: { title: string; engine: string; file: string }): { title: string; details: string } {
  const title = `Continue «${(input.title.trim() || 'an earlier conversation').slice(0, 200)}»`
  return {
    title,
    details: `This work started in an earlier conversation of yours on ${input.engine}. What was said there is in ${input.file}: read its end first (the last request and where you had got to), check what is on disk, then carry on from there. Ask before redoing something that file says was finished.`,
  }
}

/** UTF-8 text as the base64 an upload takes. */
export function base64Of(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

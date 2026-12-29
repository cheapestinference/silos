import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { taskBriefOf } from '../src/lib/task-brief'

// the first lines are the server's (task-mode/briefing.ts): read from its
// source, so a reworded briefing fails here instead of silently drawing
// as the owner's bubble again
const src = readFileSync(join(__dirname, '..', '..', 'server', 'src', 'task-mode', 'briefing.ts'), 'utf8')
const lineOf = (start: string): string => {
  const m = new RegExp('`(' + start + '[^`]*)`').exec(src)
  if (!m) throw new Error(`briefing.ts no longer has a line starting «${start}»`)
  return m[1]!
    .replace('${t.ref}', 'shop#t3')
    .replace('${t.title}', 'Fix the «cart» total')
    .replace(/\$\{t\.state[^}]*\}/, 'in progress')
}

describe('taskBriefOf', () => {
  it('reads the task out of the turn that opens a conversation on it', () => {
    const text = `${lineOf('The owner opened this conversation')}\n\nThe task lives in /home/user/shop/plans/tasks.plan.json.`
    expect(taskBriefOf(text)).toEqual({ kind: 'work', ref: 'shop#t3', title: 'Fix the «cart» total', text })
  })
  it('reads it out of a wake, behind the context prelude too', () => {
    const text = lineOf('Silos woke you for ONE task')
    expect(taskBriefOf(`[silos-context]\nagent: builder\n[/silos-context]\n${text}`)).toMatchObject({
      kind: 'wake',
      ref: 'shop#t3',
      title: 'Fix the «cart» total',
    })
  })
  it('leaves what the owner typed alone, a quote of a briefing included', () => {
    expect(taskBriefOf('fix the cart total')).toBeNull()
    expect(taskBriefOf(`why did it say "${lineOf('Silos woke you for ONE task')}"?`)).toBeNull()
  })
})

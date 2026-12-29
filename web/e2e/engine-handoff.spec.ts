// engine-handoff.spec.ts — a conversation that ran on an engine its agent
// no longer runs on is carried over: what was said is written out among the
// agent's files, and the agent gets a task that names it, opened on the
// engine it runs on now. Nothing of the old engine's is converted or touched.
import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startServer, openConsole, cleanupTempDirs, type E2EServer, shotsDir } from './helpers'

const SHOTS = process.env.SILOS_SHOTS ? shotsDir('engine-handoff') : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

let srv: E2EServer & { stubLog?: string }
test.beforeAll(async () => {
  srv = await startServer({ stubClaude: true, tasks: true })
})
test.afterAll(async () => {
  await srv.stop()
  cleanupTempDirs()
})
test.use({ viewport: { width: 1440, height: 900 } })

const AT = '2026-11-03T11:00:00.000Z'
const line = (o: unknown): string => JSON.stringify(o)

test('a conversation of another engine is carried over as a file and a task, opened on the agent’s engine', async ({ page, request }) => {
  const agents = (await (await request.get(`${srv.url}/api/agents?token=${srv.token}`)).json()) as
    { agents?: { id: string; folder: string | null }[] } | { id: string; folder: string | null }[]
  const folder = (Array.isArray(agents) ? agents : (agents.agents ?? [])).find((a) => a.id === 'e2e')!.folder!
  // a session as the other engine writes it (its own store, its own format)
  const dir = join(srv.home, '.pi', 'agent', 'sessions', `--${folder.replace(/[^a-zA-Z0-9]/g, '-')}--`)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, '2026-11-03T11-00-00-000Z_0b5e9c1a.jsonl')
  writeFileSync(
    file,
    [
      line({ type: 'session', version: 3, id: '0b5e9c1a', timestamp: AT, cwd: folder }),
      line({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: AT,
        message: { role: 'user', content: [{ type: 'text', text: 'rename the feed route to /atom.xml' }] },
      }),
      line({
        type: 'message',
        id: 'a1',
        parentId: 'u1',
        timestamp: AT,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Renamed in the router; the redirect from /rss.xml is still to do.' }],
          provider: 'example',
          model: 'model-1',
          stopReason: 'stop',
          usage: { input: 1, output: 1 },
        },
      }),
    ].join('\n') + '\n',
  )
  const before = statSync(file).mtimeMs

  await page.addInitScript(() => {
    try {
      localStorage.setItem('silos.chatMode', 'chat')
    } catch {
      /* ignore */
    }
  })
  await page.goto(`${srv.url}/?token=${srv.token}`)
  await openConsole(page)
  const row = page
    .locator('aside')
    .first()
    .getByText(/rename the feed route/)
    .first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.click()
  const strip = page.getByTestId('engine-moved')
  await expect(strip).toBeVisible()
  if (SHOTS) {
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(SHOTS, 'moved.png') })
  }
  await strip.getByRole('button').click()

  // the words, written out among the agent's own files
  const written = join(folder, 'context', 'e2e', 'handoff-pi0b5e9c1a.md')
  await expect.poll(() => existsSync(written), { timeout: 15_000 }).toBe(true)
  const md = readFileSync(written, 'utf8')
  expect(md).toContain('rename the feed route to /atom.xml')
  expect(md).toContain('the redirect from /rss.xml is still to do')
  // a task of the agent that names that file
  const planFile = join(folder, 'plans', 'tasks.plan.json')
  const carried = (): { title: string; owner: string; notes?: { text: string }[] } | undefined =>
    (existsSync(planFile)
      ? (JSON.parse(readFileSync(planFile, 'utf8')) as { tasks: { title: string; owner: string; notes?: { text: string }[] }[] }).tasks
      : []
    ).find((t) => t.title.startsWith('Continue «'))
  await expect.poll(() => carried() !== undefined, { timeout: 15_000 }).toBe(true)
  const task = carried()
  expect(task?.owner).toBe('e2e')
  expect(task?.notes?.[0]?.text).toContain(written)
  // opened on the engine the agent runs on now, briefed with that task
  // (the stub engine is launched in the agent's folder, and the pane moves to the new conversation)
  await expect
    .poll(
      () =>
        (srv.stubLog && existsSync(srv.stubLog)
          ? readFileSync(srv.stubLog, 'utf8')
              .trim()
              .split('\n')
              .filter(Boolean)
              .map((l) => (JSON.parse(l) as { cwd: string }).cwd)
          : []
        ).includes(folder),
      { timeout: 30_000 },
    )
    .toBe(true)
  await expect(page).toHaveURL(/\/agent\/e2e\/c\/[^/]+\/(?!pi_)[0-9a-f-]{36}$/, { timeout: 30_000 })
  await expect(page.getByTestId('engine-moved')).toHaveCount(0)
  if (SHOTS) {
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(SHOTS, 'carried.png') })
  }
  // the old engine's session is as it was
  expect(statSync(file).mtimeMs).toBe(before)
})

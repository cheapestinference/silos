// first-run.spec.ts — a new agent without decisions, end to end:
// a FRESH install (no agent of its own, no
// session) on a stub claude with HOME and TMPDIR isolated — no real claude,
// no real account. In fewer than three screens: Welcome opens on its
// project (a new one, named like the agent until named), then asks who you
// want working for you (a name, how it works, what it takes care of), «Create» lands on the agent's page where it reads its mission
// (one attended chat turn on the stub) and its answer comes back as a card;
// then «What should Ana do first?» and «Give to Ana».
// Evidence screenshots under web/test-results/shots/first-run/ when SILOS_SHOTS=1.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { startServer, cleanupTempDirs, type E2EServer, shotsDir, STUB_AUTH_STATUS } from './helpers'

const SHOTS = process.env.SILOS_SHOTS ? shotsDir('first-run') : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

let srv: E2EServer & { home?: string }

test.beforeAll(async () => {
  srv = await startServer({ fresh: true, stubClaude: true, taskMode: false })
})
test.afterAll(async () => {
  await srv.stop()
  cleanupTempDirs()
})
test.use({ viewport: { width: 1280, height: 860 } })

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(SHOTS, name) })
}

test('name + mission + Give in fewer than three screens — no commands, no decisions', async ({ page }) => {
  // screen 1: Welcome
  await page.goto(`${srv.url}/?token=${srv.token}`)
  const welcome = page.getByTestId('welcome')
  await expect(welcome).toBeVisible()
  // beside the apps the agent's question is one line; the tour is one click behind it
  await welcome.getByTestId('welcome-give').click()
  await expect(welcome.getByTestId('welcome-ask')).toBeVisible()
  await welcome.getByRole('button', { name: 'Set it up yourself' }).click()
  await expect(welcome.getByTestId('tour-project')).toBeVisible()
  await expect(welcome).not.toContainText(/cp -r|claude plugin install|npm /)
  // the machine never signed in to Claude (an isolated HOME): the first step
  // asks nothing of it; «Runs on» offers Claude's own sign-in — without
  // holding Welcome
  await expect(welcome.getByRole('button', { name: 'Sign in to Claude ›' })).toHaveCount(0)
  const rail = welcome.getByRole('list', { name: 'Setup' })
  await rail.getByRole('button', { name: /Runs on/ }).click()
  await expect(welcome.getByRole('button', { name: 'Sign in to Claude ›' })).toBeVisible()
  await rail.getByRole('button', { name: /Who/ }).click()
  await welcome.getByLabel('Name', { exact: true }).fill('Ana')
  // how it works is asked: on its own, it reads its mission now
  await welcome.getByRole('radio', { name: /Also on its own/ }).check()
  await welcome.getByLabel('What will Ana take care of?').fill('Keep the books tidy, every month.\nNever: pay anything')
  await shot(page, 'who.png')
  // its project, the first step: a new one named like the agent, by default
  await rail.getByRole('button', { name: /Project/ }).click()
  await expect(welcome.getByLabel('The new project’s name')).toHaveValue('Ana')
  await shot(page, 'project.png')
  await welcome.getByRole('button', { name: 'Create' }).click()

  // screen 2: its page — the proof of life, then the card as it answered
  const meeting = page.getByTestId('first-meeting')
  await expect(meeting).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('first-reading')).toHaveText('Ana is reading its mission…')
  await shot(page, 'reading.png')
  const card = page.getByTestId('first-card')
  await expect(card).toContainText("I'll look after: the books, every month.", { timeout: 30_000 })
  await expect(page.getByTestId('first-control')).toHaveText(/^Every Monday at 09:\d\d ›$/)
  await expect(page.getByTestId('first-instead')).toHaveText('Make it a task instead')
  await shot(page, 'card.png')
  // its folder was derived and made under the (isolated) home
  expect(srv.home && existsSync(join(srv.home, 'Silos', 'ana'))).toBe(true)

  // still screen 2: what first — Give, On its own
  await page.getByTestId('first-right').click()
  const give = meeting.getByTestId('new-task-dialog')
  await expect(give.getByLabel('What to do')).toHaveAttribute('placeholder', 'What should Ana do first?')
  await give.getByLabel('What to do').fill('Reconcile October')
  await expect(give.getByTestId('give-primary')).toHaveText('Give to Ana')
  await shot(page, 'give.png')
  await give.getByTestId('give-primary').click()
  await expect(meeting.getByTestId('give-given')).toContainText('Given to Ana: Reconcile October', { timeout: 15_000 })
  await shot(page, 'given.png')
})

// the one question: a signed-in machine, one sentence, Start — the agent is
// made with every default and the sentence is its first conversation
test('one sentence and Start: an agent of its own, fenced to a new project, working on it', async ({ page }) => {
  const own: E2EServer & { home?: string } = await startServer({ fresh: true, stubClaude: true, taskMode: false })
  try {
    mkdirSync(join(own.home!, '.claude'), { recursive: true })
    writeFileSync(
      join(own.home!, '.claude', STUB_AUTH_STATUS),
      JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'owner@e2e.test', subscriptionType: 'pro' }),
    )
    await page.goto(`${own.url}/?token=${own.token}`)
    await page.getByTestId('welcome-give').click()
    const ask = page.getByTestId('welcome-ask')
    await expect(ask).toBeVisible()
    await expect(ask.getByTestId('welcome-ask-signin')).toHaveCount(0)
    await shot(page, 'ask.png')
    await ask.getByLabel('What do you want done?').fill('Tidy the README of this project')
    await ask.getByRole('button', { name: 'Start' }).click()
    // it lands in the conversation opened on that sentence, its first task
    await expect(page.getByTestId('welcome')).toHaveCount(0, { timeout: 15_000 })
    await expect(page.getByTestId('first-meeting')).toHaveCount(0)
    await expect.poll(async () => page.url(), { timeout: 30_000 }).toMatch(/assistant/)
    await page.waitForTimeout(1500)
    await shot(page, 'ask-sent.png')
    expect(existsSync(join(own.home!, 'Silos', 'assistant'))).toBe(true)
    const agents = (await (await page.request.get(`${own.url}/api/agents`, { headers: { 'x-token': own.token } })).json()) as
      { id: string; folder: string }[] | { agents: { id: string; folder: string }[] }
    const list = Array.isArray(agents) ? agents : agents.agents
    expect(list.some((a) => a.id === 'assistant')).toBe(true)
    // the sentence is a task of its project's list, owned by it
    const plan = JSON.parse(readFileSync(join(own.home!, 'Silos', 'assistant', 'plans', 'tasks.plan.json'), 'utf8')) as {
      tasks: { title: string; owner: string }[]
    }
    expect(plan.tasks.map((t) => [t.title, t.owner])).toEqual([['Tidy the README of this project', 'assistant']])
  } finally {
    await own.stop()
  }
})

// a machine that already worked with its engine: the folders it worked in
// are offered, and one button makes a project of each — their conversations
// are then that agent's, read where they are
test('folders already worked in: one button makes a project of each, with its conversations', async ({ page }) => {
  const own: E2EServer & { home?: string } = await startServer({ fresh: true, stubClaude: true, taskMode: false })
  try {
    mkdirSync(join(own.home!, '.claude'), { recursive: true })
    writeFileSync(
      join(own.home!, '.claude', STUB_AUTH_STATUS),
      JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'owner@e2e.test', subscriptionType: 'pro' }),
    )
    const shop = join(own.home!, 'code', 'shop')
    const blog = join(own.home!, 'code', 'blog')
    for (const [folder, id, said] of [
      [shop, 'w1', 'add the checkout page'],
      [shop, 'w2', 'fix the cart total'],
      [blog, 'w3', 'draft the launch post'],
    ] as const) {
      mkdirSync(folder, { recursive: true })
      const dir = join(own.root, folder.replace(/[^a-zA-Z0-9]/g, '-'))
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        join(dir, `${id}.jsonl`),
        [
          { type: 'user', cwd: folder, timestamp: '2026-08-18T10:00:00.000Z', message: { role: 'user', content: said } },
          { type: 'assistant', cwd: folder, timestamp: '2026-08-18T10:00:05.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } },
        ]
          .map((l) => JSON.stringify(l))
          .join('\n') + '\n',
      )
    }
    // …and one another engine wrote, in its own store and format: the list
    // is of folders, whichever engine worked there
    const notes = join(own.home!, 'code', 'notes')
    mkdirSync(notes, { recursive: true })
    const piDir = join(own.home!, '.pi', 'agent', 'sessions', '--notes--')
    mkdirSync(piDir, { recursive: true })
    writeFileSync(
      join(piDir, '2026-11-03T11-00-00-000Z_0b5e9c1a.jsonl'),
      [
        { type: 'session', version: 3, id: '0b5e9c1a', timestamp: '2026-11-03T11:00:00.000Z', cwd: notes },
        {
          type: 'message',
          id: 'u1',
          parentId: null,
          timestamp: '2026-11-03T11:00:00.000Z',
          message: { role: 'user', content: [{ type: 'text', text: 'sort the meeting notes' }] },
        },
      ]
        .map((l) => JSON.stringify(l))
        .join('\n') + '\n',
    )
    await page.goto(`${own.url}/?token=${own.token}`)
    const worked = page.getByTestId('welcome-worked')
    await expect(worked.getByRole('checkbox')).toHaveCount(3, { timeout: 30_000 })
    await shot(page, 'worked.png')
    await worked.getByRole('button', { name: 'Bring them in' }).click()
    await expect(page.getByTestId('welcome')).toHaveCount(0, { timeout: 15_000 })
    await shot(page, 'worked-home.png')
    const got = (await (await page.request.get(`${own.url}/api/overview`, { headers: { 'x-token': own.token } })).json()) as {
      agents: { id: string; folder: string | null; sessions: { id: string }[] }[]
    }
    const of = (id: string): string[] => (got.agents.find((a) => a.id === id)?.sessions ?? []).map((x) => x.id).sort()
    expect(of('shop')).toEqual(['w1', 'w2'])
    expect(of('blog')).toEqual(['w3'])
    expect(of('notes')).toEqual(['pi_0b5e9c1a'])
    expect(of('master')).toEqual([])
    // the folder keeps what it had: the birth leaves only the fence's own file
    expect(readdirSync(shop, { recursive: true }).map(String).sort()).toEqual(['.claude', '.claude/settings.local.json'])
  } finally {
    await own.stop()
  }
})

// inbox.spec.ts — the server-composed Needs you
// against a REAL server: the harness seeds 'Weekly digest' (agent UX) with a
// run the API refused (400) — a failure that enters at once. Home draws the
// row the server composed; it opens the automation's one home; Seen acks THAT
// run and survives a reload (needs-you-acks.json). Serial: Seen changes the
// server. Evidence screenshots in web/test-results/shots/needs-you/ when
// SILOS_SHOTS=1.
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import {
  startServer,
  openConsole,
  cleanupTempDirs,
  E2E_COLUMN_COMMAND_ID,
  E2E_PROPOSAL_ID,
  E2E_SKILL_CHANGE_ID,
  E2E_TRASH_ID,
  openNeedsYou,
  type E2EServer,
  shotsDir,
} from './helpers'

const SHOTS = process.env.SILOS_SHOTS ? shotsDir('needs-you') : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

let srv: E2EServer

test.describe.configure({ mode: 'serial' })
test.beforeAll(async () => {
  srv = await startServer({ proposals: true })
})
test.afterAll(async () => {
  await srv.stop()
  cleanupTempDirs()
})
test.use({ viewport: { width: 1440, height: 900 } })

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return
  await page.screenshot({
    path: join(SHOTS, name),
    maskColor: '#8f8d86',
    mask: [page.getByRole('button', { name: 'Settings' }).locator('xpath=..')],
  })
}

test('GET /api/board carries the inbox the server composed, with its urgency and its Seen', async () => {
  const res = await fetch(`${srv.url}/api/board?token=${srv.token}`)
  const body = (await res.json()) as { inbox: Array<{ kind: string; urgency: string; voice: string; ack?: { kind: string; key: string; version: string } }> }
  const failed = body.inbox.find((r) => r.kind === 'failedRun')
  expect(failed).toMatchObject({
    urgency: 'due',
    voice: 'Weekly digest failed — the API rejected the request (400) · UX',
    ack: { kind: 'run', key: 'auto-digest', version: 'run-digest-400' },
  })
})

test('Home: the failed run is a Needs you row that opens its automation', async ({ page }) => {
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  const inbox = await openNeedsYou(page)
  const row = inbox.getByText('Weekly digest', { exact: false }).first()
  await expect(row).toBeVisible()
  await expect(inbox.getByText(/the API rejected the request \(400\)/)).toBeVisible()
  await expect(inbox.getByText(/^UX · failed · /)).toBeVisible()
  await shot(page, 'home-failed-run-row.png')
  await row.click()
  await expect(page).toHaveURL(/\/automation\/auto-digest$/)
})

test('Seen acks THAT run: the row leaves and stays gone after a reload', async ({ page }) => {
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  const inbox = await openNeedsYou(page)
  await expect(inbox.getByText(/the API rejected the request \(400\)/)).toBeVisible()
  const item = inbox.locator('li', { hasText: 'Weekly digest' })
  await item.getByRole('button', { name: 'Seen' }).click()
  await expect(inbox.getByText(/the API rejected the request \(400\)/)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('main').getByTestId('pulse')).toBeVisible()
  await expect(page.locator('main').getByTestId('home-needs-you')).not.toContainText('Weekly digest')
  // the open sheet is an address (/?sheet=needs-you): a reload keeps it open
  const sheet = page.getByTestId('sheet-needs-you')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText(/the API rejected the request \(400\)/)).toHaveCount(0)
})

// An agent's automation proposal: the UX agent
// proposed a command; Home shows all of it — «Approve», «Approve and run»
// and «Review ›»; the editor opens on the proposal and its create resolves
// it; the proposal leaves the inbox for good.
test('a proposed command: Review opens the editor, Create makes it and resolves the proposal; the row is gone', async ({ page }) => {
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  const inbox = await openNeedsYou(page)
  const item = inbox.locator('li', { hasText: 'Refresh screenshots' })
  await expect(item).toBeVisible()
  await expect(item.getByText(/^UX · suggests · /)).toBeVisible()
  await expect(inbox.getByTestId(`proposal-detail-${E2E_PROPOSAL_ID}`).getByTestId('proposal-command')).toContainText('/usr/bin/true shots')
  await expect(item.getByText('“the screenshots must be refreshed before each review”')).toBeVisible()
  await expect(item.getByRole('button', { name: 'Accept' })).toHaveCount(0)
  await expect(item.getByRole('button', { name: 'Approve and run' })).toBeVisible()
  await shot(page, 'home-automation-proposal-row.png')
  await item.getByRole('button', { name: 'Review ›' }).click()
  await expect(page.getByTestId('editor-review')).toBeVisible()
  await page.getByRole('button', { name: 'Create automation' }).click()
  await expect(page).toHaveURL(/\/automation\/[0-9a-f-]{36}$/)
  const id = new URL(page.url()).pathname.split('/').pop()!
  await expect(page.locator('main').getByText('Refresh screenshots').first()).toBeVisible()
  const res = await fetch(`${srv.url}/api/automations/${id}?token=${srv.token}`)
  expect(((await res.json()) as { automation: { run: { kind: string; argv: string[] } } }).automation.run).toMatchObject({
    kind: 'command',
    argv: ['/usr/bin/true', 'shots'],
  })
  const list = await fetch(`${srv.url}/api/proposals?token=${srv.token}`)
  expect(
    ((await list.json()) as { proposals: Array<{ id: string; state: string; result?: string }> }).proposals.find((p) => p.id === E2E_PROPOSAL_ID),
  ).toMatchObject({ state: 'accepted', result: 'edited and saved by the owner' })
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  await expect(page.locator('main').getByTestId('pulse')).toBeVisible()
  await expect(page.locator('main').getByTestId('home-needs-you')).not.toContainText('Refresh screenshots')
  await expect((await openNeedsYou(page)).getByText('Refresh screenshots')).toHaveCount(0)
})

// A change an agent proposed to a skill its project has: the owner reads
// what differs before the touch, and only Accept writes the project's skill.
test("a proposed change to a project skill: the sheet draws the diff; its conversation's column accepts it — the skill is replaced, the old copy kept in the trash", async ({
  page,
}) => {
  const agents = JSON.parse(readFileSync(join(srv.dataDir, 'agents.json'), 'utf8')) as { agents: Array<{ id: string; folder: string }> }
  const skill = join(agents.agents.find((a) => a.id === 'ux')!.folder, '.claude', 'skills', 'handoff')
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  const inbox = await openNeedsYou(page)
  const detail = inbox.getByTestId(`proposal-detail-${E2E_SKILL_CHANGE_ID}`)
  await expect(detail).toBeVisible()
  await expect(detail.getByTestId('proposal-file-change-SKILL.md')).toHaveText('changed')
  await expect(detail.getByTestId('proposal-file-change-states.md')).toHaveText('new')
  await expect(detail.getByTestId('proposal-file-change-old-template.md')).toHaveText('removed')
  await detail.getByRole('button', { name: /SKILL\.md/ }).click()
  await expect(detail.getByTestId('proposal-file-diff')).toBeVisible()
  await shot(page, 'home-skill-change-proposal.png')
  expect(readFileSync(join(skill, 'SKILL.md'), 'utf8')).toContain('Send the mockup.\n')
  // the conversation it was proposed in decides it too, in its column —
  // and no other conversation's column carries it
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  await openConsole(page)
  await page.locator('aside').first().getByText('Flaky test triage').first().click()
  await expect(page.getByTestId('column-proposals')).toHaveCount(0)
  await page.locator('aside').first().getByText('Greeting helper').first().click()
  const row = page.getByTestId(`column-proposal-${E2E_SKILL_CHANGE_ID}`)
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Read it all' }).click()
  await expect(row.getByTestId('proposal-file-change-SKILL.md')).toHaveText('changed')
  await row.getByRole('button', { name: /SKILL\.md/ }).click()
  await shot(page, 'column-skill-change-proposal.png')
  await row.getByRole('button', { name: 'Accept' }).click()
  await expect(row).toHaveCount(0)
  await expect.poll(() => readFileSync(join(skill, 'SKILL.md'), 'utf8')).toContain('its states (empty, loading, error)')
  expect(readdirSync(skill).sort()).toEqual(['SKILL.md', 'checklist.md', 'states.md'])
  const kept = readdirSync(join(srv.dataDir, 'trash', 'skills'))
  expect(kept).toHaveLength(1)
  expect(existsSync(join(srv.dataDir, 'trash', 'skills', kept[0]!, 'old-template.md'))).toBe(true)
})

// A command an agent proposed in a conversation, decided in its column: the
// card paints it whole (the exec line, where, its limit, what a failure
// does) and «Approve and run» creates it and starts one run now. Its once
// had already passed: it is born paused — the run is the one asked for.
test("a proposed command in its conversation's column: shown whole, «Approve and run» creates it and runs it now", async ({ page }) => {
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  await openConsole(page)
  await page.locator('aside').first().getByText('E2E session with skill').first().click()
  const card = page.getByTestId(`column-proposal-${E2E_COLUMN_COMMAND_ID}`)
  await expect(card).toBeVisible()
  // folded to its command line; Details opens the whole sheet
  await card.getByRole('button', { name: 'Details' }).click()
  await expect(card.getByTestId('proposal-command')).toHaveText("/usr/bin/true rotate --keep '7 days'")
  await expect(card.getByTestId('proposal-once-passed')).toBeVisible()
  if (SHOTS) await card.screenshot({ path: join(SHOTS, 'column-command-proposal.png') })
  await card.getByRole('button', { name: 'Approve and run' }).click()
  await expect(card).toHaveCount(0)
  const list = await fetch(`${srv.url}/api/proposals?token=${srv.token}`)
  const decided = ((await list.json()) as { proposals: Array<{ id: string; state: string; result?: string }> }).proposals.find(
    (p) => p.id === E2E_COLUMN_COMMAND_ID,
  )!
  expect(decided.state).toBe('accepted')
  const made = (await (await fetch(`${srv.url}/api/automations/${decided.result}?token=${srv.token}`)).json()) as {
    automation: { paused: boolean; run: { argv: string[] } }
  }
  expect(made.automation).toMatchObject({ paused: true, run: { argv: ['/usr/bin/true', 'rotate', '--keep', '7 days'] } })
  await expect
    .poll(async () => ((await (await fetch(`${srv.url}/api/automations/${decided.result}/runs?token=${srv.token}`)).json()) as { runs: unknown[] }).runs.length)
    .toBeGreaterThan(0)
})

// t53: an agent's request to move a file outside its projects to the trash —
// Accept on its row moves the file into the trash and the row leaves
test('a trash request: Accept moves the file to the trash and the row leaves', async ({ page }) => {
  await page.goto(`${srv.url}/console?token=${srv.token}`)
  const inbox = await openNeedsYou(page)
  const item = inbox.locator('li', { hasText: 'old-export.csv' })
  await expect(item.first()).toBeVisible()
  await expect(inbox.getByTestId(`trash-detail-${E2E_TRASH_ID}`)).toBeVisible()
  await shot(page, 'home-trash-request.png')
  await item.first().getByRole('button', { name: 'Accept' }).click()
  // the row leaves at once (optimistic); the server's move is what counts
  const moved = async (): Promise<string | undefined> =>
    ((await (await fetch(`${srv.url}/api/trash/files?token=${srv.token}`)).json()) as { files: Array<{ proposal?: string; state: string }> }).files.find(
      (f) => f.proposal === E2E_TRASH_ID,
    )?.state
  await expect.poll(moved).toBe('moved')
  const proposals = (await (await fetch(`${srv.url}/api/proposals?token=${srv.token}`)).json()) as { proposals: Array<{ id: string; state: string }> }
  expect(proposals.proposals.find((p) => p.id === E2E_TRASH_ID)?.state).toBe('accepted')
})

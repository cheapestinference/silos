// nav-menu.spec.ts — global navigation menu (Home · Automations · Support…,
// pinned above the sidebar; the Map left it and is a lens on
// Home's date line and ⌘K; the Board retired) + a project's Map. Real smoke test in Chromium over the
// seeded harness (helpers.ts), with evidence screenshots 1440x900 in
// web/test-results/shots/nav-menu/.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { startServer, openConsole, agentRow, cleanupTempDirs, type E2EServer, shotsDir } from './helpers'

const SHOTS_DIR = shotsDir('nav-menu')
mkdirSync(SHOTS_DIR, { recursive: true })

let srv: E2EServer

test.beforeAll(async () => {
  srv = await startServer()
})

test.afterAll(async () => {
  await srv.stop()
  cleanupTempDirs()
})

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await page.goto(`${srv.url}/?token=${srv.token}`)
  await expect(page.getByText('Silos').first()).toBeVisible()
})

test("the pinned global menu lives above the sidebar and navigates; the Map's views are the start page's lenses", async ({ page }) => {
  const aside = page.locator('aside')
  const lenses = page.locator('main').getByTestId('home-lenses')
  // Home is the stack: the sidebar and the lenses are the Console's, one
  // entry of the rail away
  await expect(aside).toHaveCount(0)
  await expect(lenses).toHaveCount(0)
  await openConsole(page)
  // the Board retired: no «board» lens
  await expect(lenses.getByRole('button', { name: 'map', exact: true })).toBeVisible()
  await expect(lenses.getByRole('button', { name: 'board', exact: true })).toHaveCount(0)
  // Uses IS the Map since the Wiring view retired: one word
  for (const gone of ['uses', 'graph', 'wiring']) await expect(lenses.getByRole('button', { name: gone, exact: true })).toHaveCount(0)
  // icon-only entries, always visible; Automations has its own entry again
  // — it left the sidebar's tree for one row per agent.
  await expect(aside.getByLabel('Home', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(aside.getByLabel('Automations', { exact: true })).toBeVisible()
  // the rail diet: Board and Map are
  // not rail doors; their pages stay, opened from the start page's date line.
  await expect(aside.getByLabel('Board', { exact: true })).toHaveCount(0)
  await expect(aside.getByLabel('Map', { exact: true })).toHaveCount(0)
  // Settings is NOT in the menu: it stays in its own gear icon at the bottom
  await expect(aside.getByLabel('Settings')).toBeVisible()
  // screenshot (a): the sidebar with the global menu on top
  await page.screenshot({ path: join(SHOTS_DIR, 'sidebar-menu-global.png') })

  // the entry opens /automations, unfiltered, and reads active
  await aside.getByLabel('Automations', { exact: true }).click()
  await expect(page).toHaveURL(/\/automations$/)
  await expect(aside.getByLabel('Automations', { exact: true })).toHaveAttribute('aria-current', 'true')

  // an agent's automations are ONE small ⚡ on the agent's own row —
  // never a row of their own, never the automations or their runs;
  // it says whose it is, and lands on the page narrowed to that agent — the
  // title stays «Automations», the agent is its removable chip.
  const glyph = aside.getByTestId('automations-glyph').first()
  await expect(glyph).toBeVisible()
  await expect(glyph).toHaveAttribute('aria-label', /^.+'s automations: \d+ automations?/)
  await expect(aside.getByTestId('automations-row')).toHaveCount(0)
  await expect(aside.getByTestId('automation-node')).toHaveCount(0)
  await glyph.click()
  await expect(page).toHaveURL(/\/automations\?agent=[^&]+$/)
  await expect(page.locator('main h1')).toHaveText('Automations')
  await expect(page.locator('main').getByRole('button', { name: 'clear Agent filter' })).toBeVisible()
  await page.screenshot({ path: join(SHOTS_DIR, 'sidebar-automations-glyph.png') })

  // the sidebar's «Needs you» is the door back to the start page, whose
  // lenses still open their pages: its line → the Map (Uses)
  await aside.getByTestId('rail-needs-you').click()
  await expect(page).toHaveURL(/\/console$/)
  await lenses.getByRole('button', { name: 'map', exact: true }).click()
  await expect(page).toHaveURL(/\/map$/)
  await expect(page.locator('main').getByRole('tab', { name: 'Uses' })).toHaveAttribute('aria-selected', 'true')
  // and ⌘K lists the Map by name — and no Board any more
  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: 'Search conversations' })
  await palette.getByRole('textbox', { name: 'search' }).fill('board')
  await expect(palette.getByRole('option', { name: 'Board', exact: true })).toHaveCount(0)
  await palette.getByRole('textbox', { name: 'search' }).fill('map')
  await expect(palette.getByRole('option', { name: 'Map', exact: true })).toBeVisible()
})

test('a project page: the Home scoped to the folder under its Now tab, its Map a tab of its own', async ({ page }) => {
  await openConsole(page)
  // the project folder is a random tmpdir — read it from the title of the
  // API agent row (AgentItem title={agent.folder}) and build the deep-link.
  const folder = await page
    .getByRole('button', { name: agentRow('API') })
    .first()
    .getAttribute('title')
  expect(folder).toBeTruthy()
  const enc = encodeURIComponent(folder as string)

  // the project page lands on Now — the Home scoped to the folder: its
  // agent and not the unrelated one; the folder's own tabs above it
  await page.goto(`${srv.url}/project/${enc}?token=${srv.token}`)
  const main = page.locator('main')
  await expect(main.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Now', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(main.getByRole('button', { name: /API/ }).first()).toBeVisible()
  await expect(main.getByRole('button', { name: /^UX/ })).toHaveCount(0)

  // a retired tab name is gone, not aliased: it falls to Home
  await page.goto(`${srv.url}/project/${enc}/board?token=${srv.token}`)
  await expect.poll(() => new URL(page.url()).pathname).toBe('/')

  // the project's Map: Uses, counted for the folder alone
  await page.goto(`${srv.url}/project/${enc}/map?token=${srv.token}`)
  await expect(main.getByRole('tab', { name: 'Uses' })).toHaveAttribute('aria-selected', 'true')
  await expect(main.getByTestId('uses-summary')).toBeVisible()
  await page.screenshot({ path: join(SHOTS_DIR, 'project-map-scoped.png') })
})

test('the apps rail is on every page; Console returns to the last place in it; a session refused the apps gets Home and Console alone', async ({ page }) => {
  const rail = page.getByTestId('apps-rail')
  await openConsole(page)
  await expect(page).toHaveURL(/\/console$/)
  await page.locator('aside').getByLabel('Automations', { exact: true }).click()
  await expect(page).toHaveURL(/\/automations$/)
  await rail.getByTestId('rail-app-settings').click()
  await expect(page).toHaveURL(/\/settings$/)
  await rail.getByTestId('rail-app-home').click()
  await expect(page.getByTestId('home-title')).toBeVisible()
  await expect(rail.getByTestId('rail-app-home')).toHaveAttribute('aria-current', 'page')
  await rail.getByTestId('rail-app-console').click()
  await expect(page).toHaveURL(/\/automations$/)
  // the server says the apps are not this session's
  await page.route('**/api/apps', (r) => r.fulfill({ status: 403, json: { error: 'owner only' } }))
  await page.goto(`${srv.url}/?token=${srv.token}`)
  await expect(page.getByTestId('home-title')).toBeVisible()
  await expect(rail.getByRole('link')).toHaveCount(2)
  await expect(page.locator('[data-testid^="shelf-app-"]')).toHaveCount(0)
})

// an app inside Silos, stubbed: what it was given, and what the kernel answers a pick
async function withAnApp(page: Page): Promise<{ picks: unknown[] }> {
  const picks: unknown[] = []
  const options = [
    { id: 'default', label: 'Claude (this machine)', login: 'ok' },
    { id: 'account:work', label: 'Claude · work', login: 'signed-out' },
    { id: 'gateway', label: 'Example gateway', handsKey: true, models: ['model-large', 'model-small'] },
  ]
  let runsOn: object[] = [{ account: 'default', label: 'Claude (this machine)', login: 'ok' }]
  const engine = { engine: 'claude-code', label: 'Claude Code', installed: true }
  const door = { app: 'studio', prefixes: ['/studio/'], paths: [], page: '/studio/' }
  await page.route(
    (u) => u.pathname === '/api/silos',
    async (r) => {
      const real = (await (await r.fetch()).json()) as { silos: object[] }
      await r.fulfill({ json: { ...real, silos: [...real.silos, { ...real.silos[0], id: 'studio', name: 'Studio', state: 'active', doors: [door] }] } })
    },
  )
  await page.route('**/api/apps', (r) =>
    r.fulfill({
      json: {
        accounts: [],
        apps: [
          {
            id: 'studio~studio~this-machine',
            silo: 'studio',
            app: 'studio',
            name: 'Studio',
            where: 'this machine',
            state: 'running',
            version: '1.4.324',
            availableVersion: '1.4.330',
            door: true,
            reach: 'owner',
            engines: [{ ...engine, runsOn }],
            providers: ['Example gateway'],
            secrets: [{ name: 'STUDIO_TOKEN', held: true }],
          },
        ],
      },
    }),
  )
  await page.route('**/api/apps/pass', (r) => r.fulfill({ json: { ok: true } }))
  await page.route('**/api/silos/studio/record/offers**', (r) => r.fulfill({ json: { offers: [], engines: [{ ...engine, runsOn, options }], reach: 'owner' } }))
  await page.route('**/api/silos/studio/record/account', (r) => {
    const b = r.request().postDataJSON() as { account: string | null; model?: string }
    picks.push(b)
    const o = options.find((x) => x.id === b.account)
    runsOn = o ? [{ account: o.id, label: o.label, ...(o.login ? { login: o.login } : {}), ...(o.models ? { model: b.model ?? o.models[0] } : {}) }] : []
    return r.fulfill({ json: { says: 'done' } })
  })
  await page.route('**/api/silos/studio/record/kernel-verb', (r) => r.fulfill({ json: { says: 'ok' } }))
  await page.route('**/studio/', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<body style="margin:0;font:15px system-ui;color:#555;display:grid;place-items:center;height:100vh">The app’s own page</body>',
    }),
  )
  return { picks }
}

test('the app you are in: its entry in the rail opens its panel, where what it runs on is changed without leaving it', async ({ page }) => {
  const { picks } = await withAnApp(page)
  await page.goto(`${srv.url}/?token=${srv.token}`)
  const entry = page.getByTestId('rail-app-app-studio-studio')
  const panel = page.getByTestId('app-panel')
  // from elsewhere the entry goes to the app; the frame has the page to itself
  await entry.click()
  await expect(page).toHaveURL(/\/app\/studio\/studio$/)
  await expect(page.getByTestId('app-frame')).toBeVisible()
  await expect(panel).toHaveCount(0)
  await page.screenshot({ path: join(SHOTS_DIR, 'app-page-clean.png') })
  await page.getByTestId('app-frame').evaluate((f) => {
    ;(f as HTMLIFrameElement).dataset.same = 'yes'
  })
  // by keyboard, on the entry still focused; Escape closes the open list alone, then the panel, and the focus is back
  await entry.press('Enter')
  const field = panel.getByTestId('engine-account-claude-code')
  await field.press('Enter')
  await expect(panel.getByTestId('engine-option-account:work')).toBeVisible()
  await page.screenshot({ path: join(SHOTS_DIR, 'app-panel-desktop.png') })
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  await expect(panel.getByTestId('engine-option-gateway')).toBeFocused()
  expect(picks).toEqual([]) // moving through the list hands nothing
  await page.keyboard.press('Escape')
  await expect(panel.getByTestId('engine-option-gateway')).toHaveCount(0)
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(entry).toBeFocused()
  // a pick, and its model: each reaches the kernel, the frame is not touched
  await entry.press('Space')
  await field.click()
  await panel.getByTestId('engine-option-gateway').click()
  await panel.getByTestId('engine-model-claude-code').selectOption('model-small')
  await expect
    .poll(() => picks)
    .toEqual([
      { key: 'platform/studio~studio~this-machine', engine: 'claude-code', account: 'gateway' },
      { key: 'platform/studio~studio~this-machine', engine: 'claude-code', account: 'gateway', model: 'model-small' },
    ])
  await page.screenshot({ path: join(SHOTS_DIR, 'app-panel-gateway.png') })
  await field.click()
  await panel.getByTestId('engine-option-account:work').click()
  await expect(panel.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await page.screenshot({ path: join(SHOTS_DIR, 'app-panel-signed-out.png') })
  // a click on the app closes it
  await page.mouse.click(1100, 500)
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('app-frame')).toHaveAttribute('data-same', 'yes')
  await page.setViewportSize({ width: 390, height: 844 })
  await entry.click()
  await field.click()
  await page.screenshot({ path: join(SHOTS_DIR, 'app-panel-mobile.png') })
  await panel.getByTestId('app-panel-manage').click()
  await expect(page).toHaveURL(/\/silo\/studio\/r\//)
  await expect(panel).toHaveCount(0)
})

test('mobile: the phone lands on Home; the Console and its list are a tap each, and Home is one tap back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  // beforeEach loaded '/' at desktop width; reload at phone width = a cold open
  await page.goto(`${srv.url}/?token=${srv.token}`)
  const main = page.locator('main')
  const aside = page.locator('aside')
  const rail = page.getByTestId('apps-rail')
  await expect(main.getByTestId('home-title')).toBeVisible()
  await expect(aside).toHaveCount(0)
  // Home is not the Console: no door to the list on it
  await expect(main.getByRole('button', { name: 'agents and conversations' })).toHaveCount(0)
  await rail.getByTestId('rail-app-console').click()
  await expect(main.getByTestId('pulse')).toBeVisible()
  // lenses are desk tools: the date line hides them on a phone
  await expect(main.getByTestId('home-lenses')).toBeHidden()
  await main.getByRole('button', { name: 'agents and conversations' }).click()
  await expect(aside.getByLabel('Home', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(main).toBeHidden()
  // the list's Home brings the page back, never the bare list
  await aside.getByLabel('Home', { exact: true }).filter({ visible: true }).click()
  await expect(main.getByTestId('home-title')).toBeVisible()
  // opening a page then browser-back to the start page lands on it again
  await rail.getByTestId('rail-app-console').click()
  await main.getByRole('button', { name: 'agents and conversations' }).click()
  await aside.getByLabel('Automations', { exact: true }).click()
  await expect(page).toHaveURL(/\/automations$/)
  await page.goBack()
  await expect(main.getByTestId('pulse')).toBeVisible()
})

test('mobile: the Map (deep-linked) has a back button to the list (a way back)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  // standalone Map at full screen (mobile hides the sidebar): the back button returns
  await page.goto(`${srv.url}/map?token=${srv.token}`)
  const backMap = page.locator('main').getByLabel('back')
  await expect(backMap).toBeVisible()
  await backMap.click()
  await expect(page.locator('aside').getByLabel('Automations', { exact: true })).toBeVisible()
})

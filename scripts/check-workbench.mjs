// Run from the repository root: node scripts/check-workbench.mjs
// Uses the real App and mock HTTP endpoints; WORKBENCH_SCREENSHOTS optionally saves evidence.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Exclude development overlays and proxies; page.route supplies the API.
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-workbench',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0 },
})
const screenshotDir = process.env.WORKBENCH_SCREENSHOTS
const today = '2026-11-30' // Monday, independent of the browser clock.
const planningTask = {
  id: 'r1', parent_id: null, child_count: 0, planned_start_on: today, status_sequence: 1, archived_at: null,
  title: 'Review the IDE workspace', status: 'in_progress', priority: 3,
  tracking: { kind: 'leaf', as_of: today + 'T12:00:00Z', effective_minutes: 0, status_since: null,
    estimate: { optimistic: 30, likely: 45, pessimistic: 60, expected: 45, difficulty: 3 } },
}
const draftId = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const worksets = [
  [draftId, '多智能体协作流程重构', '梳理核心协作流程与交付边界', 'open', 6],
  ['mobile', '移动端体验走查', '记录窄屏交互和可访问性问题', 'open', 4],
  ['knowledge', '知识库信息架构优化', '调整目录结构和分类', 'open', 9],
  ['archive', '历史走查记录', '保留参考资料', 'completed', 2],
].map(([id, title, description, status, document_count]) => ({
  id, title, description, status, document_count, meta: null,
  inserted_at: '2026-11-28T10:42:00.000Z', updated_at: '2026-11-28T10:42:00.000Z',
  archived_at: id === 'archive' ? '2026-11-30T14:00:00.000Z' : null,
}))
let browser
try {
  await server.listen()
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const errors = []
  const writes = []
  let copying = false
  const resolutions = new Set()
  const session = { id: 'new-topic', agent_id: 'agent-a', status: 'active' }
  const messages = '/api/v1/chat/sessions/new-topic/messages'
  page.on('pageerror', (error) => { errors.push(error.message); console.error(error) })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    if (pathname === '/api/v1/references/resolve' && request.method() === 'POST') {
      const uri = 'rinto://draft_book/' + draftId
      assert.ok(copying, 'Reference resolution belongs only to the explicit copy flow')
      resolutions.add(uri)
      assert.deepEqual(request.postDataJSON().uris, [uri])
      return reply([{ state: 'ok', type: 'draft_book', id: draftId, uri, web_url: 'https://example.test/worksets/' + draftId }])
    }
    if (request.method() !== 'GET') {
      writes.push(pathname)
      assert.equal(request.method(), 'POST')
      if (pathname === '/api/v1/chat/sessions') {
        assert.deepEqual(request.postDataJSON(), { agent_id: 'agent-a' })
        return reply(session, 201)
      }
      assert.equal(pathname, messages)
      assert.equal(request.postDataJSON().content, 'A draft stays here when the pane closes.')
      return route.fulfill({ status: 422, json: { error: 'chat_rejected', message: 'Fixture rejected the first message.' } })
    }
    if (pathname === messages) return reply({ messages: [], has_more: false, next_cursor: null })
    if (pathname === '/api/v1/chat/sessions/new-topic') return reply(session)
    if (pathname === '/api/v1/chat/agents') return reply([{ id: 'agent-a', name: 'Reader', description: null,
      avatar_url: null, archived_at: null, kind: 'agent', source: 'multica' }])
    if (pathname === '/api/v1/worksets/' + draftId) return reply({ ...worksets[0], documents: [] })
    if (pathname.endsWith('/worksets')) {
      const q = searchParams.get('q') ?? ''
      const status = searchParams.get('status')
      return reply(worksets.filter((row) => Boolean(row.archived_at) === (searchParams.get('archived') === 'true') &&
        (!status || row.status === status) && `${row.title} ${row.description}`.includes(q)))
    }
    if (pathname === '/api/v1/documents/library') return route.fulfill({ json: { data: [], total: 0 } })
    if (pathname === '/api/v1/requirements') return reply([planningTask])
    if (pathname === '/api/v1/calendar/days') return route.fulfill({ json: { data: [], imports: [] } })
    if (pathname === '/api/v1/requirement-schedule') {
      const from = Date.parse(searchParams.get('from') ?? today)
      const data = Array.from({ length: 4 }, (_, week) => {
        const days = Array.from({ length: 7 }, (_, i) => {
          const day = new Date(from + (7 * week + i) * 86400000).toISOString().slice(0, 10)
          const allocated = day === today ? 45 : 0
          return { day, capacity: 480, allocated, calendar_known: true, conflict_minutes: 0,
            allocations: allocated ? [{ requirement_id: planningTask.id, day, minutes: allocated }] : [] }
        })
        return { week: days[0].day, days, capacity: 3360, allocated: days[0].allocated, conflict_minutes: 0, calendar_known: true }
      })
      return route.fulfill({ json: { today, data } })
    }
    if (pathname === '/api/v1/calibration') return reply({
      weeks: [{ week: '2026-11-23', completed: 4, comparable: 3, expected_minutes: 150, actual_minutes: 140, unestimated: 1, unmeasured: 0 }],
      difficulty: [{ difficulty: 3, tasks: 4, measured: 3, median_actual_minutes: 45 }],
    })
    if (pathname === '/api/v1/ai_models') return reply([{ provider: 'fixture', models: [{ name: 'PMO Agent', model: 'pmo-agent', thinking_levels: ['off'] }] }])
    return reply([])
  })
  const go = (path) => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const screenshot = (name) => screenshotDir && page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled' })
  const bounds = async (item) => {
    const box = await item.boundingBox()
    assert.ok(box, `Expected ${item} to be visible`)
    return box
  }
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)
  const contextPanel = page.getByRole('complementary', { name: 'Context panel', exact: true })
  const footer = page.getByRole('contentinfo')
  const topics = footer.getByRole('button', { name: 'Topics', exact: true })
  const draft = footer.getByRole('button', { name: 'New topic', exact: true })
  const dock = page.locator('.workbench-chat')
  const search = page.getByRole('searchbox')
  const results = page.getByRole('table', { name: 'Draft Books' })
  const icons = page.getByRole('navigation', { name: 'Main navigation' })
  await go('/worksets')
  await results.getByRole('link', { name: '多智能体协作流程重构' }).waitFor()
  const rail = page.locator('.workbench-activity')
  assert.ok(await rail.evaluate(el => el.scrollWidth <= el.clientWidth), 'Navigation labels must fit the rail')
  assert.equal((await bounds(contextPanel)).width, 220)
  assert.equal((await bounds(footer)).height, 24)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await page.getByRole('button', { name: /^Switch theme/ }).count(), 1)
  await noOverflow()
  await screenshot('workbench-dark-1440')

  assert.equal(await icons.getByRole('button', { name: 'Projects', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Hide context panel', exact: true }).click()
  await contextPanel.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Show context panel' }).click()
  await contextPanel.waitFor()
  await search.click()
  assert.equal(await search.evaluate((input) => input === document.activeElement), true)
  await search.fill('不存在')
  await page.getByText('No draft books match these filters.').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), '不存在')
  await search.fill('')
  await results.waitFor()

  await footer.getByRole('button', { name: /^Switch theme/ }).click()
  await page.getByRole('menuitem', { name: 'Light', exact: true }).hover()
  await page.getByRole('menuitemradio', { name: 'Parchment', exact: true }).click()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await screenshot('workbench-light-1440')
  const create = page.getByRole('button', { name: 'New draft book', exact: true })
  await create.click()
  await page.getByRole('dialog', { name: 'New draft book' }).waitFor()
  await screenshot('workbench-create-1440')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await create.evaluate((button) => button === document.activeElement), true)

  await topics.click()
  await dock.waitFor()
  assert.equal(await topics.getAttribute('aria-expanded'), 'true')
  await dock.getByRole('button', { name: 'Expand chat' }).click()
  assert.equal(await dock.evaluate((el) => el.classList.contains('is-expanded')), true)
  assert.ok((await bounds(dock)).y + (await bounds(dock)).height <= (await bounds(footer)).y)
  await screenshot('workbench-chat-expanded-1440')
  await page.keyboard.press('Escape')
  assert.equal(await dock.evaluate((el) => el.classList.contains('is-expanded')), false)
  await page.keyboard.press('Escape')
  await dock.waitFor({ state: 'hidden' })
  assert.equal(await topics.evaluate((button) => button === document.activeElement), true)
  await draft.click()
  const message = dock.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('@')
  const mentions = dock.getByRole('listbox')
  await mentions.waitFor()
  await page.keyboard.press('Escape')
  await mentions.waitFor({ state: 'hidden' })
  assert.equal(await topics.getAttribute('aria-expanded'), 'true')
  await message.fill('A draft stays here when the pane closes.')
  await dock.getByRole('button', { name: 'Close', exact: true }).click()
  await dock.waitFor({ state: 'hidden' })
  await topics.click()
  assert.equal(await message.innerText(), 'A draft stays here when the pane closes.')
  await screenshot('workbench-chat-1440')

  for (const [width, height] of [[768, 1024], [390, 844], [375, 812], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await noOverflow()
    const pane = await bounds(dock)
    const bar = await bounds(footer)
    const input = await bounds(message)
    assert.ok(pane.y >= 0 && pane.x >= 44 && pane.x + pane.width <= width)
    assert.ok(input.y >= pane.y && input.y + input.height <= pane.y + pane.height)
    assert.ok(pane.y + pane.height <= bar.y)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await dock.getByRole('button', { name: 'Close', exact: true }).click()
  const filters = page.getByRole('button', { name: 'Show context panel', exact: true })
  const selectFilter = async (label, option) => {
    await contextPanel.getByRole('button', { name: label }).click()
    await page.getByRole('menuitemradio', { name: option, exact: true }).click()
    await page.getByRole('menu').waitFor({ state: 'hidden' })
    await contextPanel.getByRole('button', { name: new RegExp(': ' + option + '$') }).waitFor()
    await page.getByRole('button', { name: 'Hide context panel', exact: true }).click()
    await contextPanel.waitFor({ state: 'hidden' })
  }
  await filters.click()
  await contextPanel.waitFor()
  await page.keyboard.press('Escape')
  await contextPanel.waitFor({ state: 'hidden' })
  await filters.click()
  await screenshot('workbench-filter-390')
  await selectFilter(/^Status:/, 'All statuses')
  assert.equal(new URL(page.url()).searchParams.get('status'), 'all')
  await filters.click()
  await selectFilter(/^Archive scope:/, 'Archived')
  await results.getByRole('link', { name: '历史走查记录' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('archived'), 'true')
  await filters.click()
  await selectFilter(/^Archive scope:/, 'Not archived')
  assert.equal(new URL(page.url()).searchParams.has('archived'), false)
  await results.getByRole('link', { name: '移动端体验走查' }).waitFor()
  await draft.click()
  await message.waitFor()
  await dock.getByRole('button', { name: 'Choose an agent' }).click()
  await page.getByRole('menuitemradio', { name: 'Reader' }).click()
  await screenshot('workbench-chat-390')
  assert.equal(resolutions.size, 0)
  assert.deepEqual(writes, [], 'New topic must stay a local draft until the first message')
  await dock.getByRole('button', { name: 'Send message' }).click()
  await dock.getByText('The chat service did not accept the message.', { exact: true }).waitFor()
  await message.filter({ hasText: 'A draft stays here when the pane closes.' }).waitFor()
  assert.equal(await message.innerText(), 'A draft stays here when the pane closes.')
  await dock.getByRole('button', { name: 'Close', exact: true }).click()
  // Multica reports chat errors inline. Exercise the dismissible status flash via a real copy action.
  await results.getByRole('link', { name: '多智能体协作流程重构' }).click()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  copying = true
  await page.getByRole('button', { name: 'Copy draft book links' }).click()
  await page.getByRole('menuitem', { name: 'Copy internal reference' }).click()
  const flash = footer.locator('[data-slot="flash"]')
  await flash.getByText('Internal reference copied', { exact: true }).waitFor()
  copying = false
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'rinto://draft_book/' + draftId)
  await flash.getByRole('button', { name: 'Clear' }).click()
  await flash.waitFor({ state: 'hidden' })
  await page.goBack()
  await results.waitFor()
  await footer.getByRole('button', { name: /^Switch language/ }).click()
  await page.getByRole('menuitemradio', { name: '简体中文', exact: true }).click()
  await page.getByRole('heading', { name: '草稿本', level: 1 }).waitFor()
  await screenshot('workbench-390')
  await footer.getByRole('button', { name: /^切换语言/ }).click()
  await page.getByRole('menuitemradio', { name: 'English', exact: true }).click()
  await go('/demo/annotations')
  assert.equal(await footer.getByRole('button', { name: 'New topic', exact: true }).count(), 1)
  await footer.getByRole('button', { name: 'New topic options', exact: true }).click()
  await page.getByRole('menuitem', { name: /^New draft/ }).click()
  await message.waitFor()
  await go('/conversations')
  assert.equal(await footer.getByRole('button', { name: 'New topic', exact: true }).count(), 0)

  const trail = page.locator('header.workbench-topbar').getByRole('navigation', { name: 'Workbench path' })
  const current = trail.locator('[aria-current="page"]')
  const expectCurrent = (text) => current.getByText(text, { exact: true }).waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })
  await go('/settings/profile')
  await page.getByRole('heading', { name: 'Profile', exact: true }).waitFor()
  await expectCurrent('Profile')
  const settings = contextPanel.getByRole('navigation', { name: 'Settings', exact: true })
  await settings.getByRole('link', { name: 'Profile' }).waitFor()
  assert.equal(await page.getByRole('main').getByRole('navigation', { name: 'Settings', exact: true }).count(), 0)
  await screenshot('cascade-settings-1440')
  await settings.getByRole('link', { name: 'Quick prompts' }).click()
  await page.waitForURL('**/settings/prompt-shortcuts')
  await expectCurrent('Quick prompts')
  await trail.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.waitForURL('**/settings/profile')

  for (const path of ['/projects', '/projects/pmo', '/projects/pmo?tab=settings']) {
    await go(path)
    await page.waitForURL(url => url.pathname === '/')
    assert.equal(await page.getByRole('tablist', { name: 'Project views' }).count(), 0)
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await go('/planning')
  const main = page.getByRole('main')
  const planning = contextPanel.getByRole('navigation', { name: 'Planning views' })
  const planningTab = name => planning.getByRole('button', { name, exact: true })
  const noPlanningOverflow = async () => {
    await noOverflow()
    assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  const expectPlanningView = async (search, heading, breadcrumb) => {
    await page.waitForURL(url => url.pathname === '/planning' && url.search === search)
    await main.getByRole('heading', { name: heading, level: 1, exact: true }).waitFor()
    await expectCurrent(breadcrumb)
  }
  const expectCalendar = () => expectPlanningView('', 'Work calendar', 'Work calendar')
  const expectMenu = () => expectPlanningView('?tab=menu', 'Plan & review', 'Planning menu')
  const planningBreadcrumb = trail.getByRole('button', { name: 'Planning', exact: true })
  await expectCalendar()
  await planningBreadcrumb.click()
  await expectMenu()
  await page.goBack()
  await expectCalendar()
  await page.goForward()
  await expectMenu()
  assert.equal(await planning.getByRole('button').count(), 3)
  await planningTab('Estimate calibration').click()
  await main.getByRole('heading', { name: 'Review by completion week' }).waitFor()
  await expectCurrent('Estimate calibration')
  await noPlanningOverflow()
  await page.setViewportSize({ width: 390, height: 844 })
  const planningMenuButton = page.getByRole('button', { name: /^(Show|Hide) context panel$/ })
  await planningMenuButton.click()
  await screenshot('planning-menu-390')
  await planningTab('Iteration schedule').press('Enter')
  await page.waitForURL('**/planning?tab=schedule')
  await contextPanel.getByRole('heading', { name: 'Backlog' }).waitFor()
  await planningMenuButton.click()
  await expectCurrent('Iteration schedule')
  await main.getByText(planningTask.title, { exact: true }).first().waitFor()
  const previous = main.getByRole('button', { name: 'Previous four weeks' })
  assert.equal(await previous.isDisabled(), true)
  await main.getByRole('button', { name: 'Next four weeks' }).click()
  assert.equal(await previous.isEnabled(), true)
  await main.getByRole('button', { name: 'This week', exact: true }).click()
  assert.equal(await previous.isDisabled(), true)
  await noPlanningOverflow()
  await screenshot('planning-iteration-390')
  await planningBreadcrumb.click()
  await expectMenu()
  await page.setViewportSize({ width: 1440, height: 900 })

  // Independent documents reject the old stage parameter. Verify URL cleanup and the current filter.
  await go('/documents?status=formal')
  await page.waitForURL(url => url.pathname === '/documents' && !url.searchParams.has('status'))
  assert.equal(await contextPanel.getByRole('group', { name: 'Stage' }).count(), 0)
  const lock = contextPanel.getByRole('group', { name: 'Lock', exact: true }).getByRole('button', { name: 'On', exact: true })
  await Promise.all([
    page.waitForRequest(request => {
      const url = new URL(request.url())
      return url.pathname === '/api/v1/documents/library' && url.searchParams.get('locked') === 'true' && !url.searchParams.has('status')
    }),
    lock.click(),
  ])
  assert.equal(await lock.getAttribute('aria-pressed'), 'true')
  assert.equal(new URL(page.url()).searchParams.get('locked'), 'true')
  assert.deepEqual(errors, [])
  assert.deepEqual([...resolutions], ['rinto://draft_book/' + draftId])
  assert.deepEqual(writes, ['/api/v1/chat/sessions', messages])
  console.log('Workbench UI passed: retired project routes, panel, URL filters and search, theme/language, create cancel, status dock, resource menu, draft retention, rejected send, document fresh topic, and five viewports; single theme switch, settings/planning navigation, planning menu replacement and narrow-screen navigation, breadcrumb jumps, and native lock filter with legacy stage removal.')
} finally {
  await browser?.close()
  await server.close()
}

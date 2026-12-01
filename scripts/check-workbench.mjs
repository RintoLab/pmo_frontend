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
const project = { id: 'pmo', slug: 'pmo', name: 'Rinto PMO', description: 'Isolated example project', status: 'active', repos: [] }
const planningTask = {
  id: 'planning-task', project_id: project.id, requirement_id: 'r1', repo_id: 'repo1',
  title: 'Review the IDE workspace', status: 'in_progress', priority: 3,
  estimate: { optimistic: 30, likely: 45, pessimistic: 60, expected: 45 },
}
const worksets = [
  ['assistant', '多智能体协作流程重构', '梳理核心协作流程与交付边界', 'open', 6],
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
  page.on('pageerror', (error) => { errors.push(error.message); console.error(error) })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    if (request.method() !== 'GET') {
      writes.push(pathname)
      return route.fulfill({ status: 422, json: { error: 'fixture_rejected', message: 'Fixture rejected the first message.' } })
    }
    if (pathname.endsWith('/worksets')) {
      const q = searchParams.get('q') ?? ''
      const status = searchParams.get('status')
      return reply(worksets.filter((row) => Boolean(row.archived_at) === (searchParams.get('archived') === 'true') &&
        (!status || row.status === status) && `${row.title} ${row.description}`.includes(q)))
    }
    if (pathname === '/api/v1/projects') return reply([project])
    if (pathname === '/api/v1/projects/pmo') return reply(project)
    if (pathname === '/api/v1/tasks') return reply(searchParams.get('scheduled') === 'false' ? [] : [{
      ...planningTask, planned_start_on: '2026-12-01',
    }])
    if (pathname === '/api/v1/calendar/days') return route.fulfill({ json: { data: [], imports: [] } })
    if (pathname === '/api/v1/schedule') {
      const day = searchParams.get('from')
      return reply([{
        week: day, capacity: 480, allocated: 45, calendar_known: true,
        days: [{ day, capacity: 480, allocated: 45, tasks: [{ task: { ...planningTask, planned_start_on: day }, minutes: 45 }] }],
        overflow: [], blocked: [],
      }])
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
  const results = page.getByRole('table', { name: 'Worksets' })
  const icons = page.getByRole('navigation', { name: 'Main navigation' })
  await go('/worksets')
  await results.getByRole('link', { name: '多智能体协作流程重构' }).waitFor()
  assert.equal((await bounds(page.locator('.workbench-activity'))).width, 48)
  assert.equal((await bounds(contextPanel)).width, 220)
  assert.equal((await bounds(footer)).height, 24)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await page.getByRole('button', { name: /^Switch theme/ }).count(), 1)
  await noOverflow()
  await screenshot('workbench-dark-1440')

  await icons.getByRole('button', { name: 'Projects', exact: true }).click()
  const projects = contextPanel.getByRole('navigation', { name: 'Projects', exact: true })
  await projects.getByRole('link', { name: /Rinto PMO/ }).waitFor()
  await results.waitFor()
  await footer.getByText('3 results', { exact: true }).waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await projects.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Hide context panel', exact: true }).last().click()
  await contextPanel.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Show context panel' }).click()
  await contextPanel.waitFor()
  await page.keyboard.press('Control+k')
  assert.equal(await search.evaluate((input) => input === document.activeElement), true)
  await search.fill('不存在')
  await page.getByText('No worksets match these filters.').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), '不存在')
  await search.fill('')
  await results.waitFor()

  await footer.getByRole('button', { name: /^Switch theme/ }).click()
  await page.getByRole('menuitem', { name: 'Light', exact: true }).hover()
  await page.getByRole('menuitemradio', { name: 'Parchment', exact: true }).click()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await screenshot('workbench-light-1440')
  const create = page.getByRole('button', { name: 'New workset', exact: true })
  await create.click()
  await page.getByRole('dialog', { name: 'New workset' }).waitFor()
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
  const filters = page.getByRole('button', { name: 'Workset filters', exact: true })
  await filters.click()
  await contextPanel.waitFor()
  await page.keyboard.press('Escape')
  await contextPanel.waitFor({ state: 'hidden' })
  await filters.click()
  await screenshot('workbench-filter-390')
  await contextPanel.getByRole('button', { name: 'All statuses', exact: true }).click()
  await contextPanel.waitFor({ state: 'hidden' })
  assert.equal(new URL(page.url()).searchParams.get('status'), 'all')
  await filters.click()
  await contextPanel.getByRole('button', { name: 'Archived', exact: true }).click()
  await results.getByRole('link', { name: '历史走查记录' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('archived'), 'true')
  await filters.click()
  await contextPanel.getByRole('button', { name: 'Not archived', exact: true }).click()
  await results.getByRole('link', { name: '移动端体验走查' }).waitFor()
  await draft.click()
  await message.waitFor()
  await screenshot('workbench-chat-390')
  assert.deepEqual(writes, [], 'New topic must stay a local draft until the first message')
  await dock.getByRole('button', { name: 'Send message' }).click()
  await dock.getByText('Fixture rejected the first message.', { exact: true }).waitFor()
  assert.equal(await message.innerText(), 'A draft stays here when the pane closes.')
  const toast = page.locator('[data-slot="flash"]')
  await toast.getByRole('button').click()
  await toast.waitFor({ state: 'hidden' })
  await dock.getByRole('button', { name: 'Close', exact: true }).click()
  await footer.getByRole('button', { name: /^Switch language/ }).click()
  await page.getByRole('menuitemradio', { name: '简体中文', exact: true }).click()
  await page.getByRole('heading', { name: '工作集', level: 1 }).waitFor()
  await screenshot('workbench-390')
  await footer.getByRole('button', { name: /^切换语言/ }).click()
  await page.getByRole('menuitemradio', { name: 'English', exact: true }).click()
  await go('/demo/annotations')
  assert.equal(await footer.getByRole('button', { name: 'New topic', exact: true }).count(), 1)
  await footer.getByRole('button', { name: 'New topic options', exact: true }).click()
  await page.getByRole('menuitem', { name: /New fresh topic/ }).click()
  await message.waitFor()
  await go('/conversations')
  assert.equal(await footer.getByRole('button', { name: 'New topic', exact: true }).count(), 0)

  const trail = footer.getByRole('navigation', { name: 'Workbench path' })
  const current = trail.locator('[aria-current="page"]')
  const title = page.locator('.workbench-short-path:visible')
  const expectCurrent = (text) => current.and(trail.getByText(text, { exact: true })).waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })
  await go('/settings/profile')
  await page.getByRole('heading', { name: 'Profile', exact: true }).waitFor()
  assert.equal(await title.innerText(), 'Settings', 'First-level Settings must not carry ../')
  await expectCurrent('Profile')
  const settings = contextPanel.getByRole('navigation', { name: 'Settings', exact: true })
  await settings.getByRole('link', { name: 'Profile' }).waitFor()
  assert.equal(await page.getByRole('main').getByRole('navigation', { name: 'Settings', exact: true }).count(), 0)
  await screenshot('cascade-settings-1440')
  await settings.getByRole('link', { name: 'AI configuration' }).click()
  await page.waitForURL('**/settings/actors')
  await expectCurrent('AI configuration')
  await trail.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.waitForURL('**/settings/profile')

  await icons.getByRole('button', { name: 'Projects', exact: true }).click()
  await projects.getByRole('link', { name: /Rinto PMO/ }).waitFor()
  await page.getByRole('heading', { name: 'Profile', exact: true }).waitFor()
  await contextPanel.getByRole('button', { name: 'New project', exact: true }).click()
  await page.getByRole('dialog', { name: 'New project' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await projects.getByRole('link', { name: /Rinto PMO/ }).click()
  await page.waitForURL('**/projects/pmo')
  const projectTabs = contextPanel.getByRole('tablist', { name: 'Project views' })
  await projectTabs.waitFor()
  await projects.waitFor({ state: 'hidden' })
  assert.equal(await title.innerText(), '../ Rinto PMO')
  await expectCurrent('Tasks')
  assert.equal(await page.getByRole('main').getByRole('tablist', { name: 'Project views' }).count(), 0)
  await screenshot('cascade-project-1440')

  await go('/projects/pmo?task=old&keep=1')
  const tasks = projectTabs.getByRole('tab', { name: 'Tasks', exact: true })
  const requirements = projectTabs.getByRole('tab', { name: 'Requirements', exact: true })
  await tasks.focus()
  await page.keyboard.press('ArrowUp')
  assert.equal(await requirements.evaluate((item) => item === document.activeElement), true)
  await page.keyboard.press('Enter')
  await page.waitForURL('**/projects/pmo?keep=1&tab=requirements')
  await expectCurrent('Requirements')
  await page.goBack()
  assert.equal(await tasks.getAttribute('aria-selected'), 'true')

  await projectTabs.getByRole('tab', { name: 'Settings', exact: true }).click()
  const sections = contextPanel.getByRole('navigation', { name: 'Project settings sections' })
  await sections.getByRole('button', { name: 'General', exact: true }).waitFor()
  await projectTabs.waitFor({ state: 'hidden' })
  assert.equal(await title.innerText(), '../../ Project settings')
  await sections.getByRole('button', { name: 'Repositories', exact: true }).click()
  await expectCurrent('Repositories')
  await screenshot('cascade-project-settings-1440')
  await trail.getByRole('link', { name: 'Rinto PMO', exact: true }).click()
  await projectTabs.waitFor()
  await expectCurrent('Tasks')
  await trail.getByRole('button', { name: 'Projects', exact: true }).click()
  await projects.getByRole('link', { name: /Rinto PMO/ }).waitFor()
  await projectTabs.waitFor({ state: 'hidden' })
  await page.getByRole('main').getByRole('heading', { name: 'Tasks', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await projectTabs.waitFor()

  await page.setViewportSize({ width: 390, height: 844 })
  await noOverflow()
  await trail.getByRole('button', { name: 'Projects', exact: true }).click()
  await projects.getByRole('link', { name: /Rinto PMO/ }).waitFor()
  await projects.getByRole('link', { name: /Rinto PMO/ }).click()
  await contextPanel.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Context panel', exact: true }).click()
  await projectTabs.getByRole('tab', { name: 'Requirements', exact: true }).click()
  await contextPanel.waitFor({ state: 'hidden' })
  await expectCurrent('Requirements')
  const pathBox = trail.locator('ol')
  assert.ok(await pathBox.evaluate((el) => el.scrollWidth <= el.clientWidth), 'All project path links fit at 390px')
  assert.equal((await bounds(footer.getByRole('button', { name: /^Switch theme/ }))).height, 44)
  await screenshot('cascade-project-390')

  await page.setViewportSize({ width: 1440, height: 900 })
  await go('/planning?project=pmo')
  const main = page.getByRole('main')
  const planning = contextPanel.getByRole('tablist', { name: 'Planning views' })
  const planningTab = (name) => planning.getByRole('tab', { name, exact: true })
  const projectFilter = contextPanel.getByRole('button', { name: 'Filter by project', exact: true })
  const noPlanningOverflow = async () => {
    await noOverflow()
    assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth), 'Only the views’ own scroll regions may overflow')
  }
  await main.getByRole('heading', { name: 'Plan & review', exact: true }).waitFor()
  await main.getByRole('tablist', { name: 'Planning views' }).waitFor({ state: 'detached' })
  assert.equal(await planning.getAttribute('aria-orientation'), 'vertical')
  assert.equal(await planningTab('Task lanes').getAttribute('aria-selected'), 'true')
  await main.getByRole('region', { name: 'Project task board' }).getByText(planningTask.title).waitFor()
  assert.equal(await projectFilter.innerText(), project.name)
  await noPlanningOverflow()
  await screenshot('planning-board-1440')

  await planningTab('Task lanes').focus()
  await page.keyboard.press('ArrowDown')
  await planningTab('Gantt schedule').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  await page.waitForURL('**/planning?project=pmo&tab=gantt')
  assert.equal(await title.innerText(), 'Planning')
  await expectCurrent('Gantt schedule')
  await main.getByRole('group', { name: 'Week switcher' }).waitFor()
  await projectFilter.click()
  await page.getByRole('menuitemradio', { name: 'All projects', exact: true }).click()
  await page.waitForURL('**/planning?tab=gantt')
  await page.goBack()
  assert.equal(await projectFilter.innerText(), project.name)

  await planningTab('Calibration').click()
  await page.waitForURL('**/planning?project=pmo&tab=calibration')
  await main.getByRole('heading', { name: 'Review by completion week' }).waitFor()
  await expectCurrent('Calibration')
  await noPlanningOverflow()

  await page.setViewportSize({ width: 390, height: 844 })
  await noPlanningOverflow()
  const planningMenuButton = page.getByRole('button', { name: 'Context panel', exact: true })
  await planningMenuButton.click()
  await planningTab('Iteration board').waitFor()
  await screenshot('planning-menu-390')
  await planningTab('Iteration board').press('Enter')
  await page.waitForURL('**/planning?project=pmo&tab=schedule')
  await contextPanel.waitFor({ state: 'hidden' })
  await planningMenuButton.and(page.locator(':focus')).waitFor()
  await expectCurrent('Iteration board')
  await main.getByRole('button', { name: 'Filter backlog by project' }).waitFor()
  await main.getByText(planningTask.title, { exact: true }).waitFor()
  const previous = main.getByRole('button', { name: 'Previous four weeks' })
  assert.equal(await previous.isDisabled(), true)
  await main.getByRole('button', { name: 'Next four weeks' }).click()
  assert.equal(await previous.isEnabled(), true)
  await main.getByRole('button', { name: 'This week', exact: true }).click()
  assert.equal(await previous.isDisabled(), true)
  await noPlanningOverflow()
  await screenshot('planning-iteration-390')
  await trail.getByRole('link', { name: 'Planning', exact: true }).click()
  await page.waitForURL('**/planning')
  await expectCurrent('Task lanes')
  await page.setViewportSize({ width: 1440, height: 900 })

  await go('/documents')
  await contextPanel.getByRole('group', { name: 'Stage' }).getByRole('button', { name: 'Formal', exact: true }).click()
  assert.equal(new URL(page.url()).searchParams.get('status'), 'formal')
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, ['/api/v1/conversations'])
  console.log('Workbench UI passed: projects, panel, URL filters and search, theme/language, create cancel, status dock, resource menu, draft retention, rejected send, document fresh topic, and five viewports; single theme switch, settings/project/planning cascade, all four planning views with URL filters and narrow-screen navigation, breadcrumb jumps, and document stage filter.')
} finally {
  await browser?.close()
  await server.close()
}

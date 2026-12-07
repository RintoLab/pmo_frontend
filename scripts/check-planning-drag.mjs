// Browser regression with mocked API responses; no backend data is mutated.
// Run: node scripts/check-planning-drag.mjs
// Uses installed Chrome, or CHROME_PATH when provided.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createServer } from 'vite'

const html = `<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkbenchContext } from '/src/components/layout/WorkbenchContext.ts';
import { BrowserRouter } from 'react-router-dom';
import { PlanningPage } from '/src/pages/planning/PlanningPage.tsx';
import { FlashProvider, FlashViewport } from '/src/components/ui/flash.tsx';
import { RequirementCardsProvider } from '/src/pages/requirements/RequirementCardsProvider.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate, setActiveLocale } from '/src/i18n/index.ts';
import '/src/index.css';
const locale = new URLSearchParams(location.search).get('locale') || 'zh-CN';
setActiveLocale(locale);
const h = React.createElement;
const rail = document.createElement('div'); rail.style.cssText = 'position:fixed;inset:0 auto 36px 0;width:240px;overflow:auto'; document.body.append(rail);
const context = { panel: rail, setHasPanel() {}, dismissMobilePanel() {}, showPanel() {} };
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale, setLocale() {}, t: (key, params) => translate(locale, key, params)}},
    h(FlashProvider, null, h(RequirementCardsProvider, null, h(WorkbenchContext.Provider, { value: context }, h('main', {style:{marginLeft:'248px'}}, h(PlanningPage)))),
      h('footer', {className: 'workbench workbench-status fixed inset-x-0 bottom-0 flex'}, h(FlashViewport))))));
</script></body></html>`
const server = await createServer({
  configFile: false, cacheDir: 'node_modules/.vite-planning-drag',
  resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [react(), tailwindcss(), {
    name: 'planning-browser-check',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url === '/config.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ resourceLinkAllowedHosts: [] })) }
        if (!req.url?.startsWith('/planning-check')) return next()
        res.setHeader('Content-Type', 'text/html')
        res.end(await server.transformIndexHtml('/planning-check', html))
      })
    },
  }],
})
let browser
try {
  await server.listen()
  const executablePath = process.env.CHROME_PATH ?? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find(existsSync)
  browser = await chromium.launch(executablePath ? { executablePath, headless: true } : { channel: 'chrome', headless: true })
  const base = server.resolvedUrls.local[0]
  const project = { id: 'p1', name: 'Alpha', slug: 'alpha', status: 'active' }
  const otherProject = { ...project, id: 'p2', name: 'Beta', slug: 'beta' }
  const req = (id, parent_id = null, status = 'waiting_analysis', projectValue = project) => ({
    id, title: id, parent_id, project_id: projectValue.id, project: projectValue, status,
    archived_at: null, priority: 3, child_count: 0, status_sequence: 1,
    tracking: { kind: 'leaf', as_of: '2026-10-01T00:00:00Z', status_since: null, effective_minutes: 0, estimate: null },
    workload: { task_count: 99, estimate: { remaining: { expected: 9999 } } },
  })
  const task = (id, requirement_id, extra = {}) => ({
    id, title: id, requirement_id, project_id: 'p1', status: 'open',
    priority: 3, planned_start_on: null, actual_minutes: null,
    estimate: { optimistic: 30, likely: 30, pessimistic: 30, expected: 30 }, ...extra,
  })
  const requirements = [req('Parent'), req('Child', 'Parent', 'analyzing'), req('Leaf', 'Child', 'executing'), req('Sibling', 'Parent'), req('Other', null, 'waiting_analysis', otherProject)]

  async function scenario({ mode = 'success', locale = 'zh-CN', viewport = { width: 1440, height: 1000 } } = {}) {
    const page = await browser.newPage({ viewport })
    page.setDefaultTimeout(8000)
    await page.routeWebSocket('**/socket/**', () => {})
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    let rows = [task('Estimated', 'Leaf'), task('Unestimated', 'Leaf', { estimate: null }), task('Sibling task', 'Sibling'), task('Existing', 'Leaf', { planned_start_on: '2026-10-19' }), task('Other task', 'Other', { project_id: 'p2' })]
    const writes = [], reads = []
    let release
    const gate = new Promise((resolve) => { release = resolve })
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request(), url = new URL(request.url())
      const path = url.pathname.replace('/api/v1', '')
      const reply = (data, status = 200) => route.fulfill({ status, json: data })
      if (request.method() !== 'GET') {
        const body = request.postDataJSON()
        writes.push({ path, method: request.method(), body })
        if (path.startsWith('/requirements/')) {
          await gate
          if (mode === 'conflict') return reply({ error: 'dependency_out_of_order', message: 'Conflict', details: {
            task_id: 'Estimated', planned_start_on: body.planned_start_on,
            depends_on_id: 'External', depends_on_planned_start_on: '2026-11-01',
          } }, 422)
          const target = path.split('/')[2]
          const ownerIds = target === 'Parent' ? ['Leaf', 'Sibling'] : ['Leaf']
          const updates = mode === 'empty' ? [] : rows.filter((row) => ownerIds.includes(row.requirement_id) && !row.planned_start_on)
          rows = rows.map((row) => updates.includes(row) ? { ...row, planned_start_on: body.planned_start_on } : row)
          return reply({ data: { requirement_id: target, planned_start_on: body.planned_start_on, tasks: updates.map((row) => rows.find((updated) => updated.id === row.id)), skipped: [{ task_id: 'Existing', reason: 'already_scheduled' }] } })
        }
        const id = path.split('/')[2]
        if (mode === 'task-conflict') {
          if (request.method() === 'DELETE') return reply({ error: 'fixture_delete_failed', message: 'Task deletion was rejected.' }, 503)
          return reply({ error: 'dependency_out_of_order', message: 'Conflict', details: {
            task_id: id, planned_start_on: body.planned_start_on,
            depends_on_id: 'Existing', depends_on_planned_start_on: '2026-11-01',
          } }, 422)
        }
        rows = rows.map((row) => row.id === id ? { ...row, ...body } : row)
        return reply({ data: rows.find((row) => row.id === id) })
      }
      reads.push(path + url.search)
      if (path === '/requirements') return reply({ data: requirements })
      if (path === '/requirements/label-candidates') return reply({ data: [] })
      if (path === '/projects') return reply({ data: [project, otherProject] })
      if (path === '/tasks') return reply({ data: rows.filter((row) => Boolean(row.planned_start_on) === (url.searchParams.get('scheduled') === 'true')) })
      if (path.endsWith('/dependencies')) return reply({ data: { depends_on: [], dependents: [] } })
      if (path.startsWith('/tasks/')) return reply({ data: task('External', 'external', { planned_start_on: '2026-11-01' }) })
      if (path === '/history') return reply({ data: [] })
      if (path === '/calendar/days') return reply({ data: [], imports: [] })
      if (path === '/schedule') {
        if (mode === 'full') return reply({ data: [{ week: url.searchParams.get('from'), capacity: 100, allocated: 100, calendar_known: true, days: [], overflow: [], blocked: [] }] })
        const scheduled = rows.filter((row) => row.planned_start_on && row.estimate)
        return reply({ data: [{ week: '2026-10-19', capacity: 120, allocated: scheduled.length * 30, calendar_known: true,
          days: [{ day: '2026-10-21', allocated: scheduled.length * 30, capacity: 120, tasks: scheduled.slice(0, 2).map((task) => ({ task, minutes: 30 })) }],
          overflow: scheduled.slice(2), blocked: [],
        }] })
      }
      throw new Error(`Unexpected API call ${path}`)
    })
    await page.goto(`${base}planning-check?tab=schedule&locale=${locale}`)
    await page.locator('[data-requirement-id="Parent"]').waitFor()
    const group = (id) => page.locator(`[data-requirement-id="${id}"]`).first()
    const header = (id) => group(id).locator(':scope > [draggable]')
    const week = page.locator('.planning-week-scroll section').first().locator(':scope > div').first()
    const day = page.locator('.planning-week-scroll section').first().locator(':scope > div').nth(1).locator(':scope > div').nth(2)
    const backlog = page.locator('aside > div').last()
    const expand = (id) => group(id).getByRole('button', { name: id, exact: true }).click()
    const drag = async (source, target, duplicate = false) => {
      const transfer = await page.evaluateHandle(() => new DataTransfer())
      await source.dispatchEvent('dragstart', { dataTransfer: transfer })
      await target.dispatchEvent('dragenter', { dataTransfer: transfer })
      await target.dispatchEvent('dragover', { dataTransfer: transfer })
      await target.dispatchEvent('drop', { dataTransfer: transfer })
      if (duplicate) await target.dispatchEvent('drop', { dataTransfer: transfer })
      await source.dispatchEvent('dragend', { dataTransfer: transfer })
      await transfer.dispose()
    }
    return { page, errors, writes, reads, release, group, header, week, day, backlog, expand, drag, rows: () => rows }
  }

  // A full initial window must not fall back to today or write a guessed date.
  {
    const s = await scenario({ mode: 'full', locale: 'en-US' })
    const before = s.reads.filter(path => path.startsWith('/schedule?')).length
    await s.page.getByRole('button', { name: 'Auto-schedule: Parent', exact: true }).click()
    await s.page.getByText('No free capacity in the next 52 weeks. Nothing scheduled.').waitFor()
    assert.equal(s.writes.length, 0)
    assert.equal(s.reads.filter(path => path.startsWith('/schedule?')).length, before + 2)
    await s.page.close()
    console.log('PASS full planning horizon: read next window, no write')
  }
  // Parent hierarchy, preview excludes scheduled work, pending lock, server count, refresh, overflow.
  {
    const s = await scenario()
    assert.equal(await s.group('Parent').getByRole('button', { name: 'Parent', exact: true }).getAttribute('aria-expanded'), 'false')
    assert.equal(await s.page.getByRole('button', { name: 'Estimated', exact: true }).count(), 0)
    assert.match(await s.header('Parent').innerText(), /待加入 3 条任务/)
    assert.match(await s.header('Parent').innerText(), /已知估时 60m/)
    assert.match(await s.header('Parent').innerText(), /1 条未估时/)
    await s.drag(s.header('Parent'), s.week, true)
    await s.page.getByText('正在加入排期…', { exact: true }).waitFor()
    await s.drag(s.header('Other'), s.day)
    assert.equal(s.writes.length, 1)
    assert.equal(await s.header('Parent').getAttribute('aria-busy'), 'true')
    assert.equal(await s.page.locator('aside').getByText('待加入 3 条任务（含子需求）').count(), 1)
    const beforeReads = s.reads.length
    s.release()
    await s.page.getByText('已实际加入 3 条任务。', { exact: true }).waitFor()
    assert.deepEqual(s.writes, [{ path: '/requirements/Parent/schedule', method: 'POST', body: { planned_start_on: '2026-10-19' } }])
    assert.equal(await s.group('Parent').count(), 0)
    assert.equal(s.rows().find((row) => row.id === 'Existing').planned_start_on, '2026-10-19')
    assert(s.reads.slice(beforeReads).some((path) => path.startsWith('/schedule?')))
    assert(s.reads.slice(beforeReads).some((path) => path.startsWith('/tasks?')))
    assert(s.reads.some((path) => path.includes('parent_id=all')))
    await s.page.getByRole('button', { name: /^Unestimated/ }).waitFor()
    await s.page.getByRole('button', { name: /^Sibling task/ }).waitFor()
    assert.equal(s.errors.length, 0, s.errors.join('\n'))
    await s.page.close()
    console.log('PASS parent, partial scheduling, unestimated, duplicate lock, actual count, refresh and overflow')
  }
  // Nested leaf to exact day, and requirement drops onto backlog must not submit null.
  {
    const s = await scenario({ locale: 'en-US' })
    await s.expand('Parent'); await s.expand('Child')
    assert.equal(await s.group('Leaf').getByRole('button', { name: 'Leaf', exact: true }).getAttribute('aria-expanded'), 'false')
    await s.drag(s.header('Leaf'), s.backlog)
    assert.equal(s.writes.length, 0)
    s.release()
    await s.header('Leaf').dragTo(s.day, { sourcePosition: { x: 5, y: 5 } })
    await s.page.getByText('Added 2 tasks to the schedule.', { exact: true }).waitFor()
    assert.deepEqual(s.writes[0], { path: '/requirements/Leaf/schedule', method: 'POST', body: { planned_start_on: '2026-10-21' } })
    assert.equal(s.rows().find((row) => row.id === 'Sibling task').planned_start_on, null)
    assert.equal(s.rows().find((row) => row.id === 'Existing').planned_start_on, '2026-10-19')
    assert.equal(s.errors.length, 0, s.errors.join('\n'))
    await s.page.close()
    console.log('PASS nested leaf, exact day, English feedback, no requirement unscheduling')
  }
  for (const mode of ['empty', 'conflict']) {
    const s = await scenario({ mode })
    s.release()
    await s.drag(s.header('Parent'), s.day)
    const feedback = mode === 'empty' ? /没有可加入的任务/ : /前置《External》排在/
    const footer = s.page.getByRole('contentinfo')
    await footer.getByRole('status').getByText(feedback).waitFor()
    assert.equal(await s.page.getByText(feedback).count(), 1)
    assert.equal(await s.page.getByRole('main').getByText(feedback).count(), 0)
    await footer.getByRole('button', { name: '清除', exact: true }).press('Enter')
    await footer.locator('[data-slot="flash"]').waitFor({ state: 'detached' })
    assert.match(await s.header('Parent').innerText(), /待加入 3 条任务/)
    assert.equal(s.rows().filter((row) => row.planned_start_on).length, 1)
    assert.equal(s.writes.length, 1)
    assert.equal(s.errors.length, 0, s.errors.join('\n'))
    await s.page.close()
    console.log(`PASS ${mode}, no optimistic partial updates`)
  }
  // Editing and deleting in a modal must leave the screen-bottom flash within its focus trap.
  {
    const s = await scenario({ mode: 'task-conflict', locale: 'en-US', viewport: { width: 390, height: 844 } })
    await s.expand('Parent'); await s.expand('Child'); await s.expand('Leaf')
    await s.group('Leaf').locator('article').filter({ hasText: /^Estimated/ }).getByRole('button', { name: /^Estimated/ }).click()
    const dialog = s.page.getByRole('dialog')
    await dialog.getByRole('button', { name: /Current plan/ }).click()
    const date = s.page.locator('input[type="date"]')
    await date.fill('2026-10-21')
    await date.press('Escape')
    const statusRow = s.page.locator('.workbench-flash-overlay')
    const flashMessage = statusRow.getByRole('status').getByText(/Existing/)
    await flashMessage.waitFor()
    assert.equal(await dialog.locator('[data-slot="dialog-body"]').getByText(/Existing/).count(), 0)
    assert.equal(await s.page.locator('[data-slot="flash"]').count(), 1)
    const box = await statusRow.boundingBox()
    assert.equal(box.y + box.height, 844)
    assert.ok(box.x + box.width <= 390)
    if (process.env.PLANNING_ERROR_SCREENSHOT) {
      await s.page.screenshot({ path: process.env.PLANNING_ERROR_SCREENSHOT, animations: 'disabled' })
    }
    const clear = statusRow.getByRole('button', { name: 'Clear', exact: true })
    await statusRow.getByRole('status').focus()
    await s.page.keyboard.press('ArrowRight')
    await s.page.waitForFunction(() => document.querySelector('.workbench-flash-overlay [role="status"]').scrollLeft > 0)
    await s.page.keyboard.press('Tab')
    assert.ok(await clear.evaluate(el => el === document.activeElement))
    await s.page.keyboard.press('Space')
    await flashMessage.waitFor({ state: 'detached' })
    assert.equal(s.rows().find(row => row.id === 'Estimated').planned_start_on, null)
    await dialog.getByRole('button', { name: 'Delete task', exact: true }).click()
    const confirm = s.page.getByRole('dialog', { name: 'Delete task', exact: true })
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
    await confirm.getByRole('status').getByText('Task deletion was rejected.', { exact: true }).waitFor()
    await confirm.getByRole('button', { name: 'Clear', exact: true }).click()
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await confirm.waitFor({ state: 'hidden' })
    assert.deepEqual(s.writes, [
      { path: '/tasks/Estimated', method: 'PATCH', body: { planned_start_on: '2026-10-21' } },
      { path: '/tasks/Estimated', method: 'DELETE', body: null },
    ])
    assert.deepEqual(s.errors, [])
    await s.page.close()
    console.log('PASS task-detail scheduling failure and nested delete failure are bottom-only, focusable and clearable')
  }
  // Expand tasks, details, project filtering and individual task scheduling/unscheduling.
  {
    const s = await scenario()
    await s.expand('Parent'); await s.expand('Child'); await s.expand('Leaf')
    if (process.env.PLANNING_SCREENSHOT) await s.page.screenshot({ path: process.env.PLANNING_SCREENSHOT, fullPage: true })
    const card = s.group('Leaf').locator('article').filter({ hasText: /^Estimated/ })
    await card.getByRole('button', { name: /^Estimated/ }).click()
    await s.page.getByRole('dialog').waitFor()
    assert(new URL(s.page.url()).searchParams.get('task') === 'Estimated')
    await s.page.keyboard.press('Escape')
    await s.page.getByRole('dialog').waitFor({ state: 'hidden' })
    await s.drag(card, s.day)
    await s.page.waitForFunction(() => !document.querySelector('aside')?.textContent.includes('Estimated'))
    assert.deepEqual(s.writes[0], { path: '/tasks/Estimated', method: 'PATCH', body: { planned_start_on: '2026-10-21' } })
    const scheduled = s.page.locator('.planning-week-scroll article').filter({ hasText: /^Estimated/ })
    await s.drag(scheduled, s.backlog)
    await s.page.locator('aside article').filter({ hasText: /^Estimated/ }).waitFor()
    assert.deepEqual(s.writes[1], { path: '/tasks/Estimated', method: 'PATCH', body: { planned_start_on: null } })
    assert.equal(await s.page.getByRole('button', { name: '筛选 Backlog 项目' }).count(), 0)
    assert.equal(s.errors.length, 0, s.errors.join('\n'))
    await s.page.close()
    console.log('PASS expanded task drag, details, return to backlog without project filtering')
  }
} finally {
  await browser?.close()
  await server.close()
}

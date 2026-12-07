// Run only via planning_live_test.exs on a disposable DB. Real Phoenix /api/v1.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createServer } from 'vite'

const [port, group, alpha, beta, a, b, c, unrelated, monday] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-planning-live', plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, proxy: { '/api': { target, changeOrigin: true } } } })
const read = async path => {
  const res = await fetch(`${target}/api/v1/${path}`, { headers: { Authorization: 'Bearer test-actor-token' } })
  assert.equal(res.status, 200, path)
  return (await res.json()).data
}
const dates = async () => Promise.all([a, b, c, unrelated].map(async id => {
  const row = await read(`tasks/${id}`); assert.equal(row.status, 'open'); return row.planned_start_on
}))
let browser, page
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage({ viewport: { width: 1440, height: 920 }, locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const dir = process.env.PLANNING_SHOTS
  if (dir) await mkdir(dir, { recursive: true })
  const shot = name => dir && page.screenshot({ path: join(dir, `${name}.png`), animations: 'disabled' })
  const errors = [], writes = [], queries = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname === '/api/v1/requirements' && req.method() === 'GET') queries.push(url.searchParams)
    if (url.pathname.startsWith('/api/v1/') && req.method() !== 'GET') writes.push([req.method(), url.pathname, req.postDataJSON()])
  })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
  const base = server.resolvedUrls.local[0]
  const rail = page.locator('#workbench-context'), board = page.locator('.planning-week-scroll')
  const btn = (scope, name) => scope.getByRole('button', { name, exact: true })
  const select = async (scope, label, value) => {
    await btn(scope, label).click(); await page.getByRole('menuitemradio', { name: value, exact: true }).click()
  }
  const groupCard = id => rail.locator(`[data-requirement-id="${id}"]`)
  const remove = title => btn(board, `Remove from schedule: ${title}`).first()
  const confirm = title => btn(board, `Confirm removal from schedule: ${title}`)
  const status = page.locator('footer').getByRole('status')
  async function checkCancellation(view) {
    const first = 'Check manifest', other = 'Verify totals'
    const before = writes.length
    await remove(first).press('Enter')
    await confirm(first).waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    if (view === 'mobile') {
      await confirm(first).evaluate(el => el.closest('article').scrollIntoView({ block: 'nearest', inline: 'center' }))
    }
    await shot(`${view}-confirm-remove`)
    await page.keyboard.press('Escape'); await remove(first).waitFor()
    await remove(first).click()
    await page.getByRole('heading', { name: 'Iteration schedule', exact: true }).click()
    await remove(first).waitFor()
    await remove(first).click(); await remove(other).click()
    await remove(first).waitFor(); await confirm(other).waitFor()
    assert.equal(await board.getByRole('button', { name: /^Confirm removal/ }).count(), 1)
    await task(first).click(); await page.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape'); await remove(other).waitFor()
    await remove(first).click(); await btn(page, 'Next four weeks').click()
    await task(first).waitFor({ state: 'hidden' })
    await btn(page, 'Previous four weeks').click(); await remove(first).waitFor()
    assert.equal(writes.length, before, `${view}: arming and cancelling never write`)
  }
  async function clearOne(title, id, { rejected = false, keyboard = false } = {}) {
    const before = writes.length
    if (keyboard) await remove(title).press('Space')
    else await remove(title).click()
    await confirm(title).waitFor(); assert.equal(writes.length, before)
    if (keyboard) await confirm(title).press('Enter')
    else await confirm(title).click()
    if (rejected) {
      const message = 'Removed: 0. Failed: 1. · Verify totals: Remove dependent task “Sign package” from the schedule first.'
      await status.getByText(message, { exact: true }).waitFor()
      assert.equal(await page.getByText(message, { exact: true }).count(), 1)
      await remove(title).waitFor()
    } else {
      await task(title).waitFor({ state: 'hidden' })
      await status.getByText('Removed: 1. Failed: 0.', { exact: true }).waitFor()
    }
    assert.equal((await read('tasks?live=true&scheduled=false')).some(row => row.id === id), !rejected)
    assert.deepEqual(writes.slice(before), [['PATCH', `/api/v1/tasks/${id}`, { planned_start_on: null }]])
  }
  const task = title => board.getByText(title, { exact: true }).first()
  // A legacy tab with a now-hidden condition must still open the full pending pool.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('rinto.planning.backlog.v1') === null)
      sessionStorage.setItem('rinto.planning.backlog.v1', 'status=cancelled')
  })
  await page.goto(`${base}planning?project=ignored`); await page.waitForURL('**/planning')
  await btn(rail, 'Iteration schedule').click()
  await task('Unrelated scheduled card').waitFor()
  const search = rail.getByRole('searchbox')
  const pending = await read('tasks?live=true&scheduled=false')
  assert.equal(pending.length, 4); assert.equal(new Set(pending.map(row => row.project_id)).size, 2)
  for (const title of ['Quarterly delivery', 'Release checklist', 'Verify manifest', 'Inspect packages', 'Release audit']) await btn(rail, title).click()
  for (const row of pending) await rail.getByText(row.title, { exact: true }).waitFor()
  assert.equal(await rail.locator('article').count(), pending.length)
  assert.equal(await rail.getByText('Unrelated scheduled card', { exact: true }).count(), 0)
  await shot('desktop-all-backlog')
  assert.equal(await btn(rail, 'Filter by status').count(), 0)
  assert.equal(await page.evaluate(() => new URLSearchParams(sessionStorage.getItem('rinto.planning.backlog.v1')).has('status')), false)
  await search.fill('Release'); await select(rail, 'Priority', 'P2')
  for (const value of ['API', 'UI']) {
    await btn(rail, 'Add label').click(); await select(rail, 'Select key', 'area'); await btn(rail, 'Select value').click()
    await groupCard(group).waitFor()
    const before = queries.length
    await page.getByRole('searchbox').last().fill(value); await btn(page, value).waitFor()
    assert.equal(queries.length, before, 'candidate text is not a committed filter')
    await btn(page, value).click()
  }
  await search.fill(''); await groupCard(alpha).waitFor()
  await btn(rail, 'ALL').click(); await groupCard(alpha).waitFor({ state: 'detached' }); await groupCard(group).waitFor()
  await search.fill('does not exist'); await rail.getByText('No matching requirements.').waitFor()
  await search.fill('Release'); await select(rail, 'Sort requirements', 'Created: newest first'); await groupCard(group).waitFor()
  const wire = queries.findLast(query => query.has('label_ids'))
  assert.deepEqual([wire.get('parent_id'), wire.get('name'), wire.get('priority'), wire.get('status'), wire.get('label_match'), wire.get('sort')], ['all', 'Release', '3', null, 'all', 'created'])
  assert.equal(wire.get('label_ids').split(',').length, 2); assert(!wire.has('limit') && !wire.has('project'))
  await rail.getByText('Matched requirements · 1', { exact: true }).waitFor()
  await task('Unrelated scheduled card').waitFor(); await shot('desktop-backlog')
  const crumb = btn(page.getByRole('navigation', { name: 'Workbench path' }), 'Planning')
  await crumb.click(); await btn(rail, 'Iteration schedule').click(); assert.equal(await search.inputValue(), 'Release')
  assert.equal(await btn(rail, 'ALL').getAttribute('aria-pressed'), 'true')
  const week = board.locator(':scope > div > section').nth(1).locator(':scope > div').first()
  await groupCard(group).locator(':scope > [draggable]').dragTo(week)
  await page.getByText('Added 3 tasks to the schedule.', { exact: true }).waitFor()
  assert.deepEqual(await dates(), [monday, monday, monday, monday]); await rail.getByText('No matching requirements.').waitFor()
  await rail.getByText('Matched requirements · 0', { exact: true }).waitFor(); assert.equal(await groupCard(group).count(), 0)
  await checkCancellation('desktop')
  await clearOne('Verify totals', b, { rejected: true }); await shot('desktop-rejected')
  assert.deepEqual(await dates(), [monday, monday, monday, monday])
  await clearOne('Check manifest', a, { keyboard: true }); await groupCard(group).waitFor()
  await page.reload(); await groupCard(group).waitFor(); await remove('Verify totals').waitFor()
  assert.deepEqual(await dates(), [null, monday, monday, monday])
  await shot('desktop-after-refresh')
  await clearOne('Sign package', c)
  assert.deepEqual(await dates(), [null, monday, null, monday])
  // Return to the group on a narrow screen, schedule both pending tasks without dragging.
  await page.setViewportSize({ width: 390, height: 844 }); await btn(page, 'Show context panel').click(); await shot('mobile-backlog')
  const tuesdayDate = new Date(`${monday}T00:00:00Z`); tuesdayDate.setUTCDate(tuesdayDate.getUTCDate() + 1)
  const tuesday = tuesdayDate.toISOString().slice(0, 10)
  await btn(groupCard(group), 'Auto-schedule: Release checklist').click()
  await page.getByText(`Scheduled 2 starting ${tuesday}.`, { exact: true }).waitFor(); await btn(page, 'Show context panel').waitFor()
  assert.deepEqual(await dates(), [tuesday, monday, tuesday, monday])
  await crumb.click(); await btn(rail, 'Iteration schedule').click(); assert.equal(await search.inputValue(), 'Release'); await btn(rail, 'ALL').waitFor()
  await btn(page, 'Hide context panel').click()
  await checkCancellation('mobile')
  await clearOne('Verify totals', b, { rejected: true }); await shot('mobile-rejected')
  assert.deepEqual(await dates(), [tuesday, monday, tuesday, monday])
  await clearOne('Sign package', c); await clearOne('Verify totals', b); await clearOne('Check manifest', a)
  await page.reload(); assert.deepEqual(await dates(), [null, null, null, monday])
  await btn(page, 'Show context panel').click(); await btn(groupCard(group), 'Release checklist').click(); await btn(groupCard(alpha), 'Verify manifest').click()
  await btn(groupCard(alpha), 'Choose date: Check manifest').click(); await page.locator('input[type=date]').fill(monday); await shot('mobile-date'); await btn(page.getByRole('dialog'), 'Confirm').click()
  await task('Check manifest').waitFor(); assert.deepEqual(await dates(), [monday, null, null, monday])
  await btn(page, 'Show context panel').click()
  if (await btn(groupCard(group), 'Release checklist').getAttribute('aria-expanded') === 'false') await btn(groupCard(group), 'Release checklist').click()
  if (await btn(groupCard(alpha), 'Verify manifest').getAttribute('aria-expanded') === 'false') await btn(groupCard(alpha), 'Verify manifest').click()
  await btn(groupCard(alpha), 'Auto-schedule: Verify totals').click(); await page.getByText(`Scheduled 1 starting ${tuesday}.`, { exact: true }).waitFor()
  assert.deepEqual(await dates(), [monday, tuesday, null, monday])
  await btn(page, 'Show context panel').click(); await btn(rail, 'Remove area: UI').click(); await btn(rail, 'Remove area: API').waitFor()
  assert.equal(await btn(rail, 'Remove area: UI').count(), 0); assert.equal(await search.inputValue(), 'Release')
  await page.goto(`${base}calendar?project=ignored`); await page.waitForURL('**/planning?tab=calendar'); await page.getByRole('heading', { name: 'Work calendar', exact: true }).waitFor()
  assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /Calendar/i }).count(), 0)
  for (const id of [group, alpha, beta]) assert.equal((await read(`requirements/${id}`)).status, 'waiting_analysis')
  assert(writes.every(([method, path, body]) => method === 'POST' && path.endsWith('/schedule') || method === 'PATCH' && Object.keys(body).join() === 'planned_start_on'))
  assert(queries.every(query => !query.has('status')), 'Planning never sends a requirement status condition')
  assert.deepEqual(errors, [])
  console.log('PASS: complete unfiltered backlog across projects, all-level intersection, cross-week group drag (3), desktop/mobile inline confirmation, zero-write cancellation, single PATCH, dependency rejection (0/1), refresh, automatic first free date for group and task, narrow manual date, retained filters, old calendar; no deletes or lifecycle writes.')
} catch (error) {
  console.error(await page?.locator('body').innerText()); throw error
} finally { await browser?.close(); await server.close() }

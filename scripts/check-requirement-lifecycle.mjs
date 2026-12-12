// Real list/card and transition UI, with controlled REST responses. Set CHROME_PATH for Chromium.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import { RequirementCardsProvider } from '/src/pages/requirements/RequirementCardsProvider.tsx';
import { RequirementListPage } from '/src/pages/requirements/RequirementListPage.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate, setActiveLocale } from '/src/i18n/index.ts';
import '/src/index.css';
setActiveLocale('en-US');
const h = React.createElement;
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale:'en-US', setLocale() {}, t: (key, params) => translate('en-US', key, params)}},
    h(FlashProvider, null, h(RequirementCardsProvider, null, h(RequirementListPage))))));
</script></body></html>`
const cacheDir = await mkdtemp(join(tmpdir(), 'pmo-lifecycle-vite-'))
const server = await createServer({ configFile: false, cacheDir, resolve: { alias: { '@': resolve('src') } },
  mode: 'test', server: { host: '127.0.0.1', port: 0, open: false }, plugins: [react(), tailwindcss(), {
    name: 'requirement-lifecycle-browser-check', configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/lifecycle-check')) return next()
        res.setHeader('Content-Type', 'text/html')
        res.end(await server.transformIndexHtml('/lifecycle-check', html))
      })
    },
  }],
})
const start = '2026-12-11T09:00:00Z'
const end = '2026-12-11T10:00:00Z'
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const estimate = { optimistic: 30, likely: 60, pessimistic: 120, expected: 65, difficulty: 5 }
const workload = { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } }
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
  const base = new URL('lifecycle-check', server.resolvedUrls.local[0])
  const labels = { backlog: 'Backlog', in_design: 'In Design', todo: 'To Do', in_progress: 'In Progress', done: 'Done', cancelled: 'Cancelled' }
  async function setup({ mode, width = 1100, search = '', archived = false, initial = 'in_design' } = {}) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'UTC', reducedMotion: 'reduce' })
    page.setDefaultTimeout(8000)
    await page.routeWebSocket('**/socket/**', () => {})
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const writes = []
    const receipts = new Map()
    const rows = []
    let description = 'Deliver readable reports'
    let effective = 60
    let failRead = false
    function append(to_status, occurred_at, command_id = null, reported_minutes = null) {
      const sequence = rows.length + 1
      const row = { id: `row-${sequence}`, requirement_id: 'leaf', sequence, actor_id: null, command_id,
        from_status: rows.at(-1)?.to_status ?? null, to_status, occurred_at, reported_minutes, source: 'rest', leaf_at_transition: true }
      rows.push(row)
      return row
    }
    append('backlog', start)
    if (initial !== 'backlog') append(initial, start)
    const data = () => ({ id: 'leaf', parent_id: null, child_count: 0, title: 'Export audit records', description, priority: 3,
      status: rows.at(-1).to_status, status_sequence: rows.length, stage: null, archived_at: archived ? end : null,
      inserted_at: start, updated_at: end, documents: [], workload,
      tracking: { kind: 'leaf', as_of: end, effective_minutes: effective, status_since: rows.at(-1).occurred_at, estimate } })
    await page.route('**/api/v1/**', async route => {
      const request = route.request()
      const path = new URL(request.url()).pathname.slice('/api/v1'.length)
      const reply = value => route.fulfill({ json: { data: value } })
      const reject = (status, code, details) => route.fulfill({ status, json: { error: code, message: code, details } })
      if (request.method() === 'PATCH' && path === '/requirements/leaf') {
        description = request.postDataJSON().description
        return reply(data())
      }
      if (request.method() === 'POST' && path === '/requirements/leaf/transitions') {
        const command = request.postDataJSON()
        writes.push(command)
        assert.match(command.command_id, uuid)
        if (receipts.has(command.command_id)) return reply(receipts.get(command.command_id))
        if (writes.length === 1 && mode === 'unconfirmed') return route.abort()
        if (writes.length === 1 && mode === 'version') {
          append('todo', end); append('in_design', end)
          return reject(409, 'requirement_version_conflict')
        }
        if (mode === 'idConflict') return reject(409, 'request_id_conflict')
        if (mode === 'denied') return reject(403, 'forbidden')
        if (mode === 'validation') return reject(422, 'validation_error', { minutes: ['Minutes refused by fixture'] })
        assert.equal(command.expected_sequence, rows.length)
        assert.notEqual(command.to_status, rows.at(-1).to_status)
        assert.equal('review_evidence' in command, false)
        effective = command.minutes ?? 60
        const row = append(command.to_status, end, command.command_id, command.minutes ?? null)
        receipts.set(command.command_id, row)
        if (mode === 'lost' && writes.length === 1) return route.abort()
        if (mode === 'refresh') failRead = true
        return reply(row)
      }
      if (path === '/requirements') {
        assert.notEqual(new URL(request.url()).searchParams.get('status'), 'failed')
        return reply([mode === 'oldResponse' ? { ...data(), status: 'failed' } : data()])
      }
      if (['/prompt_shortcuts', '/tasks', '/actors', '/task-dependencies'].includes(path) || path.startsWith('/requirements/leaf/')) {
        if (path !== '/requirements/leaf/status-log') return reply([])
      }
      if (path === '/requirements/leaf/status-log') {
        const { status, status_sequence } = data()
        return reply({ requirement_id: 'leaf', status, status_sequence, as_of: end, effective_minutes: effective, entries: rows })
      }
      if (path === '/requirements/leaf') return failRead ? reject(503, 'fixture_unavailable') : reply(data())
      throw new Error(`Unexpected request ${request.method()} ${path}`)
    })
    await page.goto(`${base.href}${search}`)
    const openCard = () => page.locator('button[aria-haspopup="dialog"]').filter({ hasText: 'Export audit records' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Change requirement status' })
    const choose = async (from, to) => {
      await page.getByRole('button', { name: `Change status: ${from}`, exact: true }).press('Enter')
      const menu = page.getByRole('menu')
      await menu.waitFor()
      assert.deepEqual((await menu.getByRole('menuitem').allTextContents()).sort(),
        Object.values(labels).filter(label => label !== from).sort())
      for (const heading of ['Not started', 'Active', 'Ended']) {
        await menu.getByText(heading, { exact: true }).waitFor()
      }
      await page.getByRole('menuitem', { name: to, exact: true }).click()
      return dialog
    }
    const close = async () => { assert.deepEqual(errors, []); await page.close() }
    return { page, writes, openCard, choose, dialog, close, rows, allowRead() { failRead = false } }
  }

  async function checkBadge(badge, status) {
    await badge.waitFor()
    assert.equal(await badge.innerText(), labels[status])
    const decoration = node => getComputedStyle(node).textDecorationLine
    assert.equal(await badge.evaluate(decoration), 'none')
    assert.equal(await badge.locator(':scope > span').evaluate(decoration), status === 'cancelled' ? 'line-through' : 'none')
    for (const icon of await badge.locator('svg').all()) assert.equal(await icon.evaluate(decoration), 'none')
  }

  const input = /Minutes for this segment/
  for (const [initial, from] of Object.entries(labels)) {
    const ctx = await setup({ initial, search: initial === 'cancelled' ? '?status=cancelled' : '' })
    if (initial === 'cancelled') {
      await ctx.page.getByRole('button', { name: 'Filter by status' }).click()
      assert.deepEqual(await ctx.page.getByRole('menuitemradio').allTextContents(), ['All statuses', ...Object.values(labels)])
      await ctx.page.keyboard.press('Escape')
      assert.equal(new URL(ctx.page.url()).searchParams.get('status'), 'cancelled')
    }
    await checkBadge(ctx.page.locator(`.requirement-progress-label[data-status="${initial}"]`), initial)
    await ctx.openCard()
    await checkBadge(ctx.page.getByRole('button', { name: `Change status: ${from}` }), initial)
    const box = await ctx.choose(from, initial === 'todo' ? 'Done' : 'To Do')
    await box.waitFor()
    assert.equal(await box.getByLabel(input).count(), ['in_design', 'in_progress'].includes(initial) ? 1 : 0)
    await ctx.page.keyboard.press('Escape')
    await box.waitFor({ state: 'hidden' })
    assert.deepEqual(ctx.writes, [])
    if (initial === 'cancelled') {
      const trigger = ctx.page.getByRole('button', { name: 'Change status: Cancelled' })
      await trigger.and(ctx.page.locator(':focus')).waitFor()
      await ctx.page.keyboard.press('Enter')
      await ctx.page.getByRole('menuitem', { name: 'To Do', exact: true }).press('Enter')
      await box.getByRole('button', { name: 'Confirm' }).press('Enter')
      await box.getByText(/Transition to To Do recorded/).waitFor()
      await box.locator('form').getByRole('button', { name: 'Close' }).press('Enter')
      await checkBadge(ctx.page.getByRole('button', { name: 'Change status: To Do' }), 'todo')
      assert.equal(ctx.writes.length, 1)
    }
    await ctx.close()
  }
  const legacy = await setup({ search: '?status=failed&q=Export&priority=3&label_ids=a,b&label_match=all&sort=created#list' })
  await legacy.page.getByText(/old filter.*failed.*no longer valid/).waitFor()
  const cleaned = new URL(legacy.page.url())
  assert.deepEqual(Object.fromEntries(cleaned.searchParams), { q: 'Export', priority: '3', label_ids: 'a,b', label_match: 'all', sort: 'created' })
  assert.equal(cleaned.hash, '#list')
  await legacy.close()
  const incompatible = await setup({ mode: 'oldResponse' })
  await incompatible.page.getByText('The version has changed. Refresh this page.').waitFor()
  assert.equal(await incompatible.page.locator('[data-status]').count(), 0)
  await incompatible.close()
  for (const [value, expected] of [['', 60], ['25', 25], ['0', 0]]) {
    const ctx = await setup({ width: value === '0' ? 390 : 1100, mode: value === '25' ? 'lost' : undefined,
      search: value === '' ? '?status=waiting_acceptance&q=Export' : '' })
    if (!value) await ctx.page.getByText(/old filter.*no longer valid/).waitFor()
    await ctx.openCard()
    const box = await ctx.choose('In Design', 'To Do')
    await box.getByText(/If left blank, approximately 60 min/).waitFor()
    await box.getByLabel(input).fill('2147483648')
    assert.equal(await box.getByRole('button', { name: 'Confirm' }).isDisabled(), true)
    await box.getByLabel(input).fill(value)
    await box.getByRole('button', { name: 'Confirm' }).click()
    if (value === '25') {
      await box.getByText('The transition has not been confirmed.', { exact: true }).waitFor()
      assert.equal(await box.getByLabel(input).isDisabled(), true)
      await box.getByRole('button', { name: 'Retry original submission' }).click()
      assert.deepEqual(ctx.writes[0], ctx.writes[1])
    }
    await box.getByText(/Transition to To Do recorded as #3/).waitFor()
    assert.equal(ctx.rows.length, 3)
    assert.equal(ctx.writes[0].minutes, value ? Number(value) : undefined)
    assert.equal(ctx.rows[2].reported_minutes, value ? Number(value) : null)
    await box.getByRole('button', { name: 'View latest log' }).click()
    await box.getByText(`This item's log · ${expected} min effective`, { exact: true }).waitFor()
    await ctx.close()
  }

  for (const value of ['25', '', '0']) {
    const ctx = await setup({ mode: 'unconfirmed' })
    await ctx.openCard()
    const box = await ctx.choose('In Design', 'To Do')
    await box.getByLabel(input).fill(value)
    await box.getByRole('button', { name: 'Confirm' }).click()
    await box.getByText('The transition has not been confirmed.', { exact: true }).waitFor()
    await box.getByRole('button', { name: 'View latest log' }).click()
    await box.getByText('#2', { exact: true }).waitFor()
    assert.equal(ctx.rows.length, 2)
    await box.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
    const resume = ctx.page.getByRole('button', { name: 'View unconfirmed submission' })
    await resume.waitFor()
    await ctx.page.keyboard.press('Escape')
    await ctx.page.getByRole('dialog').waitFor({ state: 'hidden' })
    if (value === '0') await ctx.page.reload()
    await ctx.openCard()
    await resume.waitFor()
    assert.equal(await ctx.page.getByRole('button', { name: /Change status:/ }).count(), 0)
    await resume.click()
    assert.equal(await box.getByLabel(input).inputValue(), value)
    assert.equal(await box.getByLabel(input).isDisabled(), true)
    assert.equal(await box.getByRole('button', { name: 'Confirm' }).count(), 0)
    assert.equal(ctx.writes.length, 1)
    await box.getByRole('button', { name: 'Retry original submission' }).click()
    await box.getByText(/Transition to To Do recorded as #3/).waitFor()
    assert.equal(ctx.writes.length, 2)
    assert.deepEqual(ctx.writes[1], ctx.writes[0])
    assert.equal(ctx.writes[1].minutes, value ? Number(value) : undefined)
    assert.equal(ctx.rows.length, 3)
    await box.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
    await ctx.page.getByRole('button', { name: 'Change status: To Do' }).waitFor()
    await ctx.close()
  }
  console.log('PASS: #2 log miss, card close/reopen, same-tab reload, immutable original retries (25 / omitted / 0), single #3 receipt.')

  const version = await setup({ mode: 'version' })
  await version.openCard()
  const stale = await version.choose('In Design', 'To Do')
  await stale.getByLabel(input).fill('25')
  await stale.getByRole('button', { name: 'Confirm' }).click()
  await stale.getByText('Now: In Design #4').waitFor()
  assert.equal(await stale.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  await stale.getByRole('button', { name: 'View latest log' }).click()
  await stale.getByText('#4', { exact: true }).waitFor()
  assert.equal(version.writes.length, 1)
  await stale.getByRole('button', { name: 'Choose again from the latest status' }).click()
  await version.choose('In Design', 'To Do')
  assert.equal(await stale.getByLabel(input).inputValue(), '')
  await stale.getByRole('button', { name: 'Confirm' }).click()
  await stale.getByText(/recorded as #5/).waitFor()
  assert.notEqual(version.writes[0].command_id, version.writes[1].command_id)
  assert.equal(version.writes[1].expected_sequence, 4)
  await version.close()

  const refresh = await setup({ mode: 'refresh' })
  await refresh.openCard()
  const recorded = await refresh.choose('In Design', 'Cancelled')
  await recorded.getByText(/Only this item’s schedule|Only this item's schedule/).waitFor()
  await recorded.getByRole('button', { name: 'Confirm' }).click()
  await recorded.getByText(/was recorded as #3; reread/).waitFor()
  refresh.allowRead()
  await recorded.getByRole('button', { name: 'View latest log' }).click()
  await recorded.getByText(/Transition to Cancelled recorded as #3/).waitFor()
  assert.equal(refresh.writes.length, 1)
  await refresh.close()

  for (const mode of ['idConflict', 'denied', 'validation']) {
    const ctx = await setup({ mode })
    await ctx.openCard()
    const box = await ctx.choose('In Design', 'Done')
    await box.getByRole('button', { name: 'Confirm' }).click()
    if (mode === 'idConflict') {
      await box.getByText(/ID was used for different values/).waitFor()
      assert.equal(await box.getByRole('button', { name: 'Retry original submission' }).count(), 0)
    } else if (mode === 'denied') {
      await box.getByText('You do not have permission to perform this action', { exact: true }).waitFor()
      assert.equal(await ctx.page.getByRole('button', { name: 'Change status: In Design' }).count(), 0)
    } else {
      await box.getByRole('alert').filter({ hasText: 'Minutes refused by fixture' }).first().waitFor()
      assert.equal(await box.getByLabel(input).isEnabled(), true)
    }
    assert.equal(ctx.writes.length, 1)
    await ctx.close()
  }
  const archived = await setup({ archived: true, initial: 'cancelled' })
  await archived.openCard()
  await archived.page.getByText('Archived', { exact: true }).waitFor()
  await checkBadge(archived.page.getByRole('dialog').locator('[data-slot="badge"][data-status="cancelled"]'), 'cancelled')
  assert.equal(await archived.page.getByRole('button', { name: 'Change status: Cancelled' }).count(), 0)
  assert.equal(await archived.page.getByRole('button', { name: 'Edit description' }).count(), 0)
  await archived.close()
  console.log('PASS: six-state menus, badge decoration, keyboard reopening, Esc, filter cleanup, incompatible response, elapsed/25/0, lost-response replay, same-status conflict, failed reread, ID conflict, validation, permission loss, archived read-only')
} finally {
  await browser?.close()
  await server.close()
  await rm(cacheDir, { recursive: true, force: true })
}

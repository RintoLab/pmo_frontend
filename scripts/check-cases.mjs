// Run after pnpm build. All requests use a disposable loopback fixture, never live credentials.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { preview, createServer } from 'vite'
import { chromium } from 'playwright-core'

const id = 'abc01234-0000-4000-8000-0123abcd4567'
const actor = '12345678-0000-4000-8000-000000000000'
const time = '2026-12-19T12:00:00Z'
const record = {
  id, title: '保留离线阅读', conditions: '现场网络不稳定', options: ['下载副本', '在线访问'], decision: '提供本地副本',
  rationale: '网络中断时仍可查看记录', created_at: time, created_by: actor, seq: 7, channel: 'web',
  decided_by: { mode: 'human', people: [{ kind: 'human', label: 'Reviewer', actor_id: null }], basis: { source_index: 1, note: 'Confirmed offline access' } },
  sources: [{ kind: 'chat', locator: 'chat/fixture', version: 'message-2' }],
  last_edit: null, pending_delete: null, label_ids: [], has_more_labels: false,
}
const fact = { id: actor, subject: 'Offline access', applies_to: 'Readers', registered_via: { channel: 'web' },
  current_revision_id: null, current: null, history: [], pending: [], archived_at: null, archived_by: null }
const peer = { edge_id: actor, target_id: actor, target_kind: 'fact', display_title: fact.subject, excerpt: null, archived: false, created_at: time }
const list = (items = [], next_cursor = null) => ({ items, next_cursor })
const summary = () => ({
  id, title: record.title, conditions: record.conditions, decision: record.decision, rationale: record.rationale,
  pending_delete: !!record.pending_delete, truncated_fields: [],
})
const mark = { actor_id: actor, channel: 'web', at: time }
const writes = [], errors = []
let linked = false, mode = '', previews = 0, release
const serverOptions = { host: '127.0.0.1', port: 0 }
const server = process.argv.includes('--dev')
  ? await (await createServer({ mode: 'test', server: serverOptions })).listen()
  : await preview({ configFile: false, preview: serverOptions })
const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`
const shots = process.env.SCREENSHOT_DIR
if (shots) mkdirSync(shots, { recursive: true })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ baseURL, locale: 'zh-CN', reducedMotion: 'reduce', hasTouch: true })
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'fixture', resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method()
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const reply = (json, status = 200) => route.fulfill({ status, json })
    if (method !== 'GET') writes.push([method, path, url.search])
    if (path === '/cases' && method === 'POST') {
      assert.equal(req.postDataJSON().decided_by.people[0].label, 'Reviewer')
      return reply({ id, seq: 1 }, 201)
    }
    if (path === '/cases/search') {
      assert.equal(url.searchParams.get('q'), 'offline')
      return reply(list())
    }
    if (path === '/cases') return reply(list([summary()]))
    if (path === '/knowledge-library') return reply(url.searchParams.has('id') ? { tab: 'fact', detail: fact, labels: [], changes: [] } :
      { tab: 'fact', records: [fact], labels: [] })
    if (path === `/facts/${actor}/cases`) {
      if (mode === 'failContext') return reply({}, 500)
      if (mode === 'pages') {
        const rows = Array.from({ length: 6 }, (_, i) => ({ ...summary(), id: id.slice(0, -1) + i, title: 'Item ' + i }))
        return reply(url.searchParams.has('cursor') ? list(rows.slice(5)) : list(rows.slice(0, 5), 'next'))
      }
      return reply(list([summary()]))
    }
    if (path === `/cases/${id}/pending-delete`) {
      record.pending_delete = method === 'PUT' ? mark : null
      record.seq++
      return reply({ id, changed: true })
    }
    if (path === `/cases/${id}/deletion-impact`) {
      if (mode === 'failed') return reply({}, 500)
      if (url.searchParams.has('group')) {
        assert.equal(url.searchParams.get('expected_seq'), String(record.seq))
        assert.equal(url.searchParams.get('group'), 'facts')
        return reply({ seq: mode === 'stale' ? record.seq + 1 : record.seq, group: mode === 'wrong' ? 'habits' : 'facts', ...list() })
      }
      previews++
      const paged = mode === 'stale' || mode === 'wrong'
      const data = { case: { ...record }, counts: { facts: mode === 'bad-count' ? 0 : paged ? 2 : Number(linked), habits: 0, outbound_cases: 0, inbound_cases: 0, labels: 0 },
        peers: { facts: list(linked ? [peer] : [], paged ? 'next' : null), habits: list(), outbound_cases: list(), inbound_cases: list() } }
      if (mode === 'delayed') {
        data.case.title = 'stale-session'
        await new Promise(resolve => { release = resolve })
      }
      return reply(data)
    }
    if (path === `/cases/${id}/links`) return reply(list(linked && url.searchParams.get('target_kind') === 'fact' ? [peer] : []))
    if (path === `/cases/${id}/links/fact/${actor}`) {
      linked = method === 'PUT'
      record.seq++
      return reply({ id: actor, changed: true })
    }
    if (path === `/cases/${id}/edits`) return reply(list())
    if (path === `/cases/${id}`) {
      if (method === 'PATCH') return reply({ error: 'case_seq_conflict' }, 409)
      if (method !== 'DELETE') return reply(record)
      assert.equal(req.postData(), null)
      assert.equal(url.search, `?expected_seq=${record.seq}`)
      if (mode === 'lost') return route.abort()
      if (mode === 'conflict') return reply({ error: 'case_seq_conflict' }, 409)
      return route.fulfill({ status: 204 })
    }
    return reply({ data: [] })
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.locator('main, [data-slot=dialog-content], [data-slot=dialog-body], [data-slot=dialog-footer], [data-case-context-slot]').evaluateAll(nodes =>
      nodes.some(n => n.scrollWidth > n.clientWidth + 2))
    assert.equal(overflow, false, name)
    if (shots) await page.screenshot({ path: join(shots, `${name}.png`), animations: 'disabled' })
  }
  const detail = () => page.getByRole('heading', { name: record.title, exact: true }).first().waitFor({ timeout: 12000 }).catch(async e => {
    console.error('Case detail did not load:', page.url(), errors, await page.locator('body').innerText())
    throw e
  })
  await page.goto('/cases')
  await page.getByRole('link', { name: record.title }).waitFor({ timeout: 12000 }).catch(async e => {
    console.error('Case list did not load:', errors, await page.locator('body').innerText())
    throw e
  })
  await page.setViewportSize({ width: 390, height: 840 })
  await shot('case-list')
  await page.getByRole('searchbox', { name: '关键词检索' }).fill('offline')
  await button('检索').click()
  await page.getByText('没有符合条件的记录').waitFor()
  await button('清除筛选').click()
  await page.getByRole('link', { name: record.title }).waitFor()
  await button('登记案例').tap()
  await button('保存').click()
  await dialog.locator('[aria-invalid=true]').first().waitFor()
  assert.equal(writes.length, 0)
  for (const [path, value] of Object.entries({ title: record.title, conditions: record.conditions, 'options.0': 'Download', decision: record.decision,
    rationale: record.rationale, 'decided_by.people.0.label': 'Reviewer', 'decided_by.basis.note': 'Confirmed', 'sources.0.locator': 'chat/fixture', 'sources.0.version': 'msg-1' })) {
    await dialog.locator(`[id$="-${path}"]`).fill(value)
  }
  await shot('case-form')
  await button('保存').click()
  await detail()
  assert.deepEqual(writes.splice(0), [['POST', '/cases', '']])
  await button('勘误').click()
  await dialog.locator('[id$="-decision"]').fill('Draft correction')
  await dialog.locator('[id$="-correction_note"]').fill('Correction')
  await button('保存').click()
  await button('核对当前记录').click()
  await dialog.getByText(/当前记录 · #/).waitFor()
  assert.equal(await dialog.locator('[id$="-decision"]').inputValue(), 'Draft correction')
  await button('取消').click()
  await button('添加关联 · 事实').click()
  await page.getByRole('radio', { name: /Offline access/ }).check()
  await button('选择').click()
  await button('解除关联').waitFor()
  await button('解除关联').click()
  await button('解除关联').waitFor({ state: 'hidden' })
  await button('作废（标为待删除）').click()
  await button('取消待删除').click()
  await button('作废（标为待删除）').waitFor()
  assert.deepEqual(writes.splice(0).map(([method, path]) => `${method} ${path.split('/').at(-1)}`),
    [`PATCH ${id}`, `PUT ${actor}`, `DELETE ${actor}`, 'PUT pending-delete', 'DELETE pending-delete'])

  const open = () => button('删除').click()
  const proceed = button('我已核对影响，继续')
  const permanent = button('永久删除')
  const suffix = dialog.getByRole('textbox')
  for (const hasPeer of [false, true]) for (const marked of [false, true]) {
    linked = hasPeer
    record.pending_delete = marked ? mark : null
    await page.goto(`/cases/${id}`)
    await detail()
    await open()
    await proceed.waitFor()
    await dialog.getByText(`事实 · ${Number(linked)}`, { exact: true }).waitFor()
    await proceed.press('Enter')
    await suffix.waitFor()
    assert.ok(await suffix.evaluate(el => el === document.activeElement))
    await suffix.fill('00000000')
    assert.ok(await permanent.isDisabled())
    await suffix.fill(id.slice(-8))
    await suffix.press('Enter')
    assert.ok(await permanent.isEnabled())
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(writes.length, 0)
  }
  mode = 'delayed'
  const start = page.waitForRequest(r => r.url().endsWith('deletion-impact'))
  await open()
  await start
  await button('取消').click()
  mode = ''
  await open()
  await proceed.waitFor()
  release()
  await shot('case-impact')
  assert.equal(await dialog.getByText('stale-session').count(), 0)
  await button('取消').click()
  for (mode of ['wrong', 'stale', 'failed', 'bad-count']) {
    await open()
    if (mode === 'wrong' || mode === 'stale') {
      await dialog.locator('summary').click()
      await dialog.getByRole('button', { name: '更多' }).click()
    }
    await dialog.getByRole('alert').waitFor()
    assert.equal(await proceed.count(), 0)
    assert.equal(writes.length, 0)
    await button('取消').click()
  }
  for (mode of ['conflict', 'lost', 'ok']) {
    await open()
    await proceed.dblclick()
    await suffix.waitFor()
    assert.equal(await suffix.inputValue(), '')
    await suffix.fill(id.slice(-8))
    assert.equal(writes.length, 0)
    if (mode === 'ok') await shot('case-confirm')
    await permanent.evaluate(el => { el.click(); el.click() })
    if (mode === 'ok') await page.getByText('案例已永久删除').waitFor()
    else {
      await dialog.getByRole('alert').waitFor()
      if (mode === 'lost') {
        await button('核对当前记录').click()
        await dialog.getByText(/记录仍在/).waitFor()
      }
      await button('取消').click()
    }
    assert.deepEqual(writes.splice(0), [['DELETE', `/cases/${id}`, `?expected_seq=${record.seq}`]])
  }
  mode = 'failContext'
  const origin = `/facts?fact=${actor}&view=history`
  await page.goto(origin)
  await button('案例暂未载入，重试').waitFor()
  mode = ''
  await button('案例暂未载入，重试').click()
  const section = page.locator('[data-case-context-slot]')
  await section.getByText(record.rationale).waitFor()
  assert.equal(await section.count(), 1)
  await section.getByRole('link', { name: record.title }).click()
  await detail()
  await page.locator(`main a[href="${origin}"]`).first().click()
  await page.waitForURL(baseURL + origin)
  await section.waitFor()
  for (const width of [320, 390, 620, 621, 899, 900, 1366]) {
    await page.setViewportSize({ width, height: width === 620 ? 370 : 850 })
    await section.getByText(record.rationale).waitFor()
    await shot(`case-context-${width}`)
  }
  mode = 'pages'
  await page.reload()
  await section.getByText('Item 4').waitFor()
  assert.equal(await section.getByRole('article').count(), 5)
  await section.getByRole('button', { name: '更多' }).click()
  await section.getByText('Item 5').waitFor()
  assert.equal(await section.getByRole('article').count(), 6)
  await page.evaluate(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`/cases/${id}`)
  await detail()
  await button('Remove deletion mark').waitFor()
  await shot('case-detail-en')
  await page.evaluate(() => { document.documentElement.style.zoom = '200%' })
  await shot('case-zoom')
  assert.deepEqual(errors, [])
  console.log(`PASS: ${browser.version()} cases, ${previews} previews, context, keyboard, touch and deletion recovery`)
} finally {
  await browser?.close()
  await server.close()
}

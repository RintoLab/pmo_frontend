// Run after pnpm build. Chromium against synthetic HTTP responses only.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { CHROME_PATH, SCREENSHOT_DIR } = process.env
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true })
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const channel = (n, name, rule_count = 0) => ({ id: id(n), version_id: id(n), channel: 'persistent', name,
  rule_count, enabled: true, ready: true, host: null, bot_id: null, binding_version: null, last_test: null })
const events = ['created', 'updated', 'archived', 'status_changed'].map(event => ({ source: 'pmo', type: `requirement.${event}` }))
const timestamp = '2026-12-20T10:35:01Z'
const identity = { ...events[0], event_id: 'test-1', original_event_id: null, receipt_id: id(7),
  inbound_webhook_id: null, inbound_webhook_name: null }
const deliveries = ['persistent', 'webhook', 'persistent'].map((kind, i) => ({
  rule_id: id(6), delivery_id: id(10 + i), channel: kind, target_id: id(i + 1), version_id: id(i + 1),
  state: i === 2 ? 'failed' : 'succeeded', reason: null, uncertain: false, next_attempt_at: null, attempts: i ? 1 : 2,
}))
const trigger = { ...identity, instance_id: id(8), rule_id: id(6), triggered_at: timestamp,
  state: 'partial_failure', total: 3, succeeded: 2, deliveries: deliveries.map((row, i) => ({ ...row,
    attempt_log: (i ? [row.state] : ['failed', 'succeeded']).map((state, j) => ({
      number: j + 1, state, started_at: timestamp, finished_at: timestamp,
    })),
  })) }
const rule = { id: id(6), name: 'Release', target_ids: [id(1), id(2)], inputs: [{ ...events[0], source_id: null }],
  events: [events[0].type], enabled: true, retired_inputs: [], latest: trigger }

async function check(browser, locale) {
  const zh = locale === 'zh-CN'
  const page = await browser.newPage({ locale, colorScheme: zh ? 'light' : 'dark', viewport: { width: 1260, height: 840 } })
  page.setDefaultTimeout(5000)
  const errors = [], writes = []
  const legacyId = id(24)
  const legacyRule = { ...rule, id: id(25), latest: null, name: 'Legacy', target_ids: [legacyId] }
  const targets = [channel(1, 'ops', 1), { id: id(2), name: 'ops', channel: 'webhook', ready: true },
    channel(3, 'archive'), { id: id(4), name: 'Team', channel: 'feishu', ready: true, bot_id: id(5), binding_version: 1 },
    { id: legacyId, version_id: legacyId, name: null, channel: 'webhook', enabled: false, ready: false,
      host: null, bot_id: null, binding_version: null, last_test: null, rule_count: 1 }]
  const rules = [rule, { ...rule, id: id(20), latest: null, enabled: false, name: 'Conflict', target_ids: [id(1), id(4)] }, legacyRule]
  let unauthorized = true, denyCopy = false, retryPending = false
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const send = (json, status = 200) => route.fulfill({ json, status })
    if (url.pathname === '/config.json') return send({ resourceLinkAllowedHosts: [] })
    if (url.pathname === '/notifications' && denyCopy) {
      const response = await route.fetch()
      return route.fulfill({ response, headers: { ...response.headers(), 'Permissions-Policy': 'clipboard-write=()' } })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace('/api/v1/notifications/', '')
    const method = request.method()
    if (method !== 'GET') writes.push([method, path, request.postDataJSON()])
    if (path === 'targets' && method === 'GET') {
      if (unauthorized) {
        unauthorized = false
        return send({ error: { code: 'unauthorized' } }, 401)
      }
      return send({ targets })
    }
    if (path === 'targets' && method === 'POST') {
      const row = channel(9, request.postDataJSON().name.trim())
      targets.push(row)
      return send(row, 201)
    }
    if (method === 'DELETE' && path === `targets/${id(9)}`) {
      targets.pop()
      return route.fulfill({ status: 204 })
    }
    if (method === 'DELETE' && [1, 3].some(n => path === `targets/${id(n)}`)) {
      const blockers = path.endsWith(id(1)) ? { rule_selections: 1 } : { deliveries: 2 }
      return send({ error: { code: 'notification_in_use', details: { blockers } } }, 409)
    }
    if (path === 'events') return send({ events })
    if (path === 'rules' && method === 'GET') return send({ rules })
    if (path === 'rules' && method === 'POST') {
      const body = request.postDataJSON()
      const created = { ...body, id: id(23), retired_inputs: [], latest: null,
        events: body.inputs.map(x => x.type), inputs: body.inputs.map(x => ({ ...x, source: 'pmo' })) }
      rules.push(created)
      return send(created, 201)
    }
    if (path === `rules/${rule.id}` && ['PUT', 'PATCH'].includes(method)) {
      rules[0] = { ...rules[0], enabled: request.postDataJSON().enabled }
      return send(rules[0])
    }
    if (path === `rules/${legacyRule.id}` && method === 'PATCH') {
      const index = rules.findIndex(row => row.id === legacyRule.id)
      rules[index] = { ...rules[index], enabled: request.postDataJSON().enabled }
      return send(rules[index])
    }
    if (path === `rules/${rule.id}/deliveries/${id(12)}/retry` && method === 'POST') {
      retryPending = true
      return send({ delivery_id: id(12), state: 'pending' }, 202)
    }
    if (path === `rules/${rule.id}/history`) {
      const history = structuredClone(trigger)
      if (retryPending) {
        history.state = 'processing'
        history.deliveries[2].state = 'pending'
      }
      return send({ triggers: [history] })
    }
    if (path === `receipts/${identity.receipt_id}`) return send({ ...identity, accepted_at: timestamp,
      processing: { state: 'matched', reason: null, next_attempt_at: null }, deliveries })
    if (method !== 'GET' || path === 'pull') errors.push(`${method} ${path}`)
    return send({ inbound_webhooks: [], bots: [], data: [] })
  })
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' })
  const article = name => page.getByRole('article', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const cancel = button(zh ? '取消' : 'Cancel', dialog)
  const focus = async locator => {
    await locator.waitFor()
    await page.waitForFunction(el => document.activeElement === el, await locator.elementHandle())
  }
  const shot = async label => {
    const overflow = await page.locator('main, [role=dialog], [data-slot=dialog-body], article, #outputs').evaluateAll(nodes =>
      nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.tagName, el.scrollWidth, el.clientWidth]))
    assert.deepEqual(overflow, [], `${label}: ${JSON.stringify(overflow)}`)
    if (SCREENSHOT_DIR) await page.screenshot({ path: join(SCREENSHOT_DIR, `${locale}-${label}.png`), animations: 'disabled' })
  }
  await page.goto(`${origin}/notifications?tab=targets`)
  const add = button(zh ? '添加持久化目标' : 'Add persistent target')
  await page.getByText(zh ? /检查 PMO 访问凭据/ : /Check your PMO access/).waitFor()
  assert(await add.isDisabled())
  await button(zh ? '重新读取' : 'Try again').click()
  await article('ops').waitFor()
  const legacyCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: legacyId, exact: true }) })
  await legacyCard.getByText(zh ? '不可用' : 'Unavailable', { exact: true }).waitFor()
  await legacyCard.getByText(zh ? '1 条规则引用' : 'Rules: 1', { exact: true }).waitFor()
  await button(zh ? '编辑 Webhook' : 'Edit webhook', legacyCard).click()
  // ID is display-only and must not be saved as a synthesized name.
  assert.equal(await dialog.getByRole('textbox').first().inputValue(), '')
  await cancel.click()
  await add.click()
  const field = dialog.getByRole('textbox')
  await focus(field)
  await page.keyboard.press('Escape')
  await focus(add)
  await page.keyboard.press('Enter')
  await focus(field)
  const longName = '渠道  ' + 'x'.repeat(243) + '🌱'
  assert.equal(Buffer.byteLength(longName), 255)
  for (const bad of ['   ', longName + ' ']) {
    await field.fill(bad)
    await field.press('Enter')
    await dialog.getByRole('alert').waitFor()
    assert.equal(await field.getAttribute('aria-invalid'), 'true')
  }
  assert.equal(writes.length, 0)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot('invalid')
  await field.fill(longName)
  await field.press('Enter')
  const created = page.getByRole('article', { name: /渠道/ })
  await focus(created)
  assert.equal(await created.locator('code').textContent(), id(9))
  assert.deepEqual(writes, [['POST', 'targets', { name: longName, channel: 'persistent' }]])
  const ops = article('ops')
  const copy = button(zh ? '复制渠道 ID：ops' : 'Copy channel ID: ops', ops)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  await copy.click()
  await ops.getByText(zh ? '已复制渠道 ID。' : 'Channel ID copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), id(1))
  // A click can grant transient write access even without a stored permission.
  denyCopy = true
  await page.reload()
  await copy.click()
  await ops.getByText(zh ? /手动复制/ : /manually/).waitFor()
  assert.equal(await page.evaluate(() => window.getSelection().toString()), id(1))
  await shot('manual')
  for (const width of [1260, 980, 979, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : width === 390 ? 844 : 840 })
    await created.scrollIntoViewIfNeeded()
    const columns = await ops.evaluate(el => getComputedStyle(el.parentElement).gridTemplateColumns.split(' ').length)
    assert.equal(columns, width >= 980 ? 2 : 1)
    await shot(`targets-${width}`)
  }
  const remove = button(zh ? '删除目标' : 'Delete target', dialog)
  await button(/删除目标|Delete target/, created).click()
  await focus(cancel)
  await shot('delete')
  await remove.click()
  await created.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement?.id === 'add-persistent-target' ||
    document.activeElement?.querySelector('h1'))
  for (const name of ['ops', 'archive']) {
    const opener = button(/删除目标|Delete target/, article(name))
    await opener.click()
    await focus(cancel)
    await remove.click()
    await dialog.getByRole('listitem').waitFor()
    await focus(cancel)
    assert.match(await dialog.getByRole('listitem').innerText(), name === 'ops' ? /1/ : /2/)
    assert.equal(await remove.count(), 0)
    await shot(`blocked-${name}`)
    await page.keyboard.press('Escape')
    await focus(opener)
  }
  await page.getByRole('link', { name: zh ? '前往通知规则' : 'Go to notification rules' }).click()
  const row = article('Release')
  const conflict = article('Conflict')
  assert(await conflict.getByRole('switch').isDisabled())
  await conflict.getByText(/需求事件仅支持|Requirement events support/).waitFor()
  const edit = button(/编辑规则|Edit rule/, row)
  await edit.click()
  const bot = dialog.getByRole('checkbox', { name: /Team/ })
  const group = dialog.locator('#outputs')
  const submit = button(zh ? '保存规则' : 'Save rule', dialog)
  await bot.check()
  await group.getByRole('alert').waitFor()
  await submit.click()
  await focus(group)
  assert.equal(await group.getByRole('checkbox', { checked: true }).count(), 3)
  assert.equal(writes.length, 4)
  for (const [width, height] of [[320, 640], [844, 390], [1260, 840]]) {
    await page.setViewportSize({ width, height })
    await submit.click()
    await focus(group)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const bounds = await dialog.boundingBox()
    assert(bounds.y >= 0 && bounds.y + bounds.height <= height, JSON.stringify(bounds))
    const alert = await group.getByRole('alert').boundingBox()
    const body = await dialog.locator('[data-slot=dialog-body]').boundingBox()
    assert(alert.y >= body.y && alert.y + alert.height <= body.y + body.height)
    await shot(`conflict-${width}`)
  }
  await bot.uncheck()
  await group.getByRole('alert').waitFor({ state: 'detached' })
  await dialog.getByText(/持久化 · ops|Persistent · ops/).waitFor()
  await submit.click()
  await focus(edit)
  assert.deepEqual(writes.slice(4), [['PUT', `rules/${rule.id}`, { name: rule.name, enabled: true,
    inputs: [{ type: events[0].type, source_id: null }], target_ids: [id(1), id(2)] }]])
  const toggle = row.getByRole('switch')
  await toggle.click()
  await row.getByText(/停用后不再匹配|Disabling stops new matches/).waitFor()
  await toggle.click()
  await row.locator('[role=switch][aria-checked=true]').waitFor()
  assert.deepEqual(writes.slice(5).map(x => x[2]), [{ enabled: false }, { enabled: true }])
  const history = button(/查看发送历史|View delivery history/, row)
  await history.click()
  await page.locator('summary').click()
  const enqueued = zh ? '已入队' : 'Enqueued'
  const results = page.locator('details > ul > li')
  await results.first().getByText(enqueued, { exact: true }).first().waitFor()
  assert.equal(await results.first().getByText(enqueued, { exact: true }).count(), 2)
  assert.equal(await results.first().locator('ol li').count(), 2)
  assert.equal(await results.nth(1).getByText(enqueued, { exact: true }).count(), 0)
  assert.equal(await results.getByRole('button').count(), 1)
  await shot('history')
  await results.nth(2).getByRole('button').click()
  await results.nth(2).getByText(zh ? '处理中' : 'Processing', { exact: true }).waitFor()
  assert.equal(await results.nth(2).getByText(enqueued, { exact: true }).count(), 0)
  assert.equal(await results.getByRole('button').count(), 0)
  assert.deepEqual(writes.slice(7).map(([method, path]) => [method, path]), [['POST', `rules/${rule.id}/deliveries/${id(12)}/retry`]])
  await button(/返回通知规则|Back to rules/).click()
  await focus(history)
  await page.setViewportSize({ width: 390, height: 844 })
  const lookup = button(zh ? '按回执 ID 查询' : 'Look up by receipt ID')
  await lookup.click()
  await dialog.getByRole('textbox').fill(identity.receipt_id)
  await dialog.getByRole('textbox').press('Enter')
  await dialog.getByText(enqueued, { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('listitem').count(), 3)
  assert.equal(await dialog.getByText(enqueued, { exact: true }).count(), 1)
  assert.equal(await dialog.locator('ol').count(), 0)
  await shot('receipt')
  await page.keyboard.press('Escape')
  await focus(lookup)

  // New rule: no implicit selection; each requirement event conflicts with a bot.
  await button(zh ? '新建规则' : 'New rule').click()
  await dialog.getByRole('textbox').fill('All changes')
  await dialog.locator('#sources').getByRole('checkbox', { name: 'PMO' }).check()
  const inputs = dialog.locator('#inputs').getByRole('checkbox')
  assert.equal(await inputs.count(), 4)
  assert.equal(await group.getByRole('checkbox', { checked: true }).count(), 0)
  const persistent = group.getByRole('group', { name: zh ? '持久化' : 'Persistent', exact: true })
  const legacyOption = group.getByRole('group', { name: zh ? '出站 Webhook' : 'Outbound webhook', exact: true })
    .getByRole('checkbox', { name: new RegExp(legacyId) })
  for (let i = 0; i < events.length; i++) {
    await inputs.nth(i).check()
    if (i === 0) {
      await legacyOption.waitFor()
      assert(await legacyOption.isDisabled())
      assert.equal(await legacyOption.isChecked(), false)
      await persistent.getByRole('checkbox', { name: /ops/ }).check()
      await bot.check()
    }
    await group.getByRole('alert').waitFor()
    await submit.click()
    await focus(group)
    assert.equal(writes.length, 8)
    await inputs.nth(i).uncheck()
    await group.getByRole('alert').waitFor({ state: 'detached' })
  }
  for (const input of await inputs.all()) await input.check()
  await bot.uncheck()
  await submit.click()
  await article('All changes').waitFor()
  assert.deepEqual(writes.slice(8), [['POST', 'rules', { name: 'All changes', enabled: true,
    inputs: events.map(({ type }) => ({ type, source_id: null })), target_ids: [id(1)] }]])
  const legacyRow = article('Legacy')
  await legacyRow.getByText(legacyId, { exact: true }).waitFor()
  await button(/编辑规则|Edit rule/, legacyRow).click()
  await legacyOption.waitFor()
  assert(await legacyOption.isChecked())
  assert(await legacyOption.isEnabled(), 'An existing unavailable target must remain removable')
  await cancel.click()
  const legacyToggle = legacyRow.getByRole('switch')
  await legacyToggle.click()
  await legacyRow.locator('[role=switch][aria-checked=false]').waitFor()
  assert(await legacyToggle.isDisabled(), 'An unavailable legacy target must not become ready on refresh')
  await legacyRow.getByText(legacyId, { exact: true }).waitFor()
  assert.deepEqual(writes.slice(9), [['PATCH', `rules/${legacyRule.id}`, { enabled: false }]])
  assert.deepEqual(errors, [])
  await page.close()
  console.log(`PASS ${locale}: mixed legacy list, target focus, byte limits, clipboard, deletion, rule conflict and recovery, history and receipt`)
}

let browser
try {
  browser = await chromium.launch({ executablePath: CHROME_PATH })
  for (const locale of ['zh-CN', 'en-US']) await check(browser, locale)
} finally {
  await browser?.close()
  await server.close()
}

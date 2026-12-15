// After pnpm build: node scripts/check-notification-deletion.mjs
// Loopback browser checks with HTTP fixtures; does not verify backend deletion rules.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const event = { source: 'external/gitea', type: 'gitea.workflow_run.completed' }
const types = [event.type, 'gitea.workflow_run.started', 'agent.notification']
const used = '00000000-0000-4000-8000-000000000001'
const idle = '00000000-0000-4000-8000-000000000002'
const fixtureSource = (id, name) => ({ id, name, path: '/webhooks/' + id, url: `${origin}/webhooks/${id}`, supported_events: types })
const fixtureHook = (id, name) => ({ id, name, channel: 'webhook', ready: true, rule_count: 0 })
const bot = { id: 'bot', name: '飞书示例', state: 'ready', binding_version: 1 }
const { SCREENSHOT_DIR, CHROME_PATH } = process.env
const rows = {
  rules: [
    { id: 'disabled', name: '已停用的构建规则', enabled: false, inputs: [{ source_id: used, ...event }], retired_inputs: [], events: [], target_ids: ['used-hook'] },
    { id: 'idle-rule', name: '无历史的规则', enabled: true, inputs: [{ source_id: used, ...event }], retired_inputs: [], events: [], target_ids: ['used-hook'] },
  ],
  'inbound-webhooks': [fixtureSource(used, '构建来源'), fixtureSource(idle, '备用来源')],
  targets: [
    { ...fixtureHook('used-hook', '构建接收器'), rule_count: 2 }, fixtureHook('idle-hook', '备用接收器'),
    { id: 'feishu-binding', name: bot.name, channel: 'feishu', ready: true, bot_id: bot.id, binding_version: 1 },
  ],
}
const writes = []
const errors = []
const blockers = {
  disabled: { counts: { deliveries: 1 }, labels: ['在途或历史投递：1'] },
  [used]: { counts: { rule_selections: 1, receipts: 0 }, labels: ['规则选择引用（含已停用规则）：1'] },
  'used-hook': { counts: { rule_selections: 1, deliveries: 0, tests: 0 }, labels: ['规则选择引用（含已停用规则）：1'] },
}
let browser
try {
  if (SCREENSHOT_DIR) await mkdir(SCREENSHOT_DIR, { recursive: true })
  browser = await chromium.launch({ executablePath: CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const { pathname } = url
    const send = (json, status = 200) => route.fulfill({ json, status })
    if (pathname === '/config.json') return send({ resourceLinkAllowedHosts: [] })
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace('/api/v1/', '')
    const method = request.method()
    if (method === 'GET') {
      if (path === 'notifications/events') return send({ events: types.map(type => ({ type, source: type.startsWith('gitea.') ? 'external/gitea' : 'external/multica' })) })
      if (path === 'notifications/rules/disabled/history') return send({ triggers: [] })
      if (path === 'notify/bots') return send({ bots: [bot] })
      const collection = path.split('/').at(1)
      if (path === `notifications/${collection}` && Object.hasOwn(rows, collection))
        return send({ [collection.replace('-', '_')]: rows[collection] })
      return send({ data: [] })
    }
    writes.push(`${method} ${path}`)
    const [namespace, collection, id] = path.split('/')
    const list = rows[collection]
    const index = list?.findIndex(row => row.id === id) ?? -1
    if (method !== 'DELETE' || namespace !== 'notifications' || index < 0) {
      errors.push(`Unexpected ${method} ${path}`)
      return send({}, 404)
    }
    if (Object.hasOwn(blockers, id))
      return send({ error: {
        code: 'notification_in_use', message: 'Not user-facing copy', details: { blockers: blockers[id].counts },
      } }, 409)
    list.splice(index, 1)
    return route.fulfill({ status: 204 })
  })
  const main = page.getByRole('main')
  const nav = page.getByRole('navigation', { name: '主导航' })
  const notifications = nav.getByRole('link', { name: '通知', exact: true })
  const path = page.getByRole('navigation', { name: '工作台路径' })
  const dialog = page.getByRole('dialog')
  const flash = page.getByRole('contentinfo').getByRole('status')
  const button = (label, scope = main) => scope.getByRole('button', { name: label, exact: typeof label === 'string' })
  const fit = async () => assert(await main.evaluate(el => el.scrollWidth <= el.clientWidth))
  const shot = async name => {
    if (SCREENSHOT_DIR) await page.screenshot({ path: join(SCREENSHOT_DIR, `${name}.png`), animations: 'disabled' })
  }
  const openDeletion = async (kind, name) => {
    const opener = button(`删除${kind}：${name}`)
    await opener.press('Enter')
    await dialog.getByRole('heading', { name: `删除${kind}：${name}`, exact: true }).waitFor()
    assert(await button('取消', dialog).evaluate(el => el === document.activeElement))
    return opener
  }
  const cancelDeletion = async (kind, name, escape = false) => {
    const opener = await openDeletion(kind, name)
    const count = writes.length
    if (escape) await page.keyboard.press('Escape')
    else await button('取消', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(el => el === document.activeElement, await opener.elementHandle())
    assert.equal(writes.length, count)
  }
  const remove = async (kind, name, collection) => {
    const opener = await openDeletion(kind, name)
    const reads = page.waitForResponse(response => response.request().method() === 'GET' &&
      new URL(response.url()).pathname === `/api/v1/notifications/${collection}`)
    await button(`删除${kind}`, dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal((await reads).status(), 200)
    await opener.waitFor({ state: 'detached' })
    await flash.getByText(`已删除「${name}」。`, { exact: true }).waitFor()
    assert(await main.evaluate(el => document.activeElement?.matches('[tabindex="-1"]') && document.activeElement.contains(el.querySelector('h1'))))
  }
  const blocked = async (kind, name, id, screenshot) => {
    const opener = await openDeletion(kind, name)
    await button(`删除${kind}`, dialog).click()
    const alert = dialog.getByRole('alert')
    await alert.getByText('此对象仍有引用或历史记录，无法删除。', { exact: true }).waitFor()
    assert.deepEqual(await alert.getByRole('listitem').allTextContents(), blockers[id].labels)
    assert.equal(await alert.getByText('Not user-facing copy').count(), 0)
    if (screenshot) await shot(screenshot)
    await button('取消', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    assert(await opener.isVisible())
    assert(!await flash.getByText(`已删除「${name}」。`, { exact: true }).count())
  }

  await page.goto(`${origin}/settings/profile`)
  assert.equal(await page.getByRole('navigation', { name: '设置', exact: true }).getByRole('link', { name: /通知/ }).count(), 0)
  await notifications.click()
  await page.waitForURL(`${origin}/notifications`)
  await path.getByRole('link', { name: '通知', exact: true }).waitFor()
  assert.equal(await path.getByText('设置', { exact: true }).count(), 0)
  assert.equal(await notifications.getAttribute('aria-current'), 'page')
  await button('删除规则：无历史的规则').waitFor()
  await shot('rinto-99-desktop-notifications')
  await cancelDeletion('规则', '无历史的规则', true)
  await remove('规则', '无历史的规则', 'rules')
  await blocked('规则', '已停用的构建规则', 'disabled')
  await button('查看发送历史 ›', main.getByRole('article', { name: '已停用的构建规则' })).click()
  await button('← 返回通知规则').click()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${origin}/settings/notifications?tab=sources&focus=idle-source#bookmark`)
  await page.waitForURL(`${origin}/notifications?tab=sources&focus=idle-source#bookmark`)
  await main.getByRole('heading', { name: '备用来源' }).waitFor()
  await fit()
  await shot('rinto-99-mobile-sources')
  await cancelDeletion('来源', '备用来源')
  await remove('来源', '备用来源', 'inbound-webhooks')
  await blocked('来源', '构建来源', used, 'rinto-99-mobile-source-conflict')

  await page.goto(`${origin}/settings/feishu-notify`)
  await page.waitForURL(`${origin}/notifications?tab=targets#feishu-notify`)
  await cancelDeletion('目标', '备用接收器')
  await remove('目标', '备用接收器', 'targets')
  await blocked('目标', '构建接收器', 'used-hook')
  await remove('目标', '飞书示例（绑定版本 1）', 'targets')
  await button('删除 Bot：飞书示例').waitFor()
  await fit()

  await notifications.click()
  await page.waitForURL(`${origin}/notifications`)
  assert.deepEqual(writes, [
    'DELETE notifications/rules/idle-rule', 'DELETE notifications/rules/disabled',
    'DELETE notifications/inbound-webhooks/' + idle, 'DELETE notifications/inbound-webhooks/' + used,
    'DELETE notifications/targets/idle-hook', 'DELETE notifications/targets/used-hook',
    'DELETE notifications/targets/feishu-binding',
  ])
  assert.deepEqual(errors, [])
  console.log('PASS (HTTP fixtures): navigation, legacy URL, confirm/cancel, read-after-delete, refusals including disabled references, and distinct Feishu target deletion.')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

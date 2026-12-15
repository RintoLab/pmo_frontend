// Run after pnpm build. Legacy publication settings are now a retirement flow, not a second editor.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const legacy = {
  id: 'legacy-id',
  name: '旧发布订阅',
  enabled: true,
  destination_host: 'old.invalid',
}
const event = { source: 'pmo', type: 'document.published' }
const rules = []
const readRule = r => ({ ...r, inputs: r.inputs.map(i => ({ ...i, source: 'pmo' })), retired_inputs: [], events: ['document.published'] })
let retired = 0
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      method = req.method()
    if (url.origin !== origin) return route.abort()
    const send = (json) => route.fulfill({ json })
    if (url.pathname === '/config.json')
      return route.fulfill({
        json: { resourceLinkAllowedHosts: [] },
      })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const p = url.pathname.slice('/api/v1'.length)
    if (p === '/publish_webhook_rules' && method === 'GET') return send({ data: [legacy] })
    if (p === '/publish_webhook_rules/legacy-id' && method === 'PATCH') {
      retired++
      assert.deepEqual(req.postDataJSON(), { enabled: false })
      legacy.enabled = false
      return send({ data: legacy })
    }
    if (p === '/publish_webhook_deliveries' && method === 'GET')
      return send({ data: [], page: 1, has_more: false })
    if (p === '/notify/bots') return send({ bots: [] })
    if (p === '/notifications/inbound-webhooks') return send({ inbound_webhooks: [] })
    if (p === '/notifications/events') return send({ events: [event] })
    if (p === '/notifications/targets')
      return send({
        targets: [
          {
            id: 'hook',
            name: '统一接收器',
            channel: 'webhook',
            ready: true,
            host: 'new.invalid',
            rule_count: 0,
          },
        ],
      })
    if (p === '/notifications/rules' && method === 'GET') return send({ rules: rules.map(readRule) })
    if (p === '/notifications/rules' && method === 'POST') {
      assert.equal(legacy.enabled, false)
      const row = { id: 'new', ...req.postDataJSON() }
      rules.push(row)
      return send(readRule(row), 201)
    }
    if (method !== 'GET') errors.push(`Unexpected write ${method} ${p}`)
    return send({ data: [] })
  })
  const button = (name, within = page) => within.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const goToRules = async () => {
    await button('显示上下文面板').click()
    await page.getByRole('navigation', { name: '通知系统' }).getByRole('link', { name: '通知规则', exact: true }).click()
  }
  await page.goto(`${origin}/settings/publish-webhooks`)
  await page.getByText('待停用的旧发布 Webhook', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/notifications')
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'targets')
  assert.equal(new URL(page.url()).hash, '#publish-webhooks')
  await button('停用旧配置').click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(retired, 0)
  async function draft() {
    await button('新建规则').click()
    await dialog.getByRole('textbox', { name: '规则名称' }).fill('发布订阅')
    await dialog.getByRole('checkbox', { name: 'PMO', exact: true }).check()
    await dialog.getByRole('checkbox', { name: /文档发布/ }).check()
    await dialog.getByRole('checkbox', { name: /统一接收器/ }).check()
    await button('保存规则', dialog).click()
  }
  await goToRules()
  await draft()
  await dialog.getByText(/请先在「输出目标」停用/).waitFor()
  assert.equal(await dialog.getByRole('textbox', { name: '规则名称' }).inputValue(), '发布订阅')
  assert.deepEqual(rules, [])
  page.once('dialog', (d) => d.accept())
  await button('管理输出目标', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await button('停用旧配置').click()
  await button('停用旧配置', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('旧发布订阅', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(retired, 1)
  await page.getByText('查看旧发送历史', { exact: true }).click()
  await page.getByText('近期投递', { exact: true }).waitFor()
  await goToRules()
  await draft()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('article', { name: '发布订阅' }).waitFor()
  assert.deepEqual(rules[0].inputs, [{ source_id: null, type: 'document.published' }])
  assert.deepEqual(rules[0].target_ids, ['hook'])
  assert.equal(retired, 1)
  assert.deepEqual(errors, [])
  assert(await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth))
  console.log(
    'PASS: legacy redirect, explicit retirement, preserved history, no legacy/new duplicate enablement in the UI',
  )
} finally {
  await browser?.close()
  await server.close()
}

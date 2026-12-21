// After pnpm build. Synthetic HTTP responses; this does not validate Phoenix writes.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const channel = (n, name) => ({ id: id(n), version_id: id(n), channel: 'persistent', name, enabled: true,
  ready: true, host: null, bot_id: null, binding_version: null, last_test: null })
const rows = [{ id: id(0), channel: 'webhook', name: 'Webhook only', ready: true }]
const add = (n, name) => {
  const ack = channel(n, name)
  rows.push({ ...ack, rule_count: 0 })
  return ack
}
const writes = []
let mode = 'conflict'
let failNextRead = false
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1260, height: 840 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    const { pathname } = url
    const send = (json, status = 200) => route.fulfill({ json, status })
    if (pathname === '/config.json') return send({ resourceLinkAllowedHosts: [] })
    if (!pathname.startsWith('/api/')) return route.continue()
    if (pathname === '/api/v1/notifications/targets' && req.method() === 'GET') {
      if (failNextRead) {
        failNextRead = false
        return send({ error: { code: 'queue_unavailable' } }, 503)
      }
      return send({ targets: rows })
    }
    if (pathname === '/api/v1/notifications/targets' && req.method() === 'POST') {
      const body = req.postDataJSON()
      writes.push(body)
      if (mode === 'conflict') return send({ error: { code: 'channel_name_taken' } }, 409)
      if (mode === 'acknowledged') {
        failNextRead = true
        return send(add(1, body.name.trim()), 201)
      }
      if (mode === 'lost-created') add(2, body.name.trim())
      return route.abort('connectionreset')
    }
    if (pathname === '/api/v1/notifications/targets/' + id(2) && req.method() === 'DELETE') {
      writes.push({ deleteId: id(2) })
      rows.splice(rows.findIndex(x => x.id === id(2)), 1)
      add(3, 'Committed') // Same name is not the original target.
      return route.abort('connectionreset')
    }
    if (req.method() !== 'GET') errors.push(`${req.method()} ${pathname}`)
    return send({ events: [], rules: [], inbound_webhooks: [], bots: [], data: [] })
  })
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('textbox', { name: '渠道名' })
  const button = (label, scope = page) => scope.getByRole('button', { name: label, exact: true })
  const start = () => button('添加持久化目标').click()
  const focused = async locator => page.waitForFunction(el => el === document.activeElement, await locator.elementHandle())
  const save = async name => {
    await field.fill(name)
    // Exercise the synchronous in-flight guard, not just the disabled button.
    await field.evaluate(el => { el.form.requestSubmit(); el.form.requestSubmit() })
  }
  await page.goto(`${origin}/notifications?tab=targets`)
  await start()
  await save('Ops')
  await dialog.getByText('已有同名持久化渠道。').waitFor()
  await focused(field)
  assert.equal(await field.inputValue(), 'Ops')
  assert.equal(await field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'Ops')
  assert.equal(writes.length, 1)
  mode = 'acknowledged'
  await save('  Verified  ')
  const unlisted = page.getByText('已创建，列表尚未更新。')
  await unlisted.waitFor()
  await button('刷新', unlisted.locator('..')).click()
  await focused(page.getByRole('article', { name: 'Verified', exact: true }))
  assert.equal(writes.length, 2)

  mode = 'lost-created'
  await start()
  await save('Committed')
  await dialog.getByText('「Committed」创建结果未知，请先刷新目标列表核对。').waitFor()
  await button('稍后核对', dialog).click()
  await button('刷新核对').click()
  failNextRead = true
  await button('刷新核对', dialog).click()
  await dialog.getByText('列表刷新失败，创建结果仍未知。').waitFor()
  await button('刷新核对', dialog).click()
  await page.getByText('已找到同名渠道。请核对 ID，不能据此确认由谁创建。', { exact: false }).waitFor()
  await focused(page.getByRole('article', { name: 'Committed', exact: true }))
  assert.equal(writes.length, 3)

  mode = 'lost-none'
  await start()
  await save('Webhook only')
  await button('刷新核对', dialog).click()
  await dialog.getByText('本次刷新未找到「Webhook only」，请核对名称后再决定是否提交。').waitFor()
  await button('返回编辑', dialog).click()
  await focused(field)
  assert.equal(await field.inputValue(), 'Webhook only')
  assert.equal(writes.length, 4, JSON.stringify(writes))

  await page.reload()
  await button('删除目标：Committed').click()
  await button('删除目标', dialog).click()
  await dialog.getByText('删除结果未知，请先刷新核对原渠道 ID。').waitFor()
  assert.equal(await button('删除目标', dialog).count(), 0)
  await button('刷新核对', dialog).click()
  await dialog.getByText('列表中已没有原渠道 ID。').waitFor()
  assert.equal(await button('删除目标', dialog).count(), 0)
  assert.deepEqual(writes, [
    { channel: 'persistent', name: 'Ops' }, { channel: 'persistent', name: '  Verified  ' },
    { channel: 'persistent', name: 'Committed' }, { channel: 'persistent', name: 'Webhook only' },
    { deleteId: id(2) },
  ])
  assert.deepEqual(errors, [])
  console.log('PASS (HTTP fixtures): exact create body, double-submit, conflict, acknowledged/unknown recovery and deletion by original ID.')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

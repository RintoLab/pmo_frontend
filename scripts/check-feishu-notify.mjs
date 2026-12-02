// After pnpm build: node scripts/check-feishu-notify.mjs
// Optional: CHROME_PATH and SCREENSHOT_DIR. No requests leave loopback.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const legacyPath = '/settings/feishu-notify'
const targetsPath = '/settings/notifications?tab=targets'
const stamp = () => new Date(Date.now() + 300_000).toISOString()
const fixtureCode = 'binding-fixture-not-a-real-code'
const fixtureToken = 'fixture-actor-only'
// Matches the verified upstream launcher path, with synthetic parameters only.
const qrUrl = 'https://open.feishu.cn/page/launcher?user_code=fixture&createOnly=true'
const rejectedUrl = 'https://open.feishu.cn/page/unapproved?user_code=fixture'
const screenshotDir = process.env.SCREENSHOT_DIR
const sessionKey = 'pmo.feishu-notify.registration-id'
const errors = []
const responseBodies = []
const sessions = new Map()
const bots = new Map()
let requestFailed = false
let helperUnavailable = true
let relayDisabled = false
let registrationUrl = qrUrl
let testWrites = 0
let defaultWrites = 0
let browser

function bot(id, name, state, delta = {}) {
  return { id, name, state, default: false, binding_version: 0, test_id: null,
    challenge_expires_at: null, error_code: null, ...delta }
}

function completeRegistration(id, botRow) {
  bots.set(botRow.id, botRow)
  Object.assign(sessions.get(id), { state: 'registered', bot_id: botRow.id,
    verification_url: null, poll_after: null })
}

async function screenshot(page, name) {
  if (!screenshotDir) return
  mkdirSync(screenshotDir, { recursive: true })
  await page.screenshot({ path: join(screenshotDir, name + '.png'), animations: 'disabled' })
}

try {
  const executablePath = process.env.CHROME_PATH ?? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find(existsSync)
  browser = await chromium.launch({ executablePath })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    try {
      const request = route.request()
      const { pathname, origin: dest } = new URL(request.url())
      if (dest !== origin) return route.abort()
      if (pathname === '/runtime-config.js') return route.fulfill({
        contentType: 'application/javascript',
        body: `globalThis.__RINTO_CONFIG__={apiBaseUrl:'/api/v1',apiToken:'${fixtureToken}'}`,
      })
      if (!pathname.startsWith('/api/')) return route.continue()
      const catalog = pathname.match(/^\/api\/v1\/notifications\/(events|rules|targets)$/)
      if (catalog) return route.fulfill({ json: { [catalog[1]]: [] } })
      if (!pathname.startsWith('/api/v1/notify/')) return route.fulfill({ json: { data: [] } })
      assert.equal(request.headers().authorization, `Bearer ${fixtureToken}`)
      const [resource, id, action] = pathname.slice('/api/v1/notify/'.length).split('/')
      const method = request.method()
      const send = (json, status = 200) => {
        responseBodies.push(JSON.stringify(json))
        return route.fulfill({ json, status, headers: { 'cache-control': 'no-store' } })
      }
      // Server prose is deliberately different from the UI's localized, coded diagnostics.
      const fail = (code, status) => send({ error: { code, message: 'internal diagnostic', request_id: 'fixture' } }, status)
      if (relayDisabled) return fail('relay_disabled', 503)
      if (resource === 'registrations' && method === 'POST' && !id) {
        const name = request.postDataJSON().name
        assert.deepEqual(request.postDataJSON(), { name })
        const key = `session-${sessions.size + 1}`
        const session = { id: key, name, state: 'pending', verification_url: registrationUrl,
          bot_id: null, error_code: null, expires_at: stamp(), poll_after: new Date().toISOString() }
        sessions.set(key, session)
        return send(session, 201)
      }
      if (resource === 'registrations' && method === 'GET' && id) {
        if (requestFailed) {
          requestFailed = false
          return fail('registration_unavailable', 503)
        }
        return sessions.has(id) ? send(sessions.get(id)) : fail('not_found', 404)
      }
      if (resource === 'bots' && method === 'GET' && !id) return send({ bots: [...bots.values()] })
      const row = bots.get(id)
      assert(row, `Unexpected request: ${method} ${pathname}`)
      assert.deepEqual(request.postDataJSON(), { binding_version: row.binding_version })
      if (action === 'binding' && method === 'POST') {
        if (helperUnavailable) return fail('binding_helper_unavailable', 503)
        row.challenge_expires_at = stamp()
        return send({ code: fixtureCode, expires_at: row.challenge_expires_at }, 201)
      }
      if (action === 'test' && method === 'POST') {
        testWrites++
        Object.assign(row, { state: 'testing', error_code: null, test_id: `test-${testWrites}` })
        return send(row, 202)
      }
      if (action === 'default' && method === 'PUT') {
        defaultWrites++
        assert.equal(row.state, 'ready')
        for (const item of bots.values()) item.default = item.id === id
        return send(row)
      }
      throw new Error(`Unhandled request: ${method} ${pathname}`)
    } catch (err) {
      errors.push(String(err))
      return route.abort()
    }
  })

  const text = (label, within = page) => within.getByText(label, { exact: true })
  const button = (name, within = page) => within.getByRole('button', { name, exact: true })
  const qr = page.getByRole('img', { name: '飞书应用注册二维码' })
  const dialog = page.getByRole('dialog')
  const first = page.getByRole('article', { name: '研发通知' })
  const second = page.getByRole('article', { name: '备份通知' })
  async function start(name, label = '新建飞书 bot') {
    await page.getByRole('textbox', { name: 'Bot 名称' }).fill(name)
    await button(label).click()
    await qr.waitFor()
    assert.match(await qr.getAttribute('src'), /^data:image\/png;base64,/)
    assert.equal(await page.getByRole('link', { name: '在飞书打开注册链接' }).getAttribute('href'), qrUrl)
  }

  const openRegistration = () => button('添加飞书 Bot').click()
  const closeRegistration = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }

  // Bookmarks redirect; only the unified Targets screen renders the bot UI.
  await page.goto(`${origin}${legacyPath}`)
  await page.waitForURL(`${origin}${targetsPath}`)
  await page.getByRole('heading', { name: '通知系统', exact: true }).waitFor()
  await text('还没有此类目标。').last().waitFor()
  assert.equal(await page.getByText(/读取失败/).count(), 0)
  await openRegistration()
  await start('拒绝授权夹具')
  await screenshot(page, 'rinto25-desktop-scan-1440x960')
  requestFailed = true
  await page.reload()
  await openRegistration()
  await text('registration_unavailable').waitFor()
  await button('重新查询开通状态').click()
  await qr.waitFor()
  assert.equal(sessions.size, 1)
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), sessionKey), 'session-1')
  Object.assign(sessions.get('session-1'), { state: 'denied', verification_url: null, error_code: 'registration_denied' })
  await text('已拒绝授权。可重新生成二维码再试。').waitFor()
  await qr.waitFor({ state: 'hidden' })

  await start('过期夹具', '重新生成二维码')
  Object.assign(sessions.get('session-2'), { state: 'expired', verification_url: null, error_code: 'registration_expired' })
  await text('二维码已过期。请重新生成后扫码。').waitFor()
  await qr.waitFor({ state: 'hidden' })
  await start('已登记夹具', '重新生成二维码')
  Object.assign(sessions.get('session-3'), { state: 'failed', verification_url: null, error_code: 'app_already_registered' })
  await text('此应用已登记，请在下方查看已有 bot。').waitFor()

  await start('研发通知', '重新生成二维码')
  completeRegistration('session-4', bot('bot-1', '研发通知', 'needs_binding'))
  // The registered bot is shown inline in the onboarding dialog.
  await text('待绑定收件人', dialog.getByRole('article', { name: '研发通知' })).waitFor()
  await closeRegistration()
  await text('待绑定收件人', first).waitFor()
  await button('获取绑定口令', first).click()
  await text('binding_helper_unavailable', first).waitFor()
  assert.equal(await text(fixtureCode).count(), 0)

  await page.setViewportSize({ width: 390, height: 844 })
  await first.scrollIntoViewIfNeeded()
  await screenshot(page, 'rinto25-mobile-binding-helper-390x844')
  helperUnavailable = false
  await button('获取绑定口令', first).click()
  await text(fixtureCode, first).waitFor()
  await first.getByText(/打开单聊/).waitFor()
  assert.equal(await page.evaluate(code =>
    [...Object.values(localStorage), ...Object.values(sessionStorage)].some(value => value.includes(code)), fixtureCode), false)
  await page.reload()
  await first.getByText(/刷新页面不会恢复口令/).waitFor()
  assert.equal(await text(fixtureCode).count(), 0)
  Object.assign(bots.get('bot-1'), { state: 'testing', binding_version: 1,
    challenge_expires_at: null, test_id: 'automatic-test' })
  await text('正在测试', first).waitFor()

  Object.assign(bots.get('bot-1'), { state: 'blocked', error_code: 'feishu_permission_denied' })
  await text('测试受阻', first).waitFor()
  await first.getByText(/检查消息权限及租户审批/).waitFor()
  assert.equal(await button('设为默认', first).count(), 0)
  await button('重新测试私信', first).click()
  await text('正在测试', first).waitFor()
  Object.assign(bots.get('bot-1'), { state: 'blocked', error_code: 'test_delivery_unknown' })
  await first.getByText(/请先在飞书核对/).waitFor()
  await button('重新测试私信', first).click()
  await dialog.getByText(/上次私信的结果未确认/).waitFor()
  await button('重新测试私信', dialog).click()
  await text('正在测试', first).waitFor()
  Object.assign(bots.get('bot-1'), { state: 'ready', error_code: null })
  await text('已就绪', first).waitFor()
  assert.equal(await button('设为默认', first).count(), 0)

  await openRegistration()
  await start('备份通知')
  completeRegistration('session-5', bot('bot-2', '备份通知', 'testing', {
    binding_version: 1, test_id: 'automatic-second-test',
  }))
  await text('正在测试', second).waitFor()
  bots.get('bot-2').state = 'ready'
  await text('已就绪', second).waitFor()
  await closeRegistration()
  assert.equal(await text('默认 bot', second).count(), 0)
  assert.equal(await text('默认 bot', first).count(), 0)
  assert.equal(await button('设为默认', second).count(), 0)
  assert.equal(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth), true)
  await page.setViewportSize({ width: 1440, height: 960 })
  await screenshot(page, 'rinto25-desktop-ready-1440x960')

  assert.equal(await button('撤销收件人绑定', second).count(), 0)
  registrationUrl = rejectedUrl
  await openRegistration()
  await page.getByRole('textbox', { name: 'Bot 名称' }).fill('无效验证地址夹具')
  await button('新建飞书 bot').click()
  await page.getByRole('alert').filter({ hasText: '飞书未返回有效的扫码地址' }).waitFor()
  assert.equal(await qr.count(), 0)
  assert.equal(await page.getByRole('link', { name: '在飞书打开注册链接' }).count(), 0)
  assert(!(await page.locator('main').innerText()).includes(rejectedUrl))

  await closeRegistration()
  relayDisabled = true
  await button('重新测试私信', second).click()
  await button('重新测试私信', dialog).click()
  await page.getByRole('alert').filter({ hasText: 'relay_disabled' }).first().waitFor()
  assert.equal(await button('重新测试私信', second).isDisabled(), true)

  assert.deepEqual(errors, [])
  assert.equal(sessions.size, 6)
  assert.equal(testWrites, 2)
  assert.equal(defaultWrites, 0)
  assert(!responseBodies.some(body => /app_secret|client_secret|tenant_access_token|device_code|open_id/.test(body)))
  assert(!/app_secret|client_secret|tenant_access_token/.test(await page.locator('main').innerText()))
  assert.equal(page.url(), `${origin}${targetsPath}`)
  console.log('Feishu browser fixtures passed: resume, failure paths, linking, retest, no default, second bot and secrets.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}

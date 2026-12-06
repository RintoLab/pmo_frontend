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
const targetsPath = '/notifications?tab=targets#feishu-notify'
const stamp = () => new Date(Date.now() + 300_000).toISOString()
const fixtureCode = 'binding-fixture-not-a-real-code'
const fixtureToken = 'fixture-actor-only'
// Matches the verified upstream launcher path, with synthetic parameters only.
const qrUrl = id => `https://open.feishu.cn/page/launcher?user_code=fixture-${id}&createOnly=true`
const rejectedUrl = 'https://open.feishu.cn/page/unapproved?user_code=fixture'
const screenshotDir = process.env.SCREENSHOT_DIR
const sessionKey = 'pmo.feishu-notify.registration-id'
const errors = []
const responseBodies = []
const sessions = new Map()
const registrationReads = new Map()
const bots = new Map()
let requestFailed = false
let helperUnavailable = true
let relayDisabled = false
let registrationUrl
let beforeCreateResponse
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
      if (pathname === '/config.json') return route.fulfill({
        json: { apiToken: fixtureToken, resourceLinkAllowedHosts: [] },
      })
      if (!pathname.startsWith('/api/')) return route.continue()
      if (pathname === '/api/v1/notifications/inbound-webhooks') return route.fulfill({ json: { inbound_webhooks: [] } })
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
        const session = { id: key, name, state: 'pending', verification_url: registrationUrl ?? qrUrl(key),
          bot_id: null, error_code: null, expires_at: stamp(), poll_after: new Date().toISOString() }
        sessions.set(key, session)
        await beforeCreateResponse?.()
        return send(session, 201)
      }
      if (resource === 'registrations' && method === 'GET' && id) {
        registrationReads.set(id, (registrationReads.get(id) ?? 0) + 1)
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
  const nameInput = dialog.getByRole('textbox', { name: 'Bot 名称' })
  const launcher = dialog.getByRole('link', { name: '在飞书打开注册链接' })
  const readStoredId = () => page.evaluate(key => sessionStorage.getItem(key), sessionKey)
  const isRegistrationRequest = (request, suffix, method) =>
    request.method() === method && new URL(request.url()).pathname === `/api/v1/notify/registrations${suffix}`
  const waitForRead = (id, minReads = 1) => page.waitForResponse(response =>
    isRegistrationRequest(response.request(), `/${id}`, 'GET') && registrationReads.get(id) >= minReads)

  async function start(name, label = '新建飞书 bot') {
    const before = sessions.size
    const id = `session-${before + 1}`
    await nameInput.fill(name)
    await button(label).click()
    await qr.waitFor()
    assert.equal(sessions.size, before + 1, 'One POST per submission')
    assert.match(await qr.getAttribute('src'), /^data:image\/png;base64,/)
    assert.equal(await launcher.getAttribute('href'), qrUrl(id))
    return id
  }

  const addBot = button('添加飞书 Bot')
  const openRegistration = async () => {
    await addBot.click()
    await dialog.waitFor()
  }
  const closeRegistration = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }

  // Bookmarks redirect; only the unified Targets screen renders the bot UI.
  await page.goto(`${origin}${legacyPath}`)
  await page.waitForURL(`${origin}${targetsPath}`)
  await page.getByRole('main').getByRole('heading', { name: '输出目标', exact: true }).waitFor()
  await text('还没有此类目标。').last().waitFor()
  assert.equal(await page.getByText(/读取失败/).count(), 0)
  await openRegistration()
  const [, abandoned] = await Promise.all([waitForRead('session-1'), start('放弃扫码夹具 A')])
  const abandonedQr = await qr.getAttribute('src')
  assert.equal(await readStoredId(), abandoned)
  await button('Close', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await addBot.and(page.locator(':focus')).waitFor()
  const readsAtClose = registrationReads.get(abandoned)
  await openRegistration()
  assert.equal(await nameInput.isVisible(), true, 'Closing pending A must reopen a fresh form')
  assert.equal(await nameInput.inputValue(), '')
  assert.equal(await qr.count(), 0)
  assert.equal(await launcher.count(), 0)
  assert.equal(await readStoredId(), null)
  await screenshot(page, 'rinto82-reopened-form-1440x960')

  const [, resumed] = await Promise.all([waitForRead('session-2', 2), start('拒绝授权夹具 B')])
  const resumedQr = await qr.getAttribute('src')
  assert.notEqual(resumedQr, abandonedQr)
  assert.equal(sessions.size, 2)
  assert.equal(sessions.get(abandoned).state, 'pending')
  assert.equal(registrationReads.get(abandoned), readsAtClose, 'No polling A after dismissal, even while B polls')
  await screenshot(page, 'rinto82-new-qr-1440x960')

  await page.reload()
  requestFailed = true
  await openRegistration()
  await text('registration_unavailable').waitFor()
  await button('重新查询开通状态').click()
  await qr.waitFor()
  assert.equal(await qr.getAttribute('src'), resumedQr)
  assert.equal(await launcher.getAttribute('href'), qrUrl(resumed))
  assert.equal(sessions.size, 2, 'Reload must resume B without a new POST')
  assert.equal(await readStoredId(), resumed)
  Object.assign(sessions.get(resumed), { state: 'denied', verification_url: null, error_code: 'registration_denied' })
  await text('已拒绝授权。可重新生成二维码再试。').waitFor()
  await qr.waitFor({ state: 'hidden' })

  const expired = await start('过期夹具', '重新生成二维码')
  Object.assign(sessions.get(expired), { state: 'expired', verification_url: null, error_code: 'registration_expired' })
  await text('二维码已过期。请重新生成后扫码。').waitFor()
  await qr.waitFor({ state: 'hidden' })
  const failed = await start('已登记夹具', '重新生成二维码')
  Object.assign(sessions.get(failed), { state: 'failed', verification_url: null, error_code: 'app_already_registered' })
  await text('此应用已登记，请在下方查看已有 bot。').waitFor()

  const registered = await start('研发通知', '重新生成二维码')
  completeRegistration(registered, bot('bot-1', '研发通知', 'needs_binding'))
  // The registered bot is shown inline in the onboarding dialog.
  await text('待绑定收件人', dialog.getByRole('article', { name: '研发通知' })).waitFor()
  await start('成功后再次创建夹具')
  await closeRegistration()
  await text('待绑定收件人', first).waitFor()
  await button('获取绑定口令', first).click()
  const flash = page.getByRole('contentinfo').locator('[data-slot="flash"]')
  await flash.getByText(/\(binding_helper_unavailable\)$/).waitFor()
  assert.equal(await first.getByText(/binding_helper_unavailable/).count(), 0)
  assert.equal(await text(fixtureCode).count(), 0)

  await page.setViewportSize({ width: 390, height: 844 })
  await first.scrollIntoViewIfNeeded()
  await screenshot(page, 'rinto25-mobile-binding-helper-390x844')
  await button('清除', flash).click()
  await flash.waitFor({ state: 'detached' })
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
  const secondBot = await start('备份通知')
  completeRegistration(secondBot, bot('bot-2', '备份通知', 'testing', {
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
  registrationUrl = undefined
  await openRegistration()
  const createStarted = Promise.withResolvers()
  const createResponse = Promise.withResolvers()
  beforeCreateResponse = () => {
    createStarted.resolve()
    return createResponse.promise
  }
  try {
    await nameInput.fill('关闭时仍在创建的夹具')
    await button('新建飞书 bot').click()
    await Promise.all([
      page.waitForEvent('requestfailed', request => isRegistrationRequest(request, '', 'POST')),
      createStarted.promise.then(closeRegistration),
    ])
  } finally {
    beforeCreateResponse = undefined
    createResponse.resolve()
  }
  await openRegistration()
  await nameInput.waitFor()
  assert.equal(await nameInput.inputValue(), '')
  assert.equal(await readStoredId(), null)
  assert.equal(await qr.count(), 0)
  await closeRegistration()
  relayDisabled = true
  await button('重新测试私信', second).click()
  await button('重新测试私信', dialog).click()
  await page.getByRole('alert').filter({ hasText: 'relay_disabled' }).first().waitFor()
  assert.equal(await button('重新测试私信', second).isDisabled(), true)

  assert.deepEqual(errors, [])
  assert.equal(sessions.size, 9)
  assert.equal(registrationReads.get(abandoned), readsAtClose)
  assert.equal(testWrites, 2)
  assert.equal(defaultWrites, 0)
  assert(!responseBodies.some(body => /app_secret|client_secret|tenant_access_token|device_code|open_id/.test(body)))
  assert(!/app_secret|client_secret|tenant_access_token/.test(await page.locator('main').innerText()))
  assert.equal(page.url(), `${origin}${targetsPath}`)
  console.log('Feishu browser fixtures passed: dismiss and start fresh, abort in-flight create, resume on reload, terminal states, binding and retest.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}

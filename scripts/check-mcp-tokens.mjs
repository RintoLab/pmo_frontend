// Run after pnpm build. An optional loopback backend must be an empty disposable
// sandbox with at least one enabled Multica agent and a configured web peer.
// Run without MCP_TEST_BACKEND to cover injected failure paths.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const backend = process.env.MCP_TEST_BACKEND
const webBearer = process.env.MCP_TEST_WEB_BEARER || 'fixture-web-bearer'
if (backend && (!/^http:\/\/127\.0\.0\.1:\d+$/.test(backend) || !process.env.MCP_TEST_WEB_BEARER)) {
  throw new Error('Live check requires an isolated loopback sandbox and sandbox web Bearer')
}
const screenshotDir = process.env.SCREENSHOT_DIR
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true })
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: backend ? { '/api': { target: backend, changeOrigin: true } } : {} },
})
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const path = '/api/v1/mcp-tokens'
const actor = { id: 'fixture-agent', name: '联调 Agent' }
const row = {
  id: 'fixture-public-id', actor, status: 'active', capability_keys: ['tool:workset_list'],
  issued_at: '2026-12-03T10:00:00Z', revoked_at: null,
}
const directory = {
  actors: [{ ...actor, kind: 'agent' }],
  tools: [
    { key: 'tool:project_list', kind: 'tool', name: 'project_list', description: 'List projects', aliases: [] },
    { key: 'tool:workset_list', kind: 'tool', name: 'workset_list', description: 'List worksets', aliases: ['review_list'] },
  ],
  resources: [], resource_templates: [],
}
const fixtureSecret = randomUUID()
let writes = 0, deletes = 0, fixtureRows = [], failIssue = true, failRevoke = true, managementClosed = false
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const consoleMessages = []
  const pageErrors = []
  page.on('console', (msg) => consoleMessages.push(msg.text()))
  page.on('pageerror', (err) => pageErrors.push(err.message))
  const secrets = []
  const expectAbsent = async () => {
    assert.equal(await page.getByLabel('Token 明文', { exact: true }).count(), 0)
    const snapshot = JSON.stringify([await context.storageState({ indexedDB: true }), await page.evaluate(() => [location.href, Object.entries(sessionStorage), document.body.innerText]), consoleMessages, pageErrors])
    assert.ok(secrets.every((secret) => !snapshot.includes(secret)), 'Plaintext persisted outside the reveal')
  }
  const screenshot = async (name, mask = []) => {
    if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled', mask, maskColor: '#475569' })
  }
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/@')) return route.abort()
    if (url.pathname === '/config.json') {
      return route.fulfill({ json: { apiToken: webBearer, resourceLinkAllowedHosts: [] }, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (!url.pathname.startsWith(path)) return backend ? route.continue() : route.fulfill({ json: { data: [] } })
    assert.ok(req.headers().authorization === `Bearer ${webBearer}`, 'Expected the existing web Bearer')
    const method = req.method()
    if (method === 'POST') {
      writes++
      if (writes <= 2 || backend) assert.deepEqual(req.postDataJSON().capability_keys, ['tool:workset_list'])
    }
    if (method === 'DELETE') deletes++
    if (backend) return route.continue()
    const send = (json, status = 200) => route.fulfill({ json, status, headers: { 'Cache-Control': 'no-store' } })
    if (managementClosed) return send({ error: 'not_found' }, 404)
    if (url.pathname === `${path}/catalog`) return send(directory)
    if (method === 'GET') return send({ tokens: fixtureRows })
    if (method === 'POST') {
      if (failIssue) {
        failIssue = false
        return route.abort('failed')
      }
      const newRow = { ...row, capability_keys: req.postDataJSON().capability_keys, id: `${row.id}-${writes}` }
      fixtureRows.unshift(newRow)
      return send({ credential: newRow, token: fixtureSecret }, 201)
    }
    if (failRevoke) {
      failRevoke = false
      return send({ error: 'mcp_token_store_unavailable' }, 503)
    }
    fixtureRows = fixtureRows.map((item) => url.pathname === `${path}/${item.id}`
      ? { ...item, status: 'revoked', revoked_at: '2026-12-03T10:01:00Z' }
      : item)
    return route.fulfill({ status: 204 })
  })

  await page.goto(`${origin}/settings/profile`)
  await page.getByRole('link', { name: 'Agent Token', exact: true }).click()
  await page.getByText('尚无凭据', { exact: true }).waitFor()
  const issue = page.getByRole('button', { name: '签发 Token', exact: true })
  const dialog = page.getByRole('dialog')
  const search = dialog.getByRole('searchbox')
  const openForm = async (withGrant) => {
    await issue.click()
    const select = dialog.getByRole('combobox', { name: '归属 Agent' })
    assert.ok(await select.evaluate((node) => node === document.activeElement), 'Initial focus should be on the Agent selector')
    assert.ok(await dialog.getByRole('button', { name: '签发 Token' }).isDisabled())
    await select.selectOption({ index: 1 })
    assert.equal(await dialog.locator('input:checked').count(), 0)
    await search.fill('review_list')
    const grant = dialog.getByRole('checkbox', { name: 'workset_list', exact: true })
    await grant.waitFor()
    assert.equal(await dialog.getByRole('checkbox', { name: 'review_list', exact: true }).count(), 0)
    assert.equal(await dialog.getByText('服务端未注册此类能力。', { exact: true }).count(), 2)
    if (withGrant) await grant.check()
    await search.fill('does not exist')
    await dialog.getByText(`已选择 ${withGrant ? 1 : 0} 项`, { exact: true }).waitFor()
    await search.fill('review_list')
    assert.equal(await grant.isChecked(), withGrant)
  }
  if (!backend) {
    await openForm(true)
    await dialog.getByRole('button', { name: '签发 Token' }).click()
    await dialog.getByText(/未收到有效的签发结果/).waitFor()
    assert.equal(writes, 1)
    assert.ok(await dialog.getByRole('button', { name: '签发 Token' }).isDisabled())
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }

  await openForm(true)
  const beforeSearch = writes
  await search.press('Enter')
  assert.equal(writes, beforeSearch)
  await screenshot('01-issue-desktop')
  const success = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === 'POST' && response.status() === 201)
  await dialog.getByRole('button', { name: '签发 Token' }).click()
  const reply = await success
  assert.match(reply.headers()['cache-control'] ?? '', /\bno-store\b/)
  const { credential, token } = await reply.json()
  secrets.push(token)
  const plaintext = dialog.getByLabel('Token 明文', { exact: true })
  await plaintext.waitFor()
  assert.ok(token.length > 0 && (await plaintext.inputValue()) === token, 'The one-time field should match the server result')
  await dialog.getByRole('button', { name: '复制 Token' }).click()
  await dialog.getByRole('status').getByText('已复制到剪贴板。').waitFor()
  assert.ok(await page.evaluate(async (expected) => (await navigator.clipboard.readText()) === expected, token), 'Copy must use the current issuance')
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await screenshot('02-reveal-masked', [plaintext])
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expectAbsent()
  await page.getByText(credential.id, { exact: true }).waitFor()
  await page.getByText('已授予 1 项能力', { exact: true }).click()
  await page.getByText('tool:workset_list', { exact: true }).waitFor()
  await page.reload()
  await page.getByText(credential.id, { exact: true }).waitFor()
  await expectAbsent()

  await page.setViewportSize({ width: 390, height: 844 })
  const revoke = page.getByRole('button', { name: `撤销 ${credential.actor.name} 的 Token（${credential.id}）` })
  await revoke.click()
  await dialog.getByText(credential.id, { exact: true }).waitFor()
  await dialog.getByText(credential.actor.name, { exact: true }).waitFor()
  await dialog.getByText('tool:workset_list', { exact: true }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '取消' }).evaluate((node) => node === document.activeElement), 'Revocation should focus cancel')
  await screenshot('03-revoke-mobile')
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.equal(deletes, 0)
  if (!backend) {
    await revoke.click()
    await dialog.getByRole('button', { name: '撤销', exact: true }).click()
    await dialog.getByText('凭据存储暂不可用。请稍后刷新清单。').waitFor()
    assert.equal(deletes, 1)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  }
  await revoke.click()
  await dialog.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByText('已撤销', { exact: true }).waitFor()
  assert.equal(await revoke.count(), 0)
  await screenshot('04-list-mobile')

  // Drop a second reveal by reloading the page while it is still open.
  await openForm(Boolean(backend))
  const secondPost = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === 'POST' && response.status() === 201)
  await dialog.getByRole('button', { name: '签发 Token' }).click()
  const second = await (await secondPost).json()
  secrets.push(second.token)
  await plaintext.waitFor()
  await page.reload()
  await page.getByText(second.credential.id, { exact: true }).waitFor()
  await expectAbsent()

  if (!backend) {
    assert.deepEqual(fixtureRows[0].capability_keys, [])
    await openForm(false)
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('Clipboard permission denied') }
    })
    await dialog.getByRole('button', { name: '签发 Token' }).click()
    await plaintext.waitFor()
    await dialog.getByRole('button', { name: '复制 Token' }).click()
    await dialog.getByRole('status').getByText('无法自动复制。请手动复制所选内容。').waitFor()
    assert.ok(await plaintext.evaluate((input) => input.selectionStart === 0 && input.selectionEnd === input.value.length))
    await page.goto(`${origin}/settings/profile`)
    await page.goBack()
    await page.getByRole('heading', { name: 'Agent Token', exact: true }).waitFor()
    await expectAbsent()
    managementClosed = true
    await page.getByRole('button', { name: '刷新清单与目录' }).click()
    await page.getByText('当前网页入口未开放 Agent Token 管理。').waitFor()
    assert.ok(await issue.isDisabled())
    assert.equal(await page.getByRole('heading', { name: '凭据清单' }).count(), 0)
  } else {
    const response = await fetch(`${backend}${path}/${encodeURIComponent(second.credential.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${webBearer}` } })
    assert.equal(response.status, 204)
  }
  assert.equal(pageErrors.length, 0, 'Browser emitted uncaught exceptions')
  console.log(`Agent Token browser check passed (${backend ? 'isolated HTTP' : 'fixture errors and lifecycle'}).`)
} finally {
  await browser?.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}

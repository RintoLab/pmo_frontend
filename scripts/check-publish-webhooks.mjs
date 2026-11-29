// Run after pnpm build: node scripts/check-publish-webhooks.mjs
// Browser integration against deterministic responses; no requests leave loopback.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
let browser
try {
  const executablePath = process.env.CHROME_PATH ?? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find(existsSync)
  browser = await chromium.launch({ executablePath })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const stamp = '2026-11-29T06:30:00Z'
  let rule = {
    id: 'rule-1', name: 'Staging receiver', scope: 'project', project_id: 'p1', enabled: false,
    destination_host: 'example.test', inserted_at: stamp, updated_at: stamp,
  }
  const attempt = {
    number: 1, destination_host: 'example.test', destination_changed: false,
    started_at: stamp, finished_at: stamp, duration_ms: 124, http_status: 503, error: null,
  }
  const delivery = {
    id: 'delivery-1', rule_id: rule.id, rule_name: rule.name, event_id: 'event-1', test: true,
    project_id: 'p1', document_id: 'doc-1', revision_id: 'revision-1', status: 'failed',
    attempt_count: 1, inserted_at: stamp, finished_at: stamp, attempts: [attempt],
  }
  let sent = 0
  let retried = 0
  let patch
  await page.route('**/*', async route => {
    const { pathname, origin: dest } = new URL(route.request().url())
    if (dest !== origin) return route.abort()
    if (pathname === '/runtime-config.js') return route.fulfill({
      contentType: 'application/javascript', body: 'globalThis.__RINTO_CONFIG__={apiBaseUrl:"/api/v1"}',
    })
    if (!pathname.startsWith('/api/')) return route.continue()
    const method = route.request().method()
    const data = (value, status = 200) => route.fulfill({ status, json: { data: value } })
    if (pathname.endsWith('/projects')) return data([{ id: 'p1', name: 'Staging project', slug: 'staging' }])
    if (pathname.endsWith('/publish_webhook_rules')) return data(rule ? [rule] : [])
    if (pathname.endsWith('/publish_webhook_rules/rule-1')) {
      if (method === 'DELETE') {
        rule = null
        return route.fulfill({ status: 204 })
      }
      if (method === 'PATCH') {
        patch = route.request().postDataJSON()
        rule = { ...rule, ...patch }
      }
      return data(rule)
    }
    if (pathname.endsWith('/rule-1/test') && method === 'POST') {
      sent++
      return data({ id: delivery.id, status: 'queued' }, 202)
    }
    if (pathname.endsWith('/publish_webhook_deliveries')) {
      return route.fulfill({ json: { data: sent ? [delivery] : [], page: 1, per_page: 20, has_more: false } })
    }
    if (pathname.endsWith('/delivery-1/retry') && method === 'POST') {
      if (!rule?.enabled) return route.fulfill({ status: 409, json: { error: 'webhook_rule_unavailable' } })
      retried++
      delivery.status = 'succeeded'
      delivery.attempt_count = 2
      delivery.attempts.push({ ...attempt, number: 2, http_status: 204 })
      return data({ id: delivery.id, status: 'queued' }, 202)
    }
    if (pathname.endsWith('/publish_webhook_deliveries/delivery-1')) return data(delivery)
    return data([])
  })
  await page.goto(`${origin}/settings/publish-webhooks`)
  await page.getByText('Staging receiver', { exact: true }).first().waitFor()
  await page.getByRole('heading', { name: 'Publish webhooks' }).waitFor()
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await button('Send test').click()
  await dialog.getByText(/HTTP 503/).waitFor()
  assert.equal(sent, 1)
  await button('Retry delivery').click()
  await dialog.getByText(/rule is disabled or has been removed/).waitFor()
  assert.equal(retried, 0)
  await page.keyboard.press('Escape')
  await button('Edit rule').click()
  assert.equal(await dialog.locator('input[type=url]').inputValue(), '')
  await button('Project scope').click()
  await page.getByRole('menuitemradio', { name: 'All projects' }).click()
  await dialog.getByLabel('Enabled').check()
  await button('Save').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(patch.project_id, null)
  assert.equal(patch.scope, 'all')
  assert.equal('destination_url' in patch, false)
  await button('Delivery details').click()
  await button('Retry delivery').click()
  await dialog.getByText(/HTTP 204/).waitFor()
  await dialog.getByText(/HTTP 503/).waitFor()
  assert.equal(retried, 1)
  if (process.env.EVIDENCE_DIR) await page.screenshot({ path: `${process.env.EVIDENCE_DIR}/attempts.png` })
  await page.keyboard.press('Escape')
  if (process.env.EVIDENCE_DIR) await page.screenshot({ path: `${process.env.EVIDENCE_DIR}/settings.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Remove rule').click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  assert.ok(rule)
  await button('Remove rule').click()
  await dialog.getByRole('button', { name: 'Remove rule' }).click()
  await page.getByText('No delivery rules configured').waitFor()
  await button('Delivery details').click()
  await dialog.getByText(/HTTP 204/).waitFor()
  assert.equal(rule, null)
  assert.deepEqual(errors, [])
  console.log('PASS: disabled-rule test, conflict, scope/address edit, retry history, cancel/remove, retained history at mobile width')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

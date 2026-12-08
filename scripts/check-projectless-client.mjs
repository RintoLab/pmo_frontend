// Invoked by the paired ConnCase; all /api requests go to its real Phoenix router.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [port, requirement] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null,
  proxy: { '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: true } } } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  const forbidden = [], paths = new Set(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    const url = new URL(req.url())
    if (!url.pathname.startsWith('/api/v1/')) return
    const path = url.pathname.slice('/api/v1'.length)
    paths.add(path)
    if (/^\/projects(?:\/|$)|\/refile$/.test(path) || ['project', 'project_id', 'project_slug'].some(key => url.searchParams.has(key)) || /"project(?:_id|_slug)?"\s*:/.test(req.postData() ?? '')) forbidden.push(`${req.method()} ${url.pathname}`)
  })
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
  await page.routeWebSocket('**/socket/**', () => {})
  const base = server.resolvedUrls.local[0]
  await page.goto(base)
  await page.locator(`[data-requirement-link="${requirement}"]`).click()
  await page.waitForURL(`**/requirements/${requirement}`)
  await page.getByRole('article').getByText('Compare each entry with the manifest.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Manage requirement' }).click()
  await page.getByText('Check manifest', { exact: true }).waitFor()

  await page.goto(new URL('/planning?tab=schedule', base).href)
  await page.getByRole('link', { name: 'Shipment checklist', exact: true }).waitFor()
  await page.goto(base)
  await page.getByRole('button', { name: 'New requirement' }).click()
  const dialog = page.getByRole('dialog')
  assert.equal(await dialog.getByText(/project/i).count(), 0)
  await dialog.locator('input[required]').fill('Browser-created requirement')
  const created = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/requirements')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  assert.equal((await created).status(), 201)
  for (const path of ['/requirements', `/requirements/${requirement}`, '/tasks', '/requirement-schedule']) assert.ok(paths.has(path), path)
  assert.deepEqual(forbidden, [])
  assert.deepEqual(errors, [])
  console.log('Created a requirement, opened a linked document, viewed its task and found the requirement in planning. No project requests or fields.')
} finally {
  await browser?.close()
  await server.close()
}

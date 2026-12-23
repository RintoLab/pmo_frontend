// Called by scripts/fixtures/requirement_normalization_client_test.exs with a disposable backend test DB.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [port, parent, block] = process.argv.slice(2)
assert.match(port, /^\d+$/)
const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null,
  proxy: { '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: true } } } })
const original = `[Reference](https://pmo.example.test:8443/r/block/${block})`
const canonical = `[Reference](rinto://block/${block})`
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(9000)
  const origin = new URL(server.resolvedUrls.local[0]).origin
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } })
    return route.continue()
  })
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  const posts = []
  const isCreate = req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/requirements'
  page.on('request', req => { if (isCreate(req)) posts.push(req.postDataJSON()) })
  for (const target of [null, parent]) {
    await page.goto(origin + (target ? `/requirements/${parent}` : '/?view=requirements'))
    if (target) await page.getByRole('button', { name: /^Sub-requirements/ }).click()
    const name = target ? 'Add sub-requirement' : 'New requirement'
    await page.getByRole('button', { name, exact: true }).click()
    const form = page.getByRole('dialog', { name, exact: true })
    const preview = page.getByRole('dialog', { name: 'Review normalized Markdown' })
    const title = target ? 'Live child normalized' : 'Live root normalized'
    await form.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
    const description = form.getByRole('textbox', { name: /^Description/ })
    await description.fill(original)
    const create = form.getByRole('button', { name: 'Create', exact: true })
    const first = posts.length
    const submit = async () => {
      const result = page.waitForResponse(res => isCreate(res.request()))
      await create.click()
      return result
    }
    const denied = await submit()
    assert.equal(denied.status(), 422)
    assert.equal((await denied.json()).details.markdown, canonical)
    await preview.getByText(canonical, { exact: true }).waitFor()
    await preview.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(await description.inputValue(), original)
    assert.equal(posts.length, first + 1)
    assert.equal((await submit()).status(), 422)
    await preview.getByRole('button', { name: 'Use this text without submitting', exact: true }).click()
    assert.equal(await description.inputValue(), canonical)
    assert.equal(posts.length, first + 2)
    const saved = await submit()
    assert.equal(saved.status(), 201)
    const { data } = await saved.json()
    assert.ok(data.body_revision_id)
    assert.equal(data.parent_id, target)
    assert.equal(data.description, canonical)
    assert.deepEqual(posts.slice(first).map(x => x.description), [original, original, canonical])
    await form.waitFor({ state: 'hidden' })
  }
  assert.deepEqual(errors, [])
  console.log('PASS: Chromium + live Phoenix/pgvector, root and child normalize/cancel/confirm without POST, then 201 persisted')
} finally {
  await browser?.close()
  await server.close()
}

// Run after pnpm build against a fresh disposable backend with RINTO_FRONTEND_ORIGIN
// set to https://127.0.0.1:<REFERENCE_PORT>. Requires a local test TLS key/cert.
// This creates a document and deletes a block in a new revision. Never run against shared data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { REFERENCE_SANDBOX, REFERENCE_PORT, REFERENCE_KEY, REFERENCE_CERT, API_PROXY_TARGET, API_TOKEN } = process.env
assert(REFERENCE_SANDBOX === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(API_PROXY_TARGET) && API_TOKEN && Number(REFERENCE_PORT) > 0)
async function api(path, body) {
  const res = await fetch(`${API_PROXY_TARGET}/api/v1${path}`, {
    method: body ? 'POST' : 'GET', redirect: 'error', headers: { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  assert.ok(res.ok, `${path}: HTTP ${res.status}`)
  return (await res.json()).data
}
const doc = await api('/documents', { title: 'Stable link browser test', markdown: '# Overview\n\nOpen this exact block.' })
const { latest_revision } = await api(`/documents/${doc.id}`)
const block = latest_revision.blocks.find(row => row.content.includes('Open this exact block.')).block_id
const [reference] = await api('/references/resolve', { uris: [`rinto://block/${block}`] })
const origin = `https://127.0.0.1:${Number(REFERENCE_PORT)}`
assert.equal(reference.web_url, `${origin}/r/block/${block}`)
const target = `/documents/${doc.id}?block=${block}`
const server = await preview({ preview: { host: '127.0.0.1', port: Number(REFERENCE_PORT), strictPort: true,
  https: { key: readFileSync(REFERENCE_KEY), cert: readFileSync(REFERENCE_CERT) },
} })
// Stand-in for the external document: an ordinary anchor on another origin, no PMO credentials.
const source = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end(`<a href="${reference.web_url}">Open this block</a>`)
})
let browser
try {
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  const start = `http://127.0.0.1:${source.address().port}/`
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ ignoreHTTPSErrors: true, locale: 'en-US' })
  page.setDefaultTimeout(15000)
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  let reads = 0
  page.on('request', req => { if (new URL(req.url()).pathname === `/api/v1/documents/${doc.id}`) reads++ })
  async function open() {
    await page.goto(start)
    const [entry, result] = await Promise.all([
      page.waitForResponse(res => res.url() === reference.web_url && res.request().isNavigationRequest()),
      page.waitForResponse(res => new URL(res.url()).pathname === `/api/v1/references/target/block/${block}`),
      page.getByRole('link', { name: 'Open this block' }).click(),
    ])
    assert.equal(entry.status(), 200)
    assert.equal(await entry.request().headerValue('authorization'), null)
    assert.match(await entry.headerValue('content-type'), /text\/html/)
    assert.match(await result.headerValue('cache-control'), /no-store/)
    return result
  }
  const resolved = await open()
  assert.equal(resolved.status(), 200)
  assert.deepEqual(await resolved.json(), { target_path: target })
  await page.waitForURL(origin + target)
  await page.waitForFunction(id => document.activeElement?.getAttribute('data-block-id') === id, block)
  assert.ok(await page.locator(`[data-block-id="${block}"][aria-current="location"]`).isVisible())
  await page.goBack()
  assert.equal(page.url(), start)
  const beforeFailure = reads
  async function refused(status) {
    const response = await open()
    assert.equal(response.status(), status)
    assert.ok(!('target_path' in await response.json()))
    await page.getByRole('alert').waitFor()
    assert.equal(page.url(), reference.web_url)
    assert.equal(await page.getByText('Open this exact block.', { exact: true }).count(), 0)
    assert.equal(reads, beforeFailure)
  }
  for (const apiToken of ['', 'invalid-sandbox-credential']) {
    // Swap only the browser credential. All auth and resource decisions use the real API.
    await page.route('**/config.json', route => route.fulfill({ json: { apiToken, resourceLinkAllowedHosts: [] } }))
    await refused(401)
    await page.unroute('**/config.json')
  }
  await api(`/documents/${doc.id}/revisions`, { base_revision_id: latest_revision.id, block_ops: [{ op: 'delete', block_id: block }] })
  await refused(404)
  console.log('PASS: external anchor → SPA → authenticated API → focused block; Back, missing/invalid token and deleted block verified.')
} finally {
  await browser?.close()
  source.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

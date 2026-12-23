// Playwright consumers of a real A+B+C API. Keep this separate from the browser
// wire fixture. Seed one visible match per source for the supplied term first.
// Use only with an isolated localhost API and a synthetic installation token.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

assert.equal(process.env.RINTO35_QA_ISOLATED, 'yes', 'An isolated A+B+C test backend is required')
const backend = new URL(process.env.RINTO35_QA_ORIGIN ?? '')
assert(backend.protocol === 'http:' && backend.hostname === '127.0.0.1' && backend.pathname === '/' && !backend.search && !backend.username && !backend.password)
const term = process.env.RINTO35_QA_TERM
const token = process.env.RINTO35_QA_ACTOR
assert(term?.trim() && token, 'Set RINTO35_QA_TERM and a synthetic RINTO35_QA_ACTOR')
const sources = ['draft_book_item', 'requirement_body', 'fact', 'habit']
const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', hmr: false, watch: null } })
let browser
try {
  await server.listen()
  const frontend = new URL(server.resolvedUrls.local[0])
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(12000)
  const pages = [], errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== frontend.origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { apiToken: 'paired-fixture', resourceLinkAllowedHosts: [] } })
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    assert.equal(route.request().method(), 'GET', 'This browser harness is read-only')
    const target = new URL(url.pathname + url.search, backend)
    if (target.pathname === '/api/v1/business-search') target.searchParams.set('limit', '1')
    const response = await route.fetch({ url: target.href, headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, maxRedirects: 0 })
    if (target.pathname === '/api/v1/business-search') {
      assert.equal(response.status(), 200, 'Real paired business-search endpoint failed')
      const { data } = await response.json()
      pages.push({ cursor: target.searchParams.get('cursor'), ...data })
    }
    return route.fulfill({ response })
  })
  // The isolated runner may compile Vite dependencies on the first navigation.
  // Bound startup separately; do not wait for unrelated document load resources.
  await page.goto(frontend.href, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.getByRole('main').waitFor({ timeout: 25000 })
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Search in' }).selectOption('business')
  const input = dialog.getByRole('combobox', { name: /enter keywords/i })
  await input.fill(term)
  const hits = dialog.getByRole('listbox').getByRole('option')
  await hits.first().waitFor()
  for (let n = 1; n < 4; n++) {
    await dialog.getByRole('button', { name: 'Load more results' }).click()
    await hits.nth(n).waitFor()
  }
  assert.equal(await hits.count(), 4)
  assert.deepEqual(pages.slice(0, 4).map(p => p.items.map(x => x.source)), sources.map(s => [s]))
  for (let i = 0; i < 4; i++) {
    const p = pages[i]
    assert.deepEqual(p.applied_sources, sources)
    assert.deepEqual(p.source_counts, Object.fromEntries(sources.map(s => [s, 1])))
    assert.equal(p.total, 4)
    assert.equal(p.cursor, i === 0 ? null : pages[i - 1].next_cursor)
  }
  assert.equal(pages[3].next_cursor, null)
  await dialog.getByRole('checkbox', { name: 'Draft book documents', exact: true }).uncheck()
  await dialog.getByRole('checkbox', { name: 'Habits', exact: true }).uncheck()
  await hits.first().waitFor()
  assert.deepEqual(pages.at(-1).applied_sources, ['requirement_body', 'fact'])
  assert.equal(pages.at(-1).total, 2)
  assert.equal(pages.at(-1).cursor, null)
  await dialog.getByRole('button', { name: 'Load more results' }).click()
  await hits.nth(1).waitFor()
  const fact = pages.at(-1).items[0]
  await hits.nth(1).click()
  await page.waitForURL(url => url.pathname === '/facts' && url.searchParams.get('fact') === fact.id && url.searchParams.get('revision') === fact.revision_id)
  assert.deepEqual(errors, [])
  console.log('Paired real API: four-source limit=1 cursor chain, actual counts and exact Fact navigation passed.')
} finally {
  await browser?.close()
  await server.close()
}

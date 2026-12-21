// Frontend contract regression using isolated HTTP responses, NOT a backend integration test.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-document-library',
  plugins: [react(), tailwindcss()], resolve: { alias: { '@': resolve('src') } }, server: { host: '127.0.0.1', port: 0 } })
const labels = [1, 2].map(n => ({ id: `0193a000-0000-7000-8000-00000000000${n}`, property_id: '00000000-0000-7000-8000-000000000010', position: n - 1, name: 'area', value: n === 1 ? 'api' : 'web' }))
const doc = { id: 'late', scope: 'native', scope_binding_id: null, pin: false, category_id: null,
  locked: false, publish_mode: 'direct', archived_at: null,
  latest_revision: { id: 'r1', title: 'Server page two', inserted_at: null, change_summary: null } }
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 }, locale: 'en-US' })
  page.setDefaultTimeout(8000)
  const errors = [], reads = [], writes = []
  let candidateReads = 0, fail = false, pinned = false
  let heldPinRefresh, heldNewFilter
  page.on('pageerror', err => errors.push(err.message))
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [], apiToken: 'fixture' } }))
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), { pathname, searchParams } = new URL(req.url())
    if (pathname.endsWith('/documents/library')) {
      reads.push(Object.fromEntries(searchParams))
      if (fail) return route.fulfill({ status: 503, json: { message: 'Fixture unavailable' } })
      const secondPage = searchParams.get('offset') === '20'
      if (searchParams.get('q') === 'Changed filter') {
        await heldNewFilter.promise
        return route.fulfill({ json: { data: [{ ...doc, id: 'changed', latest_revision: { ...doc.latest_revision, title: 'Fresh filter result' } }], total: 1 } })
      }
      if (pinned && searchParams.get('pin') === 'false') {
        if (secondPage) await heldPinRefresh?.promise
        return route.fulfill({ json: { data: [], total: 0 } })
      }
      // Intentionally opaque server order/count: never regroup, sort, or count this page locally.
      const data = secondPage ? [doc] : ['Zulu', 'Alpha'].map((title, i) => ({ ...doc, id: `first-${i}`, latest_revision: { ...doc.latest_revision, title } }))
      return route.fulfill({ json: { data, total: 21 } })
    }
    if (pathname.endsWith('/documents/label-candidates')) {
      candidateReads++; assert.equal(searchParams.size, 0)
      return route.fulfill({ json: { data: labels } })
    }
    if (req.method() !== 'GET') {
      writes.push([req.method(), pathname])
      if (pathname.endsWith('/late/pin')) { pinned = true; return route.fulfill({ json: { data: { ...doc, pin: true } } }) }
      return route.fulfill({ status: 404 })
    }
    return route.fulfill({ json: { data: [] } })
  })
  const scope = page.getByRole('complementary', { name: 'Context panel' })
  const refreshingList = page.locator('section[aria-labelledby="document-list-heading"][aria-busy="true"]')
  const pin = page.getByRole('button', { name: 'Pin “Server page two”', exact: true })
  const waitsForLibraryRead = predicate => page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === '/api/v1/documents/library' && predicate(url.searchParams)
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const text = value => page.getByText(value, { exact: true }).waitFor()
  const path = `/documents?project=old&q=API&fleeting=1&kind=spec&category_id=none&locked=false&pin=false&page=2&label_ids=${labels.map(l => l.id)}&label_match=all&sort=title_asc`
  await page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  await text('Page 2 of 2'); await text('21 documents'); await text('Server page two')
  await button('ALL', scope).waitFor()
  const initialCandidateReads = candidateReads // StrictMode may mount twice in development.
  const first = reads.at(-1)
  assert.deepEqual(first, { scope: 'native', archived: 'false', locked: 'false', category_id: 'none', pin: 'false', q: 'API', label_ids: labels.map(l => l.id).join(','), label_match: 'all', sort: 'title_asc', limit: '20', offset: '20' })
  assert.equal(new URL(page.url()).searchParams.has('project'), false)
  async function startHeldPinRefresh() {
    heldPinRefresh = Promise.withResolvers()
    await Promise.all([waitsForLibraryRead(params => params.get('offset') === '20'), pin.click()])
    await refreshingList.waitFor()
    await text('Server page two'); await text('Page 2 of 2'); await text('21 documents')
    assert.equal(await pin.isDisabled(), true)
  }
  try { await startHeldPinRefresh() } finally { heldPinRefresh.resolve() }
  await text('No matching documents'); await text('0 documents')
  assert.deepEqual(writes, [['POST','/api/v1/documents/late/pin']])
  assert.ok(reads.some(r => r.offset === '0' && r.pin === 'false')) // last filtered page disappeared
  assert.equal(await button('ALL', scope).getAttribute('aria-pressed'), 'true')
  await button('Clear', scope).click()
  await text('21 documents')
  assert.deepEqual(reads.at(-1), { scope: 'native', archived: 'false', label_ids: first.label_ids, label_match: 'all', sort: 'title_asc', limit: '20', offset: '0' })
  assert.deepEqual(await page.getByRole('heading', { level: 3 }).allTextContents(), ['Zulu', 'Alpha'])
  await Promise.all([page.waitForResponse(r => r.url().includes('label_match=any')), button('ANY', scope).click()])
  fail = true
  await button('Next').click(); await button('Retry').waitFor()
  assert.equal(await page.getByText('No matching documents', { exact: true }).count(), 0)
  fail = false; await button('Retry').click(); await text('Server page two')
  await button('Sort', scope).click(); await page.getByRole('menuitemradio', { name: 'Latest revision: oldest first' }).click()
  await text('Page 1 of 2'); assert.equal(reads.at(-1).sort, 'revision_asc')
  assert.equal(reads.at(-1).label_ids, first.label_ids)
  const labelRequest = ids => page.waitForResponse(r => new URL(r.url()).searchParams.get('label_ids') === ids)
  await Promise.all([labelRequest(labels[0].id), scope.getByRole('button', { name: /^Remove .*web/ }).click()])
  assert.equal(reads.at(-1).label_ids, labels[0].id)
  await button('Add label', scope).click(); await button('Select key', scope).click()
  const key = page.getByRole('menuitemradio', { name: 'area' })
  const uppercase = node => getComputedStyle(node).textTransform === 'uppercase'
  assert(await key.getByText('area', { exact: true }).evaluate(uppercase))
  await key.click()
  assert(await button('Select key', scope).getByText('area', { exact: true }).evaluate(uppercase))
  await button('Select value', scope).click()
  assert(await button('web').evaluate(uppercase))
  await Promise.all([labelRequest(first.label_ids), button('web').click()]); await text('21 documents')
  assert.equal(reads.at(-1).label_ids, first.label_ids)
  assert.equal(candidateReads, initialCandidateReads)

  // Switching filters during a held pin refresh must hide the old page, and the
  // old response must not overwrite or correct the new query's page.
  pinned = false
  await page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  await text('Server page two')
  heldNewFilter = Promise.withResolvers()
  try {
    await startHeldPinRefresh()
    await Promise.all([
      waitsForLibraryRead(params => params.get('q') === 'Changed filter'),
      scope.getByRole('searchbox', { name: 'Filter by name' }).fill('Changed filter'),
    ])
    await page.getByText('Server page two', { exact: true }).waitFor({ state: 'hidden' })
  } finally {
    heldPinRefresh.resolve()
    heldNewFilter.resolve()
  }
  await text('Fresh filter result'); await text('1 documents')
  assert.equal(new URL(page.url()).searchParams.get('q'), 'Changed filter')
  assert.equal(await page.getByText('No matching documents', { exact: true }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('Document library browser contract passed: old URL, shared labels, remote sort/count/page, same-query pin refresh, filter race, clear boundaries and retry.')
} finally { await browser?.close(); await server.close() }

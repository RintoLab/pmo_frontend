// Run: node scripts/check-draftbook-business-wiring.mjs
// Production React routes + fixed synthetic REST replies. Not cross-repo authorization or QA.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-business-wiring', plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } }, server: { host: '127.0.0.1', port: 0 } })
const stamp = '2026-12-21T00:00:00Z'
const root = '/api/v1/worksets/book/documents/item'
const body = '甲🙂甲🙂\r\n'
const titleOf = version => `Fixture title v${version}`
const versionRow = n => ({ id: `r${n}`, document_id: 'item', title: titleOf(n), version: n, inserted_at: stamp })
const block = (position, content) => ({ position, role: position === 0 ? 'title' : 'body', block_id: position === 0 ? 'title' : 'article', content })
const part = (position, text, start_byte = 0) => {
  const { content: unused, ...data } = block(position, text)
  return { ...data, text, start_byte, end_byte: start_byte + Buffer.byteLength(text) }
}
const hit = (n, id = 'item') => ({ source: 'draft_book_item', draft_book_id: 'book', document_id: id, revision_id: `r${n}`, version: n, title: titleOf(n), excerpt: `Excerpt v${n}` })
let version = 5, firstChanged = false, searchChanged = false, denyList = false
const sourceRequests = [], writes = []
const notes = []
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'en-US' })
  page.setDefaultTimeout(9000)
  const errors = []
  const loadingErrors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('requestfailed', request => loadingErrors.push(`${new URL(request.url()).pathname}: ${request.failure()?.errorText}`))
  page.on('console', message => { if (message.type() === 'error') loadingErrors.push(message.text()) })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), method = request.method()
    const { pathname, searchParams } = new URL(request.url())
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const fail = (status, error) => route.fulfill({ status, json: { error } })
    if (method !== 'GET') writes.push({ path: pathname, method, body: request.postDataJSON() })
    if (pathname === '/api/v1/worksets/book') return reply({ id: 'book', title: 'Synthetic DraftBook', description: '', status: 'open', archived_at: null,
      inserted_at: stamp, updated_at: stamp, documents: [{ id: 'item', workset_id: 'book', title: titleOf(version), version, inserted_at: stamp, updated_at: stamp }] })
    if (pathname === root && method === 'PATCH') {
      if (version === 5) { version = 6; return fail(409, 'stale_review_document') }
      return reply({ result: 'committed' })
    }
    if (pathname === root) {
      assert.equal(searchParams.get('page'), 'content')
      const cursor = searchParams.get('cursor')
      if (cursor === 'old') { firstChanged = true; return fail(409, 'content_read_changed') }
      const meta = { id: 'item', workset_id: 'book', version, revision_id: `r${version}`, content_source: 'dedicated', inserted_at: stamp }
      if (!firstChanged) return reply({ ...meta, fragments: [part(0, 'Discard old fragment')], next_cursor: 'old' })
      return cursor === 'body-tail' ? reply({ ...meta, fragments: [part(1, '甲🙂\r\n', 7)], next_cursor: null })
        : reply({ ...meta, fragments: [part(0, titleOf(version)), part(1, '甲🙂')], next_cursor: 'body-tail' })
    }
    if (pathname === `${root}/revisions`) return reply([versionRow(version), versionRow(2)])
    const exact = pathname.match(new RegExp(`^${root}/revisions/r(\\d+)$`))
    if (exact) {
      const n = Number(exact[1]); return reply({ ...versionRow(n), content_source: 'dedicated', blocks: [block(0, titleOf(n)), block(1, body)] })
    }
    if (pathname.endsWith('/annotations') && method === 'POST') {
      notes.push({ annotation_id: 'root', revision_id: 'r5', inserted_at: stamp, actor_id: 'fixture-author', confirmed_at: null,
        content: request.postDataJSON().content, block_id: 'article', selection: { start: 7, end: 14 }, selected_text: '甲🙂', replies: [] })
      return reply(notes.at(-1), 201)
    }
    if (pathname.endsWith('/annotations/root')) return denyList ? fail(403, 'forbidden') : reply(notes[0])
    if (pathname.endsWith('/annotations')) return denyList ? fail(403, 'forbidden') : reply(pathname.includes('/r5/') ? notes : [])
    if (pathname === '/api/v1/business-search') {
      assert.equal(searchParams.get('sources'), 'draft_book_item')
      sourceRequests.push(searchParams.get('cursor'))
      if (searchParams.get('cursor') === 'old-search') { searchChanged = true; return fail(409, 'search_changed') }
      return reply({ applied_sources: ['draft_book_item'], source_counts: { draft_book_item: 2 }, total: 2,
        items: searchChanged ? [hit(2), hit(3, 'another')] : [hit(5)], next_cursor: searchChanged ? null : 'old-search' })
    }
    return reply([])
  })
  const go = path => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const button = (name, context = page) => context.getByRole('button', { name, exact: true })
  await go('/worksets/book/documents/item')
  await page.getByRole('heading', { name: titleOf(5), exact: true }).waitFor().catch(async error => {
    throw new Error(`Expected the fixture manuscript: ${await page.locator('body').innerText()} | ${[...errors, ...loadingErrors].slice(-12).join('; ')}`, { cause: error })
  })
  assert.equal(await page.getByText('Discard old fragment', { exact: true }).count(), 0)
  await page.getByText('甲🙂甲🙂', { exact: true }).waitFor()
  await button('Markdown source').click()
  await page.locator('pre').filter({ hasText: '甲🙂甲🙂' }).evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild, 3); range.setEnd(node.firstChild, 6)
    const selected = window.getSelection(); selected.removeAllRanges(); selected.addRange(range)
  })
  await button('Annotate selection').click()
  await page.getByRole('textbox', { name: 'Discussion text' }).fill('Second occurrence')
  await button('Post').click()
  await page.getByText('Second occurrence', { exact: true }).waitFor()
  assert.deepEqual(writes[0].body, { content: 'Second occurrence', block_id: 'article', selection: { start: 7, end: 14, quote: '甲🙂' } })

  const history = button('History')
  await history.click()
  const historyModal = page.getByRole('dialog', { name: 'History' })
  await historyModal.getByLabel('Compare with').selectOption('r2')
  await historyModal.getByRole('region', { name: /v2$/ }).waitFor()
  await historyModal.getByRole('region', { name: /v5$/ }).waitFor()
  await page.keyboard.press('Escape')
  await historyModal.waitFor({ state: 'hidden' })
  assert.equal(await history.evaluate(node => node === document.activeElement), true)

  await page.getByRole('contentinfo').getByRole('button', { name: 'Global search', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Global search' })
  await dialog.getByLabel('Search in').selectOption('business')
  await dialog.getByLabel('Draft book documents').uncheck()
  await dialog.getByPlaceholder('Enter keywords, a stable PMO URL, or a rinto:// reference').fill('期限')
  await dialog.getByText('Select a source to search.', { exact: true }).waitFor()
  assert.deepEqual(sourceRequests, [])
  await dialog.getByLabel('Draft book documents').check()
  await dialog.getByText('Excerpt v5', { exact: true }).waitFor()
  await button('Load more results', dialog).click()
  await dialog.getByText('Excerpt v2', { exact: true }).waitFor()
  assert.deepEqual(sourceRequests, [null, 'old-search', null])
  assert.equal(await dialog.getByText('Excerpt v5', { exact: true }).count(), 0)
  await dialog.getByText('Excerpt v2', { exact: true }).click()
  await page.waitForURL('**/worksets/book/documents/item?revision=r2')
  await page.getByRole('heading', { name: titleOf(2), exact: true }).waitFor()
  await page.getByRole('link', { name: 'Back to current version' }).click()

  await button('Edit').click()
  await page.getByLabel('Document title').fill('Merged title')
  await button('Save').click()
  await button('Read latest content').click()
  await button('Confirm latest as save base').click()
  assert.equal(writes.filter(write => write.method === 'PATCH').length, 1, 'Confirming v6 must not send another write')
  await button('Save').click()
  await page.getByText('Submitted. You no longer have access to its details.', { exact: true }).waitFor()
  assert.deepEqual(writes.filter(write => write.method === 'PATCH').map(write => write.body), [
    { base_version: 5, title: 'Merged title' }, { base_version: 6, title: 'Merged title' },
  ])
  denyList = true
  await page.setViewportSize({ width: 390, height: 844 })
  await go('/worksets/book/documents/item?revision=r5&annotation=root')
  await page.getByRole('alert').waitFor()
  assert.equal(await page.getByRole('heading', { name: titleOf(5), exact: true }).count(), 0, 'A denied fixed root must not silently open the version')
  assert.deepEqual(errors, [])
  console.log('DraftBook business wiring passed: production routes with synthetic API, UTF-8 selection, long-page restart, exact-version diff/re-focus, single-source search restart, explicit base confirmation and redacted receipt.')
} finally {
  await browser?.close()
  await server.close()
}

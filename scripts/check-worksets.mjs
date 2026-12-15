// Run: node scripts/check-worksets.mjs
// Exercise the real workset pages against an in-memory versioned API.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Routes, Route } from 'react-router-dom';
import { WorksetListPage } from '/src/pages/worksets/WorksetListPage.tsx';
import { WorksetPage } from '/src/pages/worksets/WorksetPage.tsx';
import { LegacyWorksetRedirect } from '/src/pages/worksets/LegacyWorksetRedirect.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import { FlashProvider, FlashViewport } from '/src/components/ui/flash.tsx';
import { DocReaderSettingsProvider } from '/src/hooks/useDocReaderSettings.tsx';
import { ThemeProvider } from '/src/theme/ThemeProvider.tsx';
import '/src/index.css';
const h = React.createElement;
const router = createBrowserRouter([{ path: '*', element:
  h(I18nContext.Provider, {value: {locale: 'en-US', setLocale() {}, t: (key, params) => translate('en-US', key, params)}},
  h(ThemeProvider, null, h(DocReaderSettingsProvider, null, h(FlashProvider, null,
    h('main', {style: {padding: 24}}, h(Routes, null,
      h(Route, {path: '/worksets', element: h(WorksetListPage)}),
      h(Route, {path: '/draft-books/:worksetId', element: h(WorksetPage)}),
      h(Route, {path: '/worksets/:worksetId/documents/:documentId', element: h(WorksetPage)}),
      h(Route, {path: '/worksets/:worksetId/prototypes/:prototypeId', element: h(WorksetPage)}),
      h(Route, {path: '/reviews/*', element: h(LegacyWorksetRedirect)})
    )), h('footer', {className: 'workbench-status flex'}, h(FlashViewport))))))}])
createRoot(document.getElementById('root')).render(h(RouterProvider, {router}))
</script></body></html>`

const server = await createServer({
  mode: 'test',
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [{ name: 'workset-check', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/worksets') && !req.url?.startsWith('/draft-books') && !req.url?.startsWith('/reviews')) return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await server.transformIndexHtml('/', html))
    })
  } }],
})

let browser
let page
try {
  await server.listen()
  const executablePath = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true })
  page = await browser.newPage({ viewport: { width: 1360, height: 1000 } })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => { errors.push(error.message); console.error(error) })
  const now = '2026-11-14T10:00:00Z'
  let workset = null
  let document = null
  let secondDocument = null
  const revisions = []
  const prototypes = []
  let bookReads = 0
  let failList = false
  let failAppend = false
  let unsafe = false
  let holdPreview
  let archiveRead
  const writes = []
  const draftId = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
  const draftUri = `rinto://draft_book/${draftId}`
  const draftWebUrl = `https://pmo.example.test:8443/r/draft_book/${draftId}`
  const bookMenu = page.getByRole('button', { name: 'Draft book actions', exact: true })
  const openBookMenu = async () => {
    if (await bookMenu.getAttribute('aria-expanded') !== 'true') await bookMenu.click()
  }
  const copy = async (kind) => {
    await openBookMenu()
    await page.getByRole('button', { name: 'Copy draft book links', exact: true }).click()
    await page.getByRole('menuitem', { name: kind, exact: true }).click()
  }
  const listRequests = []
  const snapshot = () => revisions.unshift({ id: `revision-${document.version}`, document_id: document.id, title: document.title, markdown: document.markdown, version: document.version, inserted_at: now })
  const documentIndex = () => [document, secondDocument].filter(Boolean).map(item => ({ ...item, markdown: undefined }))

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const method = request.method()
    const body = ['POST', 'PATCH'].includes(method) ? request.postDataJSON() : null
    const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/references/resolve' && method === 'POST') {
      assert.deepEqual(body.uris, [draftUri])
      return reply([{ state: 'ok', type: 'draft_book', id: draftId, uri: draftUri, web_url: draftWebUrl }])
    }
    if (method !== 'GET') writes.push({ path, method, body })
    else if (path === `/worksets/${workset?.id}` || path === `/worksets/${workset?.id}/prototypes`) bookReads++
    if (path === `/worksets/${workset?.id}/prototypes`) {
      if (method === 'GET') return failList ? route.fulfill({ status: 503, json: { error: 'unavailable', message: 'List unavailable' } }) : reply(prototypes)
      assert.equal(method, 'POST')
      assert.equal(workset.archived_at, null)
      assert.deepEqual(body.files.map(file => file.path), ['index.html'])
      const item = { id: 'prototype-1', workset_id: workset.id, title: body.title, entry_path: body.entry_path, file_count: 1, byte_size: 100, ready: true }
      prototypes.push(item)
      return reply(item, 201)
    }
    if (path === `/worksets/${workset?.id}/prototypes/prototype-1/files` && method === 'POST') {
      assert.equal(workset.archived_at, null)
      assert.deepEqual(Object.keys(body), ['files'])
      assert.deepEqual(body.files.map(file => file.path), ['extra.css'])
      if (failAppend) return route.fulfill({ status: 422, json: { error: 'fixture_error', message: 'Cannot add this file' } })
      prototypes[0].file_count++
      return reply(prototypes[0])
    }
    if (path === `/worksets/${workset?.id}/prototypes/prototype-1/preview` && method === 'POST') {
      if (holdPreview) await holdPreview
      return reply({ url: unsafe ? url.origin : 'https://preview.example.test/draft-book/index.html' })
    }
    if (path === '/worksets' && method === 'POST') {
      assert.deepEqual(Object.keys(body).sort(), ['description', 'title'])
      workset = { ...body, id: '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d', status: 'open', archived_at: null, document_count: 0, inserted_at: now, updated_at: now }
      return reply({ ...workset, documents: [] }, 201)
    }
    if (path === '/worksets') {
      listRequests.push(url.search)
      const keyword = url.searchParams.get('q')?.toLowerCase() ?? ''
      const matches = workset && [workset.title, workset.description].some(value => value.toLowerCase().includes(keyword))
      return reply(matches && (!!workset.archived_at === (url.searchParams.get('archived') === 'true')) && (!url.searchParams.get('status') || url.searchParams.get('status') === workset.status) ? [workset] : [])
    }
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d' && method === 'DELETE') { workset.archived_at = now; return route.fulfill({ status: 204 }) }
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/restore') { workset.archived_at = null; return reply({ ...workset, documents: documentIndex() }) }
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d' && method === 'PATCH') {
      assert.equal(workset.archived_at, null)
      workset = { ...workset, ...body }
      return reply({ ...workset, documents: documentIndex() })
    }
    if (path === `/worksets/${draftId}` && method === 'GET') {
      if (archiveRead) {
        await archiveRead
        return route.fulfill({ status: 503, json: { error: 'fixture_error', message: 'Book read unavailable' } })
      }
      return reply({ ...workset, documents: documentIndex() })
    }
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/documents' && method === 'POST') {
      assert.equal(workset.archived_at, null)
      const item = { ...body, id: document ? 'document-2' : 'document-1', workset_id: workset.id, version: 1, inserted_at: now, updated_at: now }
      if (document) secondDocument = item
      else { document = item; snapshot() }
      workset.document_count = documentIndex().length
      return reply(item, 201)
    }
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/documents/document-1' && method === 'PATCH') {
      if (body.base_version !== document.version) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_review_document', message: 'Changed', details: {} }) })
      assert.deepEqual(Object.keys(body).sort(), ['base_version', 'markdown', 'title'])
      if (body.title === document.title && body.markdown === document.markdown) return reply(document)
      document = { ...document, title: body.title, markdown: body.markdown, version: document.version + 1 }
      snapshot()
      return reply(document)
    }
    if (path === `/worksets/${workset?.id}/documents/document-2`) return reply(secondDocument)
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/documents/document-1') return reply(document)
    if (path === '/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/documents/document-1/revisions') return reply(revisions.map((r) => ({ ...r, markdown: undefined })))
    if (path.startsWith('/worksets/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d/documents/document-1/revisions/')) return reply(revisions.find((r) => path.endsWith('/' + r.id)))
    errors.push(`Unexpected API call: ${method} ${path}`)
    return reply(null, 500)
  })

  await page.route('https://preview.example.test/draft-book/index.html', route => route.fulfill({
    contentType: 'text/html', body: '<h2>Prototype content</h2>',
  }))
  await page.goto(new URL('/reviews?status=open#start', server.resolvedUrls.local[0]).href)
  await page.getByText('No draft books match these filters.', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/worksets')
  assert.equal(new URL(page.url()).search, '?status=open')
  assert.equal(new URL(page.url()).hash, '#start')
  assert.equal(listRequests.at(-1), '?status=open')
  const statusFilter = page.getByRole('button', { name: /^Status:/ })
  const scopeFilter = page.getByRole('button', { name: /^Archive scope:/ })
  const keyword = page.getByRole('searchbox', { name: 'Keyword' })
  const select = async (filter, name) => {
    await filter.press('Enter')
    await page.getByRole('menuitemradio', { name, exact: true }).click()
    await page.getByRole('menu').waitFor({ state: 'detached' })
  }
  await statusFilter.and(page.getByRole('button', { name: 'Status: In progress', exact: true })).waitFor()
  await scopeFilter.and(page.getByRole('button', { name: 'Archive scope: Not archived', exact: true })).waitFor()
  await page.getByRole('button', { name: 'New draft book', exact: true }).click()
  await page.getByLabel('Draft Book title', { exact: true }).fill('Cross-session audit')
  await page.getByLabel('Purpose and description', { exact: true }).fill('Review first, correct later.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('heading', { name: 'Cross-session audit' }).waitFor()
  await page.getByText('In progress', { exact: true }).waitFor()
  const directory = page.getByRole('navigation', { name: 'Draft book contents' })
  const overview = directory.getByRole('link', { name: 'Overview', exact: true })
  const roadmap = directory.getByRole('link', { name: 'Roadmap', exact: true })
  const newDoc = directory.getByRole('button', { name: 'New draft book document', exact: true })
  const newPrototype = directory.getByRole('button', { name: 'New prototype', exact: true })
  await directory.getByText('No documents yet.', { exact: true }).waitFor()
  await directory.getByText('No prototypes yet.', { exact: true }).waitFor()
  assert.ok(await newDoc.isEnabled() && await newPrototype.isEnabled())
  await newDoc.click()
  await page.getByLabel('Document title', { exact: true }).fill('Roadmap')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('heading', { name: 'Roadmap', exact: true }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Tab')
  await page.getByLabel('Document title', { exact: true }).and(page.locator(':focus')).waitFor()
  await page.getByLabel('Markdown content', { exact: true }).fill('# First findings\n\nDo not fix yet.')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await page.getByRole('heading', { name: 'First findings' }).waitFor()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Version 2', { exact: false }).waitFor()
  assert.equal(document.markdown, '# First findings\n\nDo not fix yet.')

  // Book actions are scoped to the overview; neither clipboard value points at a document.
  assert.equal(await page.getByRole('button', { name: 'Copy draft book links' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Mark complete', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Archive draft book', exact: true }).count(), 0)
  await overview.click()
  await copy('Copy internal reference')
  await page.getByText('Internal reference copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), draftUri)
  await copy('Copy web link')
  await page.getByText('Web link copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), draftWebUrl)

  // New prototype from the document directory and Add files affect different endpoints.
  await roadmap.click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Markdown content').fill('Local draft')
  const dialog = page.getByRole('dialog')
  await newPrototype.click()
  await dialog.getByLabel('Prototype title').fill('Login demo')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from('<h2>Prototype content</h2>') })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  const frame = page.frameLocator('iframe')
  await page.getByRole('heading', { name: 'Login demo', exact: true }).and(page.locator(':focus')).waitFor()
  const actions = directory.getByRole('button', { name: 'Prototype actions' })
  const refresh = directory.getByRole('button', { name: 'Refresh preview: Login demo' })
  const countGrants = () => writes.filter(({ path }) => path.endsWith('/prototypes/prototype-1/preview')).length
  const openAppend = async () => {
    await actions.click()
    await page.getByRole('menuitem', { name: /Add files to .*Login demo/ }).click()
    await dialog.getByText(/Add files to .*Login demo/).waitFor()
  }
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  const demo = directory.getByRole('link', { name: 'Login demo', exact: true })
  assert.equal(await demo.getAttribute('aria-current'), 'page')
  const initialGrants = countGrants()
  const original = await page.locator('iframe').elementHandle()
  await demo.click()
  await openAppend()
  await page.keyboard.press('Escape')
  await actions.and(page.locator(':focus')).waitFor()
  assert(await original.evaluate(node => node.isConnected))
  assert.equal(countGrants(), initialGrants)
  await openAppend()
  assert.equal(await dialog.getByLabel('Prototype title').count(), 0)
  await dialog.locator('input[type=file]').setInputFiles({ name: 'extra.css', mimeType: 'text/css', buffer: Buffer.from('body{color:navy}') })
  failAppend = true
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.getByText(/Cannot add this file/).waitFor()
  assert.equal(countGrants(), initialGrants)
  failAppend = false
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(prototypes.map(({ title, file_count }) => [title, file_count]), [['Login demo', 2]])
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  assert.equal(countGrants(), initialGrants + 1)
  assert.equal(await original.evaluate(node => node.isConnected), false)
  const readsBefore = bookReads
  const grantsBefore = countGrants()
  let release
  holdPreview = new Promise(resolve => { release = resolve })
  await demo.focus()
  await page.keyboard.press('Tab')
  await refresh.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  await page.getByText('Opening preview…').waitFor()
  await refresh.and(page.locator(':focus')).press('Space')
  assert.equal(await refresh.getAttribute('aria-disabled'), 'true')
  assert.equal(await page.locator('iframe').count(), 0)
  release()
  holdPreview = null
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  assert.equal(countGrants(), grantsBefore + 1)
  assert.equal(bookReads, readsBefore)

  unsafe = true
  await refresh.click()
  await page.getByText(/did not return an isolated URL/).waitFor()
  assert.equal(await page.locator('iframe').count(), 0)
  unsafe = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  assert.equal(countGrants(), grantsBefore + 3)
  const previewPath = page.url()
  holdPreview = new Promise(resolve => { release = resolve })
  const started = page.waitForRequest('**/prototype-1/preview')
  await refresh.click()
  await started
  await overview.click()
  release()
  holdPreview = null
  await overview.and(page.locator('[aria-current="page"]')).waitFor()

  assert.equal(await page.locator('iframe').count(), 0)
  // An unsaved draft survives the document → prototype switch and return.
  await roadmap.click()
  assert.equal(await page.getByLabel('Markdown content').inputValue(), 'Local draft')

  // An external session saves while this editor still holds version 2.
  document = { ...document, markdown: 'Remote session finding', version: 3 }
  snapshot()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Read latest content' }).click()
  await page.getByText('Remote session finding', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Markdown content').inputValue(), 'Local draft')
  await page.getByLabel('Markdown content').fill('Remote session finding\n\nLocal draft')
  await page.getByRole('button', { name: 'Save reconciled content' }).click()
  await page.getByText('Version 4', { exact: false }).waitFor()
  assert.equal(document.markdown, 'Remote session finding\n\nLocal draft')

  // Viewing history cannot mutate the live document.
  const beforeHistory = writes.length
  await directory.getByRole('button', { name: /Version 4/ }).click()
  await page.getByRole('menuitemradio', { name: /Version 2/ }).click()
  await page.getByRole('heading', { name: 'First findings' }).waitFor()
  assert.equal(writes.length, beforeHistory)
  assert.equal(document.version, 4)
  await page.getByRole('button', { name: 'Edit from this version' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Version 5', { exact: false }).waitFor()
  assert.equal(document.markdown, '# First findings\n\nDo not fix yet.')

  // Completion and archiving are separate. Completion does not discard a draft.
  await directory.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Markdown content').fill('Draft while completing')
  await overview.click()
  await openBookMenu()
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click()
  await page.getByText('Completed', { exact: true }).waitFor()
  await roadmap.click()
  assert.equal(await page.getByLabel('Markdown content').inputValue(), 'Draft while completing')
  assert.equal(workset.status, 'completed')
  assert.equal(workset.archived_at, null)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()

  // Editing workset metadata sends only those fields, preserving completion.
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await overview.click()
  await openBookMenu()
  await page.getByRole('button', { name: 'Edit draft book', exact: true }).click()
  await page.getByLabel('Purpose and description', { exact: true }).fill('Human-reviewed findings')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).body, { title: 'Cross-session audit', description: 'Human-reviewed findings' })
  assert.equal(workset.status, 'completed')

  await page.getByRole('link', { name: 'Draft Books', exact: true }).click()
  await page.getByText('No draft books match these filters.', { exact: true }).waitFor()
  assert.equal(listRequests.at(-1), '?status=open')
  await select(statusFilter, 'Completed')
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).waitFor()
  assert.equal(listRequests.at(-1), '?status=completed')
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/worksets' && new URL(response.url()).search === ''),
    select(statusFilter, 'All statuses'),
  ])
  assert.equal(new URL(page.url()).searchParams.get('status'), 'all')
  assert.equal(listRequests.at(-1), '')
  await page.reload()
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).waitFor()
  assert.equal(await statusFilter.getAttribute('aria-label'), 'Status: All statuses')
  assert.equal(listRequests.at(-1), '')
  await keyword.fill('no match')
  await page.getByText('No draft books match these filters.', { exact: true }).waitFor()
  await keyword.fill('Human-reviewed') // Description, not title.
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).waitFor()
  if (process.env.WORKSET_SCREENSHOTS) await page.screenshot({ path: '/tmp/rinto-workset-list.png', fullPage: true })
  await page.getByRole('link', { name: /Cross-session audit/ }).click()
  await openBookMenu()
  await page.getByRole('button', { name: 'Reopen draft book', exact: true }).click()
  await page.getByText('In progress', { exact: true }).waitFor()
  assert.equal(workset.status, 'open')
  await openBookMenu()
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click()
  await page.getByText('Completed', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await page.getByRole('heading', { name: 'First findings' }).waitFor()
  if (process.env.WORKSET_SCREENSHOTS) await page.screenshot({ path: '/tmp/rinto-workset-detail.png', fullPage: true })

  await overview.click()
  // A confirmed DELETE must override the cached writable book, even when
  // its follow-up read stalls or fails. Exercise both kinds of prototype.
  prototypes.push({ ...prototypes[0], id: 'missing', title: 'Missing entry', entry_path: 'start.htm', ready: false })
  await page.reload()
  const missing = directory.getByRole('link', { name: 'Missing entry' })
  await missing.click()
  await page.getByRole('button', { name: 'Add files', exact: true }).waitFor()
  await actions.waitFor()
  await overview.click()
  const beforeArchive = writes.length
  const checkArchived = async () => {
    await demo.click()
    await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
    assert(await newPrototype.isDisabled())
    assert.equal(await actions.count(), 0)
    const grants = countGrants()
    await refresh.click()
    await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
    assert.equal(countGrants(), grants + 1)
    await missing.click()
    await page.getByText(/Restore the draft book before adding files/).waitFor()
    assert(await newPrototype.isDisabled())
    assert.equal(await actions.count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Add files', exact: true }).count(), 0)
    assert.equal(await page.locator('iframe').count(), 0)
    await overview.click()
    assert(await newPrototype.isDisabled())
    const posts = writes.slice(beforeArchive).filter(write => write.method === 'POST')
    assert.equal(posts.filter(write => write.path.endsWith('/prototypes')).length, 0)
    assert.equal(posts.filter(write => write.path.endsWith('/files')).length, 0)
  }
  let releaseRead
  archiveRead = new Promise(resolve => { releaseRead = resolve })
  await openBookMenu()
  await page.getByRole('button', { name: 'Archive draft book', exact: true }).click()
  const readStarted = page.waitForRequest(req => req.method() === 'GET' && req.url().endsWith(`/worksets/${draftId}`))
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await readStarted
  await page.getByText('Archived · Read only', { exact: false }).waitFor()
  await checkArchived()
  releaseRead()
  archiveRead = null
  await page.getByText(/Book read unavailable/).waitFor()
  await checkArchived()
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByText(/Book read unavailable/).waitFor({ state: 'hidden' })
  await page.getByText('Archived · Read only', { exact: false }).waitFor()
  await checkArchived()
  for (const add of [newDoc, newPrototype]) {
    assert.ok(await add.isDisabled())
    assert.equal(await add.getAttribute('title'), 'Restore this draft book to add content.')
  }
  await roadmap.click()
  await page.getByRole('heading', { name: 'First findings' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0)
  await demo.click()
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  assert.equal(await actions.count(), 0)
  assert(await newPrototype.isDisabled())
  await refresh.click()
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  await overview.click()
  assert.equal(await page.getByRole('button', { name: 'Reopen draft book', exact: true }).count(), 0)
  assert.equal(workset.status, 'completed')
  await copy('Copy internal reference')
  await page.getByText('Internal reference copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), draftUri)
  await page.getByRole('link', { name: 'Draft Books', exact: true }).click()
  await page.getByText('No draft books match these filters.', { exact: true }).waitFor()
  assert.equal(await keyword.inputValue(), 'Human-reviewed')
  assert.equal(await statusFilter.getAttribute('aria-label'), 'Status: All statuses')
  await select(scopeFilter, 'Archived')
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).click()
  await roadmap.click()
  await overview.click()
  await page.getByRole('link', { name: 'Draft Books', exact: true }).click()
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).waitFor()
  assert.equal(await keyword.inputValue(), 'Human-reviewed')
  assert.equal(await statusFilter.getAttribute('aria-label'), 'Status: All statuses')
  assert.equal(await scopeFilter.getAttribute('aria-label'), 'Archive scope: Archived')
  await page.getByRole('link', { name: 'Cross-session audit', exact: true }).click()
  await page.evaluate(() => {
    window.attemptedCopies = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: value => {
      window.attemptedCopies.push(value)
      return Promise.reject(new Error('Denied'))
    } } })
  })
  await copy('Copy web link')
  const copyError = page.getByText('Could not copy. Allow clipboard access and try again.', { exact: true })
  await copyError.waitFor()
  await copy('Copy internal reference')
  await copyError.waitFor()
  assert.deepEqual(await page.evaluate(() => window.attemptedCopies), [draftWebUrl, draftUri])
  await openBookMenu()
  await page.getByRole('button', { name: 'Restore draft book', exact: true }).click()
  await openBookMenu()
  await page.getByRole('button', { name: 'Edit draft book', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Reopen draft book', exact: true }).waitFor()
  assert.equal(workset.status, 'completed')
  assert(await newPrototype.isEnabled())
  await missing.click()
  await actions.waitFor()
  await page.getByRole('button', { name: 'Add files', exact: true }).waitFor()
  // The prototype view can create a separate document directly from the same directory.
  await demo.click()
  await frame.getByRole('heading', { name: 'Prototype content' }).waitFor()
  await newDoc.click()
  await dialog.getByLabel('Document title', { exact: true }).fill('Prototype feedback')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL('**/documents/document-2?edit=true')
  await page.getByRole('heading', { name: 'Prototype feedback', exact: true }).and(page.locator(':focus')).waitFor()
  await page.getByLabel('Markdown content', { exact: true }).waitFor()
  await directory.getByRole('link', { name: 'Prototype feedback', exact: true }).and(page.locator('[aria-current="page"]')).waitFor()
  assert.equal(document.title, 'Roadmap')
  // Deep links must not enable actions against missing, unreadable or unready targets.
  await page.goto(previewPath + '-unknown')
  await page.getByText('Prototype not found in this book.').waitFor()
  assert.equal(await actions.count(), 0)
  failList = true
  await page.goto(previewPath)
  await directory.getByRole('button', { name: 'Retry' }).waitFor()
  assert.equal(await refresh.count(), 0)
  failList = false
  prototypes[0].ready = false
  await directory.getByRole('button', { name: 'Retry' }).click()
  await page.getByText(/Entry file index.html is missing/).waitFor()
  assert.equal(await refresh.count(), 0)
  await page.getByRole('button', { name: 'Add files', exact: true }).click()
  await dialog.locator('input[type=file]').setInputFiles({ name: 'extra.css', mimeType: 'text/css', buffer: Buffer.from('body{}') })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText(/Entry file index.html is missing/).waitFor()
  assert.equal(prototypes[0].file_count, 3)
  prototypes.length = 0
  await page.reload()
  await directory.getByText('No prototypes yet.').waitFor()
  assert.equal(await actions.count(), 0)
  assert.equal(await page.locator('iframe').count(), 0)
  assert.ok(writes.every(({ path }) => path.startsWith('/worksets')))
  assert.equal(revisions.length, 5)
  assert.deepEqual(errors, [])
  console.log('Workset UI passed: independent creation, direct save, preview, draft recovery, stale conflict, reconciliation, history restore, completion, keyword/status/archive filters and return, separate prototype create/append/preview, workset link copy and failure feedback, reopening, metadata edits, archive and restore; no project or ordinary-document calls.')
} catch (error) {
  if (page) console.error(await page.locator('body').innerText())
  throw error
} finally {
  await browser?.close()
  await server.close()
}

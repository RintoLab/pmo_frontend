// Run: node scripts/check-reviews.mjs
// Exercise the real review pages against an in-memory versioned API.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ReviewListPage } from '/src/pages/reviews/ReviewListPage.tsx';
import { ReviewPage } from '/src/pages/reviews/ReviewPage.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import { DocReaderSettingsProvider } from '/src/hooks/useDocReaderSettings.tsx';
import { ThemeProvider } from '/src/theme/ThemeProvider.tsx';
import '/src/index.css';
const h = React.createElement;
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale: 'en-US', setLocale() {}, t: (key, params) => translate('en-US', key, params)}},
  h(ThemeProvider, null, h(DocReaderSettingsProvider, null, h(FlashProvider, null,
    h('main', {style: {padding: 24}}, h(Routes, null,
      h(Route, {path: '/reviews', element: h(ReviewListPage)}),
      h(Route, {path: '/reviews/:reviewId', element: h(ReviewPage)}),
      h(Route, {path: '/reviews/:reviewId/documents/:documentId', element: h(ReviewPage)})
    ))))))));
</script></body></html>`

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [{ name: 'review-check', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/reviews')) return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await server.transformIndexHtml('/', html))
    })
  } }],
})

let browser
try {
  await server.listen()
  const executablePath = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true })
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const project = { id: 'project-1', slug: 'alpha', name: 'Alpha', status: 'active' }
  const now = '2026-11-14T10:00:00Z'
  let review = null
  let document = null
  const revisions = []
  const writes = []
  const snapshot = () => revisions.unshift({ id: `revision-${document.version}`, document_id: document.id, title: document.title, markdown: document.markdown, version: document.version, inserted_at: now })
  const directory = () => document ? [{ ...document, markdown: undefined }] : []

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const method = request.method()
    const body = ['POST', 'PATCH'].includes(method) ? request.postDataJSON() : null
    const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data }) })
    if (method !== 'GET') writes.push({ path, method, body })
    if (path === '/projects') return reply([project])
    if (path === '/reviews' && method === 'POST') {
      review = { ...body, id: 'review-1', project_id: project.id, project, archived_at: null, document_count: 0, inserted_at: now, updated_at: now }
      return reply({ ...review, documents: [] }, 201)
    }
    if (path === '/reviews') return reply(review && (!!review.archived_at === (url.searchParams.get('archived') === 'true')) ? [review] : [])
    if (path === '/reviews/review-1' && method === 'DELETE') { review.archived_at = now; return route.fulfill({ status: 204 }) }
    if (path === '/reviews/review-1/restore') { review.archived_at = null; return reply({ ...review, documents: directory() }) }
    if (path === '/reviews/review-1') return reply({ ...review, documents: directory() })
    if (path === '/reviews/review-1/documents' && method === 'POST') {
      document = { ...body, id: 'document-1', review_id: review.id, version: 1, inserted_at: now, updated_at: now }
      review.document_count = 1
      snapshot()
      return reply(document, 201)
    }
    if (path === '/reviews/review-1/documents/document-1' && method === 'PATCH') {
      if (body.base_version !== document.version) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_review_document', message: 'Changed', details: {} }) })
      document = { ...document, title: body.title, markdown: body.markdown, version: document.version + 1 }
      snapshot()
      return reply(document)
    }
    if (path === '/reviews/review-1/documents/document-1') return reply(document)
    if (path === '/reviews/review-1/documents/document-1/revisions') return reply(revisions.map((r) => ({ ...r, markdown: undefined })))
    if (path.startsWith('/reviews/review-1/documents/document-1/revisions/')) return reply(revisions.find((r) => path.endsWith('/' + r.id)))
    errors.push(`Unexpected API call: ${method} ${path}`)
    return reply(null, 500)
  })

  await page.goto(new URL('/reviews', server.resolvedUrls.local[0]).href)
  await page.getByRole('button', { name: 'New review', exact: true }).click()
  await page.getByLabel('Review title', { exact: true }).fill('Cross-session audit')
  await page.getByLabel('Description', { exact: true }).fill('Review first, correct later.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('heading', { name: 'Cross-session audit' }).waitFor()
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByLabel('Document title', { exact: true }).fill('Roadmap')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByLabel('Markdown content', { exact: true }).fill('# First findings\n\nDo not fix yet.')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await page.getByRole('heading', { name: 'First findings' }).waitFor()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Version 2', { exact: false }).waitFor()
  assert.equal(document.markdown, '# First findings\n\nDo not fix yet.')

  // An unsaved draft survives navigating away and returning to the document.
  await page.locator('section').getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Markdown content').fill('Local draft')
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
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

  // History can be restored through the same guarded direct save.
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Version 2/ }).click()
  await page.getByRole('dialog').getByRole('heading', { name: 'First findings' }).waitFor()
  await page.getByRole('button', { name: 'Edit from this version' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Version 5', { exact: false }).waitFor()
  assert.equal(document.markdown, '# First findings\n\nDo not fix yet.')

  await page.getByRole('button', { name: 'Archive review', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.getByText('This review is archived.', { exact: false }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Restore review', exact: true }).click()
  await page.locator('section').getByRole('button', { name: 'Edit', exact: true }).waitFor()
  assert.ok(writes.every(({ path }) => path.startsWith('/reviews')))
  assert.equal(revisions.length, 5)
  assert.deepEqual(errors, [])
  console.log('Review UI passed: create, direct save, preview, draft recovery, stale conflict, reconciliation, history restore, archive and restore; no ordinary-document or Pi calls.')
} finally {
  await browser?.close()
  await server.close()
}

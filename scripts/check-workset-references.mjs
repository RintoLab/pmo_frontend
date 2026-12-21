// Run: node scripts/check-workset-references.mjs
// Real Markdown, chat messages, reference resolver UI and WorksetPage; API is in memory.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const active = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const archived = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1e'
const missing = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1f'
const codeOnly = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c20'
const uri = (id) => `rinto://draft_book/${id}`
const text = `[Plan](${uri(active)})\n\n<${uri(active)}>\n\n${uri(active)}。\n\n[Past](${uri(archived)})\n\n[Gone](${uri(missing)})\n\n[Malformed](rinto://draft_book/not-an-id)\n\n\`${uri(codeOnly)}\`\n\n~~~text\n${uri(codeOnly)}\n~~~`
const now = '2026-11-17T08:00:00Z'
const conversation = { id: 'topic', title: 'References in chat', status: 'idle', inserted_at: now, updated_at: now }
const turns = [
  { id: 'user', role: 'user', body: text.replace('[Plan]', '[User plan]') + '\n[document](reference#0)', inserted_at: now,
    refs: [{ position: 0, ref_type: 'document', ref_id: 'doc', payload: { title: 'Existing mention' } }] },
  { id: 'ai', role: 'ai', body: text.replace('[Plan]', '[AI plan]'), inserted_at: now },
]
const html = `<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Routes, Route } from 'react-router-dom';
import { WorksetPage } from '/src/pages/worksets/WorksetPage.tsx';
import { MarkdownContent } from '/src/components/docs/MarkdownContent.tsx';
import { ConversationDetail } from '/src/components/docs/ConversationPanel.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import { DocReaderSettingsProvider } from '/src/hooks/useDocReaderSettings.tsx';
import { ThemeProvider } from '/src/theme/ThemeProvider.tsx';
import '/src/index.css';
const h = React.createElement;
const examples = h('div', null,
  h('section', {id: 'markdown'}, h(MarkdownContent, {text: ${JSON.stringify(text)}})),
  h('section', {id: 'chat', style: {height: 720}}, h(ConversationDetail, {
    conversation: ${JSON.stringify(conversation)}, turns: ${JSON.stringify(turns)},
    agentControl: { kind: 'session', agent: { id: 'agent', name: 'Agent' } }, onBack() {}, onSend: async () => {}
  })));
const fixture = h(I18nContext.Provider, {value: {locale: 'en-US', setLocale() {}, t: (key, params) => translate('en-US', key, params)}},
  h(ThemeProvider, null, h(DocReaderSettingsProvider, null, h(FlashProvider, null,
    h('main', {style: {padding: 24}}, h(Routes, null,
      h(Route, {path: '/refs-test', element: examples}),
      h(Route, {path: '/draft-books/:worksetId', element: h(WorksetPage)})
    ))))));
createRoot(document.getElementById('root')).render(h(RouterProvider, {router: createBrowserRouter([{path:'*', element: fixture}])}));
</script></body></html>`

const server = await createServer({
  mode: 'test',
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [{ name: 'workset-references-check', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/refs-test') && !req.url?.startsWith('/draft-books')) return next()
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
  page.setDefaultTimeout(10000)
  const errors = []
  const batches = []
  page.on('pageerror', (error) => errors.push(error.message))
  const detail = (id) => ({ id, title: id === active ? 'Investigation' : 'Finished investigation', description: 'Evidence and next steps', status: id === active ? 'open' : 'completed', archived_at: id === archived ? now : null, meta: {}, documents: [], document_count: 0, inserted_at: now, updated_at: now })
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const reply = (data) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/prompt_shortcuts') return reply([])
    if (path === '/references/resolve') {
      const { uris } = route.request().postDataJSON()
      batches.push(uris)
      return reply(uris.map((target) => {
        const id = target.split('/').at(-1)
        const workset = detail(id)
        const state = id === missing ? 'broken' : id === 'not-an-id' ? 'invalid' : 'ok'
        return { uri: target, type: state === 'invalid' ? null : 'draft_book', state,
          title: state === 'ok' ? workset.title : null, subtitle: workset.status,
          excerpt: workset.description, archived: id === archived,
          document_id: null, document_title: null }
      }))
    }
    if (path === `/worksets/${active}/prototypes` || path === `/worksets/${archived}/prototypes`) return reply([])
    if (path === `/worksets/${active}` || path === `/worksets/${archived}`) return reply(detail(path.split('/').at(-1)))
    errors.push(`Unexpected API call: ${path}`)
    return route.fulfill({ status: 500, body: 'Unexpected request' })
  })

  await page.goto(new URL('/refs-test', server.resolvedUrls.local[0]).href)
  await page.locator('#markdown').getByRole('link', { name: 'Plan', exact: true }).waitFor()
  await page.locator('#chat').getByRole('link', { name: 'AI plan', exact: true }).waitFor()
  assert.equal(await page.locator(`#markdown a[href="/draft-books/${active}"]`).count(), 3)
  assert.equal(await page.locator(`#chat a[href="/draft-books/${active}"]`).count(), 6)
  assert.equal(await page.locator('#chat').getByText('Existing mention', { exact: true }).count(), 1)
  assert.equal(await page.getByRole('link', { name: 'Gone', exact: true }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'Malformed', exact: true }).count(), 0)
  assert.ok(!batches.flat().includes(uri(codeOnly)))
  assert.ok(batches.flat().includes(uri(missing)))
  assert.equal(await page.locator('a[href^="rinto:"]').count(), 0)

  await page.locator('#markdown').getByRole('link', { name: 'Plan', exact: true }).hover()
  await page.locator('#markdown').getByRole('tooltip').filter({ hasText: 'Investigation' }).first().waitFor({ state: 'visible' })
  await page.locator('#markdown').getByRole('link', { name: 'Plan', exact: true }).click()
  await page.getByRole('heading', { name: 'Investigation', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, `/draft-books/${active}`)

  await page.goBack()
  await page.locator('#chat').getByRole('link', { name: 'User plan', exact: true }).click()
  await page.getByRole('heading', { name: 'Investigation', exact: true }).waitFor()
  await page.goBack()
  await page.locator('#chat').getByRole('link', { name: 'AI plan', exact: true }).click()
  await page.getByRole('heading', { name: 'Investigation', exact: true }).waitFor()
  await page.goBack()
  await page.locator('#markdown').getByRole('link', { name: 'Past', exact: true }).click()
  await page.getByText('This draft book is archived.', { exact: false }).waitFor()
  assert.equal(new URL(page.url()).pathname, `/draft-books/${archived}`)
  assert.deepEqual(errors, [])
  console.log('Workset references passed: Markdown, autolinks, bare links, user/AI chat, previews, archived targets, unavailable links, code exclusion, preserved mention chips and internal navigation.')
} catch (error) {
  if (page) console.error(await page.locator('body').innerText())
  throw error
} finally {
  await browser?.close()
  await server.close()
}

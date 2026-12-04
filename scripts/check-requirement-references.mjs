// Run: node scripts/check-requirement-references.mjs
// Real Markdown, resolver, cache, router and by-ID detail page; all API calls are mocked.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const uri = (id) => `rinto://requirement/${id}`
const active = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const archived = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1e'
const markdown = [
  `[Old login title](${uri(active)}) and <${uri(active)}>`,
  `[Archive](${uri(archived)})`,
  ...['deleted', 'missing', 'omitted', 'empty', 'untitled', 'invalid'].map((id) => `[${id}](${uri(id)})`),
  '[unknown](rinto://future/1)',
  '[malformed](rinto://requirement/)',
  ...['project', 'document', 'block', 'annotation', 'proposal', 'task', 'conversation'].map((type) => `[${type} label](rinto://${type}/target)`),
].join('\n\n')

const html = `<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ReferenceResolutionProvider } from '/src/components/docs/ReferenceResolution.tsx';
import { BlockView } from '/src/components/docs/BlockView.tsx';
import { InlineMarkdown } from '/src/components/docs/InlineMarkdown.tsx';
import { MarkdownContent, MarkdownSummary } from '/src/components/docs/MarkdownContent.tsx';
import { TaskMarkdown } from '/src/components/board/TaskMarkdown.tsx';
import { RequirementReferencePage } from '/src/pages/requirements/RequirementReferencePage.tsx';
import { FlashProvider, FlashViewport } from '/src/components/ui/flash.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import '/src/index.css';
const h = React.createElement;
const text = ${JSON.stringify(markdown)};
const one = ${JSON.stringify(`[Old login title](${uri(active)})`)};
const bulk = Array.from({length: 205}, (_, i) => '[bulk](rinto://requirement/bulk-' + i + ')').join(' ');
const locale = new URLSearchParams(location.search).get('locale') || 'en-US';
function Body() {
  const [show, setShow] = React.useState(true);
  const [many, setMany] = React.useState(false);
  return h('main', {style: {padding: 32, maxWidth: 900}},
    h('button', {id: 'toggle', onClick: () => setShow(!show)}, 'Toggle body'),
    h('button', {id: 'bulk-toggle', onClick: () => setMany(!many)}, 'Bulk'),
    show && h(ReferenceResolutionProvider, {sources: [{content: text}]},
      h('section', {id: 'document'}, h(BlockView, {block: {content: text}})),
      h('section', {id: 'inline'}, h(InlineMarkdown, {text: one}))),
    h('section', {id: 'description'}, h(MarkdownContent, {text: one})),
    h('section', {id: 'task'}, h(TaskMarkdown, {text: one})),
    h('button', {id: 'summary'}, h(MarkdownSummary, {text: one})),
    many && h('section', {id: 'bulk'}, h(MarkdownContent, {text: bulk})));
}
const body = h(Routes, null,
  h(Route, {path: '/', element: h(Body)}),
  h(Route, {path: '/requirements/:requirementId', element: h(RequirementReferencePage)}));
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale, setLocale() {}, t: (key, params) => translate(locale, key, params)}}, h(FlashProvider, null, body, h(FlashViewport)))));
</script></body></html>`

const server = await createServer({
  mode: 'test',
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [{
    name: 'requirement-references-check',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/' && !req.url?.startsWith('/requirements/')) return next()
        res.setHeader('Content-Type', 'text/html')
        res.end(await server.transformIndexHtml('/', html))
      })
    },
  }],
})

let browser
try {
  await server.listen()
  const executablePath = process.env.CHROME_PATH ?? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find(existsSync)
  browser = await chromium.launch(executablePath ? { executablePath, headless: true } : { channel: 'chrome', headless: true })
  const base = server.resolvedUrls.local[0]
  const errors = []
  const batches = []
  const reads = []
  const project = { id: 'p1', slug: 'alpha', name: 'Alpha project', status: 'active' }
  const title = (id) => id === active ? 'Resolved login' : id === archived ? 'Archived login' : id
  const detail = (id) => ({
    id, project_id: project.id, title: title(id), description: `Body for ${id}`,
    parent_id: null, child_count: 0, priority: 3, status: 'waiting_analysis', documents: [],
    status_sequence: 1, scope_revision: 1,
    tracking: { kind: 'leaf', as_of: '2026-10-01T00:00:00Z', status_since: '2026-10-01T00:00:00Z', effective_minutes: 0, remaining_minutes: null, current_estimate: null, latest_request: null },
    archived_at: id === archived ? '2026-10-01T00:00:00Z' : null,
    inserted_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
    workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
      estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
  })
  const resolve = (uri) => {
    const [, type, id] = uri.match(/^rinto:\/\/([^/]+)\/(.*)$/)
    const reference = { uri, type, state: 'ok', title: title(id), subtitle: project.name,
      excerpt: `Summary for ${id}`, document_id: 'parent-doc', document_title: 'Parent document',
      project_slug: type === 'requirement' ? project.slug : null, archived: id === archived }
    if (type === 'requirement' && (id === active || id === archived)) {
      reference.web_url = `https://pmo.example.test:8443/r/requirement/${id}`
    }
    if (id === 'deleted') Object.assign(reference, { state: 'broken', title: null, archived: false })
    if (id === 'missing') reference.project_slug = null
    if (id === 'omitted') delete reference.project_slug
    if (id === 'empty') reference.project_slug = ''
    if (id === 'untitled') Object.assign(reference, { title: null, subtitle: null, excerpt: null })
    if (id === 'invalid' || !id) reference.state = 'invalid'
    if (type === 'future' || type === 'conversation') reference.state = 'unknown_type'
    return reference
  }
  async function pageWithMocks(query = '') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/api/v1/**', (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace('/api/v1', '')
      if (path === '/references/resolve') {
        assert.equal(request.method(), 'POST')
        const { uris } = request.postDataJSON()
        assert.ok(uris.length <= 200)
        assert.equal(new Set(uris).size, uris.length)
        batches.push(uris)
        return route.fulfill({ json: { data: uris.map(resolve) } })
      }
      assert.equal(request.method(), 'GET', `Unexpected write: ${path}`)
      reads.push(path)
      const [, , id, detailSection] = path.split('/')
      if (path.startsWith('/requirements/') && detailSection === 'status-log') return route.fulfill({ json: { data: { requirement_id: id, status: 'waiting_analysis', status_sequence: 1, scope_revision: 1, as_of: '2026-10-01T00:00:00Z', effective_minutes: 0, entries: [] } } })
      if (path.startsWith('/requirements/') && detailSection === 'estimate-history') return route.fulfill({ json: { data: { requirement_id: id, snapshots: [], calibration: [] } } })
      if (path.startsWith('/requirements/')) {
        if (id === 'gone') return route.fulfill({ status: 404, json: { error: 'not_found', message: 'Requirement not found' } })
        return route.fulfill({ json: { data: detail(id) } })
      }
      errors.push(`Unexpected API: ${path}`)
      return route.fulfill({ status: 500, json: { error: 'unexpected_test_request' } })
    })
    await page.goto(new URL(query, base).href)
    if (new URL(page.url()).pathname === '/') await page.locator('#document a').filter({ hasText: 'Resolved login' }).first().waitFor()
    return page
  }

  const page = await pageWithMocks()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const login = page.locator('#document a').filter({ hasText: 'Resolved login' }).first()
  const href = await login.getAttribute('href')
  assert.equal(href, `/requirements/${active}`)
  assert.equal(await page.locator('#document a').filter({ hasText: 'Resolved login' }).count(), 2)
  for (const id of ['inline', 'description', 'task']) {
    await page.locator(`#${id} a`).filter({ hasText: 'Resolved login' }).waitFor()
  }
  assert.equal(await page.locator('#summary a').count(), 0)
  assert.equal(batches.flat().filter((item) => item === uri(active)).length, 1)
  await login.focus()
  const preview = login.locator('..').getByRole('tooltip')
  await preview.waitFor({ state: 'visible' })
  assert.match(await preview.innerText(), /Alpha project/)
  assert.match(await preview.innerText(), new RegExp(`Summary for ${active}`))
  assert.equal(await preview.locator('svg.lucide-clipboard-list').count(), 1)

  const archiveLink = page.locator('#document a').filter({ hasText: 'Archived login' })
  assert.match(await archiveLink.locator('..').textContent(), /Archived/)
  for (const label of ['missing', 'omitted', 'empty', 'deleted', 'unknown', 'invalid', 'malformed']) {
    const paragraph = page.locator('#document p').filter({ has: page.getByText(label, { exact: true }).first() }).first()
    if (['missing', 'omitted', 'empty'].includes(label)) {
      assert.equal(await paragraph.locator('a').getAttribute('href'), `/requirements/${label}`)
    } else assert.equal(await paragraph.locator('a').count(), 0, label)
    if (label === 'deleted') {
      assert.match(await paragraph.textContent(), /Deleted/)
      assert.equal(await paragraph.locator('.line-through').count(), 1)
      assert.doesNotMatch(await paragraph.textContent(), /Archived/)
    }
  }
  assert.equal(await page.locator('#document a').filter({ hasText: 'untitled' }).count(), 1)
  for (const name of ['project label', 'conversation label']) {
    await page.getByText(name, { exact: true }).waitFor()
    assert.equal(await page.getByRole('link', { name, exact: true }).count(), 0)
  }
  const routes = { document: '/documents/target', block: '/documents/parent-doc?block=target',
    annotation: '/documents/parent-doc?annotation=target', proposal: '/documents/parent-doc/proposals/target',
    task: '/planning?task=target' }
  for (const [type, route] of Object.entries(routes)) {
    assert.equal(await page.getByRole('link', { name: `${type} label`, exact: true }).getAttribute('href'), route)
  }

  // Modifier clicks preserve the real shareable href; plain/keyboard clicks navigate to the same resource.
  assert.equal(await login.evaluate((element) => {
    let intercepted
    document.addEventListener('click', (event) => {
      intercepted = event.defaultPrevented
      event.preventDefault() // Stop the browser default after React has handled the event.
    }, { once: true })
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    return intercepted
  }), false)
  assert.equal(await page.getByRole('dialog').count(), 0)
  await login.focus()
  await page.keyboard.press('Enter')
  await page.getByText(`Body for ${active}`, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, href)
  const copyRequirement = async (kind) => {
    await page.getByRole('button', { name: 'Copy requirement links' }).click()
    await page.getByRole('menuitem', { name: kind, exact: true }).click()
    await page.getByRole('menu').waitFor({ state: 'hidden' })
  }
  await copyRequirement('Copy web link')
  await page.getByText('Web link copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `https://pmo.example.test:8443/r/requirement/${active}`)
  await copyRequirement('Copy internal reference')
  await page.getByText('Internal reference copied', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), uri(active))
  await page.goBack()
  await archiveLink.click()
  await page.getByText(`Body for ${archived}`, { exact: true }).waitFor()
  await page.getByText('This requirement is archived and is read-only.').waitFor()
  await page.goBack()
  assert.deepEqual(reads.filter((path) => path.split('/').length === 3), [`/requirements/${active}`, `/requirements/${archived}`])
  assert.ok(reads.every((path) => new RegExp(`^/requirements/(?:${active}|${archived})(?:/(?:status-log|estimate-history))?$`).test(path)))

  const count = batches.length
  await page.locator('#toggle').click()
  await page.locator('#toggle').click()
  await page.locator('#document a').filter({ hasText: 'Resolved login' }).first().waitFor()
  assert.equal(batches.length, count, 'Remounted bodies should use the shared cache')
  await page.locator('#bulk-toggle').click()
  await page.locator('#bulk a').filter({ hasText: 'bulk-204' }).waitFor()
  assert.equal(await page.locator('#bulk a').count(), 205)
  assert.deepEqual(batches.slice(count).map((batch) => batch.length).sort((a, b) => a - b), [5, 200])
  await page.close()

  const deepLink = await pageWithMocks(href)
  await deepLink.getByText(`Body for ${active}`, { exact: true }).waitFor()
  assert.equal(new URL(deepLink.url()).pathname, href)
  await deepLink.close()

  const fallback = await pageWithMocks('?locale=zh-CN')
  assert.match(await fallback.locator('#document').textContent(), /已归档/)
  assert.match(await fallback.locator('#document').textContent(), /已删除/)
  await fallback.locator('#document a').filter({ hasText: 'Resolved login' }).first().click()
  await fallback.getByText(`Body for ${active}`, { exact: true }).waitFor()
  assert.equal(new URL(fallback.url()).pathname, href)
  await fallback.close()
  const gone = await pageWithMocks('/requirements/gone')
  await gone.getByRole('alert').getByRole('button', { name: 'Retry' }).waitFor()
  assert.match(await gone.getByRole('alert').innerText(), /not found|不存在/i)
  assert.equal(new URL(gone.url()).pathname, '/requirements/gone')
  await gone.close()
  assert.deepEqual(errors, [])
  console.log('Requirement references: rendering, previews, ID-only detail reads, deep links, fallback states, translations, batching/cache and existing routes passed.')
} finally {
  await browser?.close()
  await server.close()
}

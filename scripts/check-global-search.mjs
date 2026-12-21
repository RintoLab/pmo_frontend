// Run: node scripts/check-global-search.mjs (Playwright Chromium installed)
// Optional: GLOBAL_SEARCH_SCREENSHOTS saves the rendered status bar and dialog.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const screenshots = process.env.GLOBAL_SEARCH_SCREENSHOTS
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-global-search',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  await server.listen()
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const shot = async (name) => {
    if (!screenshots) return
    await mkdir(screenshots, { recursive: true })
    await page.screenshot({ path: join(screenshots, `${name}.png`), animations: 'disabled' })
  }
  page.setDefaultTimeout(10000)
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '')
  const id = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c10'
  const uri = `rinto://document/${id}`
  const annotation = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c11'
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test', resourceLinkAllowedHosts: [new URL(origin).hostname] } }))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/api/v1/**', route => route.fulfill({ status: 404, json: {} }))
  await page.route('**/api/v1/worksets?**', route => route.fulfill({ json: { data: [] } }))
  await page.route('**/api/v1/actors', route => route.fulfill({ json: {
    data: [{ id: 'example', name: 'Example User', kind: 'human', source: 'human' }],
  } }))
  await page.route('**/api/v1/search?**', route => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('type') !== 'task') assert.equal(q.get('scope'), 'native')
    if (q.get('type') === 'annotation' && q.get('q') !== 'hello') {
      const note = { uri: `rinto://annotation/${annotation}`, title: 'Prior note', document_id: id,
        revision_id: 'r0', block_id: 'b', start_byte: 8, end_byte: 18 }
      if (q.get('q') === 'mismatch') note.annotation_id = id
      if (q.get('q') === 'wrong-kind') note.uri = uri
      if (q.get('q') === 'malformed') note.uri += '?revision=r1'
      if (q.get('q') === 'missing-version') delete note.revision_id
      return route.fulfill({ json: { data: [note], index_status: 'ready' } })
    }
    assert.equal(q.get('q'), 'hello')
    return route.fulfill({ json: { data: q.get('type') === 'document' ? [{ uri: 'rinto://document/other', title: 'Other' },
      { uri, title: 'Found document', document_id: id, revision_id: 'r1' }] : [] } })
  })
  await page.route('**/references/resolve', route => {
    assert.deepEqual(route.request().postDataJSON(), { uris: [uri] })
    return route.fulfill({ json: { data: [{ uri, type: 'document', state: 'ok' }] } })
  })
  await page.route(`**/references/target/document/${id}`, route => route.fulfill({ json: { target_path: `/documents/${id}` } }))
  const revision = { id: 'r1', document_id: id, title: 'Found document', parent_id: null, blocks: [], inserted_at: '2026-12-01T00:00:00Z' }
  const content = '## note\n中文🙂\n\n' + 'Long source line\n\n'.repeat(100)
  const initial = { ...revision, id: 'r0', blocks: [{ block_id: 'b', content, position: 0, role: 'body' }] }
  revision.parent_id = initial.id
  const historical = { id: annotation, revision_id: initial.id, document_id: id, block_id: 'b', actor_id: 'example',
    content: 'Prior note', selected_text: '中文🙂', block_text: content, selection: { start: 8, end: 18, quote: '中文🙂' },
    inserted_at: revision.inserted_at, updated_at: revision.inserted_at, confirmed_at: null, replies: [] }
  const documentPath = `/api/v1/documents/${id}`
  const document = { id, kind: 'rfc', status: 'draft', archived_at: null, latest_revision: revision }
  await page.route(`**${documentPath}**`, route => {
    const path = new URL(route.request().url()).pathname
    if (path === documentPath) return route.fulfill({ json: { data: document } })
    if (path.endsWith('/revisions/r1')) return route.fulfill({ json: { data: revision } })
    if (path.endsWith('/revisions/r0')) return route.fulfill({ json: { data: initial } })
    if (path.endsWith('/revisions')) return route.fulfill({ json: { data: [revision, initial] } })
    if (path.endsWith('/annotations')) return route.fulfill({ json: { data: [historical] } })
    if (path.endsWith('/annotations/' + annotation)) return route.fulfill({ json: { data: historical } })
    if (path.endsWith('/proposals')) return route.fulfill({ json: { data: [], meta: { current_revision_id: revision.id } } })
    return route.fulfill({ json: { data: [] } })
  })
  await page.goto(`${origin}/worksets`)
  await page.locator('#workset-keyword').waitFor({ state: 'attached' })
  const launch = page.getByRole('contentinfo').getByRole('button', { name: 'Global search', exact: true })
  const hint = launch.locator('kbd')
  const dialog = page.getByRole('dialog', { name: 'Global search' })
  const input = dialog.getByRole('combobox', { name: /Enter keywords/ })
  await hint.waitFor()
  await page.getByText('No draft books match these filters.').waitFor()
  assert.equal(await hint.innerText(), '⌘ / Ctrl + K')
  assert.equal(await launch.getAttribute('aria-keyshortcuts'), 'Control+K Meta+K')
  await shot('global-search-status-desktop')
  await launch.click()
  await input.and(page.locator(':focus')).waitFor()
  await input.press('Escape')
  await launch.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Meta+k')
  await input.fill('hello')
  const hit = dialog.getByRole('option', { name: /Found document/ })
  await hit.waitFor()
  for (const [key, selected] of [['ArrowDown', true], ['ArrowUp', false], ['Control+n', true], ['Control+p', false], ['ArrowDown', true]]) {
    await input.press(key); assert.equal(await hit.getAttribute('aria-selected'), String(selected))
  }
  await input.press('Enter')
  await page.waitForURL(`**/documents/${id}?revision=r1`)
  await page.keyboard.press('Control+k')
  await dialog.locator('select').selectOption('annotation')
  for (const q of ['mismatch', 'wrong-kind', 'malformed', 'missing-version', 'history']) {
    await input.fill(q)
    await dialog.getByRole('option', { name: /Prior note/ }).waitFor()
    await input.press('Enter')
    if (q !== 'history') {
      await dialog.getByText(/Cannot open this address/).waitFor()
      assert.equal(page.url(), `${origin}/documents/${id}?revision=r1`)
    }
  }
  await page.waitForURL(`**/documents/${id}?revision=r0&annotation=${annotation}&start_byte=8&end_byte=18`)
  const mark = page.locator('[data-block-id=b] mark[data-ann-mark]').filter({ hasText: '中文🙂' }).first()
  await mark.waitFor()
  assert.ok(await mark.evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  }), 'show the historical quote, not the middle of a long block')
  await page.keyboard.press('Control+k')
  await dialog.getByRole('button', { name: /Global shortcut/ }).click()
  await page.keyboard.press('Alt+Shift+j')
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await hint.innerText(), 'Alt+Shift+J')
  assert.equal(await launch.getAttribute('aria-keyshortcuts'), 'Alt+Shift+J')
  await page.goto(`${origin}/settings/profile`)
  await hint.waitFor()
  assert.equal(await hint.innerText(), 'Alt+Shift+J')
  await page.keyboard.press('Alt+Shift+j')
  await input.and(page.locator(':focus')).waitFor()
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await hint.waitFor({ state: 'hidden' })
  assert.ok(await launch.isVisible())
  assert.equal(await launch.getAttribute('aria-keyshortcuts'), 'Alt+Shift+J')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await shot('global-search-status-mobile')
  await launch.press('Enter')
  await input.and(page.locator(':focus')).waitFor()
  const recordingButton = dialog.getByRole('button', { name: /Global shortcut.*Alt\+Shift\+J/ })
  await recordingButton.waitFor()
  assert.ok(await recordingButton.evaluate(button => button.scrollWidth <= button.clientWidth))
  await shot('global-search-dialog-mobile')
  await input.fill(`https://foreign.example/r/document/${id}`); await input.press('Enter')
  await dialog.getByText(/Cannot open this address/).waitFor()
  await input.press('Escape'); assert.equal(await input.inputValue(), '')
  await input.fill(`${origin}/r/document/${id}`); await input.press('Enter')
  await page.waitForURL(`**/documents/${id}`)
  await page.getByRole('heading', { name: 'Found document', exact: true }).waitFor()
  await page.setViewportSize({ width: 320, height: 844 })
  const footerTools = page.getByRole('contentinfo').locator('.workbench-status-tools')
  assert.ok(await footerTools.evaluate(tools => tools.getBoundingClientRect().right <= window.innerWidth), 'Status tools fit on a 320px document page')
  await launch.click()
  await input.and(page.locator(':focus')).waitFor()
  console.log('Global search status button, focus, navigation, resolution and persisted shortcut passed.')
} finally { await browser?.close(); await server.close() }

// Integration smoke for a fresh disposable, local PMO backend (MIX_ENV=test).
// DRAFT_BOOK_QA_ORIGIN=http://127.0.0.1:PORT DRAFT_BOOK_QA_ISOLATED=yes
// DRAFT_BOOK_QA_MCP_FILE points to the isolated seed's JSON {exact,directory}.
// No actor grants are mutated by this script and no requests are sent to production.
import assert from 'node:assert/strict'
import { readFile, writeFile, access } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const { DRAFT_BOOK_QA_ORIGIN: backend, DRAFT_BOOK_QA_ISOLATED: isolated, DRAFT_BOOK_QA_MCP_FILE: mcpFile,
  DRAFT_BOOK_QA_REVOKE_FLAG: revokeFlag, DRAFT_BOOK_QA_EXPECTED_BACKEND: backendSha } = process.env
const priorBackend = backendSha === '43c1dd83ba36425dbdbcc59bea0a85be03e8e30d'
assert.match(backend ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.equal(isolated, 'yes', 'Requires a fresh disposable test database')
const tokens = JSON.parse(await readFile(mcpFile, 'utf8'))
const webBearer = 'test-actor-token'
const tokenHeaders = { Authorization: `Bearer ${webBearer}`, 'Content-Type': 'application/json' }
const frontend = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-business-paired', plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } }, server: { host: '127.0.0.1', port: 0, proxy: { '/api': backend } } })
async function http(path, method = 'GET', body) {
  const response = await fetch(backend + '/api/v1' + path, {
    method, headers: tokenHeaders, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  const wire = await response.json()
  assert.ok(response.ok, `${method} ${path} returned ${response.status}: ${wire.error ?? 'unexpected response'}`)
  return wire
}
async function conflict(path, code, method = 'GET', body) {
  const response = await fetch(backend + '/api/v1' + path, {
    method, headers: tokenHeaders, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  const wire = await response.json()
  assert.equal(response.status, 409)
  assert.equal(wire.error, code)
  assert.ok(!('data' in wire), `${code}: must not return stale data`)
}
function payload(call) {
  assert.ok(call.result && !call.result.isError, `MCP ${call.error?.code ?? call.status}: expected success`)
  return call.result.structuredContent ?? JSON.parse(call.result.content.find(item => item.type === 'text').text)
}
let browser, releaseLate
const bounded = (promise, message) => Promise.race([promise, wait(12000, undefined, { ref: false }).then(() => { throw new Error(message) })])
try {
  const title = '期限 QA primary manuscript'
  const book = (await http('/worksets', 'POST', { title: 'Isolated DraftBook QA' })).data
  const path = `/worksets/${book.id}/documents`
  const draft = (await http(path, 'POST', { title, markdown: '甲🙂甲🙂\r\n\r\n# Long body\r\n\r\n' + '尾'.repeat(26000) + 'END_OF_SYNTHETIC_BODY' })).data
  const second = (await http(path, 'POST', { title: '期限 QA second manuscript', markdown: 'Independent result' })).data
  const currentPath = `${path}/${draft.id}`
  const exactPath = `${currentPath}/revisions/${draft.revision_id}`
  assert.equal(draft.content_source, 'dedicated')
  const first = (await http(currentPath + '?page=content')).data
  assert.ok(first.next_cursor, 'The synthetic manuscript must span at least two actual pages')
  assert.equal(first.revision_id, draft.revision_id)
  if (!priorBackend) assert.equal(first.creator_id, draft.creator_id, 'The repaired current page carries its author')
  assert.ok(first.fragments.every(f => f.block_id && Buffer.byteLength(f.text) === f.end_byte - f.start_byte))

  const [catalog, credentials] = await Promise.all([http('/mcp-tokens/catalog'), http('/mcp-tokens')])
  assert.equal(catalog.mapping_version, 'r8.4')
  assert.equal(catalog.catalog_version, credentials.catalog_version)
  assert.deepEqual(catalog.cells.filter(cell => /^draft_book_(history|annotation)$/.test(cell.resource)), [
    { resource: 'draft_book_history', operation: 'read', capability_keys: ['tool:draft_book-list_revisions', 'tool:draft_book-get_revision'] },
    { resource: 'draft_book_annotation', operation: 'read', capability_keys: ['tool:draft_book-list_annotations'] },
    { resource: 'draft_book_annotation', operation: 'write', capability_keys: ['tool:draft_book-create_annotation', 'tool:draft_book-reply_annotation'] },
  ])
  assert.ok(!catalog.tools.some(tool => tool.name === 'business-search'))

  const rpc = (token, name, args) => sandboxRpc(`${backend}/mcp`, token, 'tools/call', { name, arguments: args })
  const target = { draft_book_id: book.id, document_id: draft.id, revision_id: draft.revision_id }
  const directoryArgs = { draft_book_id: book.id, document_id: draft.id }
  const revisions = payload(await rpc(tokens.directory, 'draft_book-list_revisions', directoryArgs)).revisions
  assert.equal(revisions[0].id, draft.revision_id)
  assert.ok(!('markdown' in revisions[0]))
  const denied = await rpc(tokens.directory, 'draft_book-get_revision', target)
  assert.ok(denied.error || denied.result?.isError || denied.status === 403)
  assert.ok(payload(await rpc(tokens.exact, 'draft_book-get_revision', target)).markdown.endsWith('END_OF_SYNTHETIC_BODY'))
  console.log('Paired REST/MCP: dedicated block-local pages, same-generation r8.4 and independently granted historical details.')

  await frontend.listen()
  const origin = frontend.resolvedUrls.local[0]
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'en-US' })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // Only inject configuration. Application HTTP requests go to the actual loopback backend via Vite.
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: webBearer, resourceLinkAllowedHosts: [] } }))
  await page.goto(new URL(currentPath, origin).href)
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  if (!priorBackend) await page.locator('.business-reader header').getByText('Synthetic QA owner', { exact: true }).waitFor()
  else console.log('Baseline backend has no current-page creator_id; current-author check deferred to the repaired backend.')
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const sidebar = page.getByRole('complementary', { name: 'Annotations sidebar' })
  async function post(expectStatus, suffix) {
    const response = page.waitForResponse(result => result.request().method() === 'POST' && new URL(result.url()).pathname.endsWith(suffix))
    await button('Post').click()
    assert.equal((await response).status(), expectStatus, `POST ${suffix}`)
  }
  await button('Markdown source').click()
  await page.locator('pre').filter({ hasText: 'END_OF_SYNTHETIC_BODY' }).waitFor({ state: 'attached' })
  await page.locator('pre').filter({ hasText: '甲🙂甲🙂' }).evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild, 3); range.setEnd(node.firstChild, 6)
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range)
  })
  await button('Annotate selection').click()
  const input = page.getByRole('textbox', { name: 'Discussion text' })
  await input.fill('Selected second pair')
  await post(201, '/annotations')
  await sidebar.locator('p').getByText('Selected second pair', { exact: true }).waitFor()
  const fromWeb = (await http(exactPath + '/annotations')).data[0]
  assert.equal(fromWeb.selected_text, '甲🙂')
  assert.deepEqual(fromWeb.selection, { start: 7, end: 14 })
  const list = payload(await rpc(tokens.exact, 'draft_book-list_annotations', target))
  assert.equal(list.annotations[0].annotation_id, fromWeb.annotation_id)
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Reply').click()
  await input.fill('Browser reply')
  const narrowReply = await input.boundingBox()
  assert.ok(narrowReply && narrowReply.x >= 0 && narrowReply.x + narrowReply.width <= 390, 'Real narrow reply stays within viewport')
  await post(201, '/replies')
  await sidebar.locator('p').getByText('Browser reply', { exact: true }).waitFor()
  assert.equal((await http(`${exactPath}/annotations/${fromWeb.annotation_id}`)).data.replies[0].content, 'Browser reply')
  await page.setViewportSize({ width: 1366, height: 820 })

  await button('Annotate version').click()
  await input.fill(`[Book](https://pmo.example.test:8443/draft-books/${book.id})`)
  await post(422, '/annotations')
  const preview = page.getByRole('dialog', { name: 'Review normalized Markdown' })
  await preview.getByText(`[Book](rinto://draft_book/${book.id})`, { exact: true }).waitFor()
  await button('Use this text without submitting', preview).click()
  assert.equal((await http(exactPath + '/annotations')).data.length, 1, 'Preview must not submit a discussion')
  await post(201, '/annotations')
  await sidebar.locator('p').getByText(`[Book](rinto://draft_book/${book.id})`, { exact: true }).waitFor()

  const search = '/business-search?' + new URLSearchParams({ q: '期限', sources: 'draft_book_item', limit: '1' })
  const oldSearch = (await http(search)).data
  assert.equal(oldSearch.total, 2)
  assert.equal(oldSearch.items[0].document_id, draft.id)
  const updated = (await http(currentPath, 'PATCH', { base_version: draft.version, title: '期限 QA retitled' })).data
  assert.equal(updated.version, draft.version + 1)
  await conflict(`${currentPath}?page=content&cursor=${encodeURIComponent(first.next_cursor)}`, 'content_read_changed')
  await conflict(`${search}&cursor=${encodeURIComponent(oldSearch.next_cursor)}`, 'search_changed')
  await conflict(currentPath, 'stale_review_document', 'PATCH', { base_version: draft.version, title: 'stale' })
  const unchanged = (await http(currentPath, 'PATCH', { base_version: updated.version, title: updated.title })).data
  assert.equal(unchanged.result, 'unchanged')
  assert.equal(unchanged.version, updated.version)
  console.log('Paired REST: three distinct 409 responses without stale data; same-value write stays unchanged.')
  await button('Refresh').click()
  await page.getByRole('heading', { name: updated.title, exact: true }).waitFor()
  await button('History').click()
  const history = page.getByRole('dialog', { name: 'History' })
  await history.getByLabel('Compare with').selectOption(draft.revision_id)
  await history.getByRole('region', { name: /v1$/ }).waitFor()
  await history.getByRole('region', { name: /v2$/ }).waitFor()
  await page.keyboard.press('Escape')
  await history.waitFor({ state: 'hidden' })

  await page.getByRole('contentinfo').getByRole('button', { name: 'Global search', exact: true }).click()
  const global = page.getByRole('dialog', { name: 'Global search' })
  await global.getByLabel('Search in').selectOption('business')
  await global.getByPlaceholder('Enter keywords, a stable PMO URL, or a rinto:// reference').fill('期限')
  await global.getByText('2 results · Draft books 2', { exact: true }).waitFor()
  await global.getByText(updated.title, { exact: true }).first().click()
  await page.waitForURL(url => url.searchParams.get('revision') === updated.revision_id)
  assert.deepEqual(errors, [])
  await page.goto(new URL('/settings/mcp-tokens', origin).href)
  await button('Issue token').click()
  const issue = page.getByRole('dialog', { name: 'Issue token' })
  for (const name of ['Draft book version history · Read', 'Draft book revision discussions · Read', 'Draft book revision discussions · Write']) {
    const cell = issue.getByRole('switch', { name, exact: true })
    await cell.waitFor()
    assert.equal(await cell.getAttribute('aria-checked'), 'false')
  }
  await button('Cancel', issue).click()
  await issue.waitFor({ state: 'hidden' })

  const secondPath = `${path}/${second.id}`
  const documentLink = name => page.getByRole('navigation', { name: 'Draft book contents' }).getByRole('link', { name, exact: true })
  await page.goto(new URL(secondPath, origin).href)
  await page.getByRole('heading', { name: second.title, exact: true }).waitFor()
  const delayed = Promise.withResolvers()
  const delivered = Promise.withResolvers()
  const release = Promise.withResolvers()
  releaseLate = release.resolve
  await page.route(url => url.pathname === `/api/v1${currentPath}` && url.searchParams.get('page') === 'content', async route => {
    const oldPage = await route.fetch()
    delayed.resolve()
    await release.promise
    await route.fulfill({ response: oldPage }).catch(() => undefined)
    delivered.resolve()
  }, { times: 1 })
  await documentLink(updated.title).click()
  await bounded(delayed.promise, 'The initial A request did not reach the actual backend')
  await documentLink(second.title).click()
  await page.getByRole('heading', { name: second.title, exact: true }).waitFor()
  const next = (await http(currentPath, 'PATCH', { base_version: updated.version, title: '期限 QA newest before return' })).data
  await documentLink(updated.title).click()
  await page.getByRole('heading', { name: next.title, exact: true }).waitFor()
  release.resolve()
  await bounded(delivered.promise, 'The old A response did not finish')
  assert.equal(await page.getByRole('heading', { name: updated.title, exact: true }).count(), 0, 'Late A response must not restore the initial A snapshot')

  assert.ok(revokeFlag, 'The isolated launcher must provision an ActorToken rotation flag')
  await writeFile(revokeFlag, 'rotate isolated ActorToken')
  let rotated = false
  for (let attempt = 0; attempt < 40 && !rotated; attempt++) {
    rotated = await access(`${revokeFlag}.ready`).then(() => true, () => false)
    if (!rotated) await wait(100)
  }
  assert.ok(rotated, 'Test backend should rotate its ActorToken')
  await button('Markdown source').click()
  await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
  assert.equal(await page.getByRole('heading', { name: next.title, exact: true }).count(), 0)
  assert.equal(await page.getByRole('navigation', { name: 'Draft book contents' }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('Paired Chromium: actual long manuscript, selected UTF-8 discussion, narrow reply, normalization confirmation, independent diff, exact search navigation, read-only r8.4 picker, delayed A→B→A and directory/body clearing after actual credential rotation.')
} finally {
  releaseLate?.()
  await browser?.close()
  await frontend.close()
}

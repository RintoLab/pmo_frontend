// Production routes against synthetic REST responses: scope, draft ownership and lockout.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-draftbook-repair', plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } }, server: { host: '127.0.0.1', port: 0 } })
const api = '/api/v1/worksets/book/documents'
const stamp = '2026-12-21T00:00:00Z'
const creator = { id: 'qa-actor', name: 'DraftBook fixture author', kind: 'human', source: 'human' }
const original = { id: 'original-actor', name: 'Original history author', kind: 'agent', source: 'multica' }
const agent = { id: 'qa-agent', name: 'Agent A', kind: 'agent', source: 'multica' }
const session = { id: 'qa-session', agent_id: agent.id, status: 'active', title: 'Existing QA topic', created_at: stamp, updated_at: stamp }
const history = { messages: [], has_more: false, next_cursor: null }
const title = id => `Fixture manuscript ${id.toUpperCase()}`
const text = '甲🙂甲🙂\r\n\r\n'
const tail = 'Second block source'
const part = (position, block_id, text) => ({ position, block_id, role: position ? 'body' : 'title', text, start_byte: 0, end_byte: Buffer.byteLength(text) })
const revRow = (id, rev, n) => ({ id: rev, document_id: id, title: title(id), version: n, inserted_at: stamp })
const oldBody = 'OUTDATED RESPONSE DO NOT DISPLAY'
const makeRoot = (root, content, confirmed_at = null) => ({ annotation_id: root, revision_id: 'b5', block_id: null,
  selection: null, selected_text: null, actor_id: creator.id, content, confirmed_at, inserted_at: stamp, replies: [] })
const notes = [makeRoot('a-root', 'First discussion'), makeRoot('b-root', 'Second discussion')]
let holdNextA = false, heldA, releaseA, lateDelivered
let failTail = true, denyHistory = false, denySource = false, denyComparisonSide = false, denyWrite = false
let searchStatus = 200, hitStatus = 200, createCommitted = false, holdDirectory, freshBody = false
const writes = [], reads = []
const lateSearch = { requested: Promise.withResolvers(), release: Promise.withResolvers(), attempted: Promise.withResolvers() }
const mixedSearch = { slow: Promise.withResolvers(), release401: Promise.withResolvers(), releaseSuccess: Promise.withResolvers(), attempted: Promise.withResolvers() }
const lookup404 = 'rinto://document/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'en-US' })
  page.setDefaultTimeout(12000)
  await page.routeWebSocket('**/socket/websocket?**', ws => ws.onMessage(raw => {
    const [joinRef, ref, topic, event] = JSON.parse(raw)
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { realtime: 'ready' } }]))
    if (event === 'phx_join') ws.send(JSON.stringify([joinRef, null, topic, 'snapshot', { history, pending: null }]))
  }))
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), method = request.method(), path = new URL(request.url()).pathname
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const fail = (status, error) => route.fulfill({ status, json: { error } })
    reads.push([method, path])
    if (path === '/api/v1/worksets/book') {
      if (holdDirectory) await holdDirectory
      return reply({ id: 'book', title: 'Fixture book', description: '', status: 'open', archived_at: null,
        inserted_at: stamp, updated_at: stamp, documents: ['a','b'].map(id => ({ id, workset_id: 'book', title: title(id), version: 5, inserted_at: stamp, updated_at: stamp })) })
    }
    if (path === '/api/v1/references/resolve' && request.postDataJSON()?.uris?.[0] === lookup404) return fail(404, 'not_found')
    if (path === '/api/v1/search') {
      const params = new URL(request.url()).searchParams
      const type = params.get('type')
      const result = title => reply([{ uri: lookup404, title, document_id: 'ordinary-document', revision_id: 'ordinary-revision' }])
      switch (params.get('q')) {
        case 'local denial': return type === 'document' ? fail(403, 'forbidden') : type === 'block' ? result('Authorized sibling result') : reply([])
        case 'obsolete ordinary query':
          lateSearch.requested.resolve()
          await lateSearch.release.promise
          await fail(401, 'unauthorized').catch(() => {})
          lateSearch.attempted.resolve()
          return
        case 'current ordinary query': return result('Current authorized result')
        case 'mixed credential status':
          if (type === 'document') { await mixedSearch.release401.promise; return fail(401, 'unauthorized') }
          if (type === 'block') return result('Early authorized result must not leak')
          if (type === 'task') {
            mixedSearch.slow.resolve()
            await mixedSearch.releaseSuccess.promise
            await result('Late authorized result must not leak').catch(() => {})
            mixedSearch.attempted.resolve()
            return
          }
          return fail(404, 'not_found')
        default: return reply([])
      }
    }
    if (path === '/api/v1/business-search') return searchStatus !== 200 ? fail(searchStatus, searchStatus === 401 ? 'unauthorized' : 'forbidden') : reply({
      applied_sources: ['draft_book_item'], source_counts: { draft_book_item: 1 }, total: 1, next_cursor: null,
      items: [{ source: 'draft_book_item', draft_book_id: 'book', document_id: 'b', revision_id: 'b5', version: 5, title: title('b'), excerpt: 'Business search fixture result' }],
    })
    if (path === api && method === 'POST' && createCommitted) return reply({ result: 'committed' }, 201)
    if (path === '/api/v1/actors') return reply([creator, original, agent])
    if (path === '/api/v1/chat/sessions') return reply([session])
    if (path === '/api/v1/chat/agents') return reply([agent])
    if (path === `/api/v1/chat/sessions/${session.id}`) return reply(session)
    if (path === `/api/v1/chat/sessions/${session.id}/messages`) return reply(history)
    const id = path.startsWith(api + '/') ? path.slice(api.length + 1).split('/')[0] : ''
    if (id && path === `${api}/${id}`) {
      if (method === 'PATCH' && denyWrite) return fail(403, 'forbidden')
      const meta = { id, workset_id: 'book', content_source: 'dedicated', creator_id: creator.id, inserted_at: stamp, next_cursor: null }
      if (id === 'a' && holdNextA) {
        holdNextA = false
        heldA?.()
        await new Promise(resolve => { releaseA = resolve })
        await reply({ ...meta, revision_id: 'a4', version: 4, fragments: [part(0, 'oldTitle', oldBody)] }).catch(() => {})
        lateDelivered?.()
        return
      }
      return reply({ ...meta, revision_id: `${id}5`, version: 5, fragments: [part(0, 'title', title(id)), part(1, 'article', text), part(2, 'tail', freshBody ? 'Independently reread body' : tail)] })
    }
    if (id && path === `${api}/${id}/revisions`) return denyHistory ? fail(401, 'unauthorized') : reply([revRow(id, `${id}5`, 5), revRow(id, `${id}2`, 2)])
    const exact = path.match(/\/revisions\/([ab])([25])$/)
    if (exact?.[1] === 'b' && exact[2] === '5' && hitStatus !== 200) return fail(hitStatus, hitStatus === 401 ? 'unauthorized' : 'forbidden')
    if (exact) return denyComparisonSide && exact[2] === '2' ? fail(401, 'unauthorized') : denySource ? fail(403, 'forbidden') : reply({ ...revRow(exact[1], exact[1] + exact[2], Number(exact[2])), content_source: 'dedicated', creator_id: exact[2] === '2' ? original.id : creator.id,
      blocks: [part(0, 'title', title(exact[1])), part(1, 'article', text), part(2, 'tail', tail)].map(({ text: content, ...block }) => ({ ...block, content })) })
    if (id && path.endsWith('/annotations') && method === 'GET') return reply(id === 'b' && path.includes('/b5/') ? notes : [])
    if (path.endsWith('/annotations/b-root/confirm')) { notes[1].confirmed_at = stamp; return reply(notes[1]) }
    if (path.endsWith('/annotations') && method === 'POST') {
      const body = request.postDataJSON()
      writes.push(body)
      if (body.block_id === 'tail' && failTail) { failTail = false; return fail(422, 'validation_error') }
      const note = { ...makeRoot('post-' + writes.length, body.content), block_id: body.block_id,
        selection: { start: body.selection.start, end: body.selection.end }, selected_text: body.selection.quote }
      notes.push(note)
      return reply(note, 201)
    }
    return reply([])
  })
  const go = path => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const button = (name, context = page) => context.getByRole('button', { name, exact: true })
  const heading = id => page.getByRole('heading', { name: title(id), exact: true })
  const side = page.getByRole('complementary', { name: 'Annotations sidebar' })
  const modal = page.getByRole('dialog', { name: 'Discard unsaved changes' })
  const confirmLeave = async (label) => {
    const confirmation = page.getByRole('dialog').filter({ hasText: 'Discard the unsent draft before switching?' })
    await button(label, confirmation).click()
    await confirmation.waitFor({ state: 'hidden' })
  }
  const select = id => page.getByRole('navigation', { name: 'Draft book contents' }).getByRole('link', { name: title(id) }).click()
  const discussionInput = page.getByRole('textbox', { name: 'Discussion text' })
  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  await page.locator('.business-reader header').getByText(creator.name, { exact: true }).waitFor()
  await button('Edit').click()
  await page.getByLabel('Document title').fill('Unsaved A title')
  await select('b')
  await confirmLeave('Cancel')
  assert.equal(await page.getByLabel('Document title').inputValue(), 'Unsaved A title')
  await select('b')
  await confirmLeave('Confirm')
  await heading('b').waitFor()
  assert.equal(await page.getByText('Unsaved A title', { exact: true }).count(), 0)

  await page.setViewportSize({ width: 390, height: 844 })
  const railToggle = side.getByRole('button', { name: /Annotations · v5/ })
  await page.waitForFunction(() => document.querySelector('.business-discussion button[aria-controls]')?.getAttribute('aria-expanded') === 'false')
  await railToggle.click()
  const firstItem = side.getByRole('listitem').filter({ hasText: 'First discussion' })
  const otherItem = side.getByRole('listitem').filter({ hasText: 'Second discussion' })
  await button('Reply', firstItem).click().catch(async error => { throw new Error(await side.innerText(), { cause: error }) })
  await discussionInput.fill('Keep reply to first discussion')
  await button('Close discussion', otherItem).click()
  await button('Reopen discussion', otherItem).waitFor()
  assert.equal(await discussionInput.inputValue(), 'Keep reply to first discussion')
  await railToggle.click()
  await railToggle.click()
  await discussionInput.waitFor()
  assert.equal(await discussionInput.inputValue(), 'Keep reply to first discussion')
  const bounds = await discussionInput.boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390, 'Reply form stays in the 390px viewport')

  await button('History').click()
  const oldHistory = page.getByRole('dialog', { name: 'History' })
  await button('Version 2', oldHistory).click()
  await oldHistory.getByText(original.name, { exact: true }).waitFor()
  await oldHistory.getByRole('link', { name: 'Open this exact version' }).click()
  await confirmLeave('Cancel')
  await page.keyboard.press('Escape')
  await oldHistory.waitFor({ state: 'hidden' })
  assert.equal(await discussionInput.inputValue(), 'Keep reply to first discussion')
  await button('Cancel', side).click()

  await page.setViewportSize({ width: 1366, height: 820 })
  await button('Markdown source').click()
  await page.locator('pre').filter({ hasText: tail }).waitFor()
  await page.locator('.business-reader').evaluate(node => {
    const passages = [...node.querySelectorAll('pre')]
    const one = passages.find(p => p.textContent.startsWith('甲🙂')), two = passages.find(p => p.textContent === 'Second block source')
    const range = document.createRange()
    range.setStart(one.firstChild, 3); range.setEnd(two.firstChild, 6)
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range)
  })
  await button('Annotate selection').click()
  await discussionInput.fill('Retain rejected segment text')
  await button('Post').click()
  await page.getByText(/Segment 2:.*failed/i).waitFor()
  assert.equal(await discussionInput.inputValue(), 'Retain rejected segment text')
  assert.deepEqual(writes.map(write => write.block_id), ['article', 'tail'])
  await button('Post').click()
  await discussionInput.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.map(write => write.block_id), ['article', 'tail', 'tail'])

  holdNextA = true
  const inFlight = new Promise(resolve => { heldA = resolve })
  const delivered = new Promise(resolve => { lateDelivered = resolve })
  await select('a'); await inFlight
  await select('b'); await heading('b').waitFor()
  await select('a'); await heading('a').waitFor()
  releaseA()
  await delivered
  assert.equal(await page.getByText(oldBody, { exact: true }).count(), 0)
  await heading('a').waitFor()

  await button('Topics').click()
  await page.getByText(session.title, { exact: true }).click()
  const message = page.locator('.workbench-chat').getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Keep manually typed text')
  await button('Bring to chat').click()
  await button('Confirm', page.getByRole('dialog', { name: 'Append the version link?' })).click()
  await page.waitForFunction(() => document.querySelector('.workbench-chat [role="textbox"]')?.textContent.includes('revision=a5'))
  const global = page.getByRole('dialog', { name: 'Global search' })
  async function openSearch(scope) {
    await button('Global search', page.getByRole('contentinfo')).click()
    const scopeControl = global.getByLabel('Search in')
    if (scope) await scopeControl.selectOption(scope)
    else assert.equal(await scopeControl.inputValue(), 'all')
    return global.getByRole('combobox', { name: /Enter keywords/ })
  }
  async function businessSearch() { await (await openSearch('business')).fill('fixture') }
  async function closeSearch() {
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
    await global.waitFor({ state: 'hidden' })
  }
  const directory = page.locator('nav[aria-label="Draft book contents"]')
  const searchDenied = global.getByText('You do not have access to search this source.', { exact: true })
  await (await openSearch()).fill('local denial')
  await global.getByText('Authorized sibling result', { exact: true }).waitFor()
  await closeSearch()
  assert.ok(await heading('a').isVisible())
  assert.match(await message.innerText(), /revision=a5/)

  const direct = await openSearch()
  const missing = page.waitForResponse(response => response.status() === 404 && new URL(response.url()).pathname === '/api/v1/references/resolve')
  await direct.fill(lookup404)
  await direct.press('Enter')
  await missing
  await closeSearch()
  assert.ok(await heading('a').isVisible())
  assert.match(await message.innerText(), /revision=a5/)

  const documentSearch = await openSearch('document')
  await documentSearch.fill('obsolete ordinary query')
  await lateSearch.requested.promise
  await documentSearch.fill('current ordinary query')
  await global.getByText('Current authorized result', { exact: true }).waitFor()
  lateSearch.release.resolve()
  await lateSearch.attempted.promise
  assert.ok(await global.getByText('Current authorized result', { exact: true }).isVisible())
  await closeSearch()
  assert.ok(await heading('a').isVisible())
  assert.match(await message.innerText(), /revision=a5/)

  const receivedEarly = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.status() === 200 && url.pathname === '/api/v1/search' && url.searchParams.get('type') === 'block' && url.searchParams.get('q') === 'mixed credential status'
  })
  await (await openSearch()).fill('mixed credential status')
  await receivedEarly
  await mixedSearch.slow.promise
  mixedSearch.release401.resolve()
  // The workspace must already be cleared without waiting for the slow successful scope.
  await searchDenied.waitFor()
  assert.equal(await directory.count(), 0)
  assert.equal(await page.locator('.business-reader').count(), 0)
  mixedSearch.releaseSuccess.resolve()
  await mixedSearch.attempted.promise
  assert.equal(await global.getByRole('listbox').getByRole('option').count(), 0)
  await closeSearch()
  assert.equal(await message.innerText(), 'Keep manually typed text')

  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  if (!(await message.isVisible())) await page.getByText(session.title, { exact: true }).click()
  await message.fill('Keep manually typed text')
  await button('Bring to chat').click()
  await button('Confirm', page.getByRole('dialog', { name: 'Append the version link?' })).click()
  await page.waitForFunction(() => document.querySelector('.workbench-chat [role="textbox"]')?.textContent.includes('revision=a5'))
  const entry = global.getByRole('option', { name: /Fixture manuscript B/ })
  searchStatus = 403
  await businessSearch()
  await global.getByText('You do not have access to search this source.', { exact: true }).waitFor()
  await closeSearch()
  assert.ok(await heading('a').isVisible())
  assert.ok(await directory.isVisible())
  assert.match(await message.innerText(), /revision=a5/)
  searchStatus = 200
  hitStatus = 404
  await businessSearch()
  await entry.click()
  await entry.waitFor({ state: 'hidden' })
  await closeSearch()
  assert.ok(await heading('a').isVisible())
  assert.match(await message.innerText(), /revision=a5/)

  hitStatus = 401
  await button('Annotate version').click()
  await discussionInput.fill('Restricted unsent discussion')
  await businessSearch()
  await entry.click()
  await entry.waitFor({ state: 'hidden' })
  await closeSearch()
  await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
  assert.equal(await heading('a').count(), 0)
  assert.equal(await directory.count(), 0)
  assert.equal(await discussionInput.count(), 0)
  assert.equal(await page.locator('.business-discussion').count(), 0)
  assert.equal(await message.innerText(), 'Keep manually typed text')
  hitStatus = 200

  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  if (!(await message.isVisible())) {
    await page.getByText(session.title, { exact: true }).click()
  }
  await message.fill('Keep manually typed text')
  await button('Bring to chat').click()
  await button('Confirm', page.getByRole('dialog', { name: 'Append the version link?' })).click()
  await page.waitForFunction(() => document.querySelector('.workbench-chat [role="textbox"]')?.textContent.includes('revision=a5'))
  denyHistory = true
  await button('History').click()
  await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
  assert.equal(await heading('a').count(), 0)
  assert.equal(await page.getByRole('navigation', { name: 'Draft book contents' }).count(), 0)
  assert.equal(await message.innerText(), 'Keep manually typed text')

  denyHistory = false
  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  denyComparisonSide = true
  await button('History').click()
  await page.getByRole('dialog', { name: 'History' }).getByLabel('Compare with').selectOption('a2')
  await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
  assert.equal(await heading('a').count(), 0)
  denyComparisonSide = false

  await go('/worksets/book/documents/a')
  await button('Edit').click()
  await page.getByLabel('Document title').fill('Write-only denial keeps this draft')
  denyWrite = true
  await button('Save').click()
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Save' && button.disabled))
  assert.equal(await page.getByLabel('Document title').inputValue(), 'Write-only denial keeps this draft')
  assert.equal(await heading('a').isVisible(), true)
  await button('Cancel').click()
  await button('Confirm', modal).click()
  denyWrite = false
  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  denySource = true
  await button('Markdown source').click()
  await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
  assert.equal(await page.locator('pre').filter({ hasText: tail }).count(), 0)
  assert.equal(await heading('a').count(), 0)
  assert.equal(await reads.filter(([method, path]) => method === 'GET' && path === api + '/a/revisions/a5').length >= 3, true)
  assert.equal(await modal.count(), 0)

  denySource = false
  await go('/worksets/book/documents/a')
  await heading('a').waitFor()
  const directoryGate = Promise.withResolvers()
  const createRequests = reads.filter(([method, path]) => method === 'POST' && path === api).length
  await button('New draft book document').click()
  const create = page.getByRole('dialog', { name: 'New draft book document' })
  await create.getByLabel('Document title').fill('Redacted successful create')
  createCommitted = true
  holdDirectory = directoryGate.promise
  try {
    await button('Create', create).click()
    await page.getByText('Submitted. You no longer have access to its details.', { exact: true }).waitFor()
    assert.equal(await page.locator('.business-reader').count(), 0, 'No cached reader while an independent read is pending')
    assert.equal(await directory.count(), 0, 'No cached directory while an independent read is pending')
    freshBody = true
  } finally { directoryGate.resolve() }
  await page.getByText('Independently reread body', { exact: true }).waitFor()
  assert.ok(await directory.isVisible())
  assert.equal(await page.getByText(tail, { exact: true }).count(), 0)
  assert.equal(reads.filter(([method, path]) => method === 'POST' && path === api).length, createRequests + 1)
  console.log('DraftBook repair passed: draft ownership, partial 422, stale A→B→A, direct/local/late denial and mixed all-scope credential loss with typed chat preserved, and redacted receipt isolation until fresh authorized reads.')
} finally {
  releaseA?.()
  lateSearch.release.resolve()
  mixedSearch.release401.resolve()
  mixedSearch.releaseSuccess.resolve()
  await browser?.close()
  await server.close()
}

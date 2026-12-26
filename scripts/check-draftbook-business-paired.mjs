// Integration smoke for a fresh disposable, local PMO backend (MIX_ENV=test).
// DRAFT_BOOK_QA_ORIGIN=http://127.0.0.1:PORT DRAFT_BOOK_QA_ISOLATED=yes
// Run pnpm build first. DRAFT_BOOK_QA_MCP_FILE points to the isolated seed's JSON {exact,directory}.
// No actor grants are mutated by this script and no requests are sent to production.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const { DRAFT_BOOK_QA_ORIGIN: backend, DRAFT_BOOK_QA_ISOLATED: isolated, DRAFT_BOOK_QA_MCP_FILE: mcpFile,
  DRAFT_BOOK_QA_REVOKE_FLAG: revokeFlag, DRAFT_BOOK_QA_EXPECTED_BACKEND: backendSha, DRAFT_BOOK_QA_STORAGE_FILES: storageFiles } = process.env
const priorBackend = backendSha === '43c1dd83ba36425dbdbcc59bea0a85be03e8e30d'
const expectedCatalogVersion = priorBackend ? 'r8.4' : 'r8.7'
assert.match(backend ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.equal(isolated, 'yes', 'Requires a fresh disposable test database')
const tokens = JSON.parse(await readFile(mcpFile, 'utf8'))
const webBearer = 'test-actor-token'
const tokenHeaders = { Authorization: `Bearer ${webBearer}`, 'Content-Type': 'application/json' }
const frontend = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, proxy: { '/api': backend } } })
function physicalPath(packet) {
  assert.ok(packet.content_document_id && packet.document_revision_id)
  return `/documents/${packet.content_document_id}/revisions/${packet.document_revision_id}`
}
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
let browser, releaseLate, releaseStorage
const bounded = (promise, message) => Promise.race([promise, wait(12000, undefined, { ref: false }).then(() => { throw new Error(message) })])
let credentialStep = 0
async function credential(action) {
  assert.ok(revokeFlag, 'The isolated launcher must provide the credential control flag')
  const command = `${action}:${++credentialStep}`
  await writeFile(revokeFlag, command)
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await readFile(`${revokeFlag}.ready`, 'utf8').catch(() => '') === command) return
    await wait(75)
  }
  assert.fail(`The isolated credential did not ${action}`)
}
try {
  const title = '期限 QA primary manuscript'
  const book = (await http('/worksets', 'POST', { title: 'Isolated DraftBook QA' })).data
  const path = `/worksets/${book.id}/documents`
  const draft = (await http(path, 'POST', { title, markdown: '甲🙂甲🙂\r\n\r\n# Long body\r\n\r\n' + '尾'.repeat(26000) + 'END_OF_SYNTHETIC_BODY' })).data
  const second = (await http(path, 'POST', { title: '期限 QA second manuscript', markdown: 'Independent result' })).data
  const currentPath = `${path}/${draft.id}`
  assert.equal(draft.content_source, 'dedicated')
  const first = (await http(currentPath + '?page=content')).data
  assert.ok(first.next_cursor, 'The synthetic manuscript must span at least two actual pages')
  assert.equal(first.revision_id, draft.revision_id)
  if (!priorBackend) assert.equal(first.creator_id, draft.creator_id, 'The repaired current page carries its author')
  assert.ok(first.fragments.every(f => f.block_id && Buffer.byteLength(f.text) === f.end_byte - f.start_byte))

  const [catalog, credentials] = await Promise.all([http('/mcp-tokens/catalog'), http('/mcp-tokens')])
  assert.equal(catalog.mapping_version, expectedCatalogVersion)
  assert.equal(catalog.catalog_version, credentials.catalog_version)
  assert.deepEqual(catalog.cells.filter(cell => /^draft_book_(history|annotation)$/.test(cell.resource)), [
    { resource: 'draft_book_history', operation: 'read', capability_keys: ['tool:draft_book-list_revisions', 'tool:draft_book-get_revision'] },
    { resource: 'draft_book_annotation', operation: 'read', capability_keys: ['tool:draft_book-list_annotations'] },
    { resource: 'draft_book_annotation', operation: 'write', capability_keys: ['tool:draft_book-create_annotation', 'tool:draft_book-reply_annotation'] },
  ])
  if (priorBackend) assert.ok(!catalog.tools.some(tool => tool.name === 'business-search'))
  else {
    assert.ok(catalog.tools.some(tool => tool.name === 'business-search'))
    assert.deepEqual(catalog.cells.filter(cell => cell.capability_keys.includes('tool:business-search')), [
      { resource: 'business_search', operation: 'read', capability_keys: ['tool:business-search'] },
    ])
  }

  const rpc = (token, name, args) => sandboxRpc(`${backend}/mcp`, token, 'tools/call', { name, arguments: args })
  if (!priorBackend) {
    const visible = await sandboxRpc(`${backend}/mcp`, tokens.exact, 'tools/list')
    assert.ok(!visible.result.tools.some(tool => tool.name === 'business-search'))
    const deniedSearch = await rpc(tokens.exact, 'business-search', { q: '期限', sources: ['draft_book_item'] })
    assert.ok(deniedSearch.error || deniedSearch.result?.isError || deniedSearch.status === 403)
  }
  const target = { draft_book_id: book.id, document_id: draft.id, revision_id: draft.revision_id }
  const directoryArgs = { draft_book_id: book.id, document_id: draft.id }
  const revisions = payload(await rpc(tokens.directory, 'draft_book-list_revisions', directoryArgs)).revisions
  assert.equal(revisions[0].id, draft.revision_id)
  assert.ok(!('markdown' in revisions[0]))
  const denied = await rpc(tokens.directory, 'draft_book-get_revision', target)
  assert.ok(denied.error || denied.result?.isError || denied.status === 403)
  assert.ok(payload(await rpc(tokens.exact, 'draft_book-get_revision', target)).markdown.endsWith('END_OF_SYNTHETIC_BODY'))
  console.log(`Paired REST/MCP: dedicated block-local pages, same-generation ${expectedCatalogVersion} and independently granted historical details.`)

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
  const reader = page.locator('[data-revision-reader="1"]')
  const annotations = physicalPath(first) + '/annotations'
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const sidebar = page.getByRole('complementary', { name: 'Annotations sidebar' })
  const posts = []
  page.on('request', request => {
    if (request.method() === 'POST') posts.push(new URL(request.url()).pathname)
  })
  async function post(path, label, visibleText) {
    const text = await (label === 'Send reply' ? replyInput : input).inputValue()
    const matches = url => url === '/api/v1' + path
    const start = posts.length
    const pending = page.waitForResponse(res => res.request().method() === 'POST' && matches(new URL(res.url()).pathname))
    await button(label).click()
    const response = await pending
    assert.equal(response.status(), 201)
    assert.equal(response.request().postDataJSON().content, text)
    const { data } = await response.json()
    assert.ok(data.id)
    const card = sidebar.locator('#annotation-' + (data.annotation_id ?? data.id))
    await card.getByText(visibleText, { exact: !text.includes('rinto://attachment/') }).waitFor()
    assert.equal(posts.slice(start).filter(matches).length, 1)
    return data
  }
  async function postBookLink(path, id) {
    const original = await input.inputValue()
    const url = `https://pmo.example.test:8443/draft-books/${id}`
    assert.ok(original.includes(url))
    const note = await post(path, 'Submit', 'Book')
    assert.equal(note.content, original.replace(url, `rinto://draft_book/${id}`))
    return note
  }
  const input = page.getByPlaceholder('Write your feedback…')
  const replyInput = sidebar.getByPlaceholder('Add a note…')
  async function compose(text) {
    if (!await sidebar.isVisible()) await page.getByRole('button', { name: /^Show annotations/ }).click()
    await button('Global approve', sidebar).click()
    await input.fill(text)
  }
  await button('View source').click()
  await page.locator('pre').filter({ hasText: 'END_OF_SYNTHETIC_BODY' }).waitFor({ state: 'attached' })
  await page.locator('pre').filter({ hasText: '甲🙂甲🙂' }).evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild, 3); range.setEnd(node.firstChild, 6)
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range)
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await button('Comment (3)').click()
  await input.fill('Selected second pair')
  const selected = await post(annotations, 'Submit · Ctrl↵', 'Selected second pair')
  const fromWeb = (await http(annotations)).data.find(note => note.id === selected.id)
  assert.equal(fromWeb.content, 'Selected second pair')
  assert.equal(fromWeb.selected_text, '甲🙂')
  assert.deepEqual(fromWeb.selection, { start: 7, end: 14 })
  const list = payload(await rpc(tokens.exact, 'draft_book-list_annotations', target))
  assert.equal(list.annotations[0].annotation_id, fromWeb.id)
  await button('View rendered').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Reply').click()
  await replyInput.fill('Browser reply')
  const narrowReply = await replyInput.boundingBox()
  assert.ok(narrowReply && narrowReply.x >= 0 && narrowReply.x + narrowReply.width <= 390, 'Real narrow reply stays within viewport')
  const threadPath = `${annotations}/${fromWeb.id}`
  const postedReply = await post(threadPath + '/replies', 'Send reply', 'Browser reply')
  const [browserReply] = (await http(threadPath)).data.replies
  assert.equal(browserReply.id, postedReply.id)
  assert.equal(browserReply.annotation_id, fromWeb.id)
  assert.equal(browserReply.content, 'Browser reply')
  await page.setViewportSize({ width: 1366, height: 820 })

  await compose(`[Book](https://pmo.example.test:8443/draft-books/${book.id})`)
  const normalized = await postBookLink(annotations, book.id)
  const persisted = (await http(annotations)).data.find(note => note.id === normalized.id)
  assert.equal(persisted.content, `[Book](rinto://draft_book/${book.id})`)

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
  await global.getByText(/^2 results · .*Draft book documents: 2\b/).waitFor()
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

  const storageRequests = []
  const failRelease = Promise.withResolvers()
  releaseStorage = failRelease.resolve
  assert.ok(storageFiles, 'Isolated launcher must provision fake storage')
  await page.context().addCookies([{ url: 'https://fixture.example.test/', name: 'qa_cookie', value: 'must-not-forward', sameSite: 'None', secure: true }])
  await page.route('https://fixture.example.test/**', async route => {
    const request = route.request()
    const headers = await request.allHeaders()
    assert.equal(headers.authorization, undefined)
    assert.equal(headers.cookie, undefined)
    assert.equal(request.method(), 'POST')
    const form = await new Response(request.postDataBuffer(), { headers: { 'content-type': headers['content-type'] } }).formData()
    assert.equal([...form.keys()].at(-1), 'file')
    assert.equal(form.get('Content-Type'), 'text/plain')
    const key = /^attachment-uploads\/([a-f0-9-]{36}\.txt)$/.exec(form.get('key'))?.[1]
    assert.ok(key)
    const bytes = Buffer.from(await form.get('file').arrayBuffer())
    const shouldFail = storageRequests.length === 0
    storageRequests.push({ key, bytes })
    if (shouldFail) await failRelease.promise
    else await writeFile(join(storageFiles, `stage-${key}`), bytes, { flag: 'wx' })
    await route.fulfill({ status: shouldFail ? 503 : 204, headers: { 'access-control-allow-origin': '*' } })
  })
  const uploadBook = (await http('/worksets', 'POST', { title: 'Isolated attachment QA' })).data
  const bookPath = `/worksets/${uploadBook.id}`
  const manuscriptPath = `${bookPath}/documents`
  const name = 'local-note.txt'
  const uploading = page.getByText('Uploading…', { exact: true })
  const ready = page.getByText('Uploaded · not yet saved', { exact: true })
  async function selectFile(text, expectedTarget) {
    return upload(text, bookPath, { target: expectedTarget })
  }
  async function upload(text, base, fields) {
    const signing = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/v1${base}/attachments/uploads`)
    await page.locator('input[type=file]:enabled').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
    const response = await signing
    assert.equal(response.status(), 201)
    assert.equal(response.headers()['cache-control'], 'no-store')
    assert.equal((await response.request().allHeaders()).authorization, `Bearer ${webBearer}`)
    assert.deepEqual(response.request().postDataJSON(), { ...fields, filename: name, content_type: 'text/plain' })
    return (await response.json()).data
  }
  async function assertBound(position, grant, text) {
    const response = await fetch(`${backend}/api/v1${position}/attachments/${grant.res_key}/content`, { headers: tokenHeaders })
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(text))
    const ordinary = await fetch(`${backend}/api/v1/attachments/${grant.res_key.split('.')[0]}`, { headers: tokenHeaders })
    assert.equal(ordinary.status, 404)
  }
  await page.goto(new URL(bookPath, origin).href)
  await button('New draft book document').click()
  const create = page.getByRole('dialog', { name: 'New draft book document' })
  await create.getByLabel('Document title').fill('Local attachment manuscript')
  const discarded = await selectFile('storage failure must not bind', {})
  await uploading.waitFor()
  assert.ok(await button('Create', create).isDisabled(), 'Upload in progress is not submittable')
  releaseStorage()
  await page.getByText('Upload failed. Remove this file and select it again.', { exact: true }).waitFor()
  assert.ok(await button('Create', create).isDisabled(), 'Failed upload is not submittable')
  await button(`Remove ${name}`, create).click()
  assert.equal(await create.getByText(name, { exact: true }).count(), 0)
  const createdGrant = await selectFile('new manuscript 附件', {})
  assert.notEqual(createdGrant.uri, discarded.uri, 'Reselecting signs a fresh object')
  await ready.waitFor()
  const creation = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/v1${manuscriptPath}`)
  await button('Create', create).click()
  const created = await creation
  assert.equal(created.status(), 201)
  const createdDraft = (await created.json()).data
  assert.match(created.request().postDataJSON().markdown, /local-note\.txt/)
  assert.ok(!created.request().postDataJSON().markdown.includes(discarded.uri))
  const attachmentPath = `${manuscriptPath}/${createdDraft.id}`
  const v1Path = physicalPath((await http(`${attachmentPath}/revisions/${createdDraft.revision_id}`)).data)
  await assertBound(v1Path, createdGrant, 'new manuscript 附件')
  await button('Choose attachments').waitFor()
  const markdown = page.getByRole('textbox', { name: 'Markdown content', exact: true })
  await markdown.fill(`${await markdown.inputValue()}\n\n## First attachment segment\n\n## Second attachment segment`)
  const editGrant = await selectFile('editor 附件', { document_id: createdDraft.id, base_version: 1 })
  await ready.waitFor()
  const saving = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/v1${attachmentPath}`)
  await button('Save').click()
  const saved = await saving
  assert.equal(saved.status(), 200)
  const savedDraft = (await saved.json()).data
  assert.equal(savedDraft.version, 2)
  const v2Path = physicalPath((await http(`${attachmentPath}/revisions/${savedDraft.revision_id}`)).data)
  await assertBound(v2Path, editGrant, 'editor 附件')
  await assertBound(v2Path, createdGrant, 'new manuscript 附件')
  const misplaced = await fetch(`${backend}/api/v1${v1Path}/attachments/${editGrant.res_key}/content`, { headers: tokenHeaders })
  assert.equal(misplaced.status, 404, 'An upload bound to v2 is not available from v1')
  const uploadNotes = v2Path + '/annotations'
  async function attach(text, field, fields) {
    const grant = await upload(text, v2Path, fields)
    await page.waitForFunction(([el, uri]) => el.value.includes(uri), [await field.elementHandle(), grant.uri])
    assert.equal((await field.inputValue()).split(grant.uri).length, 2)
    return grant
  }
  await compose(`[Book](https://pmo.example.test:8443/draft-books/${uploadBook.id})`)
  const rootGrant = await attach('root 附件', input, {})
  const posted = await postBookLink(uploadNotes, uploadBook.id)
  const roots = (await http(uploadNotes)).data
  assert.equal(roots.length, 1)
  const root = roots.find(note => note.id === posted.id)
  assert.equal(root.content, posted.content)
  assert.ok(root.content.includes(`rinto://draft_book/${uploadBook.id}`))
  assert.equal(root.content.split(rootGrant.uri).length, 2, 'Normalization must not duplicate the attachment')
  assert.equal(posts.filter(path => path === '/api/v1' + uploadNotes).length, 1)
  assert.equal(posts.filter(path => path === `/api/v1${v2Path}/attachments/uploads`).length, 1)
  const rootPath = `${uploadNotes}/${root.id}`
  await assertBound(rootPath, rootGrant, 'root 附件')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Reply').click()
  await replyInput.fill('Reply with local file')
  const replyGrant = await attach('reply 附件', replyInput, { annotation_id: root.id })
  const attachmentControl = await button('Choose attachments').boundingBox()
  assert.ok(attachmentControl && attachmentControl.x >= 0 && attachmentControl.x + attachmentControl.width <= 390)
  const sent = await post(rootPath + '/replies', 'Send reply', 'Reply with local file')
  const [reply] = (await http(rootPath)).data.replies
  assert.equal(reply.id, sent.id)
  assert.equal(reply.content, sent.content)
  assert.equal(reply.annotation_id, root.id)
  assert.equal(reply.content.split(replyGrant.uri).length, 2)
  await assertBound(`${rootPath}/replies/${reply.id}`, replyGrant, 'reply 附件')
  await page.setViewportSize({ width: 1366, height: 820 })
  assert.equal(storageRequests.length, 5)
  console.log('Paired attachments: five storage attempts, single normalized annotation POST and URI, scoped bytes 200 / global 404, reply and version isolation.')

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

  const deniedPage = page.getByText('You no longer have access to this version.', { exact: true })
  const directoryPanel = page.locator('nav[aria-label="Draft book contents"]')
  async function workspaceCleared() {
    await deniedPage.waitFor()
    assert.equal(await reader.count(), 0)
    assert.equal(await page.locator('.workset-editor').count(), 0)
    assert.equal(await directoryPanel.count(), 0)
  }
  await credential('rotate')
  await button('View source').click()
  await workspaceCleared()

  async function openSearch(scope) {
    await page.getByRole('contentinfo').getByRole('button', { name: 'Global search', exact: true }).click()
    const control = global.getByLabel('Search in')
    if (scope) await control.selectOption(scope)
    else assert.equal(await control.inputValue(), 'all', 'Exercise the untouched default scope')
    return global.getByRole('combobox', { name: /Enter keywords/ })
  }
  async function closeSearch() {
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await global.waitFor({ state: 'hidden' })
  }
  const currentHit = global.locator('strong').filter({ hasText: next.title })
  for (const via of ['query', 'hit']) {
    await credential('restore')
    await page.goto(new URL(currentPath, origin).href)
    await page.getByRole('heading', { name: next.title, exact: true }).waitFor()
    const queryInput = await openSearch('business')
    if (via === 'hit') {
      await queryInput.fill('期限')
      await currentHit.waitFor()
    }
    await credential('rotate')
    const unauthorized = page.waitForResponse(response => response.status() === 401 && new URL(response.url()).pathname ===
      (via === 'query' ? '/api/v1/business-search' : `/api/v1${currentPath}/revisions/${next.revision_id}`))
    if (via === 'hit') await currentHit.click()
    else await queryInput.fill('期限')
    await unauthorized
    await closeSearch()
    await workspaceCleared()
  }

  for (const [scope, value, authPath] of [
    [undefined, '期限', '/api/v1/search'],
    ['document', '期限', '/api/v1/search'],
    [undefined, `rinto://draft_book/${book.id}`, '/api/v1/references/resolve'],
    [undefined, `/draft-books/${book.id}`, `/api/v1/references/target/draft_book/${book.id}`],
  ]) {
    await credential('restore')
    await page.goto(new URL(currentPath, origin).href)
    await page.getByRole('heading', { name: next.title, exact: true }).waitFor()
    await credential('rotate')
    const queryInput = await openSearch(scope)
    const unauthorized = page.waitForResponse(response => response.status() === 401 && new URL(response.url()).pathname === authPath)
    await queryInput.fill(value)
    if (authPath !== '/api/v1/search') await queryInput.press('Enter')
    await unauthorized
    await global.getByText('You do not have access to search this source.', { exact: true }).waitFor()
    assert.equal(await global.getByRole('listbox').getByRole('option').count(), 0)
    await closeSearch()
    await workspaceCleared()
  }

  // The isolated backend's commit hook rotates the real credential before Authority.write can project the receipt.
  for (const [operation, method] of [['create', 'POST'], ['save', 'PATCH'], ['annotation', 'POST']]) {
    await credential('restore')
    await page.goto(new URL(currentPath, origin).href)
    await reader.getByRole('heading', { name: operation === 'annotation' ? 'QA revoke after committed save' : next.title, exact: true }).waitFor()
    const marker = `QA revoke after committed ${operation}`
    let submit
    if (operation === 'create') {
      await button('New draft book document').click()
      const createDialog = page.getByRole('dialog', { name: 'New draft book document' })
      await createDialog.getByLabel('Document title').fill(marker)
      submit = button('Create', createDialog)
    } else if (operation === 'save') {
      await button('Edit').click()
      await page.getByLabel('Document title').fill(marker)
      submit = button('Save')
    } else {
      await compose(marker)
      submit = button('Submit', sidebar)
    }
    const writePath = operation === 'annotation' ? physicalPath((await http(currentPath + '?page=content')).data) + '/annotations'
      : operation === 'save' ? currentPath : path
    const matchesWrite = request => request.method() === method && new URL(request.url()).pathname === '/api/v1' + writePath
    let writeCount = 0
    const countWrite = request => { if (matchesWrite(request)) writeCount++ }
    page.on('request', countWrite)
    const accepted = page.waitForResponse(response => matchesWrite(response.request()))
    const recheck = page.waitForResponse(response => response.status() === 401 && response.request().method() === 'GET' &&
      [`/api/v1/worksets/${book.id}`, `/api/v1/worksets/${book.id}/prototypes`].includes(new URL(response.url()).pathname))
    await submit.click()
    const receipt = await accepted
    assert.equal(receipt.status(), operation === 'save' ? 200 : 201)
    assert.deepEqual(await receipt.json(), { data: { result: 'committed' } })
    await page.getByText('Submitted. You no longer have access to its details.', { exact: true }).waitFor()
    await recheck
    await workspaceCleared()
    assert.equal(writeCount, 1, 'A redacted receipt must never cause another write')
    assert.equal(new URL(page.url()).pathname, currentPath, 'Do not guess a target from an access-redacted receipt')
    page.off('request', countWrite)
    await credential('restore')
    if (operation === 'create') {
      const freshBook = (await http(`/worksets/${book.id}`)).data
      assert.equal(freshBook.documents.filter(item => item.title === marker).length, 1)
    } else if (operation === 'save') {
      const refreshed = (await http(currentPath)).data
      assert.equal(refreshed.title, marker)
      assert.equal(refreshed.version, next.version + 1)
    } else {
      const refreshed = (await http(currentPath + '?page=content')).data
      const notes = (await http(physicalPath(refreshed) + '/annotations')).data
      assert.equal(notes.filter(note => note.content === marker).length, 1)
    }
  }
  assert.deepEqual(errors, [])
  console.log(`Paired Chromium: real ActorToken 401 via source, default/document search, URI/stable direct resolution, business query/hit; real post-commit redaction on create/save/annotation, fresh read required and never replayed. Original A→B→A, history/search and ${expectedCatalogVersion} checks passed.`)
} finally {
  releaseLate?.()
  releaseStorage?.()
  await browser?.close()
  await frontend.close()
}

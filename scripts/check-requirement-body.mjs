// Run from pmo_frontend: pnpm build && node scripts/check-requirement-body.mjs
// Real browser/workbench, synthetic REST responses only. No backend or credentials.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const stamp = '2026-12-21T19:00:00Z'
const req = '01912345-0000-7000-8000-000000000001'
const root = '01912345-0000-7000-8000-000000000002'
const reqPath = `/requirements/${req}`
const spec = { id: 'spec', kind: 'spec', latest_revision: { id: 'associated', title: '退款申请期限' } }
const fixtureId = n => '01912345-0000-7000-8000-' + String(n).padStart(12, '0')
const contentDocId = fixtureId(10)
const [r1, r2, r3, r4] = [11, 12, 13, 14].map(fixtureId)
const discussion = rid => `/documents/${contentDocId}/revisions/${rid}`
let title = '退款申请期限', description = '甲🙂甲🙂', head = r1
let patches = [], searches = [], reads = [], revoked = false, expirePage = true, priority = 3
let detailFailure, creatable = false
const originalCreate = '[Read it](https://example.invalid/synthetic-reference)'
const normalizedCreate = '[Read it](rinto://document/01912345-0000-7000-8000-000000000004)'
const attachmentKey = '01912345-0000-7000-8000-000000000005.txt'
const creates = [], uploadTargets = []
let uploadWrites = 0
const snapshot = (rid = head) => ({
  id: req, body_revision_id: rid, parent_body_revision_id: rid === r3 ? r2 : null,
  content_document_id: contentDocId, document_revision_id: rid,
  current: rid === head, inserted_at: stamp, creator_id: null, content_source: 'dedicated',
  blocks: [title, description].map((content, position) => ({ content, position, block_id: fixtureId(15 + position), role: position ? 'body' : 'title' })),
})
let postedAnchor
const author = { actor_id: fixtureId(19), inserted_at: stamp, updated_at: stamp }
const notes = [{ ...author, id: root, document_id: contentDocId, revision_id: r3, confirmed_at: null,
  content: '第二处说明', block_text: '甲🙂甲🙂\n\nConcurrent description', block_id: fixtureId(16), selection: { start: 7, end: 14 }, selected_text: '甲🙂', replies: [] }]
const row = () => ({ id: req, parent_id: null, child_count: 0, priority, workload: { task_count: 0, remaining_task_count: 0,
  unplanned_requirement_count: 0, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
  title, description, status: creatable ? 'backlog' : 'done', status_sequence: 2, archived_at: null, stage: null, inserted_at: stamp, updated_at: stamp,
  tracking: { kind: 'leaf', as_of: stamp, status_since: stamp, effective_minutes: 0, estimate: null }, documents: [spec], multica_issues: [] })

let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const base = new URL(server.resolvedUrls.local[0])
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  page.setDefaultTimeout(8000)
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const { pathname, searchParams } = url
    if (url.origin !== base.origin) return route.abort()
    if (pathname === '/config.json') return route.fulfill({ json: { apiToken: 'synthetic-token', resourceLinkAllowedHosts: [] } })
    if (pathname === '/synthetic-upload' && request.method() === 'PUT') {
      uploadWrites++
      return route.fulfill({ status: 204 })
    }
    if (!pathname.startsWith('/api/v1/')) return route.continue()
    const path = pathname.slice('/api/v1'.length)
    const json = data => route.fulfill({ json: { data } })
    const fail = (status, code) => route.fulfill({ status, json: { code } })
    if (path === reqPath) {
      if (revoked) return fail(403, 'forbidden')
      if (request.method() === 'PATCH') {
        const patch = request.postDataJSON()
        patches.push(patch)
        if (!('base_body_revision_id' in patch)) { priority = patch.priority; return json({ id: req, result: 'updated', priority }) }
        if (patch.base_body_revision_id !== head) return fail(409, 'stale_requirement_body')
        if (patch.title === 'Commit without details') { title = patch.title; revoked = true; return json({ result: 'committed' }) }
        if (patch.title !== undefined) title = patch.title
        if (patch.description !== undefined) description = patch.description
        head = r3
        return json({ id: req, result: 'updated', body_revision_id: head })
      }
      if (searchParams.get('page') === 'content') {
        const rev = snapshot()
        return json({ id: req, body_revision_id: head, content_document_id: contentDocId, document_revision_id: head,
          inserted_at: stamp, creator_id: null, content_source: 'dedicated', next_cursor: null,
          fragments: rev.blocks.map(block => ({ position: block.position, role: block.role, block_id: block.block_id,
            start_byte: 0, end_byte: Buffer.byteLength(block.content), text: block.content })) })
      }
      if (detailFailure === 'network') return route.abort('failed')
      if (detailFailure) return fail(detailFailure, detailFailure === 403 ? 'forbidden' : detailFailure === 404 ? 'not_found' : 'fixture_refresh_unavailable')
      return json(row())
    }
    if (path === '/actors') return json([])
    const created = data => route.fulfill({ status: 201, json: { data } })
    if (path === `${discussion(r3)}/attachments/uploads` && request.method() === 'POST') {
      uploadTargets.push(request.postDataJSON())
      return created({ res_key: attachmentKey, uri: `rinto://attachment/${attachmentKey}`,
        upload: { method: 'PUT', url: new URL('/synthetic-upload', base).href, headers: {} } })
    }
    if (path === `${reqPath}/body/revisions`) return json([snapshot(r3)])
    if (path.startsWith(`${reqPath}/body/revisions/`)) {
      if (revoked) return fail(403, 'forbidden')
      const [rid, sub] = path.slice(`${reqPath}/body/revisions/`.length).split('/')
      if (sub) return fail(404, 'not_found')
      reads.push([rid, sub])
      return json(snapshot(rid))
    }
    const revision = [r1, r2, r3, r4].find(id => path.startsWith(discussion(id) + '/'))
    if (revision) {
      if (revoked) return fail(403, 'forbidden')
      const annotations = `${discussion(revision)}/annotations`
      if (path === annotations && request.method() === 'GET') return json(revision === r3 ? notes : [])
      if (revision !== r3) return fail(404, 'not_found')
      if (path === annotations && request.method() === 'POST') {
        const { selection, block_id, content } = request.postDataJSON()
        postedAnchor = selection
        const entry = { ...notes[0], id: fixtureId(17), content, block_id,
          selection: { start: selection.start, end: selection.end }, selected_text: selection.quote, replies: [] }
        notes.push(entry)
        return created(entry)
      }
      for (const note of notes) {
        const detail = `${annotations}/${note.id}`
        if (path === detail && request.method() === 'GET') return json(note)
        if (path === detail + '/replies' && request.method() === 'POST') {
          const reply = { ...author, id: fixtureId(18), annotation_id: note.id, position: 1, content: request.postDataJSON().content }
          note.replies.push(reply)
          return created(reply)
        }
      }
      return fail(404, 'not_found')
    }
    if (path === '/business-search') {
      // This B fixture has only book and requirement rows; model the effective source intersection.
      const sources = (searchParams.get('sources')?.split(',') ?? []).filter(source => source === 'draft_book_item' || source === 'requirement_body')
      const cursor = searchParams.get('cursor')
      searches.push([sources, cursor])
      const requirement = { source: 'requirement_body', id: req, body_revision_id: head, title, excerpt: 'Requirement hit' }
      const draft = { source: 'draft_book_item', draft_book_id: 'book', document_id: 'item', revision_id: expirePage ? 'book-v1' : 'book-v2',
        version: expirePage ? 1 : 2, title: 'Book result', excerpt: expirePage ? 'Old excerpt' : 'New excerpt' }
      if (sources.length === 1) return json({ applied_sources: sources, total: 1, source_counts: { [sources[0]]: 1 },
        items: [sources[0] === 'requirement_body' ? requirement : draft], next_cursor: null })
      if (cursor && expirePage) { expirePage = false; return fail(409, 'search_changed') }
      return json({ applied_sources: sources, total: 2, source_counts: { draft_book_item: 1, requirement_body: 1 }, items: [cursor ? requirement : draft],
        next_cursor: cursor ? null : 'opaque' })
    }
    if (path === '/requirements' && request.method() === 'POST') {
      const input = request.postDataJSON()
      creates.push(input)
      return created({ id: req, title: input.title, description: input.description.replace(originalCreate, normalizedCreate) })
    }
    if (path === '/requirements' && searchParams.get('parent_id') !== req) return json([row()])
    return json([])
  })

  await page.goto(new URL(reqPath, base).href)
  const reader = page.locator('[data-revision-reader="1"]')
  const button = (name) => page.getByRole('button', { name, exact: true })
  await reader.getByText('甲🙂甲🙂', { exact: true }).waitFor().catch(async error => {
    throw new Error(`${await page.locator('body').innerText()}\n${errors.join('\n')}`, { cause: error })
  })
  assert.equal(reads.filter(([, sub]) => !sub).length, 0, 'current body must not require an exact-history read')
  assert.equal(await page.getByText('associated', { exact: true }).count(), 0)
  await reader.getByRole('button', { name: 'Edit content', exact: true }).click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('New local title')
  await page.getByRole('button', { name: /^Priority: P2/ }).click()
  detailFailure = 503
  await page.getByRole('menuitemradio', { name: /^P1 / }).click()
  await button('Retry').waitFor()
  assert.deepEqual(patches.shift(), { priority: 2 })
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).inputValue(), 'New local title', '503 must not unmount the workbench draft')
  head = r2; description = '甲🙂甲🙂\n\nConcurrent description'
  detailFailure = undefined
  await button('Retry').click()
  await page.getByRole('button', { name: /^Priority: P1/ }).waitFor()
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).inputValue(), 'New local title')
  await button('Save').click()
  await button('Confirm new base').waitFor()
  assert.deepEqual(patches, [{ title: 'New local title', base_body_revision_id: r1 }])
  await button('Confirm new base').click()
  assert.equal(patches.length, 1, 'confirming a base is not a write')
  assert.equal(await page.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), description)
  await button('Save').click()
  await reader.getByRole('heading', { name: 'New local title' }).waitFor()
  assert.deepEqual(patches[1], { title: 'New local title', base_body_revision_id: r2 })

  await button('Body versions').click()
  await button('Compare with previous').click()
  await page.getByLabel(`Before · ${r2}`).waitFor()
  assert.ok(reads.some(([rid]) => rid === r2), 'real parent is fetched even when absent from the directory')
  await button('Back to revision').click()
  await page.goto(new URL(`${reqPath}?revision=${r3}&annotation=${root}`, base).href)
  await reader.locator('mark').waitFor()
  assert.equal(await reader.locator('mark').textContent(), '甲🙂')
  assert.equal(await reader.locator('mark').evaluate(mark => mark.previousSibling.textContent), '甲🙂')
  await button('View source').click()
  await reader.locator('pre[data-source-block]').filter({ hasText: '甲🙂甲🙂' }).evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild, 3)
    range.setEnd(node.firstChild, 6)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await button('Comment (3)').click()
  await page.getByPlaceholder('Write your feedback…').fill('New annotation on the second occurrence')
  await button('Submit · Ctrl↵').click()
  await reader.getByText('New annotation on the second occurrence', { exact: true }).waitFor()
  assert.equal(notes.length, 2)
  assert.equal(notes[1].block_id, fixtureId(16))
  assert.deepEqual(postedAnchor, { start: 7, end: 14, quote: '甲🙂' })

  const thread = reader.locator(`#annotation-${root}`)
  await thread.getByRole('button', { name: 'Reply', exact: true }).click()
  const reply = thread.getByPlaceholder('Add a note…')
  await reply.fill('Reply for the first thread')
  await thread.locator('input[type=file]').setInputFiles({ name: 'fixture-reply.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') })
  const uri = `rinto://attachment/${attachmentKey}`
  await page.waitForFunction(([el, uri]) => el.value.includes(uri), [await reply.elementHandle(), uri])
  assert.deepEqual(uploadTargets, [{ filename: 'fixture-reply.txt', content_type: 'text/plain', annotation_id: root }])
  assert.equal(uploadWrites, 1)
  const replyText = await reply.inputValue()
  assert.equal(replyText.split(uri).length, 2)
  await button('Send reply').click()
  await reply.waitFor({ state: 'hidden' })
  await thread.getByText('Reply for the first thread').waitFor()
  await button('View rendered').click()
  await button('View source').waitFor()
  assert.deepEqual(notes[0].replies.map(item => item.content), [replyText])
  assert.equal(notes[1].replies.length, 0)
  await page.setViewportSize({ width: 390, height: 820 })
  assert.ok(await reader.evaluate(element => element.clientWidth > 0 && element.scrollWidth <= element.clientWidth + 1))

  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Search in' }).selectOption('business')
  await dialog.getByRole('combobox', { name: /enter keywords/i }).fill('期限')
  await dialog.getByText('Old excerpt', { exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Load more results' }).click()
  await dialog.getByText('New excerpt', { exact: true }).waitFor()
  assert.equal(await dialog.getByText('Old excerpt').count(), 0)
  assert.deepEqual(searches.slice(0, 3).map(([, cursor]) => cursor), [null, 'opaque', null])
  await dialog.getByRole('checkbox', { name: 'Draft book documents', exact: true }).uncheck()
  await dialog.getByText('Requirement hit', { exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('revision') === r3 && !url.searchParams.has('annotation'))

  await page.goto(new URL(reqPath, base).href)
  await reader.getByRole('button', { name: 'Edit content', exact: true }).click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Commit without details')
  await button('Save').click()
  await page.getByText(/submitted.*no longer/i).waitFor()
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).count(), 0)
  assert.equal(await page.getByText('Concurrent description', { exact: true }).count(), 0)

  // The card dialog uses the same editor. A network error on the metadata
  // refresh retains the draft, but a confirmed access loss clears it.
  await page.setViewportSize({ width: 1440, height: 900 })
  revoked = false
  await page.goto(new URL(`/?view=requirements&requirement=${req}`, base).href)
  const card = page.getByRole('dialog')
  await card.getByRole('button', { name: 'Edit title', exact: true }).click()
  const cardTitle = card.getByRole('textbox', { name: 'Title', exact: true })
  await cardTitle.fill('Unsent card title')
  await card.getByRole('button', { name: /^Priority: P1/ }).click()
  detailFailure = 'network'
  await page.getByRole('menuitemradio', { name: /^P2 / }).click()
  await card.getByRole('button', { name: 'Retry', exact: true }).waitFor()
  assert.equal(await cardTitle.inputValue(), 'Unsent card title')
  head = r4
  detailFailure = undefined
  await card.getByRole('button', { name: 'Retry', exact: true }).click()
  await card.getByRole('button', { name: /^Priority: P2/ }).waitFor()
  assert.equal(await cardTitle.inputValue(), 'Unsent card title')
  await card.getByRole('button', { name: 'Save', exact: true }).click()
  await card.getByRole('button', { name: 'Confirm new base', exact: true }).waitFor()
  assert.deepEqual(patches.at(-1), { title: 'Unsent card title', base_body_revision_id: r3 })
  await card.getByRole('button', { name: /^Priority: P2/ }).click()
  detailFailure = 403
  await page.getByRole('menuitemradio', { name: /^P1 / }).click()
  await card.getByText('You no longer have access to this version.').waitFor()
  assert.equal(await cardTitle.count(), 0)
  assert.equal(await card.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  detailFailure = undefined

  await page.goto(new URL(reqPath, base).href)
  await reader.getByRole('button', { name: 'Edit content', exact: true }).click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Unsent workbench title')
  await page.getByRole('button', { name: /^Priority: P1/ }).click()
  detailFailure = 404
  await page.getByRole('menuitemradio', { name: /^P2 / }).click()
  await page.getByText('You no longer have access to this version.').waitFor()
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).count(), 0)
  assert.equal(await button('Retry').count(), 0)
  detailFailure = undefined

  async function checkCreate(name, parentId) {
    const form = page.getByRole('dialog', { name, exact: true })
    const descriptionInput = form.getByRole('textbox', { name: /^Description/ })
    const create = form.getByRole('button', { name: 'Create', exact: true })
    const first = creates.length
    const title = parentId ? 'New child' : 'New root'
    await form.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
    await descriptionInput.fill(originalCreate)
    await create.click()
    await form.waitFor({ state: 'hidden' })
    assert.deepEqual(creates.slice(first), [{ title, description: originalCreate, priority: 3, ...(parentId ? { parent_id: parentId } : {}) }])
  }
  await page.goto(new URL('/?view=requirements', base).href)
  await button('New requirement').click()
  await checkCreate('New requirement')
  creatable = true
  await page.goto(new URL(reqPath, base).href)
  await page.getByRole('button', { name: /^Sub-requirements/ }).click()
  await button('Add sub-requirement').click()
  await checkCreate('Add sub-requirement', req)

  assert.deepEqual(errors, [])
  console.log('Requirement body browser: current/history, conflict/base, selection, two-source refresh, priority refresh failure and denial, attached reply, root/child normalization')
} finally {
  await browser?.close()
  await server.close()
}

// Run from pmo_frontend: node scripts/check-requirement-body.mjs
// Real browser/workbench, synthetic REST responses only. No backend or credentials.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', hmr: false, watch: null } })
const stamp = '2026-12-21T19:00:00Z'
const req = '01912345-0000-7000-8000-000000000001'
const root = '01912345-0000-7000-8000-000000000002'
const reqPath = `/requirements/${req}`
const spec = { id: 'spec', kind: 'spec', latest_revision: { id: 'associated', title: '退款申请期限' } }
let title = '退款申请期限', description = '甲🙂甲🙂', head = 'r1'
let patches = [], searches = [], reads = [], revoked = false, expirePage = true, priority = 3
const snapshot = (rid = head) => ({
  id: req, body_revision_id: rid, parent_body_revision_id: rid === 'r3' ? 'r2' : null,
  current: rid === head, inserted_at: stamp, creator_id: null, content_source: 'dedicated',
  blocks: [title, description].map((content, position) => ({ content, position, block_id: `block-${position}`, role: position ? 'body' : 'title' })),
})
let postedAnchor
const notes = [{ annotation_id: root, body_revision_id: 'r3', confirmed_at: null, actor_id: null, inserted_at: stamp,
  content: '第二处说明', block_id: 'block-1', selection: { start: 7, end: 14 }, selected_text: '甲🙂', replies: [] }]
const row = () => ({ id: req, parent_id: null, child_count: 0, priority, workload: { task_count: 0, remaining_task_count: 0,
  unplanned_requirement_count: 0, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
  title, description, status: 'done', status_sequence: 2, archived_at: null, stage: null, inserted_at: stamp, updated_at: stamp,
  tracking: { kind: 'leaf', as_of: stamp, status_since: stamp, effective_minutes: 0, estimate: null }, documents: [spec], multica_issues: [] })

let browser
try {
  await server.listen()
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
        head = 'r3'
        return json({ id: req, result: 'updated', body_revision_id: head })
      }
      if (searchParams.get('page') === 'content') {
        const rev = snapshot()
        return json({ id: req, body_revision_id: head, inserted_at: stamp, creator_id: null, content_source: 'dedicated', next_cursor: null,
          fragments: rev.blocks.map(block => ({ position: block.position, role: block.role, block_id: block.block_id,
            start_byte: 0, end_byte: Buffer.byteLength(block.content), text: block.content })) })
      }
      return json(row())
    }
    if (path === `${reqPath}/body/revisions`) return json([snapshot('r3')])
    if (path.startsWith(`${reqPath}/body/revisions/`)) {
      if (revoked) return fail(403, 'forbidden')
      const [rid, sub] = path.slice(`${reqPath}/body/revisions/`.length).split('/')
      reads.push([rid, sub])
      if (sub === 'annotations') {
        if (request.method() === 'POST') {
          const { selection, block_id, content } = request.postDataJSON()
          postedAnchor = selection
          const entry = { ...notes[0], annotation_id: 'new-root', content, block_id,
            selection: { start: selection.start, end: selection.end }, selected_text: selection.quote, replies: [] }
          notes.push(entry)
          return json(entry)
        }
        return json(rid === 'r3' ? notes : [])
      }
      return json(snapshot(rid))
    }
    if (path === '/business-search') {
      const sources = searchParams.get('sources')?.split(',') ?? []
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
    if (path === '/requirements' && !searchParams.has('parent_id')) return json([row()])
    return json([])
  })

  await page.goto(new URL(reqPath, base).href)
  const reader = page.locator('.business-reader')
  const button = (name) => page.getByRole('button', { name, exact: true })
  await reader.getByText('甲🙂甲🙂', { exact: true }).waitFor().catch(async error => {
    throw new Error(`${await page.locator('body').innerText()}\n${errors.join('\n')}`, { cause: error })
  })
  assert.equal(reads.filter(([, sub]) => !sub).length, 0, 'current body must not require an exact-history read')
  assert.equal(await page.getByText('associated', { exact: true }).count(), 0)
  await reader.getByRole('button', { name: 'Edit content', exact: true }).click()
  await reader.getByRole('textbox', { name: 'Title', exact: true }).fill('New local title')
  await page.getByRole('button', { name: /^Priority: P2/ }).click()
  await page.getByRole('menuitemradio', { name: /^P1 / }).click()
  await page.getByRole('button', { name: /^Priority: P1/ }).waitFor()
  assert.deepEqual(patches.shift(), { priority: 2 })
  assert.equal(await reader.getByRole('textbox', { name: 'Title', exact: true }).inputValue(), 'New local title')
  head = 'r2'; description = '甲🙂甲🙂\n\nConcurrent description'
  await button('Save').click()
  await button('Confirm new base').waitFor()
  assert.deepEqual(patches, [{ title: 'New local title', base_body_revision_id: 'r1' }])
  await button('Confirm new base').click()
  assert.equal(patches.length, 1, 'confirming a base is not a write')
  assert.equal(await reader.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), description)
  await button('Save').click()
  await reader.getByRole('heading', { name: 'New local title' }).waitFor()
  assert.deepEqual(patches[1], { title: 'New local title', base_body_revision_id: 'r2' })

  await button('Body versions').click()
  await button('Compare with previous').click()
  await page.getByLabel(/Before · r2/).waitFor()
  assert.ok(reads.some(([rid]) => rid === 'r2'), 'real parent is fetched even when absent from the directory')
  await button('Back to revision').click()
  await page.goto(new URL(`${reqPath}?revision=r3&annotation=${root}`, base).href)
  await reader.locator('mark').waitFor()
  assert.equal(await reader.locator('mark').textContent(), '甲🙂')
  assert.equal(await reader.locator('mark').evaluate(mark => mark.previousSibling.textContent), '甲🙂')
  await reader.locator('mark').evaluate(mark => {
    const range = document.createRange()
    range.selectNodeContents(mark)
    const selection = window.getSelection()
    selection.removeAllRanges(); selection.addRange(range)
  })
  await button('Annotate selection').click()
  await reader.getByRole('textbox', { name: 'Discussion text' }).fill('New annotation on the second occurrence')
  await button('Post').click()
  await reader.getByText('New annotation on the second occurrence', { exact: true }).waitFor()
  assert.deepEqual(postedAnchor, { start: 7, end: 14, quote: '甲🙂' })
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
  await page.waitForURL(url => url.searchParams.get('revision') === 'r3' && !url.searchParams.has('annotation'))

  await page.goto(new URL(reqPath, base).href)
  await reader.getByRole('button', { name: 'Edit content', exact: true }).click()
  await reader.getByRole('textbox', { name: 'Title', exact: true }).fill('Commit without details')
  await button('Save').click()
  await page.getByText(/submitted.*no longer/i).waitFor()
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).count(), 0)
  assert.equal(await page.getByText('Concurrent description', { exact: true }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('Requirement body browser: default/current, conflict and base confirmation, real parent, repeated Unicode anchor, two-source refresh, committed without details')
} finally {
  await browser?.close()
  await server.close()
}

// Isolated Chromium against the C wire fixture, not evidence of backend integration.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', hmr: false, watch: null } })
const stamp = '2026-01-01T00:00:00Z'
const path = '/facts?fact=F'
const currentBody = 'Effective scope: 7 days'
const pendingBody = 'Pending 14 days and exception'
const replacement = '甲🙂甲🙂'
const row = (id, content, state, base = null) => ({ type: 'fact', id: 'F', content_source: 'dedicated', revision_id: id,
  classification: state, base_revision_id: base, inserted_at: stamp, archived_at: null,
  blocks: [{ position: 0, role: 'title', block_id: 'T', content: '期限' }, { position: 1, role: 'body', block_id: 'L', content }] })
const revisions = new Map([['A', row('A', currentBody, 'current_confirmed')], ['B', row('B', pendingBody, 'current_pending', 'A')]])
const habit = { type: 'habit', id: 'H', content_source: 'legacy', revision_id: 'H1', classification: 'current_confirmed', base_revision_id: null,
  content_seq: 1, subject: 'Fixed H1 Habit', statement: 'Habit wording at H1', applies_to: null, evidence: null }
let current = 'A', pending = 'B', denyRead = false, searchVersion = 1
let submissionOutcome = 'conflict', decisionOutcome = 'already_processed'
const proposals = [], searchRequests = [], approvals = [], notes = [], pageErrors = []
const sources = ['draft_book_item', 'requirement_body', 'fact', 'habit']
const pageItems = () => [
  { source: 'draft_book_item', draft_book_id: 'S', document_id: 'item', revision_id: `S${searchVersion}`, version: searchVersion, title: 'Published book', excerpt: `Book excerpt ${searchVersion}` },
  { source: 'requirement_body', id: 'R', body_revision_id: 'R1', title: 'Published requirement', excerpt: 'Requirement excerpt' },
  { source: 'fact', id: 'F', revision_id: current, title: 'Effective fact', excerpt: 'Fact excerpt' },
  { source: 'habit', id: 'H', revision_id: 'H1', content_seq: 1, title: 'Effective habit', excerpt: 'Habit excerpt' },
]
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const base = new URL(server.resolvedUrls.local[0])
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
  page.setDefaultTimeout(7000)
  page.on('pageerror', e => pageErrors.push(String(e)))
  page.on('dialog', dialog => dialog.accept())
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== base.origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { apiToken: 'synthetic-only', resourceLinkAllowedHosts: [] } })
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    const body = (data, status = 200) => route.fulfill({ status, json: { data } })
    const error = (status, code) => route.fulfill({ status, json: { error: code, message: code, details: {} } })
    const endpoint = url.pathname.slice('/api/v1'.length), q = url.searchParams
    if (endpoint === '/knowledge-library') {
      const management = q.get('projection') === 'management'
      const id = q.get('id'), type = q.get('tab')
      if (denyRead) return error(403, 'forbidden')
      const ordinary = { type: 'fact', id: 'F', content_source: 'dedicated', title: '期限', revision_id: current }
      const entry = management ? { type, id: 'F', content_source: 'dedicated', title: '', current_revision_id: current,
        pending_revision_id: pending, can_resubmit: false } : ordinary
      if (q.get('sort') === 'revision_desc') {
        const records = current || pending ? [{ ...ordinary, revision_id: current ?? pending,
          pending_revision_id: pending ?? null, updated_at: '2026-12-20T12:00:00Z' }] : []
        return route.fulfill({ json: { tab: type, total: records.length, records, labels: [] } })
      }
      if (!management && !current) return error(404, 'not_found')
      if (id) return route.fulfill({ json: { tab: type, ...(management ? { projection: 'management' } : {}), detail: entry, labels: [], changes: [] } })
      return route.fulfill({ json: { tab: type, ...(management ? { projection: 'management', next_cursor: null } : {}), records: [entry], labels: [] } })
    }
    if (endpoint === '/business-search') {
      const requested = q.get('sources').split(',')
      const cursor = q.get('cursor')
      const word = q.get('q')
      searchRequests.push({ requested, cursor, word })
      if (word === 'over-budget') return route.fulfill({ contentType: 'text/html', status: 414, body: '<b>Request-URI Too Long</b>' })
      const rows = pageItems().filter(r => requested.includes(r.source))
      const [v, consumed = '0'] = cursor?.split(':') ?? []
      if (v && Number(v) !== searchVersion) return error(409, 'search_changed')
      const index = Number(consumed)
      return body({ applied_sources: requested, source_counts: Object.fromEntries(requested.map(s => [s, 1])), total: rows.length,
        items: rows.slice(index, index + 1), next_cursor: index + 1 < rows.length ? `${searchVersion}:${index + 1}` : null })
    }
    if (endpoint === '/facts/F/revisions/preview' || (endpoint === '/facts/F/revisions' && req.method() === 'POST')) {
      const proposal = req.postDataJSON()
      assert.deepEqual(Object.keys(proposal).sort(), ['base_revision_id', 'expected_pending_revision_id', 'markdown', 'request_id', 'title'])
      if (proposal.base_revision_id !== current || proposal.expected_pending_revision_id !== pending) return error(409, 'fact_revision_conflict')
      if (endpoint.endsWith('/preview')) {
        const mk = id => id === null ? null : { revision_id: id, title_diff: [{ op: 'equal', text: proposal.title }],
          markdown_diff: [{ op: 'remove', text: revisions.get(id).blocks[1].content }, { op: 'add', text: proposal.markdown }] }
        return body({ type: 'fact', id: 'F', base_revision_id: current, expected_pending_revision_id: pending,
          canonical: { title: proposal.title, markdown: proposal.markdown }, from_current: mk(current), from_pending: mk(pending) })
      }
      proposals.push(proposal)
      if (submissionOutcome === 'conflict') {
        revisions.get('B').classification = 'superseded'; pending = 'D'
        revisions.set('D', row('D', 'Concurrent draft D', 'current_pending', current))
        submissionOutcome = 'unknown'
        return error(409, 'fact_revision_conflict')
      }
      if (submissionOutcome === 'unknown') { submissionOutcome = 'accepted'; return route.abort('failed') }
      revisions.get(pending).classification = 'superseded'; pending = 'C'
      revisions.set('C', row('C', proposal.markdown, 'current_pending', current))
      return body({ result: 'replayed', id: 'F', revision_id: 'C' })
    }
    if (endpoint === '/facts/F/confirm') {
      const post = req.postDataJSON()
      approvals.push(post)
      assert.deepEqual(post, { revision_id: 'C', expected_current_revision_id: 'A' })
      if (decisionOutcome === 'committed') { denyRead = true; return route.fulfill({ json: { result: 'committed' } }) }
      revisions.get(current).classification = 'historical_confirmed'; current = 'C'; pending = null
      revisions.get(current).classification = 'current_confirmed'
      return route.fulfill({ json: { fact_id: 'F', revision_id: 'C', status: 'already_processed' } })
    }
    if (endpoint === '/facts/F/revisions') return body({ type: 'fact', id: 'F', current_revision_id: current, pending_revision_id: pending,
      content_source: 'dedicated', next_cursor: null,
      revisions: [...revisions.values()].map(r => ({ revision_id: r.revision_id, base_revision_id: r.base_revision_id, classification: r.classification })) })
    if (endpoint === '/habits/H/revisions/H1') {
      const extra = q.get('include_cases') === 'true' ? { current_revision_id: 'H1', pending_revision_id: null, archived_at: null, reviewable: false } : {}
      return body({ ...habit, ...extra })
    }
    const exact = /^\/facts\/F\/revisions\/([^/]+)(?:\/(approval|annotations))?$/.exec(endpoint)
    if (exact) {
      if (denyRead) return error(403, 'forbidden')
      const rid = exact[1], snapshot = revisions.get(rid)
      if (!snapshot) return error(404, 'not_found')
      if (exact[2] === 'approval') {
        if (pending !== rid) return error(404, 'not_found')
        return route.fulfill({ json: { type: 'fact', id: 'F', revision_id: rid, base_revision_id: snapshot.base_revision_id, can_confirm: true, can_reject: true } })
      }
      if (exact[2] === 'annotations') {
        if (req.method() === 'POST') {
          const input = req.postDataJSON()
          assert.equal(rid, 'C')
          assert.deepEqual(input.selection, { start: 7, end: 14, quote: '甲🙂' })
          const note = { revision_id: rid, annotation_id: 'n1', content: input.content, inserted_at: stamp, actor_id: null, replies: [],
            confirmed_at: null, block_id: input.block_id, selected_text: input.selection.quote, selection: { start: 7, end: 14 } }
          notes.push(note)
          return body(note, 201)
        }
        return body(notes.filter(n => n.revision_id === rid))
      }
      const extra = q.get('include_cases') === 'true' ? { current_revision_id: current, pending_revision_id: pending,
        reviewable: snapshot.classification === 'current_pending' && !snapshot.archived_at } : {}
      return body({ ...snapshot, ...extra })
    }
    return body([]) // unrelated workbench shell collections
  })

  const btn = (name) => page.getByRole('button', { name, exact: true })
  const shown = (text) => page.getByText(text, { exact: true }).first().waitFor()
  await page.goto(new URL(path, base).href)
  await shown(currentBody)
  assert.equal(await page.getByText(pendingBody, { exact: true }).count(), 0)
  assert.equal(new URL(page.url()).searchParams.has('review'), false)

  await page.goto(new URL('/facts?projection=management', base).href)
  await page.getByRole('link', { name: /pending/i }).click()
  await page.getByRole('link', { name: 'Approval material · B' }).click()
  await page.locator('[data-action-id="fact.confirm"]').waitFor()
  await page.goto(new URL(`${path}&view=propose`, base).href)
  const editor = page.getByRole('textbox', { name: 'Complete Markdown body' })
  await editor.waitFor()
  assert.equal(await editor.inputValue(), currentBody)
  await btn('Copy pending draft').click()
  assert.equal(await editor.inputValue(), pendingBody)
  await editor.fill(replacement)
  await btn('Review differences').click()
  await btn('Replace B and submit').waitFor()
  assert.equal(await page.locator('del').filter({ hasText: 'exception' }).count(), 1)
  await page.setViewportSize({ width: 390, height: 820 })
  const primarySide = page.getByRole('region', { name: 'Compared with the effective version' })
  const pendingSide = page.getByRole('region', { name: 'Compared with the pending draft' })
  assert((await primarySide.boundingBox()).y < (await pendingSide.boundingBox()).y)
  await btn('Continue editing').click()
  assert.equal(proposals.length, 0)
  await btn('Review differences').click()
  await btn('Replace B and submit').click()
  await shown('The versions or access changed. Read again and review the differences; the target was not changed.')
  assert.equal(await editor.inputValue(), replacement)
  assert.equal(await btn('Replace D and submit').count(), 0)
  await btn('Review differences').click()
  await btn('Replace D and submit').click()
  await btn('Check the original request').click()
  await shown('Submitted. Read the current status separately.')
  assert.equal(proposals.length, 3)
  assert.notEqual(proposals[0].request_id, proposals[1].request_id)
  assert.deepEqual(proposals[1], proposals[2])

  await page.goto(new URL(`${path}&review=B`, base).href)
  await shown(pendingBody)
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)
  await page.goto(new URL(`${path}&review=C`, base).href)
  await page.locator('[data-action-id="fact.confirm"]').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await shown('Already processed. No further action is needed.')
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)
  assert.equal(approvals.length, 1)

  await page.goto(new URL(`${path}&revision=C`, base).href)
  await btn('Markdown source').click()
  await page.locator('pre').filter({ hasText: replacement }).evaluate(el => {
    const r = document.createRange()
    r.setStart(el.firstChild, 3); r.setEnd(el.firstChild, 6)
    getSelection().removeAllRanges(); getSelection().addRange(r)
  })
  await btn('Annotate selection').click()
  await page.getByRole('textbox', { name: 'Discussion text' }).fill('Second occurrence')
  await btn('Post').click()
  await shown('Second occurrence')
  assert.equal(notes.length, 1)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.keyboard.press('Control+k')
  const search = page.getByRole('dialog')
  const term = search.getByRole('combobox', { name: /enter keywords/i })
  const hits = search.getByRole('listbox').getByRole('option')
  await search.getByRole('combobox', { name: 'Search in' }).selectOption('business')
  await term.fill('期限')
  await shown('Book excerpt 1')
  revisions.get('B').blocks[1].content = 'Hidden edit should not invalidate'
  await btn('Load more results').click()
  await shown('Requirement excerpt')
  assert.equal(await hits.count(), 2)
  searchVersion = 2
  await btn('Load more results').click()
  await shown('Book excerpt 2')
  assert.equal(await search.getByText('Book excerpt 1').count(), 0)
  assert.deepEqual(searchRequests.slice(0, 4).map(x => x.cursor), [null, '1:1', '1:2', null])
  assert.deepEqual(searchRequests[0].requested, sources)
  for (const name of ['Requirement excerpt', 'Fact excerpt', 'Habit excerpt']) { await btn('Load more results').click(); await shown(name) }
  assert.equal(await hits.count(), 4)
  await search.getByText('Habit excerpt', { exact: true }).click()
  await page.waitForURL(url => url.pathname === '/habits/H' && url.searchParams.get('revision') === 'H1')
  await shown('Habit wording at H1')
  await page.keyboard.press('Control+k')
  await search.getByRole('combobox', { name: 'Search in' }).selectOption('business')
  await term.fill('over-budget')
  await shown('The request is too long. Shorten the search term and try again.')
  assert.equal(await hits.count(), 0)
  assert.equal(await term.inputValue(), 'over-budget')
  assert.equal(searchRequests.filter(r => r.word === 'over-budget').length, 1)

  // A separate original pin remains valid for this final decision. Its reply is cropped.
  current = 'A'; pending = 'C'; revisions.get('A').classification = 'current_confirmed'; revisions.get('C').classification = 'current_pending'
  decisionOutcome = 'committed'
  await page.goto(new URL(`${path}&review=C`, base).href)
  await page.locator('[data-action-id="fact.confirm"]').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await shown('Submitted. You no longer have access to its details.')
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)
  assert.equal(await page.getByText(replacement).count(), 0)
  assert.equal(approvals.length, 2)
  assert.deepEqual(pageErrors, [])
  console.log('C browser fixture: effective view, dual preview, conflict and same-key reconciliation, old pin, approval receipts, UTF-8 annotation, four-source chain and 414.')
} finally {
  await browser?.close()
  await server.close()
}

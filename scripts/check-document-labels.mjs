// Build first: pnpm build && node scripts/check-document-labels.mjs
// Real routes and Chromium, disposable loopback preview + synthetic HTTP responses.
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright-core'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const stamp = '2026-12-30T10:00:00Z'
const label = (n, value) => ({ id: uuid(n), property_id: uuid(400), name: 'Kind', value, position: n })
const design = label(1, 'Design'), selected = label(2, 'Selected'), extra = label(3, 'Extra')
const draft = (n, title, content_labels, book = 'book') => ({ id: `item${n}`, workset_id: book, title, version: 1,
  content_document_id: uuid(n), document_revision_id: uuid(n + 100), inserted_at: stamp, updated_at: stamp, content_labels })
const rows = [draft(11, 'Manuscript A', [design]), draft(12, 'Manuscript B', [selected]), draft(13, 'Manuscript C', [design, selected])]
const other = draft(14, 'Manuscript elsewhere', [extra], 'other')
const caseId = uuid(30), caseDoc = uuid(31), caseRev = uuid(32)
const summary = { id: caseId, title: 'Case specimen', revision_id: caseRev, pending_delete: true }
const labels = Array.from({ length: 21 }, (_, i) => label(i + 50, `Impact ${i + 1}`))
const blankPage = { items: [], next_cursor: null }
const docPath = '/worksets/book/documents/'
const body = text => [
  { block_id: uuid(401), position: 0, role: 'title', content: text },
  { block_id: uuid(402), position: 1, role: 'body', content: 'Fixture manuscript or case text' },
]
const calls = [], faults = []
function latch() { let release; return { wait: new Promise(ok => { release = ok }), release } }
let stale, labelFailure, readonly = false, uncertainWrite = false, impactMode = 'old', impactVersion = 'v1', changed = true, deleted = false
let readBackGate, candidateFailure = false, hostFailure = false, archiveAfterWrite = false, authAfterWrite = false, bookArchived = false
let delayedWrite, delayedBindingRead
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => faults.push(error.message))
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'isolated-fixture', resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), { pathname, searchParams: q } = new URL(req.url())
    const path = pathname.slice('/api/v1'.length), method = req.method()
    const send = (json, status = 200) => route.fulfill({ json, status })
    const reply = data => send({ data })
    calls.push({ path, method, q })
    if (path === '/labels') return candidateFailure ? send({ error: 'unauthorized' }, 401) : send([design, selected, extra])
    const book = path.match(/^\/worksets\/(book|other)(?:\/(documents)(?:\/(item\d+)(?:\/(revisions)\/(r1))?)?)?$/)
    if (book) {
      const [, bookId, directory, itemId, , exact] = book
      const children = bookId === 'book' ? rows : [other]
      if (!directory) return hostFailure ? send({ error: 'unauthorized' }, 401) : reply({
        id: bookId, title: bookId === 'book' ? 'Synthetic book' : 'Another book', description: '',
        status: 'completed', archived_at: bookArchived && bookId === 'book' ? stamp : null,
        inserted_at: stamp, updated_at: stamp, documents: children,
      })
      if (!itemId) {
        const wanted = q.get('label_ids')?.split(',') ?? []
        const result = children.filter(row => {
          const has = id => row.content_labels.some(label => label.id === id)
          return !wanted.length || (q.get('label_match') === 'all' ? wanted.every(has) : wanted.some(has))
        })
        if (stale && q.get('label_match') === 'any' && wanted.length === 2) {
          const gate = stale
          stale = undefined
          gate.started.release()
          await gate.response.wait
        }
        return reply(result)
      }
      const row = children.find(row => row.id === itemId)
      const fields = { ...row, revision_id: 'r1', content_source: 'dedicated', inserted_at: stamp }
      if (exact) return reply({ ...fields, id: 'r1', document_id: itemId, blocks: body(row.title) })
      return reply({ ...fields, fragments: body(row.title).map(({ content: text, ...part }) => ({
        ...part, text, start_byte: 0, end_byte: Buffer.byteLength(text),
      })), next_cursor: null })
    }
    const docLabels = path.match(/^\/documents\/([^/]+)\/labels(?:\/([^/]+))?$/)
    if (docLabels) {
      const [, id, choice] = docLabels
      const row = [...rows, other].find(row => row.content_document_id === id)
      if (method === 'GET') {
        if (readBackGate?.armed && id === rows[0].content_document_id) {
          const gate = readBackGate
          readBackGate = undefined
          gate.started.release()
          await gate.response.wait
          try { await (gate.status === 401 ? send({ error: 'unauthorized' }, 401) : send({ data: [extra], writable: true })) }
          catch (err) { if (!String(err).includes('closed') && !String(err).includes('canceled')) throw err }
          finally { gate.finished.release() }
          return
        }
        if (delayedBindingRead && id === rows[0].content_document_id) {
          const gate = delayedBindingRead
          delayedBindingRead = undefined
          await gate.wait
        }
        if (labelFailure && [rows[0].content_document_id, rows[1].content_document_id].includes(id)) return send({ error: 'unavailable' }, labelFailure)
        return send({ data: row?.content_labels ?? [], writable: !readonly && !bookArchived })
      }
      assert(row && choice && !readonly)
      const found = [design, selected, extra].find(option => option.id === choice)
      const remaining = row.content_labels.filter(option => option.id !== choice)
      if (readBackGate) { readBackGate.armed = true; return send({ error: 'ack_lost' }, 503) }
      if (delayedWrite && row === rows[0]) {
        const gate = delayedWrite
        delayedWrite = undefined
        await gate.releaseWrite.wait
        if (gate.commit) row.content_labels = method === 'PUT' ? [...remaining, found] : remaining
        delayedBindingRead = gate.releaseRead
        return send({ error: gate.status === 401 ? 'unauthorized' : 'ack_lost' }, gate.status)
      }
      row.content_labels = method === 'PUT' ? [...remaining, found] : remaining
      if (archiveAfterWrite) { bookArchived = true; archiveAfterWrite = false }
      if (authAfterWrite) { hostFailure = true; authAfterWrite = false }
      if (uncertainWrite) { uncertainWrite = false; return send({ error: 'ack_lost' }, 503) }
      return method === 'PUT' ? reply(found) : route.fulfill({ status: 204 })
    }
    if (path === `/documents/${caseDoc}/revisions/${caseRev}`) {
      return reply({ id: caseRev, document_id: caseDoc, inserted_at: stamp, blocks: body(summary.title) })
    }
    if (path === `/cases/${caseId}/deletion-impact`) {
      assert.deepEqual(q.getAll('include_document_labels'), ['true'])
      if (impactMode === 'old') return send({ error: 'validation_error' }, 422)
      if (q.has('cursor')) {
        assert.equal(q.get('group'), 'document_labels')
        assert.equal(q.get('expected_impact'), impactVersion)
        return send({ id: caseId, group: 'document_labels', impact_version: impactVersion, ...blankPage, items: labels.slice(20) })
      }
      const compatible = impactMode !== 'missing'
      return send({ ...summary, revision_count: 1, impact_version: impactVersion,
        counts: { facts: 0, habits: 0, labels: 1, annotations: 0, annotation_replies: 0, attachment_references: 0,
          ...(compatible ? { document_labels: labels.length } : {}) },
        groups: { facts: blankPage, habits: blankPage, labels: { ...blankPage, items: [labels[0]] },
          ...(compatible ? { document_labels: { items: labels.slice(0, 20), next_cursor: 'remaining' } } : {}) } })
    }
    if (path === `/cases/${caseId}`) {
      if (method === 'DELETE') {
        assert.deepEqual(q.getAll('include_document_labels'), ['true'])
        assert.equal(q.get('expected_impact'), impactVersion)
        if (changed) { changed = false; impactVersion = 'v2'; return send({ error: 'case_impact_changed' }, 409) }
        deleted = true
        return route.fulfill({ status: 204 })
      }
      return deleted ? send({ error: 'not_found' }, 404) : send({ ...summary, content_document_id: caseDoc,
        document_revision_id: caseRev, markdown: 'Case body', labels: [labels[0]], creator_id: null, inserted_at: stamp })
    }
    return reply([])
  })

  const go = path => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const button = (name, container = page) => container.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', { name, exact: true })
  const editor = page.getByRole('dialog')
  const closeEditor = () => button('Close', editor).first().click()
  const directory = page.getByRole('navigation', { name: 'Draft book contents', exact: true })
  const rowLink = n => directory.getByRole('link', { name: new RegExp(`^Manuscript ${n}`) })
  const add = option => directory.getByLabel('Add a label filter').selectOption(option.id)
  const mutations = () => calls.filter(x => x.path.includes('/labels/') && x.method !== 'GET')
  await go(docPath + 'item11')
  await heading('Manuscript A').waitFor()
  await directory.getByText('Find manuscripts', { exact: true }).click()
  await add(design)
  await rowLink('C').waitFor()
  assert.equal(await rowLink('B').count(), 0)
  const gate = { started: latch(), response: latch() }
  stale = gate
  await add(selected)
  await gate.started.wait
  await directory.getByLabel('Match labels').selectOption('all')
  await rowLink('C').waitFor()
  gate.response.release()
  assert.equal(await rowLink('B').count(), 0)
  assert.equal(await rowLink('A').count(), 0)
  await heading('Manuscript A').waitFor()

  await button('Edit labels').click()
  uncertainWrite = true
  const selectedBox = editor.getByRole('checkbox', { name: 'Selected', exact: true })
  await selectedBox.check()
  await selectedBox.and(page.locator('[aria-disabled=false]')).waitFor()
  await closeEditor()
  await rowLink('A').waitFor()
  assert.equal(mutations().length, 1)
  await button('Edit labels').click()
  await selectedBox.click()
  await selectedBox.and(page.locator('[aria-disabled=false]:not(:checked)')).waitFor()
  await closeEditor()
  await rowLink('C').waitFor()
  assert.equal(await rowLink('A').count(), 0)
  await heading('Manuscript A').waitFor()
  await button('Clear filters', directory).click()
  await rowLink('B').waitFor()

  labelFailure = 503
  await rowLink('B').click()
  await heading('Manuscript B').waitFor()
  const region = page.getByRole('region', { name: 'Body document labels' })
  await button('Retry', region).waitFor()
  assert.equal(await region.getByText('No labels', { exact: true }).count(), 0)
  readonly = true
  labelFailure = undefined
  await button('Retry', region).click()
  await region.getByText('Kind: Selected').waitFor()
  assert.equal(await button('Edit labels', region).count(), 0)
  await go(docPath + 'item12?revision=r1')
  await region.getByText('Current labels for the entire manuscript (read only).').waitFor()
  assert.equal(await button('Edit labels', region).count(), 0)
  await go('/draft-books/other')
  await directory.getByText('Find manuscripts', { exact: true }).click()
  assert.deepEqual(await directory.getByLabel('Add a label filter').locator('option').allTextContents(), ['Choose a label', 'Kind: Extra'])

  // Same reader A: an old verification must never revive controls after a newer read.
  readonly = false
  for (const newer of ['not_found', 'read_only']) {
    await go(docPath + 'item11')
    await button('Edit labels').click()
    const old = { started: latch(), response: latch(), finished: latch(), armed: false }
    readBackGate = old
    const before = mutations().length
    await selectedBox.check()
    await old.started.wait
    await closeEditor()
    if (newer === 'not_found') labelFailure = 404
    else readonly = true
    await button('Edit labels').click()
    await editor.getByText(newer === 'not_found' ? /Resource unavailable/ : /Labels are read-only/).waitFor()
    old.response.release()
    await old.finished.wait
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await editor.getByRole('checkbox').count(), 0)
    await closeEditor()
    if (newer === 'read_only') await region.getByText('Kind: Design').waitFor()
    else await region.getByText(/Resource unavailable/).waitFor()
    await heading('Manuscript A').waitFor() // one document's 404 is not a book credential failure
    assert.equal(await region.getByText(/Kind: Extra/).count(), 0)
    assert.equal(await button('Edit labels', region).count(), 0)
    assert.equal(mutations().length, before + 1)
    readonly = false
    labelFailure = undefined
  }

  await go(docPath + 'item11')
  await button('Edit labels').click()
  const left = { started: latch(), response: latch(), finished: latch(), armed: false, status: 401 }
  readBackGate = left
  await selectedBox.check()
  await left.started.wait
  await closeEditor()
  await rowLink('B').click()
  await heading('Manuscript B').waitFor()
  left.response.release()
  await left.finished.wait
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await region.getByText('Kind: Selected').waitFor()
  assert.equal(await page.getByText('You no longer have access to this version.', { exact: true }).count(), 0)

  // A verified commit also refreshes the host when that host has just become read-only.
  await go(docPath + 'item11')
  await directory.getByText('Find manuscripts', { exact: true }).click()
  await add(design); await add(selected)
  await directory.getByLabel('Match labels').selectOption('all')
  await rowLink('C').waitFor()
  assert.equal(await rowLink('A').count(), 0)
  await button('Edit labels').click()
  archiveAfterWrite = uncertainWrite = true
  await selectedBox.check()
  await editor.getByText(/Labels are read-only/).waitFor()
  await closeEditor()
  await rowLink('A').waitFor()
  await region.getByText('Kind: Design, Selected').waitFor()
  assert.equal(await button('Edit labels', region).count(), 0)
  bookArchived = false
  rows[0].content_labels = [design]

  // A document instance may leave while the actual PUT/DELETE is still in flight.
  // Return to A, deliberately read the pre-write snapshot, then settle the OLD transport.
  const aLabels = `/api/v1/documents/${rows[0].content_document_id}/labels`
  for (const { method, commit, status } of [
    { method: 'PUT', commit: true, status: 503 },
    { method: 'DELETE', commit: true, status: 503 },
    { method: 'PUT', commit: false, status: 503 },
    { method: 'PUT', commit: false, status: 401 },
  ]) {
    const wasSelected = method === 'DELETE'
    const shouldBeSelected = commit ? !wasSelected : wasSelected
    rows[0].content_labels = wasSelected ? [design, selected] : [design]
    await go(docPath + 'item11')
    await directory.getByText('Find manuscripts', { exact: true }).click()
    await add(design); await add(selected)
    await rowLink('B').waitFor()
    await button('Edit labels').click()
    const before = mutations().length
    const releaseWrite = latch(), releaseRead = latch()
    delayedWrite = { commit, status, releaseWrite, releaseRead }
    const write = page.waitForRequest(req => req.method() === method && new URL(req.url()).pathname === `${aLabels}/${selected.id}`)
    await selectedBox.click()
    await write
    await closeEditor()
    await rowLink('B').click()
    await heading('Manuscript B').waitFor()
    await rowLink('A').click()
    await heading('Manuscript A').waitFor()
    await directory.getByLabel('Match labels').selectOption('all')
    await rowLink('C').waitFor()
    assert.equal(await rowLink('A').count(), Number(wasSelected))
    await button('Edit labels').click()
    await selectedBox.and(page.locator('[aria-disabled=true]')).waitFor()
    assert.equal(await selectedBox.isChecked(), wasSelected, 'remounted reader starts with the pre-write value')
    await selectedBox.click({ force: true })
    assert.equal(mutations().length, before + 1, 'no second write while the old transport is pending')

    const recheck = page.waitForRequest(req => req.method() === 'GET' && new URL(req.url()).pathname === aLabels)
    releaseWrite.release()
    await recheck
    try {
      await selectedBox.and(page.locator('[aria-disabled=true]')).waitFor()
      assert.equal(await selectedBox.isChecked(), wasSelected, 'do not display a guessed result')
      await selectedBox.click({ force: true })
      assert.equal(mutations().length, before + 1, 'no second write until read-back completes')
    } finally { releaseRead.release() }
    await selectedBox.and(page.locator(`[aria-disabled=false]:${shouldBeSelected ? 'checked' : 'not(:checked)'}`)).waitFor()
    await closeEditor()
    await region.getByText(shouldBeSelected ? 'Kind: Design, Selected' : 'Kind: Design', { exact: true }).waitFor()
    await rowLink('A').waitFor({ state: shouldBeSelected ? 'visible' : 'hidden' })
    await rowLink('C').waitFor() // the filtered directory has loaded, not just hidden A while reloading
    assert.equal(await rowLink('A').count(), Number(shouldBeSelected))
    await heading('Manuscript A').waitFor()
    assert.equal(mutations().length, before + 1, 'no automatic retry after read-back')
  }
  // An explicit new action, unlike an automatic replay, is available after confirmation.
  const beforeNewAction = mutations().length
  await button('Edit labels').click()
  const extraBox = editor.getByRole('checkbox', { name: 'Extra', exact: true })
  await extraBox.click()
  await extraBox.and(page.locator('[aria-disabled=false]:checked')).waitFor()
  assert.equal(mutations().length, beforeNewAction + 1)
  assert.equal(mutations().at(-1).path, `/documents/${rows[0].content_document_id}/labels/${extra.id}`)
  await closeEditor()
  rows[0].content_labels = [design]

  for (const stage of ['labels', 'catalogue', 'host', 'write']) {
    if (stage === 'labels') labelFailure = 401
    if (stage === 'catalogue') candidateFailure = true
    await go(docPath + 'item11')
    if (stage !== 'labels') await button('Edit labels').click()
    if (stage === 'host') {
      authAfterWrite = uncertainWrite = true
      await selectedBox.check()
    }
    if (stage === 'write') {
      await page.route(`**/api/v1/documents/${rows[0].content_document_id}/labels/${extra.id}`, route =>
        route.fulfill({ status: 401, json: { error: 'unauthorized' } }))
      await editor.getByRole('checkbox', { name: 'Extra', exact: true }).click()
    }
    await page.getByText('You no longer have access to this version.', { exact: true }).waitFor()
    assert.equal(await heading('Manuscript A').count(), 0)
    assert.equal(await directory.count(), 0)
    assert.equal(await region.count(), 0)
    hostFailure = candidateFailure = false
    labelFailure = undefined
    rows[0].content_labels = [design]
  }

  await go(`/cases/${caseId}`)
  const review = () => button('Review deletion impact').click()
  const next = button('I reviewed the impact — continue', editor)
  const remove = button('Permanently delete', editor)
  const deletes = () => calls.filter(x => x.path === `/cases/${caseId}` && x.method === 'DELETE')
  await review()
  await editor.getByText(/could not verify the full deletion scope/i).waitFor()
  assert.equal(await next.count(), 0)
  impactMode = 'missing'
  await button('Reload', editor).click()
  await editor.getByText(/Could not read the complete result/).waitFor()
  assert.equal(await next.count(), 0)
  assert.equal(deletes().length, 0)
  impactMode = 'complete'
  await button('Reload', editor).click()
  await editor.getByRole('heading', { name: 'Body document labels (21)' }).waitFor()
  await editor.getByText(/Impact 21/).waitFor()
  await next.click(); await remove.click()
  await editor.getByText(/Impact changed/).waitFor()
  await next.waitFor()
  assert.equal(await remove.count(), 0)
  assert.equal(deletes().length, 1)
  await next.click(); await remove.click()
  await page.getByText('The case was permanently deleted.').waitFor()
  assert.equal(deletes().length, 2)
  assert.deepEqual(faults, [])
  console.log('Document labels: browser book filters, detached writes, read generations, credential cleanup, history, and four-group mixed-version deletion passed against contract fixtures.')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

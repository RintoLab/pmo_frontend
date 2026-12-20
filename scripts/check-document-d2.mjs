// pnpm build && node scripts/check-document-d2.mjs. Synthetic browser contract only.
// No real credentials, backend, MCP calls, index or transaction. Optional SCREENSHOT_DIR.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const date = '2026-12-20T08:00:00Z'
const owner = { id: 'owner', name: 'Reader', enabled: true, kind: 'human', source: 'human' }
const author = { id: 'other', name: 'Reviewer', enabled: false, kind: 'agent', source: 'multica' }
const title = 'Retention'
const body = '# Retention\r\n\r\nKeep 7 days.  \r\n'
const base = { id: 'h1', document_id: 'doc', title, creator_id: owner.id, parent_id: 'h0', inserted_at: date,
  blocks: [{ role: 'title', block_id: 't', position: 0, content: title }, { role: 'body', block_id: 'b', position: 1, content: body }] }
const old = { ...base, id: 'h0', parent_id: null, blocks: [base.blocks[0], { ...base.blocks[1], content: '旧🙂history' }] }
const native = { id: 'doc', pin: false, category_id: null, scope: 'native', scope_binding_id: null, content_format: 'blocks_v2',
  archived_at: null, creator_id: owner.id, last_updated_by_id: owner.id, latest_revision: base, locked: false, publish_mode: 'direct' }
const locked = { ...native, locked: true, publish_mode: 'manual' }
const requirement = { id: 'doc', scope: 'requirement', requirement_id: 'req', scope_binding_id: 'binding-1', content_format: 'legacy',
  latest_revision: { ...base, blocks: [{ block_id: 'b', content: body, position: 0 }] }, archived_at: null, status: 'draft', kind: 'spec', publish_mode: 'direct' }
const pending = { id: 'lost', operation: 'update', block_id: 'deleted', base_revision_id: 'h0', reason: 'missing_block', before: '7 days', after: '30 days' }
const copy = { actor_id: author.id, id: 'copy-other', version: 4, persisted: true, base_revision_id: base.id, title: 'Private draft',
  blocks: base.blocks, pending: [pending] }
const proposal = { id: 'p1', document_id: 'doc', actor_id: 'other', base_revision_id: 'h1', operation: 'title', before: title,
  after: 'Updated retention', block_id: null, conflicting_proposal_ids: [], captured_at: null, published_revision_id: null, computed_at: date }
const selection = [{ proposal_id: 'p1', actor_id: 'other', working_copy_id: copy.id, working_copy_version: 4,
  diff: { operation: 'title', anchor: { block_id: 't' }, before: title, after: proposal.after } }]
const expected = { scope: 'native', scope_binding_id: null, base_revision_id: 'h1', expected_mode: 'manual', proposal_ids: ['p1'], confirm_annotation_ids: [] }
const writes = [], errors = [], notes = []
let doc = native, proposals = [], copies = [], fail = 0, access = true, rejectPublication = true
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
let browser, page
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'en-US' })
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'fixture', resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(7), params = url.searchParams
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const context = { document_id: doc.id, current_revision_id: doc.latest_revision.id, scope: doc.scope, scope_binding_id: doc.scope_binding_id,
      requirement_id: doc.requirement_id, status: doc.status, publish_mode: doc.publish_mode, content_format: doc.content_format }
    if (request.method() !== 'GET') {
      const input = request.postDataJSON()
      writes.push({ path, input })
      if (path === '/documents/preview_blocks') return reply({ blocks: [{ ...base.blocks[0], content: input.title }, { ...base.blocks[1], content: input.markdown }] })
      if (path === '/documents') return reply(doc, 201)
      if (request.method() === 'PATCH' && path === '/documents/doc') {
        if (!input.kind || input.expected_status !== doc.status || input.expected_mode !== doc.publish_mode ||
            input.expected_requirement_id !== doc.requirement_id || input.scope_binding_id !== doc.scope_binding_id ||
            input.base_revision_id !== doc.latest_revision.id) return route.fulfill({ status: 409, json: { error: 'stale_document' } })
        doc = { ...doc, kind: input.kind }
        return reply(doc)
      }
      if (path === '/documents/doc/content') {
        if (fail) return route.fulfill({ status: fail, json: { error: fail === 409 ? 'stale_document' : 'rejected' } })
        if (input.intent === 'proposal_only' && doc.content_format === 'legacy') return reply({
          outcome: 'working_copy_saved', working_copy: { ...copy, id: 'legacy-copy', actor_id: owner.id, version: 1, persisted: undefined,
            title: input.title, blocks: doc.latest_revision.blocks, pending: [] },
        })
        if (input.intent === 'proposal_only') return reply({ outcome: 'working_copy_saved', current_revision_id: 'h1',
          working_copy: { ...copy, id: input.resolve_pending_ids ? null : 'mine', version: input.resolve_pending_ids ? 0 : 1,
            actor_id: owner.id, title: input.title ?? title, persisted: !input.resolve_pending_ids, pending: [] } })
        return reply({ outcome: 'published', revision: { ...base, id: 'h2', title: input.title }, previous_revision_id: 'h1' }, 201)
      }
      if (path === '/documents/doc/annotations') {
        const block = doc.latest_revision.blocks.find(b => b.block_id === input.block_id)
        if (!block || !input.selection?.quote) return route.fulfill({ status: 422, json: { error: 'validation_error' } })
        const saved = { ...input, id: 'note-' + notes.length, document_id: doc.id, block_text: block.content,
          selected_text: input.selection.quote, confirmed_at: null, replies: [], inserted_at: date, updated_at: date }
        notes.push(saved)
        return reply(saved, 201)
      }
      if (path === '/documents/doc/publish-lock') {
        if (copies.length) return route.fulfill({ status: 409, json: { code: 'unpublished_changes', details: {
          current_revision_id: 'h1', proposal_count: 0, pending_count: 1, blockers: [{ actor_id: copy.actor_id, working_copy_id: copy.id,
            working_copy_version: copy.version, proposal_count: 0, pending_count: 1 }] } } })
        doc = input.locked ? locked : native
        return reply(doc)
      }
      if (path === '/documents/doc/commit') {
        if (input.action === 'preview') return route.fulfill({ json: { preview_match: 'opaque', previews: [{ document_id: doc.id, current_revision_id: 'h1',
          expected_selection: selection, before: { title, markdown: body }, after: { title: proposal.after, markdown: body },
          remaining: [{ actor_id: author.id, proposal_count: 1, pending_count: 1, pending: [pending] }] }] } })
        if (rejectPublication) return route.fulfill({ status: 409, json: { code: 'publication_preview_changed' } })
        proposals = []
        doc = { ...locked, latest_revision: { ...base, id: 'h2', title: proposal.after, parent_id: 'h1' } }
        return route.fulfill({ status: 201, json: { publications: [{ document_id: doc.id, previous_revision_id: 'h1', current_revision_id: 'h2',
          creator_id: owner.id, locked: true, accepted: ['p1'], remaining: [{ actor_id: author.id, proposal_count: 1, pending_count: 1, pending: [pending] }] }] } })
      }
      return route.fulfill({ status: 422, json: { error: 'unexpected write' } })
    }
    if (path === '/actors/me') return reply(owner)
    if (path === '/actors') return reply([owner, author])
    if (path === '/documents/library') return route.fulfill({ json: { data: [native, { ...locked, id: 'two', category_id: 'cat', latest_revision: { ...base, title: 'Access policy' } }], total: 2 } })
    if (path === '/document-categories') return reply([{ id: 'cat', name: 'Task', position: 1 }])
    if (path === '/documents/doc') return access ? reply(doc) : route.fulfill({ status: 403, json: { error: 'forbidden' } })
    if (path === '/documents/doc/annotations') return reply(notes)
    if (path.startsWith('/documents/doc/annotations/')) return reply(notes.find(n => path.endsWith('/' + n.id)))
    if (path === '/documents/doc/revisions') return reply([doc.latest_revision, old])
    if (path === '/documents/doc/revisions/h0') return reply(old)
    if (path.startsWith('/documents/doc/revisions/')) return reply(doc.latest_revision)
    if (path === '/documents/two') return reply({ ...native, id: 'two', latest_revision: { ...base, document_id: 'two', title: 'Other' } })
    if (path === '/documents/two/revisions') return reply([{ ...base, document_id: 'two' }])
    if (path === '/documents/two/revisions/h1') return reply({ ...base, document_id: 'two' })
    if (path === '/documents/two/proposals') return route.fulfill({ json: { data: [], meta: { proposal_count: 0, pending_count: 0 } } })
    if (path === '/documents/doc/proposals') return route.fulfill({ json: { data: proposals, meta: { ...context, proposal_count: proposals.length,
      pending_count: copies.reduce((n, item) => n + item.pending.length, 0) } } })
    if (path === '/documents/doc/content') {
      const mine = copies.find(c => c.actor_id === owner.id) ?? { actor_id: owner.id, id: null, version: doc.content_format === 'legacy' || doc.publish_mode === 'manual' ? 0 : null,
        persisted: doc.content_format === 'legacy' ? undefined : false, title, blocks: doc.latest_revision.blocks, base_revision_id: context.current_revision_id, pending: [] }
      return reply({ ...context, working_copies: params.get('actor_id') === 'me' ? [mine] : copies })
    }
    if (path === '/search') {
      if (params.get('q') === 'another' && params.get('type') === 'document') return route.fulfill({ json: {
        index_status: 'ready', data: [{ uri: 'rinto://document/two', title: 'Other', document_id: 'two', revision_id: 'h1' }] } })
      if (params.get('q') === 'down') return route.fulfill({ status: 503, json: { code: 'search_unavailable' } })
      if (params.get('type') === 'block' && params.get('scope') === 'native') return route.fulfill({ json: { index_status: 'incomplete',
        data: [{ uri: 'rinto://block/b', title: 'Exact hit', document_id: doc.id, revision_id: 'h0', block_id: 'b', start_byte: 3, end_byte: 7 }] } })
    }
    if (path === '/backlinks') return reply({ total: 0, groups: [] })
    return reply([])
  })
  const go = (path = '/documents/doc') => page.goto(origin + path)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const shot = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (!process.env.SCREENSHOT_DIR) return
    await mkdir(process.env.SCREENSHOT_DIR, { recursive: true })
    await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, name + '.png'), animations: 'disabled' })
  }
  const editor = page.getByRole('textbox', { name: 'Document title' })
  const edit = async () => { await go(); await button('Edit content').press('Enter'); await editor.waitFor() }
  const review = page.getByRole('region', { name: 'Review and publish' })
  const previewButton = button('Preview result', review)
  const publish = button('Publish selected (1)', review)
  const lock = async name => {
    await go(); await button('Expand document info').click(); await button(name).click()
    await button('Confirm', page.getByRole('dialog')).click()
  }
  await go('/documents')
  await page.getByText('Access policy', { exact: true }).waitFor()
  await shot('library-1440')
  await button('Import document').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'Retention.md', mimeType: 'text/markdown', buffer: Buffer.from(body) })
  const dialog = page.getByRole('dialog')
  await button('Preview result', dialog).click()
  await dialog.locator('pre').waitFor()
  await button('Import', dialog).click()
  await page.waitForURL('**/documents/doc')
  assert.deepEqual(writes.map(w => w.input), Array(2).fill({ title, markdown: body, scope: 'native', category_id: null }))
  await page.locator('[data-block-id=t] h1').waitFor()
  assert.equal(await page.locator('[data-block-id=t] h1').count(), 1)
  assert.equal(await page.locator('[data-block-id=b] h1').count(), 1)
  // Cancel and confirm a router navigation without ever replaying a local edit.
  const guard = async (destination, discard) => {
    if (destination !== 'back') {
      await page.keyboard.press('Control+k')
      await dialog.locator('select').selectOption(destination === 'history' ? 'block' : 'document')
      await dialog.getByRole('combobox', { name: /Enter keywords/ }).fill(destination)
      await dialog.locator('#global-results [role=option]').waitFor()
    }
    const decision = page.waitForEvent('dialog').then(async d => {
      assert.equal(d.type(), 'confirm')
      assert.match(d.message(), /Discard unsaved local edits/)
      if (discard) await d.accept()
      else await d.dismiss()
    })
    const act = destination === 'back' ? page.evaluate(() => history.back()) : dialog.getByRole('combobox', { name: /Enter keywords/ }).press('Enter')
    await Promise.all([decision, act])
    await dialog.waitFor({ state: 'hidden' })
    if (!discard) {
      await page.waitForURL(origin + '/documents/doc')
      assert.equal(await page.locator('#edit-b').inputValue(), 'Keep this paragraph')
    } else await editor.waitFor({ state: 'hidden' })
  }
  for (const destination of ['history', 'another', 'back']) {
    await go(); await button('Global search').click()
    await dialog.locator('select').selectOption('block')
    await dialog.getByRole('combobox', { name: /Enter keywords/ }).fill('history')
    await dialog.locator('#global-results [role=option]').waitFor()
    await dialog.getByRole('combobox', { name: /Enter keywords/ }).press('Enter')
    await page.locator('[aria-current=location] mark').waitFor()
    await button('Read').click()
    await page.waitForURL(origin + '/documents/doc')
    await button('Edit content').click()
    await page.locator('#edit-b').fill('Keep this paragraph')
    const before = writes.length
    await guard(destination, false)
    fail = 409
    await button('Publish new revision').click()
    await page.getByRole('alert').first().waitFor()
    await guard(destination, false)
    assert.equal(await button('Publish new revision').isDisabled(), true)
    if (destination === 'back') await shot('cancel-back-after-409')
    await guard(destination, true)
    if (destination === 'another') await page.waitForURL('**/documents/two?revision=h1')
    else await page.locator('[aria-current=location] mark').filter({ hasText: '🙂' }).waitFor()
    assert.equal(writes.length, before + 1)
    assert.equal(writes.at(-1).path, '/documents/doc/content')
    assert.ok(!(await page.locator('body').innerText()).includes('Keep this paragraph'))
  }
  const menu = button('Edit document type')
  for (const [status, publish_mode] of [['draft', 'direct'], ['formal', 'manual']]) {
    doc = { ...requirement, kind: 'general', status, publish_mode,
      ...(status === 'formal' ? { content_format: 'blocks_v2', latest_revision: base } : {}) }
    await go()
    await button('Expand document info').click()
    await menu.click()
    await page.getByRole('menuitemradio', { name: 'Tasks' }).click()
    await menu.filter({ hasText: 'Tasks' }).waitFor()
    assert.deepEqual(writes.at(-1).input, { ...expectedHead(doc), expected_requirement_id: 'req',
      expected_status: status, expected_mode: publish_mode, kind: 'task' })
    await page.reload()
    await button('Expand document info').click()
    await menu.filter({ hasText: 'Tasks' }).waitFor()
    await shot('kind-' + status)
    if (status === 'draft') {
      await menu.click()
      const count = writes.length
      const adopted = { ...doc, status: 'formal', publish_mode: 'manual' }
      doc = adopted
      await page.getByRole('menuitemradio', { name: 'Plan', exact: true }).click()
      await button('Edit document type').filter({ hasText: 'Tasks' }).waitFor()
      await page.getByText('Formal', { exact: true }).filter({ visible: true }).first().waitFor()
      assert.equal(writes.length, count + 1)
      assert.equal(writes.at(-1).input.expected_status, 'draft')
      assert.deepEqual(doc, adopted)
    }
  }
  doc = native
  for (const status of [422, 409, 503]) {
    fail = status
    await edit(); await editor.fill('Not lost')
    const n = writes.length
    await button('Publish new revision').click()
    await page.getByRole('alert').first().waitFor()
    assert.equal(await editor.inputValue(), 'Not lost')
    assert.equal(writes.length, n + 1)
    assert.deepEqual(writes.at(-1).input, { ...expectedHead(native), intent: 'publish_now', expected_mode: 'direct', title: 'Not lost', block_ops: [] })
    assert.equal(await button('Publish new revision').isDisabled(), status !== 422)
    if (status === 409) await shot('conflict-1440')
  }
  fail = 0
  await edit(); await editor.fill('Prior scope')
  const beforeRebind = writes.length
  doc = { ...native, scope_binding_id: 'new binding' }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText(/editing conditions changed/i).waitFor()
  assert.equal(await editor.inputValue(), 'Prior scope')
  assert.equal(await button('Publish new revision').isDisabled(), true)
  assert.equal(writes.length, beforeRebind)
  doc = { ...native, content_format: undefined }
  await go(); await button('Edit content').click()
  await page.getByText(/Cannot verify ownership/).waitFor()
  assert.equal(await editor.count(), 0)
  doc = native
  await edit(); await editor.fill(''); await button('Publish new revision').click(); await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.at(-1).input.title, '')
  assert.equal(await page.getByText('Draft', { exact: true }).count(), 0)
  await lock('Lock publication'); await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).input, { ...expectedHead(native), expected_locked: false, locked: true })
  copies = [copy]
  await lock('Unlock publication')
  await dialog.getByRole('link').waitFor()
  await shot('blocked-1440')
  await dialog.getByRole('link').click()
  await review.getByText(/7 days → 30 days/).waitFor()
  assert.equal(await review.getByRole('checkbox').count(), 0)
  assert.equal(await review.getByText('Edit my working copy').count(), 0)
  await page.setViewportSize({ width: 390, height: 844 }); await shot('pending-390')
  await page.setViewportSize({ width: 1440, height: 900 })
  await edit(); assert.equal(await editor.inputValue(), title)
  await editor.fill('Mine'); await button('Save working copy').click(); await editor.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).input, { ...expectedHead(locked), intent: 'proposal_only', expected_mode: 'manual', working_copy_id: null, working_copy_version: 0, title: 'Mine', block_ops: [] })
  copies = [{ ...copy, actor_id: owner.id, id: 'mine' }]
  await go('/documents/doc/review?copy=mine'); await review.getByText('Edit my working copy').click()
  await page.getByRole('checkbox', { name: /Mark resolved/ }).check()
  await button('Save working copy').click(); await editor.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).input, { ...expectedHead(locked), intent: 'proposal_only', expected_mode: 'manual', working_copy_id: 'mine', working_copy_version: 4, resolve_pending_ids: ['lost'], block_ops: [] })
  copies = []
  await lock('Unlock publication'); await dialog.waitFor({ state: 'hidden' })
  assert.equal(writes.at(-1).input.locked, false)
  doc = locked; proposals = [proposal, { ...proposal, id: 'p2', operation: 'update', block_id: 'b', before: body, after: 'Keep 30 days' }]
  await page.setViewportSize({ width: 1024, height: 800 })
  await go('/documents/doc/review')
  const choice = review.getByRole('checkbox').first()
  await choice.waitFor(); assert.equal(await choice.isChecked(), false)
  await choice.check(); await previewButton.click(); await publish.waitFor()
  assert.deepEqual(writes.at(-1).input, { action: 'preview', ...expected })
  assert.ok((await review.innerText()).includes('Keep 7 days'))
  await shot('preview-1024')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await previewButton.waitFor()
  assert.equal(await publish.count(), 0)
  await previewButton.click(); await publish.waitFor()
  await choice.uncheck(); assert.equal(await publish.count(), 0)
  await choice.check(); await previewButton.click(); await publish.click()
  await page.getByText(/original selection|selections were cleared|selection was cleared|selection has been cleared|selection is cleared/i).first().waitFor()
  assert.deepEqual(writes.at(-1).input, { action: 'publish', ...expected, expected_selection: selection, preview_match: 'opaque' })
  assert.equal(await choice.isChecked(), false)
  rejectPublication = false
  await choice.check(); await previewButton.click(); await publish.click()
  await review.getByText('Published', { exact: true }).waitFor()
  assert.equal(writes.at(-1).input.action, 'publish')
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const [record, save] of [[requirement, 'Publish new revision'], [{ ...requirement, status: 'formal', publish_mode: 'manual' }, 'Save working copy']]) {
    doc = record
    await edit(); await editor.fill('Requirement update'); await button(save).click(); await editor.waitFor({ state: 'hidden' })
    const manual = doc.status === 'formal'
    assert.deepEqual(writes.at(-1).input, { ...expectedHead(record), expected_requirement_id: 'req', title: 'Requirement update', block_ops: [],
      expected_mode: record.publish_mode, intent: manual ? 'proposal_only' : 'publish_now', ...(manual && { working_copy_version: 0 }) })
  }
  doc = { ...requirement, content_format: 'blocks_v2', status: 'formal', publish_mode: 'manual', latest_revision: base }
  await edit(); await editor.fill('New format requirement')
  await button('Save working copy').click(); await editor.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).input, { ...expectedHead(doc), expected_requirement_id: 'req', title: 'New format requirement',
    block_ops: [], expected_mode: 'manual', intent: 'proposal_only', working_copy_id: null, working_copy_version: 0 })
  copies = [copy]
  for (const record of [{ ...requirement, status: 'applied' }, { ...locked, archived_at: date }]) {
    doc = { ...record, publish_mode: 'read_only' }
    await go('/documents/doc/review?copy=copy-other'); await review.getByText(/7 days → 30 days/).waitFor()
    assert.equal(await previewButton.count(), 0); assert.equal(await button('Edit content').count(), 0)
  }
  await go()
  await button('Expand document info').click()
  await page.getByText('Locked · Read only', { exact: true }).filter({ visible: true }).first().waitFor()
  assert.equal(await page.getByText('Labels', { exact: true }).count(), 0)
  doc = native; copies = []
  await edit(); await editor.fill('Local draft'); access = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText(/editing conditions changed/i).waitFor()
  assert.equal(await editor.inputValue(), 'Local draft'); assert.equal(await button('Publish new revision').isEnabled(), false)
  access = true
  await go(); await button('Global search').click()
  const search = dialog.getByRole('combobox', { name: /Enter keywords/ })
  await search.fill('down'); await dialog.getByText(/temporarily unavailable/).waitFor()
  await search.fill('history'); await dialog.getByText(/index is incomplete/).waitFor(); await search.press('Enter')
  await page.locator('[aria-current=location] mark').filter({ hasText: '🙂' }).waitFor()
  assert.match(page.url(), /revision=h0&block=b&start_byte=3&end_byte=7/)
  await shot('history-1440')
  const repeat = '甲🙂甲🙂'
  const linked = 'a**b** [link](https://example.org/ab)'
  const blocks = [base.blocks[0], { ...base.blocks[1], content: repeat },
    { ...base.blocks[1], position: 2, block_id: 'tail', content: '乙🙂尾' },
    { ...base.blocks[1], position: 3, block_id: 'rich', content: '**甲🙂**甲🙂' },
    { ...base.blocks[1], position: 4, block_id: 'linked', content: linked }]
  doc = { ...native, latest_revision: { ...base, blocks } }
  const choose = async (from, start, to, end) => {
    await page.locator('[data-block-id=rich] [data-block-content]').waitFor()
    await page.waitForLoadState('networkidle')
    await page.evaluate(({ from, start, to, end }) => {
      const range = new Range()
      function locate(id, pos) {
        const root = document.querySelector('[data-block-id=' + id + '] [data-block-content]')
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node; (node = walker.nextNode());) {
          if (node.length >= pos) return [node, pos]
          pos -= node.length
        }
        throw new Error('Selection outside block')
      }
      range.setStart(...locate(from, start))
      range.setEnd(...locate(to, end))
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      range.endContainer.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    }, { from, start, to, end })
    await page.locator('[data-ann-kind=comment]').click()
  }
  await go()
  await choose('b', 3, 'b', 6)
  await dialog.getByPlaceholder('Write your feedback…').fill('Second occurrence')
  await dialog.getByRole('button', { name: /^Submit/ }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(notes[0].selection, { start: 7, end: 14, quote: '甲🙂' })
  await go('/documents/doc?revision=h1&annotation=note-0')
  const second = page.locator('[data-block-id=b] mark[data-ann-mark]')
  await second.waitFor()
  assert.equal(await second.evaluate(el => el.previousSibling.textContent), '甲🙂')
  await shot('repeat-1440')
  await go()
  await choose('b', 3, 'tail', 3)
  const parts = dialog.locator('fieldset')
  await parts.nth(1).waitFor()
  assert.equal(notes.length, 1)
  for (const i of [0, 1]) {
    await parts.nth(i).getByRole('textbox', { name: /feedback/ }).fill('Cross ' + i)
    await parts.nth(i).getByRole('button', { name: /Confirm this part/ }).click()
    if (!i) {
      await button('Part posted', dialog).waitFor()
      assert.equal(await button('Part posted', dialog).isDisabled(), true)
      assert.equal(notes.length, 2)
      await shot('cross-1440')
    }
  }
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(notes.slice(1).map(n => [n.block_id, n.revision_id, n.selection]), [
    ['b', 'h1', { start: 7, end: 14, quote: '甲🙂' }], ['tail', 'h1', { start: 0, end: 7, quote: '乙🙂' }],
  ])
  await page.setViewportSize({ width: 390, height: 844 })
  await go()
  await choose('rich', 3, 'rich', 6)
  const post = dialog.getByRole('button', { name: /Confirm this part/ })
  await dialog.getByRole('textbox', { name: /feedback/ }).fill('Selected from source')
  assert.equal(await post.isDisabled(), true)
  const source = dialog.getByRole('textbox', { name: /Markdown source/ })
  await source.click()
  await source.evaluate(el => { el.setSelectionRange(7, 10); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
  await dialog.getByText('UTF-8 [11,18)').waitFor()
  await shot('source-390')
  await post.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(notes[3].selection, { start: 11, end: 18, quote: '甲🙂' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await go('/documents/doc?revision=h1&annotation=note-3')
  await page.getByText('Selected from source', { exact: true }).first().waitFor()
  await page.getByText(/View source selection/).click()
  assert.equal(await page.locator('details pre mark').textContent(), '甲🙂')
  assert.equal(await page.locator('[data-block-id=rich] mark[data-ann-mark]').count(), 0)

  // The only contiguous "ab" in the source is hidden in the URL, not the visible prefix.
  await go()
  const linkedBody = page.locator('[data-block-id=linked] [data-block-content]')
  await linkedBody.waitFor()
  assert.equal(await linkedBody.textContent(), 'ab link')
  const beforeLink = writes.length
  await choose('linked', 0, 'linked', 2)
  await dialog.waitFor()
  assert.equal(await source.isVisible(), true, 'an unproven selection must open the source review')
  assert.equal(await source.inputValue(), linked)
  await dialog.getByRole('textbox', { name: /feedback/ }).fill('Visible prefix')
  assert.equal(await post.isDisabled(), true)
  assert.equal(await dialog.locator('mark').count(), 0)
  await source.focus()
  await source.press('Control+Home')
  for (let i = 0; i < 6; i++) await source.press('Shift+ArrowRight')
  await dialog.getByText('UTF-8 [0,6)').waitFor()
  assert.equal(await dialog.locator('mark').textContent(), 'a**b**')
  assert.equal(writes.length, beforeLink)
  await post.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(writes.length, beforeLink + 1)
  assert.deepEqual(notes[4].selection, { start: 0, end: 6, quote: 'a**b**' })
  await go('/documents/doc?revision=h1&annotation=note-4')
  await page.getByText('Visible prefix', { exact: true }).first().waitFor()
  await page.getByText(/View source selection/).click()
  assert.equal(await page.locator('details pre mark').textContent(), 'a**b**')
  assert.equal(await page.locator('details pre').textContent(), linked)
  // An existing explicit URL anchor must not be painted on the unrelated visible prefix either.
  notes.push({ ...notes[4], id: 'note-5', content: 'URL suffix', selected_text: 'ab',
    selection: { start: 34, end: 36, quote: 'ab' } })
  await go('/documents/doc?revision=h1&annotation=note-5')
  await page.getByText('URL suffix', { exact: true }).first().waitFor()
  await page.getByText(/View source selection/).click()
  assert.equal(await page.locator('details pre mark').evaluate(el => el.previousSibling.textContent), linked.slice(0, 34))
  assert.equal(await page.locator('[data-block-id=linked] mark[data-ann-mark]').count(), 0)
  assert.deepEqual(errors, [])
  console.log('D2 browser contract passed: library, lossless import, edit/conflicts, lock, pending, preview/confirm, compatibility, access loss, exact search and recovery.')
} catch (e) {
  console.error(page?.url(), errors, await page?.locator('body').innerText().catch(() => ''))
  throw e
} finally {
  await browser?.close()
  await server.close()
}

function expectedHead(record) {
  return { scope: record.scope, scope_binding_id: record.scope_binding_id, base_revision_id: record.latest_revision.id }
}

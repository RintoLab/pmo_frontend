// Invoked by check-document-d2.mjs. All HTTP traffic is intercepted. Each reset
// represents an independent equivalent starting state, not a database rollback.
import assert from 'node:assert/strict'
import fixtures from '../src/api/fixtures/pendingResolutions.v3.json' with { type: 'json' }

export async function checkPending({ page, go, shot, button, review, dialog, editor }) {
  const base = fixtures.detail.response.data
  const other = fixtures.review_copies.response.data.working_copies[0]
  const own = fixtures.own_copy.response.data.working_copies[0]
  const p = other.pending[0].id, q = own.pending[1].id
  const root = '/documents/' + base.document_id
  const target = root + '/review?copy=' + other.id + '&version=2&pending=' + p
  const actor = { id: base.creator_id, enabled: true, name: 'Reader', kind: 'human', source: 'human' }
  const author = { ...actor, enabled: false, name: 'Reviewer', id: other.actor_id }
  const requests = [], reads = []
  const writes = () => requests.filter(input => input.action !== 'preview')
  let head, copies, history, fault, finish
  const historyHeld = Promise.withResolvers()
  const historyRequested = Promise.withResolvers()
  function reset() {
    head = structuredClone(base); copies = [structuredClone(other)]; history = []; fault = ''
    requests.length = 0; reads.length = 0
  }
  reset()
  async function routeV3(route) {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(7)
    const json = (value, status = 200) => route.fulfill({ status, json: value })
    const reply = data => json({ data })
    if (path === '/actors/me') return reply(actor)
    if (path === '/actors') return reply([actor, author])
    if (!path.startsWith(root)) return route.fallback()
    const revision = { ...head, id: head.revision_id, inserted_at: '2026-12-20T08:00:00Z' }
    const doc = { ...head, id: head.document_id, latest_revision: revision, archived_at: head.publish_mode === 'read_only' ? revision.inserted_at : null }
    if (request.method() === 'GET') {
      reads.push(path + url.search)
      if (path === root) return reply(doc)
      if (path === root + '/revisions') return reply([revision])
      if (path.startsWith(root + '/revisions/')) return reply(revision)
      if (path === root + '/content') {
        if (!url.searchParams.has('working_copy')) return reply(head)
        const mine = copies.filter(copy => copy.actor_id === actor.id)
        return reply({ ...head, working_copies: url.searchParams.has('actor_id') ? mine : copies })
      }
      if (path === root + '/proposals') return fault === 'refresh' ? json({ error: 'down' }, 503) : json({ data: [], meta: {
        ...head, proposal_count: 0, pending_count: copies.reduce((n, item) => n + item.pending.length, 0),
      } })
      if (path === root + '/pending-resolutions') {
        if (fault === 'holdHistory') { historyRequested.resolve(); await historyHeld.promise }
        if (fault === 'denied') return json({ error: 'forbidden' }, 403)
        return json({ data: history, meta: { next_cursor: null } })
      }
      return reply([])
    }
    const input = request.postDataJSON()
    requests.push(input)
    if (path === root + '/publish-lock') {
      if (copies.length) {
        const body = structuredClone(fixtures.unlock_blocked.response)
        const blocker = body.details.blockers[0]
        const ids = copies[0].pending.map(item => item.id)
        body.details.pending_count = blocker.pending_count = ids.length
        blocker.pending_ids = fault === 'malformed' ? [] : ids
        return json(body, 409)
      }
      head.locked = false; head.publish_mode = 'direct'
      return reply({ ...doc, locked: false, publish_mode: 'direct' })
    }
    if (path === root + '/content') {
      const result = structuredClone(fixtures.own_save.response)
      if (fault === 'single') result.data.pending_resolutions = result.data.pending_resolutions.slice(0, 1)
      if (fault === 'missing') delete result.data.pending_resolutions
      else copies = []
      return json(result)
    }
    if (path !== root + '/pending/' + p + '/resolve') return json({ error: 'wrong_item' }, 422)
    const merge = input.decision === 'merge_publish'
    const fixture = fixtures[(merge ? 'merge_' : 'discard_') + input.action]
    const result = structuredClone(fixture.response)
    if (copies[0].pending.length === 2) {
      result.data.remaining = { proposal_count: 1, pending_count: 1, blockers: [{
        actor_id: author.id, working_copy_id: other.id, working_copy_version: 3,
        proposal_count: 1, pending_count: 1, pending_ids: [q],
      }] }
      if (result.data.resolution) {
        result.data.resolution.remaining_at_resolution = { proposal_count: 1, pending_count: 1 }
        result.data.resolution.result_working_copy = { id: other.id, version: 3 }
      }
    }
    if (input.action === 'preview') {
      if (fault === 'preview') return json({ error: 'down' }, 503)
      result.data.source.after = copies[0].pending.find(item => item.id === p).after
      if (merge) result.data.effect = input.resolution
    } else {
      if (fault === 'stale') return json({ error: 'preview_changed' }, 409)
      if (fault === 'unknown') return json({ error: 'down' }, 503)
      if (fault === 'delay') await new Promise(resolve => { finish = resolve })
      if (merge) {
        result.data.inserted_block_ids = { [input.resolution.client_ref]: result.data.inserted_block_ids['restored-x'] }
        head.revision_id = head.current_revision_id = result.data.current_revision_id
      }
      history = fixtures.history_one.response.data
      copies = copies[0].pending.length > 1
        ? [{ ...copies[0], version: 3, pending: copies[0].pending.filter(item => item.id !== p) }] : []
    }
    return json(result, fixture.status)
  }
  await page.route('**/api/v1/**', routeV3)
  const dispatch = async name => { await button(name, review).first().press('Enter'); await dialog.waitFor() }
  const discard = 'Discard only this item', merge = 'Merge and publish'
  const preview = async name => { await button('Review resolution', dialog).click(); await button(name, dialog).waitFor() }
  const focused = async el => {
    await page.waitForFunction(node => node === document.activeElement, await el.elementHandle(), { timeout: 1800 })
    assert.ok(await el.evaluate(node => node === document.activeElement))
  }
  const status = page.locator('[data-resolution-status]')
  const unlock = async () => {
    await go(root); await button('Expand document info').click(); await button('Unlock publication').click()
    await button('Confirm', dialog).click()
  }
  const checkboxes = page.getByRole('checkbox', { name: /Mark resolved/ })
  try {
    await unlock()
    await dialog.getByText(/Unsubmitted changes remain.*Resolve pending conflicts first/).waitFor()
    await shot('blocked-1440')
    await dialog.getByRole('link', { name: new RegExp(p) }).click()
    const heading = review.getByRole('heading', { name: new RegExp(p) })
    await heading.waitFor(); await focused(heading)
    await review.getByText('期限 14 天', { exact: true }).waitFor()
    assert.equal(await review.getByRole('checkbox').count(), 0)
    assert.equal(await review.getByText('Edit my working copy').count(), 0)
    await page.setViewportSize({ width: 390, height: 844 }); await shot('pending-390')
    await dispatch(discard); await focused(button('Cancel', dialog)); await page.keyboard.press('Enter')
    await dialog.waitFor({ state: 'hidden' }); await focused(button(discard, review))
    assert.equal(requests.length, 1)
    await dispatch(discard); await preview(discard)
    await page.evaluate(() => history.back())
    await dialog.waitFor({ state: 'hidden' }); await focused(button(discard, review)); assert.equal(requests.length, 2)
    assert.equal(writes().length, 1)
    for (const width of [390, 1024, 1440]) {
      reset()
      const long = 'Same text until the final line. '.repeat(24)
      copies[0].pending = [{ ...other.pending[0], id: q, after: long + 'Q-END' }, { ...other.pending[0], after: long + 'P-END' }]
      await page.setViewportSize({ width, height: 844 })
      if (width === 1440) {
        await unlock()
        const links = dialog.getByRole('link')
        await links.last().waitFor(); assert.equal(await links.count(), 2)
        await links.last().press('Enter')
      } else await go(target)
      await heading.waitFor(); await focused(heading)
      await button(discard, review).last().press('Enter'); await focused(button('Cancel', dialog))
      await dialog.getByText('Inspect full text').press('Enter'); await dialog.getByText(/P-END/).scrollIntoViewIfNeeded()
      assert.equal(await dialog.getByText(/Q-END/).count(), 0)
      await shot('discard-' + width); await preview(discard)
      await dialog.getByText(new RegExp(q)).waitFor()
      await focused(button('Cancel', dialog))
      if (width === 1440) {
        await button(discard, dialog).click()
        await status.getByText(new RegExp(q)).waitFor(); await focused(status)
        assert.equal(writes().length, 2); assert.deepEqual(writes()[1], fixtures.discard_confirm.request)
        await review.getByText(/original item changed/).waitFor()
      } else {
        if (width === 390) await page.keyboard.press('Escape')
        else await button('Close', dialog).click()
        await dialog.waitFor({ state: 'hidden' }); await focused(button(discard, review).last())
        assert.equal(writes().length, 0)
      }
    }
    reset(); fault = 'malformed'; await unlock(); await dialog.getByText(/missing or have changed/).waitFor()
    assert.equal(await dialog.getByRole('link').count(), 0)
    reset(); await go(target); await dispatch(discard); await preview(discard)
    await focused(button('Cancel', dialog)); await page.keyboard.press('Enter'); await dialog.waitFor({ state: 'hidden' })
    assert.equal(writes().length, 0)
    await dispatch(discard); await preview(discard)
    await button(discard, dialog).evaluate(el => { el.click(); el.click() })
    await status.getByText(/Discarded without publishing/).waitFor(); await focused(status)
    assert.deepEqual(writes(), [fixtures.discard_confirm.request]); assert.equal(head.locked, true)
    await unlock(); await dialog.waitFor({ state: 'hidden' }); assert.equal(writes().at(-1).locked, false)
    for (const mode of ['direct', 'read_only']) {
      head.publish_mode = mode
      await go(root); await button('Resolution history').click(); await dialog.getByText(/Discarded without publishing/).waitFor()
      await dialog.getByRole('textbox').fill(p); await button('Check', dialog).click()
      await dialog.getByText(/only proves/).waitFor(); await shot('history-' + mode)
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' })
    }
    fault = 'denied'; await button('Resolution history').click(); await button('Resolution history').waitFor({ state: 'hidden' })
    assert.equal(await page.getByText(/期限 14 天/).count(), 0)
    reset(); history = fixtures.history_one.response.data; fault = 'holdHistory'
    await go(root); await button('Resolution history').click(); await dialog.getByText(/Loading/).waitFor()
    await historyRequested.promise
    head.scope = 'requirement'; head.requirement_id = 'req'; head.status = 'formal'; head.scope_binding_id = q
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await dialog.waitFor({ state: 'hidden' }); historyHeld.resolve()
    await page.waitForLoadState('networkidle')
    assert.equal(await button('Resolution history').count(), 0)
    assert.equal(await page.getByText(/Discarded without publishing/).count(), 0)
    reset(); head.publish_mode = 'read_only'
    await go(target); await review.getByText('期限 14 天', { exact: true }).waitFor()
    assert.equal(await button(merge).count(), 0); assert.equal(await button('Edit content').count(), 0)
    reset(); await go(target); await dispatch(merge)
    assert.ok(await button('Review resolution', dialog).isDisabled())
    await dialog.locator('select').selectOption(base.blocks[1].block_id)
    await preview(merge); await shot('merge-1440')
    await button(merge, dialog).click(); await status.getByText(/Merged and published/).waitFor()
    const expected = structuredClone(fixtures.merge_confirm.request)
    expected.resolution.client_ref = requests[0].resolution.client_ref
    assert.deepEqual(writes(), [expected]); assert.equal(head.locked, true)
    reset(); copies = [own]; await go(root + '/review?copy=' + own.id); await review.getByText('Edit my working copy').click()
    await checkboxes.first().check(); await editor.press('Enter'); await dialog.waitFor(); await focused(button('Cancel', dialog))
    await page.keyboard.press('Enter'); await dialog.waitFor({ state: 'hidden' }); assert.equal(writes().length, 0)
    await editor.fill('Keep this'); await button('Save working copy').click(); await button('Uncheck and return').click()
    assert.equal(await editor.inputValue(), 'Keep this'); assert.equal(await checkboxes.first().isChecked(), false)
    await editor.fill(base.title); await checkboxes.first().check(); await checkboxes.last().check()
    await button('Save working copy').click(); await shot('own-1440'); await button('Resolve and save my copy').click()
    await editor.waitFor({ state: 'hidden' }); await status.getByText(/Resolved in own working copy/).last().waitFor()
    assert.deepEqual(writes(), [{ ...fixtures.own_save.request, block_ops: [] }])
    reset(); copies = [{ ...own, pending: [own.pending[0]] }]; fault = 'single'
    await go(root + '?edit=me'); await checkboxes.first().check(); await button('Save working copy').click()
    await button('Resolve and save my copy').click(); await editor.waitFor({ state: 'hidden' })
    assert.deepEqual(writes(), [{ ...fixtures.own_save.request, resolve_pending_ids: [p], block_ops: [] }])
    reset(); copies = [own]; head.action_permissions.review_all_pending = false
    head.action_permissions.resolve_pending = false; head.action_permissions.unlock = false
    head.action_permissions.read_resolution_history = 'own'
    await go(root + '?edit=me'); await checkboxes.first().check(); await editor.press('Enter')
    await dialog.waitFor(); await page.keyboard.press('Escape')
    assert.equal(writes().length, 0); assert.ok(reads.some(url => url.endsWith('working_copy=true&actor_id=me')))
    assert.ok(!reads.some(url => url.endsWith('working_copy=true')))
    reset(); copies = [own]; delete head.action_permissions
    await go(root + '?edit=me'); await checkboxes.first().check(); await editor.fill('Never strip the selected item')
    await editor.press('Enter'); assert.ok(await button('Save working copy').isDisabled())
    assert.ok(await checkboxes.first().isChecked()); assert.equal(writes().length, 0)
    await checkboxes.first().uncheck(); assert.equal(await editor.inputValue(), 'Never strip the selected item')
    assert.ok(await button('Save working copy').isEnabled())
    reset(); fault = 'preview'; await go(target); await dispatch(discard); await button('Review resolution', dialog).click()
    await dialog.getByText(/Preview failed/).waitFor(); assert.equal(writes().length, 0)
    fault = 'stale'; await preview(discard); await button(discard, dialog).click(); await status.getByText(/Request rejected/).waitFor()
    assert.equal(writes().length, 1); assert.equal(await dialog.count(), 0)
    reset(); await go(target); await dispatch(discard); await preview(discard); fault = 'refresh'
    await button(discard, dialog).click(); await status.getByText(/Remaining work needs a refresh/).waitFor()
    assert.equal(writes().length, 1)
    reset(); fault = 'unknown'; await go(target); await dispatch(discard); await preview(discard); await button(discard, dialog).click()
    await status.getByText(/Check the outcome first/).waitFor(); reads.length = 0
    await button('Check outcome', status).click(); await dialog.getByText(/No visible record/).waitFor()
    await dialog.getByText(/Current publication/).waitFor()
    assert.ok(reads[0].endsWith('/pending-resolutions?pending_id=' + p)); assert.ok(reads[1].endsWith('/content'))
    await page.keyboard.press('Escape'); await page.reload(); await status.getByText(/Check the outcome first/).waitFor()
    assert.ok(await button(discard, review).isDisabled()); assert.equal(writes().length, 1)
    history = fixtures.history_one.response.data; copies = []
    await button('Check outcome', status).click(); await dialog.getByText(/only proves/).waitFor(); await dialog.getByText(/Current publication/).waitFor()
    await shot('unknown-1440'); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); assert.equal(writes().length, 1)
    reset(); copies = [own]; fault = 'missing'; await go(root + '?edit=me'); await editor.fill('Not lost')
    await checkboxes.first().check(); await checkboxes.last().check(); await button('Save working copy').click(); await button('Resolve and save my copy').click()
    await status.getByText(/Check the outcome first/).waitFor(); assert.equal(await editor.inputValue(), 'Not lost'); assert.equal(writes().length, 1)
    assert.ok(await button('Save working copy').isDisabled())
    await page.evaluate(() => sessionStorage.clear()) // independent fixture, no claim about live outcome
    reset(); await go(target); await dispatch(discard); await preview(discard); fault = 'delay'; await button(discard, dialog).click()
    await dialog.getByText(/Request sent/).waitFor(); await button('Close', dialog).last().click()
    await status.getByText(/Check the outcome first/).waitFor(); assert.equal(writes().length, 1); finish()
    console.log('V3 browser contract passed: exact P, guarded confirmation, receipts, read-only recovery, history and loss of access.')
  } finally {
    historyHeld.resolve()
    finish?.()
    await page.unroute('**/api/v1/**', routeV3)
  }
}

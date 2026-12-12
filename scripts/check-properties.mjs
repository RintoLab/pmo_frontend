// After pnpm build. Real browser and routes, disposable HTTP fixtures only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const id = randomUUID(), docId = randomUUID(), reqId = randomUUID(), date = '2026-12-01T00:00:00Z'
let property = { id, name: 'platform', value_type: 'multi_select', lock_version: 1,
  options: ['zebra', 'alpha'].map((value, position) => ({ id: randomUUID(), property_id: id, value, position })) }
const catalogue = () => property.options.map(option => ({ ...option, name: property.name }))
const revision = { id: randomUUID(), title: 'Independent', document_id: docId, parent_id: null, inserted_at: date, blocks: [] }
const doc = { id: docId, requirement_id: null, kind: 'general', status: 'draft', archived_at: null, latest_revision: revision }
const req = { id: reqId, title: 'Launch', description: '', documents: [], child_count: 0, parent_id: null, status: 'in_progress',
  status_sequence: 1, priority: 2, stage: null, archived_at: null, inserted_at: date, updated_at: date,
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
  tracking: { kind: 'leaf', as_of: date, status_since: date, effective_minutes: 0, estimate: null } }
const bindings = { documents: new Set(), requirements: new Set() }
const errors = [], writes = [], reads = []
const unrelated = { id: randomUUID(), property_id: randomUUID(), name: 'other', value: 'mobile', position: 0 }
let fail, failRead, failCandidates, hold, directoryGate, includeOther, browser, page
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { if (!localStorage.getItem('pmo-locale')) localStorage.setItem('pmo-locale', 'en-US') })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'fixture', resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.slice('/api/v1'.length)
    const method = request.method()
    const send = (json, status = 200) => route.fulfill({ json, status })
    const reply = data => send({ data })
    if (method === 'GET') reads.push(path)
    else writes.push([method, path, request.postDataJSON()])
    if (path === '/properties' && method === 'GET') return reply([property])
    if (path === '/properties' && method === 'POST') {
      return send({ data: { ...property, id: randomUUID(), name: 'empty', options: [] } }, 201)
    }
    if (path === `/properties/${id}` && method === 'GET') return reply(property)
    if (path === `/properties/${id}` && method === 'PATCH') {
      const patch = request.postDataJSON()
      if (patch.expected_lock_version !== property.lock_version) {
        return send({ error: 'property_version_conflict', details: { current: property } }, 409)
      }
      // Canned canonical response, not a client-side simulation of PG lower().
      property = { ...property, lock_version: property.lock_version + 1,
        options: patch.options?.map((item, position) => ({
          id: item.id ?? randomUUID(), property_id: id, position, value: ['zebra', 'alpha', 'web'][position],
        })) ?? property.options }
      return reply(property)
    }
    if (path === '/labels') {
      if (directoryGate) {
        const gate = directoryGate
        directoryGate = null
        if (await gate.promise === 'error') return send({}, 503)
      }
      return send(includeOther ? [...catalogue(), unrelated] : catalogue())
    }
    if (path.endsWith('/label-candidates')) {
      if (failCandidates) return send({ message: 'Candidate failure' }, 503)
      return reply(catalogue())
    }
    if (path === '/knowledge-library') return send({
      tab: new URL(request.url()).searchParams.get('tab'), records: [], labels: catalogue(),
    })
    if (path === '/documents/library') return send({ data: [], total: 0 })
    if (path === `/documents/${docId}`) return reply(doc)
    if (path === `/documents/${docId}/proposals`) return send({ data: [], meta: { current_revision_id: revision.id } })
    if (path === `/documents/${docId}/revisions/${revision.id}`) return reply(revision)
    if (path === `/documents/${docId}/revisions`) return reply([revision])
    if (path === `/requirements/${reqId}`) return reply(req)
    const match = path.match(/^\/(documents|requirements)\/([^/]+)\/labels(?:\/(.+))?$/)
    if (match) {
      const [, kind, resource, label] = match
      assert.equal(resource, kind === 'documents' ? docId : reqId)
      const set = bindings[kind]
      if (method === 'GET') {
        if (failRead) { failRead = false; return send({}, 503) }
        return reply(catalogue().filter(row => set.has(row.id)))
      }
      const error = fail
      fail = undefined
      if (hold) await hold.promise
      if (typeof error === 'number') return send({ error: error === 422 ? 'validation_error' : 'not_found', details: { status: ['closed'] } }, error)
      if (error === 'lost') return route.abort()
      if (error === 'delete-kept' || error === 'delete-committed') {
        assert.equal(method, 'DELETE')
        if (error === 'delete-committed') set.delete(label)
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Proxy</html>' })
      }
      if (method === 'PUT') set.add(label)
      else if (method === 'DELETE') set.delete(label)
      else throw Error(method)
      if (error === 'invalid_json') return route.fulfill({ contentType: 'application/json', body: '{' })
      if (error === 'invalid_response') return reply({})
      if (error === 'committed') return route.abort()
      return method === 'DELETE' ? route.fulfill({ status: 204 }) : reply(catalogue().find(row => row.id === label))
    }
    return reply([])
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const box = name => modal.getByRole('checkbox', { name, exact: true })
  const choice = name => box(name).locator('../..')
  const notSaved = name => choice(name).getByRole('alert').filter({ hasText: 'Not saved' }).waitFor()
  const edit = () => button('Edit labels').click()
  const text = (value, root = page) => root.getByText(value, { exact: true }).waitFor()
  async function uppercase(locator, raw) {
    await locator.waitFor()
    assert.equal(await locator.textContent(), raw)
    assert.equal(await locator.evaluate(node => getComputedStyle(node).textTransform), 'uppercase')
  }
  const capture = async state => {
    if (!process.env.RINTO268_SCREENSHOTS) return
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport)
      assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth))
      await page.screenshot({ path: join(process.env.RINTO268_SCREENSHOTS, state + '-' + viewport.width + '.png'), animations: 'disabled' })
    }
  }
  const documentPage = async (suffix = '') => {
    await page.goto(`${origin}/documents/${docId}${suffix}`)
    await button('Expand document info').click()
  }
  await page.goto(`${origin}/settings/properties`)
  await button('New property').click()
  await modal.getByLabel('Property name').fill(' Empty ')
  await button('Add option').click()
  await button('Remove draft').click()
  await button('Save').click()
  await text('Saved: empty')
  await uppercase(page.locator('p[role=status] span'), 'empty')
  assert.deepEqual(writes.at(-1), ['POST', '/properties', { name: ' Empty ', options: [] }])
  const card = page.locator('article').filter({ hasText: 'platform' })
  await uppercase(card.locator('h2'), 'platform')
  await uppercase(card.locator('li').first(), 'zebra')
  const trigger = button('Edit', card)
  await trigger.click()
  await modal.getByLabel('Property name').fill('My draft')
  assert.equal(await modal.getByRole('alert').count(), 0)
  assert.equal(await button('Remove draft').count(), 0)
  assert.equal(await modal.getByRole('button', { name: /delete|archive/i }).count(), 0)
  property = { ...property, name: 'channel', lock_version: 2 }
  await button('Save').click()
  await uppercase(modal.locator('aside > strong'), 'channel')
  assert.equal(await modal.getByRole('alert').count(), 1)
  await uppercase(modal.locator('aside li').first(), 'zebra')
  assert.equal(await modal.getByRole('alert').evaluate(el => getComputedStyle(el).textTransform), 'none')
  assert.equal(await modal.getByLabel('Property name').inputValue(), 'My draft')
  await capture('conflict')
  page.once('dialog', dialog => dialog.dismiss())
  await page.keyboard.press('Escape')
  await modal.waitFor()
  page.once('dialog', dialog => dialog.accept())
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent === 'Edit')
  assert.equal(writes.length, 2)
  await trigger.click()
  await button('Move up').last().click()
  await button('Move down').first().click()
  await button('Add option').click()
  await modal.getByLabel('Option 3').fill(' WeB ')
  await modal.getByLabel('Property name').fill('Channel')
  const oldOptions = property.options.map(({ id, value }) => ({ id, value }))
  await button('Save').click()
  await text('Saved: channel')
  assert.deepEqual(writes.at(-1)[2], { expected_lock_version: 2, name: 'Channel',
    options: [...oldOptions, { value: ' WeB ' }] })
  const updated = page.locator('article').filter({ hasText: 'channel' })
  await uppercase(updated.locator('li').last(), 'web')
  for (const name of [' channel ', 'CHANNEL']) {
    await button('Edit', updated).click()
    assert.equal(await modal.getByLabel('Option 3').inputValue(), 'web')
    assert.equal(await modal.getByLabel('Property name').inputValue(), 'channel')
    const expected_lock_version = property.lock_version
    await modal.getByLabel('Property name').fill(name)
    await button('Save').click()
    await text('Saved: channel')
    assert.deepEqual(writes.at(-1)[2], { expected_lock_version, name })
  }
  await documentPage()
  await edit()
  await box('zebra').waitFor()
  assert.match(await modal.innerText(), /ZEBRA[\s\S]*ALPHA/)
  await uppercase(modal.locator('legend'), 'channel')
  await uppercase(modal.locator('label span').first(), 'zebra')
  const beforeSearch = writes.length
  const search = modal.getByRole('searchbox')
  await search.fill('WeB')
  await box('web').waitFor()
  assert.equal(await modal.getByRole('checkbox').count(), 1)
  assert.equal(writes.length, beforeSearch)
  await search.clear()
  assert(!reads.includes('/documents/label-candidates'))
  await box('zebra').click()
  await text('channel: zebra · Saved')
  await box('alpha').click()
  await text('channel: alpha · Saved')
  fail = 500
  await search.fill('CHanNel')
  await box('zebra').click()
  await notSaved('zebra')
  assert.equal(await search.inputValue(), 'CHanNel')
  assert(await box('zebra').isChecked() && await box('alpha').isChecked())
  await capture('partial-save')
  await search.fill('alpha')
  await uppercase(modal.getByText('channel: zebra', { exact: true }), 'channel: zebra')
  await search.clear()
  await notSaved('zebra')
  await button('Retry', modal).click()
  await text('channel: zebra · Saved')
  await box('alpha').click()
  await button('Close', modal).last().click()
  await text('No labels')
  assert.equal(bindings.documents.size, 0)
  await edit()
  for (const error of ['invalid_json', 'invalid_response']) {
    const previous = writes.length
    fail = error
    await box('web').click()
    await text('channel: web · Saved')
    assert.equal(writes.length, previous + 1)
    assert.ok(await box('web').isChecked())
    await box('web').click()
    await page.keyboard.press('Escape')
    await text('No labels')
    await edit()
  }
  // Only 204 directly confirms DELETE. A 200 HTML proxy page requires a read.
  await box('web').click()
  await text('channel: web · Saved')
  await box('web').and(page.locator('[aria-disabled=false]')).waitFor()
  const beforeDelete = writes.length
  fail = 'delete-kept'
  await box('web').click()
  await notSaved('web')
  assert.ok(await box('web').isChecked())
  fail = 'delete-kept'; failRead = true
  await button('Retry', choice('web')).click()
  await button('Check again', choice('web')).waitFor()
  assert.ok(await box('web').isDisabled())
  await button('Check again', choice('web')).click()
  await notSaved('web')
  assert.equal(writes.length, beforeDelete + 2)
  fail = 'delete-committed'
  await button('Retry', choice('web')).click()
  await text('channel: web · Saved')
  assert.equal(await box('web').isChecked(), false)
  assert.equal(writes.length, beforeDelete + 3)
  fail = 'committed'
  await box('alpha').click()
  await text('channel: alpha · Saved')
  fail = 'lost'
  await box('alpha').click()
  await notSaved('alpha')
  fail = 'lost'; failRead = true
  await button('Retry', modal).click()
  await button('Check again').waitFor()
  const count = writes.length
  await button('Check again').click()
  await notSaved('alpha')
  assert.equal(writes.length, count)
  hold = Promise.withResolvers()
  await box('zebra').click()
  await page.keyboard.press('Escape')
  await text('channel: zebra · Saving…')
  hold.resolve(); hold = null
  await text('channel: zebra · Saved')
  await edit()
  await box('web').waitFor()
  const previous = writes.length
  const original = property.options[2]
  original.value = 'renamed'
  fail = 404
  await box('web').click()
  await notSaved('renamed')
  assert.equal(await box('renamed').isChecked(), false)
  // Simulate out-of-band replacement with the same spelling but a different ID.
  property.options[2] = { ...original, id: randomUUID() }
  fail = 404
  await button('Retry', choice('renamed')).click()
  await text('channel: renamed · This label is unavailable. Choose another.')
  assert.equal(await box('renamed').isChecked(), false)
  assert.equal(writes.length, previous + 2)
  assert.ok(writes.slice(previous).every(([, path]) => path.endsWith('/' + original.id)))
  property.options.pop()
  doc.requirement_id = reqId
  fail = 404
  const before = reads.length
  await box('alpha').click()
  await modal.getByText(/Resource unavailable/).waitFor()
  assert(reads.slice(before).includes('/labels') && reads.slice(before).includes(`/documents/${docId}`))
  assert(!reads.slice(before).includes(`/documents/${docId}/labels`))
  const mark = reads.length
  await documentPage()
  doc.requirement_id = null; doc.archived_at = date
  await documentPage()
  assert(!reads.slice(mark).includes(`/documents/${docId}/labels`))
  doc.archived_at = null
  await documentPage(`?revision=${revision.id}`)
  await text('Edit labels in the current version’s reading view only.')
  assert.equal(await button('Edit labels').count(), 0)
  await page.goto(`${origin}/requirements/${reqId}`)
  await button('Manage requirement').click()
  await edit()
  await box('alpha').click()
  await text('channel: alpha · Saved')
  req.status = 'done'; fail = 422
  await box('zebra').click()
  await text('Labels are read-only for closed or archived requirements.', modal)
  assert.equal(bindings.requirements.size, 1)
  for (const [status, archived_at] of [['done', null], ['cancelled', null], ['done', date]]) {
    Object.assign(req, { status, archived_at })
    await page.goto(`${origin}/requirements/${reqId}`)
    await button('Manage requirement').click()
    await text('Labels are read-only for closed or archived requirements.')
    await uppercase(page.getByText('channel: alpha', { exact: true }), 'channel: alpha')
    assert.equal(await button('Edit labels').count(), 0)
  }
  req.archived_at = null
  req.status = 'in_progress'
  await page.goto(`${origin}/requirements/${reqId}`)
  await button('Manage requirement').click()
  await edit()
  async function switchSections() {
    await page.keyboard.press('Escape')
    await button('Status log').click()
    await button('Edit labels').waitFor({ state: 'hidden' })
    await button('Manage requirement').click()
    await edit()
    await box('alpha').and(page.locator('[aria-disabled=false]')).waitFor()
  }
  // Returning to Manage cannot discard a pending write, a late failure or an unknown result.
  const sectionWrites = writes.length
  hold = Promise.withResolvers()
  fail = 500
  const started = page.waitForRequest(r => r.method() === 'PUT')
  await box('zebra').click()
  await started
  await switchSections()
  assert.ok(await box('zebra').isDisabled())
  await box('zebra').press('Space')
  assert.equal(writes.length, sectionWrites + 1)
  hold.resolve(); hold = null
  await notSaved('zebra')
  assert.equal(await box('zebra').isChecked(), false)
  fail = 'lost'; failRead = true
  await button('Retry', choice('zebra')).click()
  await button('Check again').waitFor()
  await switchSections()
  assert.ok(await box('zebra').isDisabled())
  await button('Check again').click()
  await notSaved('zebra')
  assert.equal(writes.length, sectionWrites + 2)
  // Leave a write on the document in flight, then switch resources *without*
  // reloading the JS context. A late success must not appear on the requirement.
  await documentPage()
  await edit()
  hold = Promise.withResolvers()
  const pending = page.waitForRequest(r => r.method() === 'DELETE')
  await box('alpha').click()
  await pending
  await page.keyboard.press('Escape')
  await page.evaluate(id => {
    history.pushState({}, '', '/requirements/' + id)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, reqId)
  await button('Manage requirement').click()
  await text('channel: alpha')
  const refreshed = page.waitForResponse(r => r.url().endsWith(`/requirements/${reqId}/labels`))
  hold.resolve(); hold = null
  await refreshed
  await text('channel: alpha')
  assert.equal(await page.getByText(/alpha · Saved/).count(), 0)
  await edit()
  fail = 403
  await box('zebra').click()
  await modal.getByText(/Resource unavailable/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await button('Edit labels').count(), 0)
  const filters = [property.options[1].id, randomUUID(), property.options[0].id]
  const params = new URLSearchParams({ label_match: 'all', label_ids: filters.join(',') })
  await page.evaluate(ids => sessionStorage.setItem('rinto.planning.backlog.v1', 'match=all&label=' + ids.join('&label=')), filters)
  const paths = ['/', '/documents', '/facts', '/habits', '/skills', '/planning']
  for (const path of paths) {
    await page.goto(origin + path + (path === '/planning' ? '?tab=schedule' : '?' + params))
    const region = page.getByRole('region', { name: 'Label filter' })
    await button('Remove Unavailable label', region).waitFor()
    assert.match(await region.innerText(), /ZEBRA[\s\S]*ALPHA[\s\S]*Unavailable label/)
    await uppercase(region.locator('li span').first(), 'channel: zebra')
    assert.equal(await region.getByText('Unavailable label').evaluate(el => getComputedStyle(el).textTransform), 'none')
    assert.equal(await button('ALL', region).getAttribute('aria-pressed'), 'true')
    await button('Remove Unavailable label', region).click()
    await button('Remove Unavailable label', region).waitFor({ state: 'detached' })
    if (path !== '/planning') assert.equal(new URL(page.url()).searchParams.get('label_match'), 'all')
    for (const value of ['zebra', 'alpha']) await button('Remove channel: ' + value, region).click()
    await button('Add label', region).click()
    const select = button('Select key', region)
    await select.click()
    const menu = page.getByRole('menuitemradio', { name: 'channel' })
    await uppercase(menu.getByText('channel', { exact: true }), 'channel')
    await menu.click()
    await uppercase(select.getByText('channel', { exact: true }), 'channel')
    await button('Select value', region).click()
    const options = page.locator('[data-slot=popover-content] li button')
    await uppercase(options.first(), 'zebra')
    await uppercase(options.last(), 'alpha')
    await page.keyboard.press('Escape')
  }
  failCandidates = true
  await page.goto(origin + '/documents?' + params)
  await page.getByText('Candidate failure').waitFor()
  failCandidates = false
  await button('Retry').click()
  await button('Remove Unavailable label').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('label_ids'), filters.join(','))
  // An arbitrary property name can match the Select's internal empty token.
  property.name = '__select_empty__'
  for (const path of paths) {
    await page.goto(origin + path + (path === '/planning' ? '?tab=schedule' : ''))
    const region = page.getByRole('region', { name: 'Label filter' })
    await button('Add label', region).click()
    const select = button('Select key', region)
    await select.click()
    const item = page.getByRole('menuitemradio', { name: property.name, exact: true })
    assert.equal(await item.getAttribute('aria-checked'), 'false', path)
    await item.click()
    await uppercase(select.getByText(property.name, { exact: true }), property.name)
    await button('Select value', region).click()
    await button('zebra').click()
    await button('Remove __select_empty__: zebra', region).waitFor()
    if (path === '/documents' && process.env.RINTO268_SCREENSHOTS) await region.screenshot({
      path: join(process.env.RINTO268_SCREENSHOTS, 'selected-key.png'), animations: 'disabled',
    })
    const selectedId = property.options[0].id
    await page.waitForFunction(({ path, selectedId }) => path === '/planning'
      ? new URLSearchParams(sessionStorage.getItem('rinto.planning.backlog.v1')).get('label') === selectedId
      : new URL(location.href).searchParams.get('label_ids') === selectedId, { path, selectedId })
  }
  // Legal unbroken names and values must fit the actual scroll containers,
  // including feedback after the dialog closes and portalled filter options.
  property.name = 'w'.repeat(128)
  property.options[0].value = 'j'.repeat(256)
  const fits = async locator => assert.ok(await locator.evaluate(el => el.scrollWidth <= el.clientWidth))
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto(origin + '/requirements/' + reqId)
    if (width === 390) await button('Show context panel').click()
    await button('Manage requirement').click()
    await button('Edit labels').press('Enter')
    fail = 500
    await box(property.options[0].value).press('Space')
    await button('Retry', modal).waitFor()
    await fits(modal.locator('[data-slot=dialog-body]'))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.textContent === 'Edit labels')
    const labels = page.getByRole('region', { name: 'Labels', exact: true })
    await fits(labels)
    await text(property.name + ': ' + property.options[0].value + ' · Not saved', labels)
    await button('Retry', labels).waitFor()

    await page.goto(origin + '/documents')
    if (width === 390) await button('Show context panel').click()
    await button('Add label').click()
    await button('Select key').click()
    const item = page.getByRole('menuitemradio', { name: property.name })
    await fits(item)
    assert.ok(await item.evaluate(el => el.offsetWidth <= innerWidth))
    await item.click()
    await button('Select value').click()
    await fits(page.locator('[data-slot=popover-content] ul'))
  }
  // The same ID moved and changed value while the dialog was open.
  // Its old spelling now belongs to an unbound sibling, not the checked ID.
  property.name = 'platform'
  property.options[0].value = 'zebra'
  bindings.requirements.clear()
  await page.goto(origin + '/requirements/' + reqId)
  await button('Manage requirement').click()
  await edit()
  await box('zebra').and(page.locator('[aria-disabled=false]')).waitFor()
  const [a, b] = property.options
  property.name = 'channel'
  property.options = [{ ...b, position: 0, value: 'zebra' }, { ...a, position: 1, value: 'desktop' }]
  await box('zebra').click()
  await text('channel: desktop · Saved')
  await box('desktop').and(page.locator('[aria-disabled=false]')).waitFor()
  assert.equal(await modal.locator('legend').textContent(), 'channel')
  assert.deepEqual(await modal.locator('label span').allTextContents(), ['zebra', 'desktop'])
  assert.ok(await box('desktop').isChecked())
  assert.equal(await box('zebra').isChecked(), false)
  assert.deepEqual([...bindings.requirements], [a.id])
  property.options = [{ ...a, position: 0, value: 'zebra' }, { ...b, position: 1, value: 'desktop' }]
  await box('zebra').click()
  await box('zebra').and(page.locator(':checked')).waitFor()
  await text('channel: zebra · Saved')
  await text('channel: desktop · Saved')
  assert.ok(await box('desktop').isChecked())
  assert.deepEqual([...bindings.requirements], [a.id, b.id])
  await page.keyboard.press('Escape')
  // A failed DELETE can reveal a rename on read-back. Never offer to
  // delete "zebra" while that spelling now belongs to another ID.
  for (const failure of ['delete-kept', 'lost']) {
    property.name = 'platform'
    property.options = [{ ...a, value: 'zebra', position: 0 }, { ...b, value: 'alpha', position: 1 }]
    includeOther = failure === 'lost'
    bindings.documents = new Set([a.id])
    await documentPage()
    await edit()
    await box('zebra').and(page.locator('[aria-disabled=false]')).waitFor()
    assert.ok(await box('zebra').isChecked())
    const start = writes.length
    property.name = 'channel'
    property.options = [{ ...b, value: 'zebra', position: 0 }, { ...a, value: 'desktop', position: 1 }]
    const gate = Promise.withResolvers()
    directoryGate = gate
    const refreshing = page.waitForRequest(r => r.url().endsWith('/api/v1/labels'))
    fail = failure
    await box('zebra').click()
    await refreshing
    await box('zebra').waitFor({ state: 'detached' })
    assert.equal(await button('Retry', modal).count(), 0)
    assert.equal(writes.length, start + 1)
    if (failure === 'lost') {
      gate.resolve('error')
      await button('Check again', modal).waitFor()
      assert.equal(await button('Retry', modal).count(), 0)
      assert.ok(await box('mobile').isEnabled())
      assert.equal(await box('zebra').count(), 0)
      await page.keyboard.press('Escape')
      await button('Check again').waitFor()
      assert.equal(await button('Retry').count(), 0)
      await edit()
      await button('Check again', modal).click()
    } else gate.resolve()
    await notSaved('desktop')
    const group = modal.getByRole('group', { name: 'channel', exact: true })
    await uppercase(group.locator('legend'), 'channel')
    assert.deepEqual(await group.locator('label span').allTextContents(), ['zebra', 'desktop'])
    assert.ok(await box('desktop').isChecked())
    assert.equal(await box('zebra').isChecked(), false)
    assert.equal(await button('Retry', choice('zebra')).count(), 0)
    await search.fill('desktop')
    await notSaved('desktop')
    assert.equal(await modal.getByRole('checkbox').count(), 1)
    assert.equal(writes.length, start + 1)
    if (failure === 'delete-kept') await capture('recheck-search')
    await search.clear()
    if (failure === 'delete-kept') await capture('recheck-options')
    await button('Retry', choice('desktop')).click()
    await text('channel: desktop · Saved')
    assert.deepEqual(writes.slice(start).map(([method, path]) => [method, path]),
      Array(2).fill(['DELETE', `/documents/${docId}/labels/${a.id}`]))
    assert.equal(bindings.documents.size, 0)
    await page.keyboard.press('Escape')
  }
  includeOther = false
  // A directory refresh must update sibling errors, not just the ID that
  // triggered it. Feedback outside the visible choices is also actionable.
  for (const mode of ['filtered', 'closed', 'late']) {
    property.name = 'platform'
    property.options = [{ ...a, value: 'zebra', position: 0 }, { ...b, value: 'alpha', position: 1 }]
    bindings.documents = new Set([a.id, b.id])
    await documentPage()
    await edit()
    const start = writes.length
    const deletes = () => writes.slice(start).map(([method, path]) => {
      assert.equal(method, 'DELETE')
      return path.split('/').at(-1)
    })
    const delayed = Promise.withResolvers()
    if (mode === 'late') hold = delayed
    fail = 500
    const firstDelete = page.waitForRequest(r => r.method() === 'DELETE')
    await box('alpha').click()
    await firstDelete
    hold = null
    if (mode !== 'late') await notSaved('alpha')

    property.options = [{ ...b, value: 'zebra', position: 0 }, { ...a, value: 'alpha', position: 1 }]
    fail = 'delete-kept'
    const refreshed = page.waitForResponse(r => r.url().endsWith('/api/v1/labels'))
    await box('zebra').click()
    await refreshed
    await notSaved('alpha')
    if (mode === 'late') {
      assert.ok(await box('zebra').isDisabled())
      await text('platform: zebra · Saving…', modal)
      delayed.resolve()
    }
    await notSaved('zebra')
    assert.ok(await box('alpha').isChecked() && await box('zebra').isChecked())
    await search.fill('alpha')
    await notSaved('alpha')
    assert.equal(await modal.getByRole('checkbox').count(), 1)
    const hidden = 'platform: zebra · Not saved'
    await text(hidden, modal)
    assert.equal(await modal.getByText('platform: alpha · Not saved', { exact: true }).count(), 0)
    if (mode === 'filtered') await capture('both-filtered')
    let root = modal
    if (mode !== 'filtered') {
      await page.keyboard.press('Escape')
      root = page.getByRole('region', { name: 'Labels', exact: true })
      await text('platform: zebra, alpha', root)
      await text(hidden, root)
      await text('platform: alpha · Not saved', root)
      const feedback = root.locator('[aria-live=polite]')
      assert.deepEqual(await feedback.locator('span.uppercase').allTextContents(), ['platform: zebra', 'platform: alpha'])
      if (mode === 'closed' && process.env.RINTO268_SCREENSHOTS) await feedback.screenshot({
        path: join(process.env.RINTO268_SCREENSHOTS, 'both-closed.png'), animations: 'disabled',
      })
    }
    assert.deepEqual(deletes(), [b.id, a.id])
    const retryB = root.getByText(hidden, { exact: true }).locator('..')
    await button('Retry', retryB).click()
    await text('platform: zebra · Saved', root)
    assert.equal(await root.getByText('platform: alpha · Saved', { exact: true }).count(), 0)
    assert.deepEqual(deletes(), [b.id, a.id, b.id])
    assert.deepEqual([...bindings.documents], [a.id])
    if (mode === 'filtered') {
      await notSaved('alpha')
      assert.ok(await box('alpha').isChecked())
      await page.keyboard.press('Escape')
    }
  }
  // Even when A is unchanged, its read-back can reveal that B moved.
  property.options = [{ ...a, value: 'zebra', position: 0 }, { ...b, value: 'alpha', position: 1 }]
  bindings.documents = new Set([a.id, b.id])
  await documentPage()
  await edit()
  fail = 500
  await box('alpha').click()
  await notSaved('alpha')
  property.options[1].value = 'mobile'
  fail = 'delete-kept'
  await box('zebra').click()
  await notSaved('mobile')
  await page.keyboard.press('Escape')
  await text('platform: zebra, mobile')
  await text('platform: mobile · Not saved')
  // A failed first item must remain actionable without scrolling past 63 others.
  property.name = 'channel'
  property.options = Array.from({ length: 64 }, (_, position) => ({
    id: randomUUID(), property_id: id, position, value: 'item-' + position,
  }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(origin + '/requirements/' + reqId)
  await button('Show context panel').click()
  await button('Manage requirement').click()
  await button('Edit labels').press('Enter')
  const first = box('item-0')
  await first.and(page.locator('[aria-disabled=false]')).waitFor()
  assert.equal(await modal.getByRole('checkbox').count(), 64)
  const attempted = writes.length
  hold = Promise.withResolvers()
  fail = 500
  const put = page.waitForRequest(r => r.method() === 'PUT')
  await first.press('Space')
  await put
  assert.ok(await first.isDisabled())
  await page.keyboard.press('Space')
  assert.ok(await first.isChecked())
  hold.resolve(); hold = null
  const retry = button('Retry', modal)
  await retry.waitFor()
  assert.equal(writes.length, attempted + 1)
  assert.equal(await first.isChecked(), false)
  const body = await modal.locator('[data-slot=dialog-body]').boundingBox()
  for (const control of [first, retry, choice('item-0').getByRole('alert')]) {
    const rect = await control.boundingBox()
    assert.ok(rect.y >= body.y && rect.y + rect.height <= body.y + body.height)
  }
  assert.ok(await first.evaluate(el => el === document.activeElement))
  if (process.env.RINTO268_SCREENSHOTS) await page.screenshot({
    path: join(process.env.RINTO268_SCREENSHOTS, 'first-failure-390.png'), animations: 'disabled',
  })
  await page.keyboard.press('Tab')
  assert.ok(await retry.evaluate(el => el === document.activeElement))
  await page.keyboard.press('Enter')
  await text('channel: item-0 · Saved')
  assert.ok(await first.isChecked())
  assert.ok(await first.evaluate(el => el === document.activeElement))
  assert.deepEqual(writes.slice(attempted).map(([method, path]) => [method, path]),
    Array(2).fill(['PUT', `/requirements/${reqId}/labels/${property.options[0].id}`]))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.textContent === 'Edit labels')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => localStorage.setItem('pmo-locale', 'zh-CN'))
  await page.goto(origin + '/settings/profile')
  await page.getByRole('link', { name: '属性管理', exact: true }).click()
  await button('新建属性').click()
  await modal.getByText(/统一转换为小写保存/).waitFor()
  await modal.getByLabel('属性名').fill('草稿')
  const leave = page.waitForEvent('dialog')
  await page.evaluate(() => history.back())
  await (await leave).dismiss()
  await modal.getByLabel('属性名').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: sibling and in-flight retry metadata, renamed unbind recovery, unexpected DELETE status, section switching, concurrent catalogue edits, sentinel key, 64-item keyboard retry, raw payloads, CSS-only uppercase, property conflict, focus, ordered IDs, binding recovery, close, 404, document scope, requirement 422, navigation isolation, 403, filters, dirty back')
} catch (error) {
  console.error(errors, reads.slice(-12), (await page?.locator('body').innerText())?.slice(0, 1100))
  throw error
} finally {
  await browser?.close()
  await server.close()
}

// After pnpm build. Real browser and routes, disposable HTTP fixtures only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const id = randomUUID(), docId = randomUUID(), reqId = randomUUID(), date = '2026-12-01T00:00:00Z'
let property = { id, name: 'Platform', value_type: 'multi_select', lock_version: 1,
  options: ['Zebra', 'Alpha'].map((value, position) => ({ id: randomUUID(), property_id: id, value, position })) }
const catalogue = () => property.options.map(option => ({ ...option, name: property.name }))
const revision = { id: randomUUID(), title: 'Independent', document_id: docId, parent_id: null, inserted_at: date, blocks: [] }
const doc = { id: docId, requirement_id: null, kind: 'general', status: 'draft', archived_at: null, latest_revision: revision }
const req = { id: reqId, title: 'Launch', description: '', documents: [], child_count: 0, parent_id: null, status: 'executing',
  status_sequence: 1, priority: 2, stage: null, archived_at: null, inserted_at: date, updated_at: date,
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
  tracking: { kind: 'leaf', as_of: date, status_since: date, effective_minutes: 0, estimate: null } }
const bindings = { documents: new Set(), requirements: new Set() }
const errors = [], writes = [], reads = []
let fail, failRead, hold, browser, page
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
    if (path === '/properties' && method === 'POST') return send({ data: { ...property, id: randomUUID(), ...request.postDataJSON() } }, 201)
    if (path === `/properties/${id}` && method === 'GET') return reply(property)
    if (path === `/properties/${id}` && method === 'PATCH') {
      const patch = request.postDataJSON()
      if (patch.expected_lock_version !== property.lock_version) {
        return send({ error: 'property_version_conflict', details: { current: property } }, 409)
      }
      property = { ...property, name: patch.name ?? property.name, lock_version: property.lock_version + 1,
        options: patch.options?.map((item, position) => ({ id: randomUUID(), property_id: id, position, ...item })) ?? property.options }
      return reply(property)
    }
    if (path === '/labels') return send(catalogue())
    if (path.endsWith('/label-candidates')) return reply(catalogue())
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
      if (method === 'PUT') set.add(label)
      else if (method === 'DELETE') set.delete(label)
      else throw Error(method)
      if (error === 'committed') return route.abort()
      return method === 'DELETE' ? route.fulfill({ status: 204 }) : reply(catalogue().find(row => row.id === label))
    }
    return reply([])
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const box = name => modal.getByRole('checkbox', { name, exact: true })
  const edit = () => button('Edit labels').click()
  const text = (value, root = page) => root.getByText(value, { exact: true }).waitFor()
  const documentPage = async (suffix = '') => {
    await page.goto(`${origin}/documents/${docId}${suffix}`)
    await button('Expand document info').click()
  }
  await page.goto(`${origin}/settings/properties`)
  await button('New property').click()
  await modal.getByLabel('Property name').fill('Empty')
  await button('Add option').click()
  await button('Remove draft').click()
  await button('Save').click()
  await text('Saved “Empty”')
  assert.deepEqual(writes.at(-1), ['POST', '/properties', { name: 'Empty', options: [] }])
  const trigger = button('Edit', page.locator('article').filter({ hasText: 'Platform' }))
  await trigger.click()
  await modal.getByLabel('Property name').fill('My draft')
  assert.equal(await button('Remove draft').count(), 0)
  assert.equal(await modal.getByRole('button', { name: /delete|archive/i }).count(), 0)
  property = { ...property, name: 'Channel', lock_version: 2 }
  await button('Save').click()
  await text('Channel', modal)
  assert.equal(await modal.getByLabel('Property name').inputValue(), 'My draft')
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
  await modal.getByLabel('Option 3').fill('Third')
  await button('Save').click()
  await text('Saved “Channel”')
  assert.deepEqual(writes.at(-1)[2], { expected_lock_version: 2, options: [
    ...property.options.slice(0, 2).map(({ id, value }) => ({ id, value })), { value: 'Third' },
  ] })
  await documentPage()
  await edit()
  await box('Zebra').waitFor()
  assert.match(await modal.innerText(), /Zebra[\s\S]*Alpha/)
  assert(!reads.includes('/documents/label-candidates'))
  await box('Zebra').click()
  await text('Channel: Zebra · Saved')
  await box('Alpha').click()
  await text('Channel: Alpha · Saved')
  fail = 500
  await box('Zebra').click()
  await text('Channel: Zebra · Not saved')
  assert(await box('Zebra').isChecked() && await box('Alpha').isChecked())
  await button('Retry', modal).click()
  await text('Channel: Zebra · Saved')
  await box('Alpha').click()
  await button('Close', modal).last().click()
  await text('No labels')
  assert.equal(bindings.documents.size, 0)
  await edit()
  fail = 'committed'
  await box('Alpha').click()
  await text('Channel: Alpha · Saved')
  fail = 'lost'
  await box('Alpha').click()
  await text('Channel: Alpha · Not saved')
  fail = 'lost'; failRead = true
  await button('Retry', modal).click()
  await button('Check again').waitFor()
  const count = writes.length
  await button('Check again').click()
  await text('Channel: Alpha · Not saved')
  assert.equal(writes.length, count)
  hold = Promise.withResolvers()
  await box('Zebra').click()
  await page.keyboard.press('Escape')
  await text('Channel: Zebra · Saving…')
  hold.resolve(); hold = null
  await text('Channel: Zebra · Saved')
  await edit()
  await box('Third').waitFor()
  property.options.pop()
  fail = 404
  await box('Third').click()
  await text('Channel: Third · This label is unavailable. Choose another.')
  doc.requirement_id = reqId
  fail = 404
  const before = reads.length
  await box('Alpha').click()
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
  await box('Alpha').click()
  await text('Channel: Alpha · Saved')
  req.status = 'completed'; fail = 422
  await box('Zebra').click()
  await text('Labels are read-only for closed or archived requirements.', modal)
  assert.equal(bindings.requirements.size, 1)
  // Leave a write on the document in flight, then switch resources *without*
  // reloading the JS context. A late success must not appear on the requirement.
  req.status = 'executing'
  await documentPage()
  await edit()
  hold = Promise.withResolvers()
  const pending = page.waitForRequest(r => r.method() === 'DELETE')
  await box('Alpha').click()
  await pending
  await page.keyboard.press('Escape')
  await page.evaluate(id => {
    history.pushState({}, '', '/requirements/' + id)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, reqId)
  await button('Manage requirement').click()
  await text('Channel: Alpha')
  const refreshed = page.waitForResponse(r => r.url().endsWith(`/requirements/${reqId}/labels`))
  hold.resolve(); hold = null
  await refreshed
  await text('Channel: Alpha')
  assert.equal(await page.getByText(/Alpha · Saved/).count(), 0)
  await edit()
  fail = 403
  await box('Zebra').click()
  await modal.getByText(/Resource unavailable/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await button('Edit labels').count(), 0)
  const filters = [property.options[1].id, randomUUID(), property.options[0].id]
  const params = new URLSearchParams({ label_match: 'all', label_ids: filters.join(',') })
  await page.evaluate(ids => sessionStorage.setItem('rinto.planning.backlog.v1', 'match=all&label=' + ids.join('&label=')), filters)
  for (const path of ['/', '/documents', '/facts', '/habits', '/skills', '/planning']) {
    await page.goto(origin + path + (path === '/planning' ? '?tab=schedule' : '?' + params))
    const region = page.getByRole('region', { name: 'Label filter' })
    await button('Remove Unavailable label', region).waitFor()
    assert.match(await region.innerText(), /Zebra[\s\S]*Alpha[\s\S]*Unavailable label/)
    assert.equal(await button('ALL', region).getAttribute('aria-pressed'), 'true')
    await button('Remove Unavailable label', region).click()
    await button('Remove Unavailable label', region).waitFor({ state: 'detached' })
    if (path !== '/planning') assert.equal(new URL(page.url()).searchParams.get('label_match'), 'all')
  }
  await page.evaluate(() => localStorage.setItem('pmo-locale', 'zh-CN'))
  await page.goto(origin + '/settings/profile')
  await page.getByRole('link', { name: '属性管理', exact: true }).click()
  await button('新建属性').click()
  await modal.getByLabel('属性名').fill('草稿')
  const leave = page.waitForEvent('dialog')
  await page.evaluate(() => history.back())
  await (await leave).dismiss()
  await modal.getByLabel('属性名').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: property conflict, focus, ordered IDs, binding recovery, close, 404, document scope, requirement 422, navigation isolation, 403, filters, dirty back')
} catch (error) {
  console.error(errors, reads.slice(-12), (await page?.locator('body').innerText())?.slice(0, 1100))
  throw error
} finally {
  await browser?.close()
  await server.close()
}

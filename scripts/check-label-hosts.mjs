// pnpm build && node scripts/check-label-hosts.mjs
// Browser regressions for requirement Activity, knowledge management and ordinary history.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const date = '2026-12-30T12:00:00Z'
const [reqId, reqDoc, reqRev, native, attached, head, old] = [11, 12, 13, 14, 15, 16, 17].map(uuid)
const option = { id: uuid(100), property_id: uuid(101), name: 'Review', value: 'Selected', position: 0 }
const knowledge = {
  fact: { id: uuid(21), doc: uuid(22), revision: uuid(23), title: 'Rejected fact', selection: false },
  habit: { id: uuid(24), doc: uuid(25), revision: uuid(26), title: 'Rejected habit', selection: false },
}
const req = { id: reqId, title: 'Private requirement', description: '', documents: [], child_count: 0, parent_id: null, status: 'in_progress',
  status_sequence: 1, priority: 2, stage: null, archived_at: null, inserted_at: date, updated_at: date,
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining_task_count: 0, unestimated_task_count: 0 } },
  tracking: { kind: 'leaf', as_of: date, status_since: date, effective_minutes: 0, estimate: null } }
const blocks = title => [
  { block_id: uuid(201), role: 'title', position: 0, content: title },
  { block_id: uuid(202), role: 'body', position: 1, content: 'Private document body' },
]
const rev = (document_id, id) => ({ id, document_id, parent_id: id === head ? old : null, title: 'History title', inserted_at: date, blocks: blocks('History title') })
let resourceSelected = false, draftHold, resourceVerifyHold, omitLocation = false, browser
const fault = []
const calls = []

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => fault.push(error.message))
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'fixture', resourceLinkAllowedHosts: [] } }))
  await page.route('**/api/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url())
    const path = pathname.slice('/api/v1'.length), method = route.request().method()
    const reply = (data, status = 200) => route.fulfill({ json: { data }, status })
    const raw = (json, status = 200) => route.fulfill({ json, status })
    const reqPath = `/requirements/${reqId}`
    calls.push({ path, method, query: Object.fromEntries(searchParams) })
    if (path === '/labels') return raw([option])
    if (path === reqPath) {
      if (searchParams.get('page') !== 'content') return reply(req)
      return reply({ id: reqId, content_source: 'dedicated', body_revision_id: reqRev, content_document_id: reqDoc,
        document_revision_id: reqRev, inserted_at: date, next_cursor: null,
        fragments: blocks(req.title).map(({ content: text, ...chunk }) => ({ ...chunk, text, start_byte: 0, end_byte: Buffer.byteLength(text) })) })
    }
    if (path === `${reqPath}/labels`) {
      if (resourceVerifyHold) {
        const gate = resourceVerifyHold
        resourceVerifyHold = undefined
        gate.started.resolve()
        await gate.release.promise
        try { await reply([]) }
        catch (error) { if (!/closed|canceled/i.test(String(error))) throw error }
        finally { gate.ended.resolve() }
        return
      }
      return reply(resourceSelected ? [option] : [])
    }
    if (path === `${reqPath}/labels/${option.id}`) {
      const gate = draftHold
      if (gate) {
        draftHold = undefined
        gate.started.resolve()
        await gate.release.promise
        if (gate.status >= 400) return raw({ error: 'fixture_write_error' }, gate.status)
      }
      resourceSelected = method === 'PUT'
      return resourceSelected ? reply(option) : route.fulfill({ status: 204 })
    }
    if (path === '/knowledge-library') {
      const tab = searchParams.get('tab')
      const item = knowledge[tab]
      if (searchParams.get('projection') !== 'management') return raw({ error: 'not_found' }, 404)
      return raw({ tab, projection: 'management', detail: {
        type: tab, id: item.id, content_source: 'dedicated', title: item.title,
        current_revision_id: null, pending_revision_id: null, can_resubmit: true, archived_at: null,
        ...(tab === 'habit' ? { content_seq: 1 } : {}),
        ...(!omitLocation ? { content_document_id: item.doc } : {}),
      } })
    }
    for (const [kind, item] of Object.entries(knowledge)) {
      if (path === `/${kind}s/${item.id}/revisions/${item.revision}`) return reply({
        type: kind, id: item.id, revision_id: item.revision, content_source: 'dedicated', classification: 'rejected',
        archived_at: null, current_revision_id: null, pending_revision_id: null, reviewable: false, base_revision_id: null,
        content_document_id: item.doc, document_revision_id: item.revision, cases: [], blocks: blocks(item.title),
        ...(kind === 'habit' ? { content_seq: 1 } : {}),
      })
      if (path === `/documents/${item.doc}/labels`) return raw({ data: item.selection ? [option] : [], writable: true })
      if (path === `/documents/${item.doc}/labels/${option.id}`) {
        item.selection = method === 'PUT'
        return item.selection ? reply(option) : route.fulfill({ status: 204 })
      }
    }
    for (const id of [native, attached]) {
      const doc = `/documents/${id}`
      if (path === doc) return reply({ id, latest_revision: rev(id, head), kind: 'general', status: 'draft',
        scope: id === native ? 'native' : 'requirement', scope_binding_id: null, requirement_id: id === native ? null : reqId,
        archived_at: null, locked: id === native ? false : null, publish_mode: 'direct', category_id: null, pin: false })
      if (path === `${doc}/proposals`) return raw({ data: [], meta: { document_id: id, current_revision_id: head,
        scope: id === native ? 'native' : 'requirement', scope_binding_id: null, publish_mode: 'direct', proposal_count: 0, pending_count: 0 } })
      if (path === `${doc}/revisions`) return reply([rev(id, head), rev(id, old)])
      if (path === `${doc}/revisions/${old}`) return reply(rev(id, old))
      if (path === `${doc}/labels`) return raw({ data: [option], writable: true })
    }
    if (path === `/documents/${reqDoc}/labels`) return raw({ data: [], writable: true })
    return reply([])
  })

  const go = path => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const button = (name, container = page) => container.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const box = modal.getByRole('checkbox', { name: 'Selected', exact: true })
  const bodyLabels = page.getByRole('region', { name: 'Body document labels' })
  const resourceLabels = page.getByRole('region', { name: 'Resource labels' })
  const close = () => button('Close', modal).first().click()
  const editResource = () => button('Edit labels', resourceLabels).click()
  const reqWrites = () => calls.filter(call => call.method !== 'GET' && call.path.startsWith(`/requirements/${reqId}/labels/`))
  for (const stage of ['success', 'failure', 'verification']) {
    resourceSelected = false
    await go(`/requirements/${reqId}`)
    await button('Manage requirement').click()
    await editResource()
    const before = reqWrites().length
    const gate = { started: Promise.withResolvers(), release: Promise.withResolvers(), status: stage === 'success' ? 200 : stage === 'failure' ? 400 : 503 }
    draftHold = gate
    await box.check()
    await gate.started.promise
    const verify = { started: Promise.withResolvers(), release: Promise.withResolvers(), ended: Promise.withResolvers() }
    if (stage === 'verification') {
      resourceVerifyHold = verify
      gate.release.resolve()
      await verify.started.promise
    }
    await close()
    await button('Requirement body').click()
    await bodyLabels.getByText('No labels', { exact: true }).waitFor()
    if (stage === 'success') {
      // Re-enter while the transport is still running; show the actual unchecked
      // binding, but do not let another click send a second request.
      await button('Manage requirement').click()
      await editResource()
      await box.and(page.locator('[aria-disabled=true]:not(:checked)')).waitFor()
      await box.click({ force: true })
      assert.equal(reqWrites().length, before + 1)
    }
    if (stage === 'verification') {
      verify.release.resolve()
      await verify.ended.promise
    } else {
      const settled = page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/requirements/${reqId}/labels/${option.id}`))
      gate.release.resolve()
      await settled
    }
    if (stage !== 'success') { await button('Manage requirement').click(); await editResource() }
    await box.and(page.locator(stage === 'success' ? ':checked' : ':not(:checked)')).waitFor()
    assert.equal(await box.isChecked(), stage === 'success', 'show read membership, not old checkbox intent')
    await button('Check again', modal).click()
    await box.and(page.locator('[aria-disabled=false]')).waitFor()
    assert.equal(await box.isChecked(), stage === 'success')
    assert.equal(reqWrites().length, before + 1, 'no automatic retry')
    await close()
  }

  for (const [kind, item] of Object.entries(knowledge)) {
    const url = kind === 'fact' ? `/facts?fact=${item.id}` : `/habits/${item.id}?source=test`
    await go(url + `&revision=${item.revision}`)
    await bodyLabels.getByText(/Current labels for the entire manuscript/).waitFor()
    assert.equal(await button('Edit labels', bodyLabels).count(), 0)
    const before = calls.length
    await page.getByRole('navigation', { name: 'Record navigation' }).getByRole('link', { name: 'Manage', exact: true }).click()
    await page.getByText('There is no effective first version yet.').waitFor()
    await button('Edit labels', bodyLabels).click()
    await box.click()
    await box.and(page.locator('[aria-disabled=false]:checked')).waitFor()
    assert.equal(item.selection, true)
    await box.click()
    await box.and(page.locator('[aria-disabled=false]:not(:checked)')).waitFor()
    assert.equal(item.selection, false)
    await close()
    assert.deepEqual(calls.slice(before).filter(call => call.method !== 'GET').map(({ path, method }) => [path, method]),
      ['PUT', 'DELETE'].map(method => [`/documents/${item.doc}/labels/${option.id}`, method]))
    omitLocation = true
    await go(url + '&view=management')
    await bodyLabels.getByText(/Resource unavailable/).waitFor()
    assert.equal(await button('Edit labels', bodyLabels).count(), 0)
    omitLocation = false
  }

  for (const id of [native, attached]) {
    await go(`/documents/${id}?revision=${old}`)
    await page.getByText('Document info', { exact: true }).click()
    const labels = page.getByRole('region', { name: 'Labels', exact: true })
    await labels.getByText(/Current labels for the entire manuscript/).waitFor().catch(async error => {
      throw new Error(`History ${id}: ${await page.locator('body').innerText()} | ${fault.join('; ')}`, { cause: error })
    })
    await labels.getByText('Review: Selected').waitFor()
    assert.equal(await button('Edit labels', labels).count(), 0)
  }
  assert.deepEqual(fault, [])
  console.log('Label hosts: Activity recovery, zero-effective Fact/Habit, and native/attached document history passed in Chromium.')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}

// pnpm build && node scripts/check-cases.mjs
// Browser-level contract fixture only. No API beyond this disposable loopback server.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { pipeline } from 'node:stream'
import { createEntry } from '../infra/sandbox/web.mjs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve('dist')
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const id = uuid(19000017), rid = uuid(2), newRid = uuid(3), created = uuid(4)
const F = uuid(5), A = uuid(6), B = uuid(7), L = uuid(8), DF = uuid(9), DA = uuid(10), AF = uuid(15), AR = uuid(16)
const same = [{ block_id: uuid(11), content: 'Repeated\n\n' }, { block_id: uuid(12), content: 'Repeated' }]
const date = '2026-12-20T00:00:00Z'
const fixtureLabel = { id: L, property_id: uuid(500), name: 'Category', value: 'Test', position: 0 }
const legacyKnowledge = { type: 'fact', id: F, revision_id: A, status: 'confirmed', content_source: 'legacy', subject: 'Linked fact', statement: 'Linked fact full text', applies_to: null, evidence: null }
const dedicatedKnowledge = { type: 'fact', id: DF, revision_id: DA, status: 'confirmed', content_source: 'dedicated', title: 'Dedicated linked fact', markdown: 'Dedicated fact full text' }
const huge = '一🙂'.repeat(310_000) + '—END-OF-COMPLETE-CASE—'
const habits = [
  { id: uuid(60), subject: '', status: 'confirmed' },
  { id: uuid(61), subject: 'Same title', status: 'confirmed' },
  { id: uuid(62), subject: 'Same title', status: 'pending' },
  { id: uuid(63), subject: '  ', status: 'pending' },
  { id: uuid(64), subject: null, status: 'confirmed' },
]
const markReceipts = new Map()
let doc = { id, revision_id: rid, title: 'Document-backed case', pending_delete: false }
let impact = 'impact-1', exists = true, makeStale = true, denyComplete = false, failCaseRead = false, loseDelete = false
let factRace = false, pendingApprovalRelease
const collision = () => { impact = `after-${impact}` }
let labels = [fixtureLabel]
let blocks = same
const requests = []
const faults = []
const web = 'https://case-web.test'
const source = { channel: 'web' }
const factRevision = (r, state) => ({ id: r, state, subject: 'Linked fact', statement: `Fact revision ${r}`, evidence: null,
  applies_to: null, base_revision_id: r === B ? A : null, confirmed_at: r === A ? date : null,
  confirmed_by: null, proposed_at: date, proposed_via: source })
const meta = (r, state = r === B ? 'current_pending' : 'current_confirmed') => ({ revision_id: r, classification: state,
  current_revision_id: A, pending_revision_id: state === 'rejected' ? null : B, base_revision_id: r === B ? A : null,
  reviewable: state === 'current_pending', archived_at: null })
const exactDedicated = (idValue, rev, state, bodyText, { archived = false, currentId = A, pendingId = B, baseId = rev === B ? A : null, includeCases = false } = {}) => ({
  type: 'fact', id: idValue, content_source: 'dedicated', revision_id: rev, base_revision_id: baseId,
  classification: state, archived_at: archived ? date : null, proposed_at: date, proposed_by: null,
  blocks: [{ position: 0, role: 'title', block_id: uuid(80), content: 'Linked fact' }, { position: 1, role: 'body', block_id: uuid(81), content: bodyText }],
  ...(includeCases ? {
    current_revision_id: currentId, pending_revision_id: pendingId, reviewable: state === 'current_pending' && !archived,
    cases: exists ? [{ ...doc, markdown: 'Full linked case text — no extra request.' }] : [],
  } : {}),
})
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, web)
    const path = url.pathname
    const http = req.method
    const send = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    assert.equal(req.headers.authorization, 'Bearer isolated-fixture')
    const p = path.replace('/api/v1', '')
    const buffers = []
    for await (const data of req) buffers.push(data)
    const body = buffers.length ? JSON.parse(Buffer.concat(buffers)) : undefined
    requests.push({ http, p, q: Object.fromEntries(url.searchParams), body, markKey: req.headers['idempotency-key'] })
    if (p === '/labels') return send([fixtureLabel])
    if (p === '/cases/search' || p === '/cases') {
      if (http === 'POST') {
        assert.deepEqual(Object.keys(body).sort(), ['markdown', 'request_id', 'title'])
        assert.equal(body.markdown, 'Independent text🙂')
        assert.equal(body.title, 'New case')
        return send({ id: created, revision_id: rid, replayed: false }, 201)
      }
      if (url.searchParams.get('sort') === 'revision_desc') {
        return send({ items: exists ? [{ ...doc, updated_at: date }] : [], next_cursor: null,
          total: Number(exists) })
      }
      return send({ items: exists ? [doc] : [], next_cursor: null })
    }
    if (p === `/cases/${created}`) return send({ id: created, revision_id: rid, title: 'New case', pending_delete: false,
      markdown: 'Independent text🙂', labels: [], creator_id: null, inserted_at: date })
    if (p === '/knowledge-library') {
      const management = url.searchParams.get('projection') === 'management'
      const qid = url.searchParams.get('id')
      if (!qid) {
        if (management) return send({ tab: 'fact', projection: 'management', records: [], labels: [], next_cursor: null })
        return send({ tab: 'fact', records: [], labels: [] })
      }
      if (management) {
        return send({ tab: 'fact', projection: 'management', detail: { type: 'fact', id: qid, content_source: 'dedicated',
          title: 'Linked fact', current_revision_id: A, pending_revision_id: B, archived_at: null, can_resubmit: false }, labels: [] })
      }
      return send({ tab: 'fact', detail: { type: 'fact', id: qid, revision_id: A, content_source: 'dedicated', title: 'Linked fact',
        applies_to: null, reference: null }, labels: [], changes: [] })
    }
    if (p === `/facts/${AF}/revisions/${AR}`) {
      const includeCases = url.searchParams.get('include_cases') === 'true'
      return send({ data: exactDedicated(AF, AR, 'historical_confirmed', 'Archived fact text', { archived: true, currentId: AR, pendingId: null, baseId: null, includeCases }) })
    }
    if (p.startsWith(`/facts/${F}/revisions/`) && p.endsWith('/approval')) {
      const rev = p.split('/')[4]
      if (factRace && rev === B) return send({ type: 'fact', id: F, revision_id: B, base_revision_id: uuid(99), can_confirm: true, can_reject: true })
      if (pendingApprovalRelease && rev === B) await pendingApprovalRelease.promise
      return send({ type: 'fact', id: F, revision_id: rev, base_revision_id: rev === B ? A : null, can_confirm: rev === B, can_reject: rev === B })
    }
    if (p.startsWith(`/facts/${F}/revisions/`)) {
      const rev = p.split('/')[4]
      if (p.endsWith('/annotations')) return send({ data: [] })
      const includeCases = url.searchParams.get('include_cases') === 'true'
      if (rev === uuid(99)) return send({ data: exactDedicated(F, rev, 'historical_confirmed', 'Superseded base') })
      assert([A, B].includes(rev))
      return send({ data: exactDedicated(F, rev, rev === B ? 'current_pending' : 'current_confirmed', `Fact revision ${rev}`, { includeCases }) })
    }
    if (p === `/cases/${id}/revisions`) return send({ items: [{ id: rid, revision_id: rid, parent_id: null, creator_id: null, inserted_at: date }], next_cursor: null })
    if (p === `/cases/${id}/revisions/${rid}`) return send({ id, revision_id: rid, title: 'Original case', blocks: same })
    if (p === `/cases/${id}/labels/${L}` && http === 'DELETE') { labels = []; collision(); return send({ id, changed: true }) }
    if (p === `/cases/${id}/labels/${L}` && http === 'PUT') { labels = [fixtureLabel]; collision(); return send({ id, changed: true }) }
    if (p === `/cases/${id}/labels`) return send({ data: labels })
    if (p === `/cases/${id}/deletion-impact`) {
      if (!exists) return send({ error: 'not_found' }, 404)
      if (denyComplete) return send({ error: 'case_impact_incomplete' }, 503)
      const peer = { id: F, subject: 'Only pending example', status: 'pending' }
      if (url.searchParams.has('cursor')) {
        const group = url.searchParams.get('group')
        assert(['facts', 'habits'].includes(group))
        assert.deepEqual(Object.fromEntries(url.searchParams), { group, cursor: `${group}-next`, expected_impact: impact })
        return send({ id, group, impact_version: impact, items: group === 'facts' ? [peer] : habits.slice(2), next_cursor: null })
      }
      return send({ ...doc, revision_count: 2, impact_version: impact, counts: { facts: 2, habits: habits.length, labels: labels.length },
        groups: { facts: { items: [{ id: uuid(9), subject: 'First detail', status: 'confirmed' }], next_cursor: 'facts-next' },
          habits: { items: habits.slice(0, 2), next_cursor: 'habits-next' }, labels: { items: labels, next_cursor: null } } })
    }
    if (p === `/cases/${id}/pending-delete`) {
      const key = req.headers['idempotency-key']
      if (!key || !/^[\da-f-]{36}$/i.test(key)) return send({ error: 'validation_error' }, 422)
      const desired = http === 'PUT'
      const prior = markReceipts.get(key)
      if (prior) return prior.desired === desired ? send({ id, changed: prior.changed, replayed: true }) :
        send({ error: 'idempotency_conflict' }, 409)
      const changed = doc.pending_delete !== desired
      markReceipts.set(key, { desired, changed })
      if (changed) { doc = { ...doc, pending_delete: desired }; collision() }
      return send({ id, changed, replayed: false })
    }
    if (p === `/cases/${id}`) {
      if (!exists) return send({ error: 'not_found' }, 404)
      if (http === 'DELETE') {
        assert.deepEqual(Object.fromEntries(url.searchParams), { expected_impact: impact })
        assert.equal(body, undefined)
        if (makeStale) { makeStale = false; collision(); return send({ error: 'case_impact_changed' }, 409) }
        exists = false
        // Model an intermediary that lost the commit acknowledgement. Dropping the raw
        // pooled connection instead can make Chromium transparently retry idempotent HTTP.
        if (loseDelete) return send({ error: 'acknowledgement_lost' }, 503)
        return res.writeHead(204).end()
      }
      if (http === 'PATCH') {
        assert.deepEqual(body, { base_revision_id: rid, block_ops: [{ op: 'update', block_id: uuid(12), content: 'Second only 🙂' }] })
        doc = { ...doc, revision_id: newRid }
        blocks = [same[0], { ...same[1], content: 'Second only 🙂' }]; collision()
        return send({ id, revision_id: newRid, changed: true })
      }
      if (url.searchParams.get('scope') === 'content') return send({ ...doc, blocks })
      if (failCaseRead) return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":')
      return send({ ...doc, creator_id: null, inserted_at: date, labels, facts: [dedicatedKnowledge, legacyKnowledge], markdown: doc.revision_id === rid ?
        `[another case](rinto://case/${created})\n\n![remote](https://case.invalid/image.png)\n\n\`\`\`html\n<img src="https://case.invalid/html.png">\n\`\`\`\n\n${huge}` : blocks.map(b => b.content).join('') })
    }
    return send({ data: [] })
  } catch (err) {
    faults.push(err)
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end('{"error":"fixture_failure"}')
  }
})

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

let browser, entry, ingress
try {
  const apiPort = await listen(server)
  entry = await createEntry({ WEB_ORIGIN: web, S3_ORIGIN: 'https://case-store.test', S3_BUCKET: 'private', TRUSTED_PROXY_IPS: '127.0.0.1' },
    'API_TOKEN=isolated-fixture', root, async name => ({ hostname: '127.0.0.1', port: name === 'api' ? apiPort : 1, host: name }))
  const entryPort = await listen(entry)
  // Simulate the trusted TLS ingress on loopback; use the real Sandbox router and proxy beneath it.
  let origin
  ingress = createServer((req, res) => {
    const headers = { ...req.headers, host: new URL(web).host }
    if (headers.origin === origin) headers.origin = web
    const out = request({ hostname: '127.0.0.1', port: entryPort, method: req.method, path: req.url, headers, agent: false }, reply => {
      res.writeHead(reply.statusCode, reply.headers)
      pipeline(reply, res, () => {})
    })
    out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
    res.on('close', () => out.destroy())
    req.pipe(out)
  })
  origin = `http://127.0.0.1:${await listen(ingress)}`
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('rinto-pmo-locale', 'en-US'))
  const page = await context.newPage()
  const remote = []
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.setDefaultTimeout(12_000)
  await page.route('https://case.invalid/**', route => { remote.push(route.request().url()); return route.abort() })
  const go = path => page.goto(origin + path)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const text = (name, root = page) => root.getByText(name, { exact: typeof name === 'string' }).first().waitFor()
  const modal = page.getByRole('dialog')
  const deletes = () => requests.filter(r => r.p === `/cases/${id}` && r.http === 'DELETE')
  assert.equal((await go('/cases')).status(), 200)
  await page.getByRole('link', { name: doc.title }).waitFor()
  assert.equal((await page.reload()).status(), 200)
  await page.getByRole('link', { name: doc.title }).waitFor()
  await page.getByLabel('Search title and text').fill('substring_%')
  await page.getByLabel('Deletion mark').selectOption('false')
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/cases/search'),
    button('Apply filters').click(),
  ])
  const detailPath = `/cases/${id}`
  const start = performance.now()
  const complete = page.waitForResponse(response => new URL(response.url()).pathname === `/api/v1${detailPath}`)
  assert.equal((await go(detailPath)).status(), 200)
  assert.equal(await (await complete).finished(), null)
  const transferred = performance.now()
  await page.waitForFunction(expected => document.querySelector('main')?.textContent.includes(expected), huge)
  console.log(`Single paragraph: ${Buffer.byteLength(huge)} bytes, complete HTTP in ${Math.round(transferred - start)} ms, exact DOM in ${Math.round(performance.now() - start)} ms`)
  assert.equal((await page.reload()).status(), 200)
  await page.waitForFunction(expected => document.querySelector('main')?.textContent.includes(expected), huge)
  assert(requests.some(r => r.p === '/cases/search' && r.q.q === 'substring_%' && r.q.pending_delete === 'false'))
  assert.equal(await page.getByRole('link', { name: 'another case' }).getAttribute('href'), `/cases/${created}`)
  assert.deepEqual(remote, [])
  assert(!requests.some(r => r.p === `/cases/${created}` || r.p.startsWith('/references/')))
  await page.getByText('Dedicated linked fact', { exact: true }).click()
  await text('Dedicated fact full text')
  assert.equal(await page.getByRole('link', { name: 'Open knowledge revision' }).first().getAttribute('href'), `/facts?fact=${DF}&revision=${DA}`)
  await page.getByText('Linked fact', { exact: true }).click()
  await text('Linked fact full text')
  await button('Correct case').click()
  await modal.getByLabel('Text block 1').waitFor()
  await modal.getByLabel('Text block 1').fill('')
  await modal.getByLabel('Text block 2').fill('')
  assert(await button('Save correction', modal).isDisabled())
  await modal.getByLabel('Text block 1').fill('Repeated\n\n')
  await modal.getByLabel('Text block 2').fill('Second only 🙂')
  await button('Save correction', modal).click()
  await text(/Second only 🙂/)
  await page.getByRole('link', { name: 'Revision history' }).click()
  await page.getByRole('link', { name: rid }).click()
  await page.getByRole('heading', { name: 'Original case' }).waitFor()
  await page.getByRole('link', { name: 'Current case' }).click()

  await button('Unbind').click()
  await button('Choose label').click()
  await button('Category: Test', modal).click()
  await button('Unbind').waitFor()
  assert(requests.some(r => r.p === `/cases/${id}/labels/${L}` && r.http === 'PUT'))

  async function checkImpact(pending) {
    await text(pending ? 'Marked pending deletion' : 'Not marked pending deletion', modal)
    const habitGroup = modal.getByRole('heading', { name: `Habits (${habits.length})` }).locator('..')
    const entries = habitGroup.getByRole('listitem')
    assert.equal(await entries.count(), habits.length)
    for (const [index, row] of habits.entries()) {
      const label = row.subject?.trim() || 'No title'
      const status = row.status === 'pending' ? ' · Pending, not effective' : ''
      assert.equal((await entries.nth(index).textContent()).trim(), `${label} · ${row.id}${status}`)
    }
  }

  denyComplete = true
  await button('Review deletion impact').click()
  await text(/Could not read the complete result/, modal)
  assert.equal(await button('I reviewed the impact — continue', modal).count(), 0)
  await button('Cancel', modal).click()
  denyComplete = false
  await button('Review deletion impact').click()
  await text(/Only pending example/, modal)
  await checkImpact(false)
  await button('I reviewed the impact — continue', modal).click()
  await checkImpact(false)
  assert.equal(deletes().length, 0)
  const suffix = modal.getByLabel('Enter the last 8 characters of this case ID')
  await suffix.fill('00000000')
  assert(await button('Permanently delete', modal).isDisabled())
  await suffix.fill(` ${id.slice(-8)} `)
  assert.equal(deletes().length, 0)
  await button('Permanently delete', modal).click()
  await text('Impact changed. Review it again from step one.', modal)
  await button('I reviewed the impact — continue', modal).waitFor()
  assert.equal(await suffix.count(), 0)
  assert.equal(deletes().length, 1)
  await button('Cancel', modal).click()
  assert.equal(deletes().length, 1)

  const markPath = `${detailPath}/pending-delete`
  async function replay(method, key) {
    return page.evaluate(async ({ method, path, key }) => {
      const response = await fetch(path, { method, headers: { Authorization: 'Bearer isolated-fixture', 'Idempotency-Key': key } })
      return { status: response.status, body: await response.json() }
    }, { method, path: `/api/v1${markPath}`, key })
  }
  async function mark(written, next, method) {
    await button(written).click()
    await button(next).waitFor()
    const initial = requests.findLast(r => r.p === markPath && r.http === method)
    const unchanged = impact
    assert.equal((await replay(method, initial.markKey)).body.replayed, true)
    assert.equal(impact, unchanged)
    assert.equal((await replay(method === 'PUT' ? 'DELETE' : 'PUT', initial.markKey)).status, 409)
    assert.equal(doc.pending_delete, method === 'PUT')
  }
  await mark('Mark pending deletion', 'Clear pending deletion', 'PUT')
  await mark('Clear pending deletion', 'Mark pending deletion', 'DELETE')
  await mark('Mark pending deletion', 'Clear pending deletion', 'PUT')
  await button('Review deletion impact').click()
  await checkImpact(true)
  await button('I reviewed the impact — continue', modal).click()
  await checkImpact(true)
  assert.equal(await suffix.count(), 0)
  assert.equal(deletes().length, 1)
  await button('Permanently delete', modal).click()
  await text('The case was permanently deleted.')
  assert.equal(deletes().length, 2)

  exists = true
  loseDelete = true
  await go(`/cases/${id}`)
  await button('Review deletion impact').click()
  await button('I reviewed the impact — continue', modal).click()
  await button('Permanently delete', modal).click()
  await text(/does not establish that this request deleted it/)
  assert.equal(deletes().length, 3)
  exists = true
  loseDelete = false

  failCaseRead = true
  const beforeBad = requests.length
  await go(`/cases/${id}`)
  await text(/Could not read the complete result/)
  assert.equal(await button('Correct case').count(), 0)
  assert(!requests.slice(beforeBad).some(r => r.q.scope))
  failCaseRead = false

  await go('/cases')
  await button('Register a case').click()
  await modal.getByLabel('Title').fill('New case')
  assert(await button('Register', modal).isDisabled())
  await modal.getByLabel('Markdown body').fill('Independent text🙂')
  await button('Register', modal).click()
  await page.getByRole('heading', { name: 'New case' }).waitFor()

  const beforeKnowledge = requests.length
  factRace = true
  await go(`/facts?fact=${F}&review=${B}`)
  await text(/knowledge reads no longer agree/i)
  assert.equal(await page.getByText('Linked cases', { exact: true }).count(), 0)
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)
  factRace = false
  await page.getByRole('button', { name: /Read again|Reload/ }).click()
  await text('Linked cases')
  await page.getByText(doc.title, { exact: false }).first().click()
  await text('Full linked case text — no extra request.')
  assert(requests.slice(beforeKnowledge).some(r => r.p === `/facts/${F}/revisions/${B}` && r.q.include_cases === 'true'))
  assert(requests.slice(beforeKnowledge).some(r => r.p === `/facts/${F}/revisions/${A}` && !r.q.include_cases))
  assert(!requests.slice(beforeKnowledge).some(r => r.p.startsWith('/cases/')))

  let release
  pendingApprovalRelease = { promise: new Promise(resolve => { release = resolve }) }
  const bRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(`/revisions/${B}/approval`))
  await go(`/facts?fact=${F}&review=${B}`)
  await bRequest
  await page.getByRole('link', { name: 'Current content', exact: true }).first().click()
  await text(`Fact revision ${A}`)
  release()
  pendingApprovalRelease = undefined
  await text('Linked cases')
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)

  await go(`/facts?fact=${AF}&revision=${AR}`)
  await text('Archived fact text')
  await text('Linked cases')
  assert.equal(await page.locator('[data-action-id="fact.confirm"]').count(), 0)
  assert.deepEqual(faults, [])
  assert.deepEqual(remote, [])
  assert.deepEqual(pageErrors, [])
  console.log('PASS: Case Web via Sandbox entry, single paragraph >2 MiB, Path D mixed rows, Markdown isolation, edit/history, labels, mark replay, deletion impact, include_cases=true races & archived read-only')
} finally {
  await browser?.close()
  for (const listener of [ingress, entry, server]) if (listener?.listening) {
    listener.closeAllConnections()
    await new Promise(resolve => listener.close(resolve))
  }
}

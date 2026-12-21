// pnpm build && node scripts/check-cases.mjs
// Browser-level contract fixture only. No API beyond this disposable loopback server.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve('dist')
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const id = uuid(19000017), rid = uuid(2), newRid = uuid(3), created = uuid(4)
const F = uuid(5), A = uuid(6), B = uuid(7), L = uuid(8)
const same = [{ block_id: uuid(11), content: 'Repeated\n\n' }, { block_id: uuid(12), content: 'Repeated' }]
const date = '2026-12-20T00:00:00Z'
const fixtureLabel = { id: L, property_id: uuid(500), name: 'Category', value: 'Test', position: 0 }
const knowledge = { type: 'fact', id: F, revision_id: A, status: 'confirmed', subject: 'Linked fact', statement: 'Linked fact full text', applies_to: null, evidence: null }
const huge = `${'一🙂'.repeat(1550)}\n\n`.repeat(200) + '—END-OF-COMPLETE-CASE—'
let doc = { id, revision_id: rid, title: 'Document-backed case', pending_delete: false }
let impact = 'impact-1', exists = true, makeStale = true, denyComplete = false, failCaseRead = false, loseDelete = false
let factRace = false, pendingApprovalRelease
const collision = () => { impact = `after-${impact}` }
let labels = [fixtureLabel]
let blocks = same
const requests = []
const faults = []
let origin
const source = { channel: 'web' }
const factRevision = (r, state) => ({ id: r, state, subject: 'Linked fact', statement: `Fact revision ${r}`, evidence: null,
  applies_to: null, base_revision_id: r === B ? A : null, confirmed_at: r === A ? date : null,
  confirmed_by: null, proposed_at: date, proposed_via: source })
const meta = (r, state = r === B ? 'current_pending' : 'current_confirmed') => ({ revision_id: r, classification: state,
  current_revision_id: A, pending_revision_id: state === 'rejected' ? null : B, base_revision_id: r === B ? A : null,
  reviewable: state === 'current_pending', archived_at: null })
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin)
    const path = url.pathname
    const http = req.method
    const send = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    if (!path.startsWith('/api/')) {
      if (path === '/config.json') return send({ apiToken: 'isolated-fixture', resourceLinkAllowedHosts: [] })
      const name = path.includes('.') ? resolve(root, '.' + path) : resolve(root, 'index.html')
      assert(name.startsWith(root + '/'))
      const type = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }[name.split('.').at(-1)]
      return res.writeHead(200, { 'Content-Type': type ?? 'application/octet-stream' }).end(await readFile(name))
    }
    assert.equal(req.headers.authorization, 'Bearer isolated-fixture')
    const p = path.replace('/api/v1', '')
    const buffers = []
    for await (const data of req) buffers.push(data)
    const body = buffers.length ? JSON.parse(Buffer.concat(buffers)) : undefined
    requests.push({ http, p, q: Object.fromEntries(url.searchParams), body })
    if (p === '/labels') return send([fixtureLabel])
    if (p === '/cases/search' || p === '/cases') {
      if (http === 'POST') {
        assert.deepEqual(Object.keys(body).sort(), ['markdown', 'request_id', 'title'])
        assert.equal(body.markdown, 'Independent text🙂')
        assert.equal(body.title, 'New case')
        return send({ id: created, revision_id: rid, replayed: false }, 201)
      }
      return send({ items: exists ? [doc] : [], next_cursor: null })
    }
    if (p === `/cases/${created}`) return send({ id: created, revision_id: rid, title: 'New case', pending_delete: false,
      markdown: 'Independent text🙂', labels: [], creator_id: null, inserted_at: date })
    if (p === '/knowledge-library') {
      if (!url.searchParams.has('id')) return send({ tab: 'fact', records: [], labels: [] })
      const rev = url.searchParams.get('revision_id') ?? A
      assert([A, B].includes(rev))
      return send({ tab: 'fact', detail: { id: F, subject: 'Linked fact', current_revision_id: A, archived_at: null, current: factRevision(A, 'current'),
        pending: [factRevision(B, 'pending')], history: [], registered_via: source }, labels: [], changes: [], selected_revision: meta(rev),
        cases: exists ? [{ ...doc, markdown: 'Full linked case text — no extra request.' }] : [] })
    }
    if (p.startsWith(`/facts/${F}/revisions/`) && p.endsWith('/approval')) {
      const rev = p.split('/')[4]
      if (factRace && rev === B) return send({ ...factRevision(B, 'rejected'), ...meta(B, 'rejected'), fact_id: F,
        proposed_by: null, reviewed_by: null, reviewed_at: null, snapshot_backfilled: false })
      if (pendingApprovalRelease && rev === B) await pendingApprovalRelease.promise
      return send({ ...factRevision(rev, rev === B ? 'pending' : 'current'), ...meta(rev), fact_id: F,
        proposed_by: null, reviewed_by: null, reviewed_at: null, snapshot_backfilled: false })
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
      const nil = { items: [], next_cursor: null }
      if (url.searchParams.has('cursor')) {
        assert.deepEqual(Object.fromEntries(url.searchParams), { group: 'facts', cursor: 'next', expected_impact: impact })
        return send({ id, group: 'facts', impact_version: impact, items: [peer], next_cursor: null })
      }
      return send({ ...doc, revision_count: 2, impact_version: impact, counts: { facts: 2, habits: 0, labels: labels.length },
        groups: { facts: { items: [{ id: uuid(9), subject: 'First detail', status: 'confirmed' }], next_cursor: 'next' }, habits: nil,
          labels: { items: labels, next_cursor: null } } })
    }
    if (p === `/cases/${id}/pending-delete`) {
      assert.match(req.headers['idempotency-key'], /^[\da-f-]{36}$/)
      doc = { ...doc, pending_delete: http === 'PUT' }; collision()
      return send({ id, changed: true, replayed: false })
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
      return send({ ...doc, creator_id: null, inserted_at: date, labels, facts: [knowledge], markdown: doc.revision_id === rid ?
        `[another case](rinto://case/${created})\n\n![remote](https://case.invalid/image.png)\n\n\`\`\`html\n<img src="https://case.invalid/html.png">\n\`\`\`\n\n${huge}` : blocks.map(b => b.content).join('') })
    }
    return send({ data: [] })
  } catch (err) {
    faults.push(err)
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end('{"error":"fixture_failure"}')
  }
})

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
origin = `http://127.0.0.1:${server.address().port}`
let browser
try {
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
  await go('/cases')
  await page.getByRole('link', { name: doc.title }).waitFor()
  await page.getByLabel('Search title and text').fill('substring_%')
  await page.getByLabel('Deletion mark').selectOption('false')
  await button('Apply filters').click()
  await page.getByRole('link', { name: doc.title }).click()
  try {
    await page.waitForFunction(() => document.querySelector('main')?.textContent.includes('—END-OF-COMPLETE-CASE—'))
  } catch (err) {
    console.error({ path: page.url(), faults, pageErrors, requests: requests.slice(-8), text: (await page.locator('main').textContent())?.slice(0, 900) })
    throw err
  }
  assert(requests.some(r => r.p === '/cases/search' && r.q.q === 'substring_%' && r.q.pending_delete === 'false'))
  assert.equal(await page.getByRole('link', { name: 'another case' }).getAttribute('href'), `/cases/${created}`)
  assert.deepEqual(remote, [])
  assert(!requests.some(r => r.p === `/cases/${created}` || r.p.startsWith('/references/')))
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

  denyComplete = true
  await button('Review deletion impact').click()
  await text(/Could not read the complete result/, modal)
  assert.equal(await button('I reviewed the impact — continue', modal).count(), 0)
  await button('Cancel', modal).click()
  denyComplete = false
  await button('Review deletion impact').click()
  await text(/Only pending example/, modal)
  await button('I reviewed the impact — continue', modal).click()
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

  await button('Mark pending deletion').click()
  await button('Clear pending deletion').waitFor()
  await button('Review deletion impact').click()
  await button('I reviewed the impact — continue', modal).click()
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
  assert.equal(await button('Confirm this revision').count(), 0)
  factRace = false
  await page.getByRole('button', { name: /Reload/ }).click()
  await text('Linked cases')
  await page.getByText(doc.title, { exact: false }).first().click()
  await text('Full linked case text — no extra request.')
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
  assert.equal(await button('Confirm this revision').count(), 0)
  assert.deepEqual(faults, [])
  assert.deepEqual(remote, [])
  assert.deepEqual(pageErrors, [])
  console.log('PASS: Case Web contract, >2 MiB, Markdown isolation, edit/history, labels, deletion, fixed-version races')
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}

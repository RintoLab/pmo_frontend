// Run after pnpm build. This browser regression uses only a loopback HTTP fixture.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve('dist')
const time = '2026-11-29T06:40:00.000Z'
const source = { channel: 'mcp', topic_id: 'actual-topic' }
const label = { id: 'verification', name: 'topic', value: 'verification' }
const habit = { id: 'h1', body: 'Preserve verification evidence', content_seq: 7, reference: 'SCENE-42',
  registered_at: time, registered_via: source, archived_at: time, archived_by: 'agent-record', confirmed_at: null, confirmed_by: null, skills: [] }
const skill = { id: 's1', name: 'Evidence review', artifact_ref: 'sha256:fixture-id', body: 'Review the exact evidence', content_seq: 7,
  approved: false, approved_at: null, approved_by: null, recorded_at: time, recorded_via: source,
  sources: [{ habit_id: 'h1', content_seq: 7, latest_content_seq: 7, fully_covered: true, review_needed: false }] }
const unverified = { ...skill, id: 'legacy', name: 'Legacy artifact', body: null }
const revision = (id, base = null, state = 'pending') => ({ id, base_revision_id: base, state,
  statement: `Statement ${id}`, evidence: `https://example.test/${id}`, proposed_at: time, proposed_via: source,
  confirmed_at: ['current', 'historical'].includes(state) ? time : null, confirmed_by: null })
const fact = (id, subject, current, pending) => ({ id, subject, applies_to: '0.8.5', registered_via: source,
  current_revision_id: current?.id ?? null, current, pending, history: [], archived_at: null, archived_by: null })
const first = fact('first', 'First registration example', null, [revision('F')])
const parallel = fact('parallel', 'Parallel correction example', revision('A', null, 'current'), [revision('B', 'A'), revision('C', 'A')])
parallel.history.push(revision('H', null, 'historical'))
const archived = { ...fact('archived', 'Archived fact with no current', null, []), archived_at: time, history: [revision('D', null, 'stale')] }
const binding = new Set([habit.id, first.id, parallel.id, archived.id])
const records = { habit: [habit], fact: [first, parallel, archived], skill: [skill, unverified] }
const requests = []
const posts = []
const unexpected = []
let origin
let rejectHabit = true
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin)
    const path = url.pathname
    const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (!path.startsWith('/api/')) {
      if (path === '/config.json') return send(200, { apiToken: 'fixture', resourceLinkAllowedHosts: [] })
      const name = path.includes('.') ? resolve(root, '.' + path) : resolve(root, 'index.html')
      assert(name.startsWith(root + '/'))
      const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
      return res.writeHead(200, { 'content-type': types[name.split('.').at(-1)] }).end(await readFile(name))
    }
    assert.equal(req.headers.authorization, 'Bearer fixture')
    requests.push(`${req.method} ${path}${url.search}`)
    if (req.method === 'POST') {
      const buffers = []
      for await (const data of req) buffers.push(data)
      const body = JSON.parse(Buffer.concat(buffers))
      const m = /^\/api\/v1\/(habit|fact|skill)s\/([^/]+)\/confirm$/.exec(path)
      assert(m, 'Only review may write')
      const [, tab, id] = m
      assert.equal(req.headers['x-rinto-approval-signature'], undefined)
      assert.equal(req.headers.cookie, undefined)
      posts.push([tab, id, body])
      const record = records[tab].find(record => record.id === id)
      if (tab === 'habit' && rejectHabit) {
        rejectHabit = false
        return send(401, { error: 'unauthorized' })
      }
      if (tab === 'fact') {
        const candidate = record.pending.find(rev => rev.id === body.revision_id)
        if (record.current_revision_id !== body.expected_current_revision_id || !candidate) return send(409, { error: 'fact_revision_conflict' })
        if (record.current) record.history.push({ ...record.current, state: 'historical' })
        record.history.push(...record.pending.filter(rev => rev !== candidate).map(rev => ({ ...rev, state: 'stale' })))
        record.current = { ...candidate, state: 'current', confirmed_at: time }
        record.current_revision_id = candidate.id
        record.pending = []
        return send(200, { fact_id: id, current_revision_id: candidate.id, status: 'confirmed' })
      }
      if (record.content_seq !== body.expected_content_seq) return send(409, { error: 'knowledge_content_conflict' })
      const already = Boolean(record.approved || record.confirmed_at)
      if (tab === 'habit') record.confirmed_at = time
      else Object.assign(record, { approved: true, approved_at: time })
      return send(200, { [tab === 'habit' ? 'id' : 'skill_id']: id, content_seq: record.content_seq,
        status: already ? 'already_confirmed' : 'confirmed' })
    }
    if (path === '/api/v1/knowledge-library') {
      const { tab, id, label_id, confirmed, archived } = Object.fromEntries(url.searchParams)
      assert(tab in records)
      assert([...url.searchParams.keys()].every(key => ['tab', 'id', 'label_id', 'confirmed', 'archived'].includes(key)))
      if (id) {
        const detail = records[tab].find(record => record.id === id)
        if (!detail) return send(404, { error: 'not_found' })
        return send(200, { tab, detail, labels: binding.has(id) ? [label] : [], changes: [] })
      }
      if (label_id && label_id !== label.id) return send(422, { error: 'validation_error' })
      return send(200, { tab, labels: [label], records: records[tab].filter(record => (
        (!label_id || binding.has(record.id)) &&
        (!confirmed || confirmed === String(Boolean(record.current_revision_id ?? record.confirmed_at))) &&
        (!archived || archived === String(Boolean(record.archived_at)))
      )) })
    }
    if (path === '/api/v1/projects/sandbox') return send(200, { data: { id: 'p1', slug: 'sandbox', name: 'Sandbox' } })
    if (path === '/api/v1/projects/p1/facts') return send(200, [parallel])
    if (path === '/api/v1/projects/p1/facts/search') {
      const q = url.searchParams.get('q')
      if (q === 'index') return send(503, { error: 'fact_index_updating' })
      if (q === 'offline') return send(503, { error: 'ai_unavailable' })
      const match = { fact_id: parallel.id, revision_id: parallel.current.id }
      return send(200, q === 'Parallel' ? [{ ...match, subject: parallel.subject, statement: parallel.current.statement, evidence: match }] : [])
    }
    if (/^\/api\/v1\/(habits|skills|facts|labels|projects\/[^/]+\/facts)(\/|$)/.test(path)) {
      throw new Error(`Unexpected legacy knowledge route: ${path}`)
    }
    return send(200, { data: [] }) // Other shell data is not part of the fixture.
  } catch (error) {
    unexpected.push(error)
    res.writeHead(500).end()
  }
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
origin = `http://127.0.0.1:${server.address().port}`
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const desktop = { width: 1280, height: 900 }
  const page = await browser.newPage({ locale: 'en-US', viewport: desktop })
  const other = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } })
  for (const tab of [page, other]) tab.setDefaultTimeout(7000)
  const main = tab => tab.getByRole('main')
  const library = tab => tab.getByRole('navigation', { name: 'Knowledge library', exact: true })
  const panel = tab => tab.getByRole('complementary', { name: 'Context panel' })
  const confirm = (tab, kind) => tab.locator(`[data-action-id="${kind}.confirm"]`)
  const checkText = (scope, text) => scope.getByText(text, { exact: true }).first().waitFor()
  const capture = async (tab, name) => {
    if (process.env.WORKBENCH_SCREENSHOTS) await tab.screenshot({ path: resolve(process.env.WORKBENCH_SCREENSHOTS, `${name}.png`), animations: 'disabled' })
  }
  const pick = async (tab, control, name) => {
    const field = panel(tab).getByRole('button', { name: control, exact: true })
    await field.press('Enter')
    await tab.getByRole('menuitemradio', { name, exact: true }).focus()
    await tab.keyboard.press('Enter')
    await field.and(tab.locator(':focus')).waitFor()
  }
  const saved = async (tab, text = 'This version was confirmed.') => checkText(tab.getByRole('contentinfo'), text)

  for (const route of ['/projects', '/projects/obsolete?tab=settings', '/projects/obsolete/unknown']) {
    await page.goto(origin + route)
    await page.waitForURL(url => url.pathname === '/')
  }
  await page.goto(`${origin}/projects/obsolete/documents/doc-fixture?block=test`)
  await page.waitForURL(url => url.pathname === '/documents/doc-fixture' && url.searchParams.get('block') === 'test')
  await page.goto(`${origin}/projects/obsolete/requirements/req-fixture`)
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('requirement') === 'req-fixture')
  await page.goto(`${origin}/habits?archived=true`)
  await checkText(main(page), habit.body)
  assert.deepEqual(await library(page).getByRole('link').allTextContents(), ['Habits', 'Facts', 'Skills'])
  await pick(page, 'Filter by label', 'topic=verification')
  await checkText(main(page), habit.body)
  await main(page).getByRole('link', { name: /Preserve verification evidence/ }).click()
  await checkText(main(page), 'SCENE-42')
  await checkText(main(page), 'Version 7')
  await checkText(main(page), 'The habit will stay archived and outside the temporary skill after confirmation.')
  await confirm(page, 'habit').click()
  await checkText(main(page), 'HTTP 401 · unauthorized')
  await checkText(main(page), 'Pending confirmation')
  assert.equal(await page.getByText('This version was confirmed.', { exact: true }).count(), 0)
  await confirm(page, 'habit').click()
  await saved(page)
  await checkText(main(page), 'Confirmed')
  await checkText(main(page), 'Archived')
  assert.deepEqual(posts.slice(0, 2), Array(2).fill(['habit', 'h1', { expected_content_seq: 7 }]))
  await main(page).getByRole('link', { name: 'Back to list' }).click()
  assert.equal(new URL(page.url()).searchParams.get('label_id'), label.id)

  await library(page).getByRole('link', { name: 'Facts' }).click()
  await main(page).getByRole('heading', { name: 'Facts', exact: true }).waitFor()
  await checkText(main(page), first.subject)
  await pick(page, 'Archive status', 'Archived')
  await checkText(main(page), archived.subject)
  await pick(page, 'Filter by label', 'topic=verification')
  await checkText(main(page), archived.subject)
  assert.equal(await main(page).getByText(first.subject, { exact: true }).count(), 0)
  await capture(page, 'knowledge-fact-filters')
  await page.setViewportSize({ width: 390, height: 844 })
  const chip = main(page).getByRole('button', { name: /^Clear label filter/ })
  await chip.press('Enter')
  assert.equal(await main(page).getByRole('region', { name: 'Facts', exact: true }).evaluate(el => el === document.activeElement), true)
  await page.setViewportSize(desktop)
  await pick(page, 'Archive status', 'All')
  await pick(page, 'Confirmation status', 'Confirmed')
  await checkText(main(page), parallel.subject)
  assert.equal(await main(page).getByText(first.subject, { exact: true }).count(), 0)
  await checkText(main(page), 'Correction pending')
  await pick(page, 'Confirmation status', 'Not confirmed')
  await main(page).getByRole('link', { name: /First registration example/ }).click()
  await confirm(page, 'fact').click()
  await saved(page)
  assert.deepEqual(posts.at(-1), ['fact', first.id, { revision_id: 'F', expected_current_revision_id: null }])

  await other.goto(`${origin}/projects/missing?tab=facts&fact=parallel&evidence=H`)
  await other.locator('details[open]').getByRole('link', { name: 'https://example.test/H' }).waitFor()
  const candidatePicker = other.getByLabel('Candidate revision to compare')
  await candidatePicker.press('Enter')
  await other.getByRole('menuitemradio', { name: /^C/ }).focus()
  await other.keyboard.press('Enter')
  await checkText(main(other), 'Statement C')
  const currentBox = await main(other).getByText('Statement A', { exact: true }).first().boundingBox()
  const candidateBox = await main(other).getByText('Statement C', { exact: true }).first().boundingBox()
  assert(currentBox && candidateBox && candidateBox.y >= currentBox.y + currentBox.height)
  await page.goto(`${origin}/facts?project_id=wrong&fact=parallel&evidence=B`)
  await checkText(main(page), 'Statement B')
  await confirm(page, 'fact').click()
  await saved(page)
  await confirm(other, 'fact').click()
  await checkText(main(other), 'The current statement changed. Compare the revisions again.')
  assert(await confirm(other, 'fact').isDisabled())
  await checkText(main(other), 'Statement C')
  await capture(other, 'knowledge-fact-conflict-mobile')
  await main(other).getByRole('button', { name: 'Reload and compare' }).click()
  await checkText(main(other), 'Statement B')
  await checkText(main(other), 'Base revision changed')
  assert.deepEqual(posts.slice(-2), [['fact', 'parallel', { revision_id: 'B', expected_current_revision_id: 'A' }],
    ['fact', 'parallel', { revision_id: 'C', expected_current_revision_id: 'A' }]])
  assert.equal(await main(other).getByRole('button', { name: 'Archive this fact' }).count(), 0)
  assert(requests.some(path => path === 'GET /api/v1/knowledge-library?tab=fact&id=parallel'))
  assert(!requests.some(path => path.includes('/projects/missing')))
  await page.goto(`${origin}/facts?label_id=invalid`)
  await checkText(main(page), 'HTTP 422 · validation_error')
  await pick(page, 'Filter by label', 'All')
  await checkText(main(page), archived.subject)

  await page.goto(`${origin}/facts?project=sandbox&facts=search&factQuery=Parallel`)
  await page.getByRole('link', { name: 'View matched evidence' }).click()
  await checkText(main(page), 'Statement B')
  await main(page).getByRole('link', { name: 'Back to list' }).click()
  for (const [query, result] of [['none', 'No facts matched your search'], ['index', 'Search index is updating'], ['offline', 'Search service is temporarily unavailable']]) {
    await page.getByLabel('Question to look up').fill(query)
    await page.locator('form button[type="submit"]').click()
    await checkText(main(page), result)
  }

  await page.goto(`${origin}/skills/legacy`)
  await main(page).getByText(/This legacy artifact is unverified/).waitFor()
  assert.equal(await confirm(page, 'skill').count(), 0)
  await page.goto(`${origin}/skills/s1`)
  await checkText(main(page), skill.body)
  await other.goto(`${origin}/skills/s1`)
  await checkText(main(other), skill.body)
  skill.content_seq = 8
  skill.body = 'Review the revised evidence'
  await confirm(other, 'skill').click()
  await main(other).getByRole('button', { name: 'Reload record', exact: true }).waitFor()
  assert(await confirm(other, 'skill').isDisabled())
  await checkText(main(other), 'Version 7')
  await page.reload()
  await checkText(main(page), skill.body)
  await capture(page, 'knowledge-skill-pending')
  await main(other).getByRole('button', { name: 'Reload record', exact: true }).click()
  await checkText(main(other), 'Version 8')
  await confirm(page, 'skill').click()
  await saved(page)
  await confirm(other, 'skill').click()
  await saved(other, 'This version was already confirmed.')
  assert.deepEqual(posts.slice(-3).map(([, , body]) => body.expected_content_seq), [7, 8, 8])
  await main(page).getByRole('link', { name: /h1/ }).click()
  await checkText(main(page), 'SCENE-42')

  const toggle = other.getByRole('button', { name: 'Context panel', exact: true })
  await toggle.press('Enter')
  await library(other).getByRole('link', { name: 'Habits', exact: true }).press('Enter')
  await panel(other).waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await main(other).evaluate(el => el.scrollWidth), await main(other).evaluate(el => el.clientWidth))
  assert.deepEqual(unexpected, [])
  console.log('PASS: navigation, filters, bookmarks, revision comparison, approval authorization/replay/conflict, mobile keyboard')
} finally {
  await browser?.close()
  await new Promise(done => server.close(done))
}

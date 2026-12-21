// Run after pnpm build. This browser regression uses only a loopback HTTP fixture.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve('dist')
const versions = new Map(["A","B","F","H","J","D","E","A-prime","base","candidate","other","older","archived-habit","another","missing"].map((name, index) => [name, `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]))
const vid = name => versions.get(name)
const versionName = id => [...versions].find(([, v]) => v === id)?.[0] ?? id
const time = '2026-11-29T06:40:00.000Z'
const source = { channel: 'mcp', topic_id: 'actual-topic' }
const label = { property_id: '00000000-0000-7000-8000-000000000010', position: 0, id: '11111111-1111-4111-8111-111111111111', name: 'topic', value: 'verification' }
const habit = { id: 'h1', body: 'Preserve verification evidence', content_seq: 7, reference: 'SCENE-42',
  registered_at: time, registered_via: source, archived_at: time, archived_by: 'agent-record', confirmed_at: null, confirmed_by: null, skills: [] }
const skill = { id: 's1', name: 'Evidence review', artifact_ref: 'sha256:fixture-id', body: 'Review the exact evidence', content_seq: 7,
  approved: false, approved_at: null, approved_by: null, recorded_at: time, recorded_via: source,
  sources: [{ habit_id: 'h1', content_seq: 7, latest_content_seq: 7, fully_covered: true, review_needed: false }] }
const revision = (id, base = null, state = 'pending') => ({ id, base_revision_id: base, state,
  subject: `Topic ${versionName(id)}`, applies_to: '0.8.5', statement: `Statement ${versionName(id)}`,
  evidence: `https://example.test/${versionName(id)}`, proposed_at: time, proposed_via: source,
  confirmed_at: ['current', 'historical'].includes(state) ? time : null, confirmed_by: null })
const fact = (id, subject, current, pending) => ({ id, subject, applies_to: '0.8.5', registered_via: source,
  current_revision_id: current?.id ?? null, current, pending, history: [], archived_at: null, archived_by: null })
const first = fact('first', 'First registration example', null, [revision(vid('F'))])
const parallel = fact('parallel', 'Parallel correction example', revision(vid('A'), null, 'current'), [revision(vid('B'), vid('A'))])
Object.assign(parallel.pending[0], { proposed_at: '2026-11-29T06:40:00.000300Z' })
parallel.history.push(
  { ...revision(vid('H'), null, 'historical'), proposed_at: '2026-11-29T06:39:00.000000Z' },
  { ...revision(vid('J'), vid('A'), 'rejected'), proposed_at: '2026-11-29T06:40:00.000100Z' },
)
const latest = revision(vid('A-prime'), vid('A'))
// These are occurrence snapshots from two deliveries. Open the newer notification first.
const notice = rev => ({ fact_id: parallel.id, revision_id: rev, current_revision_id: vid('A'), pending_revision_id: rev })
const noticePath = ({ fact_id, revision_id }) => `/facts?${new URLSearchParams({ fact: fact_id, review: revision_id })}`
const classifications = { current: 'current_confirmed', pending: 'current_pending', historical: 'historical_confirmed', stale: 'superseded', rejected: 'rejected' }
const archived = { ...fact('archived', 'Archived fact with no current', null, []), archived_at: time, history: [revision(vid('D'), null, 'stale')] }
const habitVersion = (id, content_seq, state, base = null, extra = {}) => ({
  ...revision(id, base, state), revision_id: id, body: 'Preserve the reasoning behind the decision.',
  content_seq, classification: classifications[state], subject: '', evidence: null, applies_to: null, ...extra,
})
const hBase = habitVersion(vid('base'), 2, 'current', null, { evidence: 'Original guidance', proposed_at: '2026-11-29T06:40:00.000000Z' })
const hCandidate = habitVersion(vid('candidate'), 4, 'pending', vid('base'), { evidence: 'Updated guidance', applies_to: 'Desktop only', proposed_at: '2026-11-29T06:40:00.000300Z' })
const activeHabit = { ...habit, id: 'h2', archived_at: null, body: hBase.body, reference: 'RECORD-LEVEL-ONLY',
  current_revision_id: vid('base'), pending_revision_id: vid('candidate'), revisions: [hCandidate,
    habitVersion(vid('other'), 3, 'rejected', vid('base'), { proposed_at: '2026-11-29T06:40:00.000100Z' }), hBase,
    habitVersion(vid('older'), 1, 'historical', null, { proposed_at: '2026-11-29T06:39:00.000000Z' })] }
Object.assign(habit, { current_revision_id: null, pending_revision_id: null, revisions: [habitVersion(vid('archived-habit'), 7, 'stale')] })
const secondLabel = { property_id: '00000000-0000-7000-8000-000000000011', position: 0, id: '22222222-2222-4222-8222-222222222222', name: 'area', value: 'review' }
const unknownLabelId = '33333333-3333-4333-8333-333333333333'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const bothHabit = { ...habit, id: 'both', body: 'Rule with both labels' }
const binding = new Set([habit.id, bothHabit.id, first.id, archived.id])
const secondBinding = new Set([activeHabit.id, bothHabit.id, parallel.id, archived.id])
const records = { habit: [habit, activeHabit, bothHabit], fact: [first, parallel, archived], skill: [skill] }
const requests = []
const posts = []
const explorationKeys = new Set()
const explorationPosts = []
const unexpected = []
let origin
let explorationResponseLost = true
let refuseHabit = true
let inconsistentArchive = false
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
      const exploration = /^\/api\/v1\/(habit|fact)s\/([^/]+)\/exploration-requests$/.exec(path)
      if (exploration) {
        assert.deepEqual(Object.keys(body).sort(), ['guidance', 'request_id', 'target_actor_id'])
        assert.match(body.request_id, /^[a-f0-9-]{36}$/)
        assert.equal(body.target_actor_id, 'enabled-agent')
        explorationPosts.push([exploration[1], exploration[2], body])
        explorationKeys.add(body.request_id)
        if (explorationResponseLost) {
          explorationResponseLost = false
          return send(503, { error: 'unavailable' })
        }
        return send(200, { status: 'submitted', receipt_id: 'exploration-receipt' })
      }
      const habitDecision = /^\/api\/v1\/habits\/([^/]+)\/revisions\/([^/]+)\/(confirm|reject)$/.exec(path)
      if (habitDecision) {
        const [, id, rid, action] = habitDecision
        const record = records.habit.find(r => r.id === id)
        posts.push(['habit', id, rid, body, action])
        assert.equal(id, activeHabit.id)
        assert.equal(record.pending_revision_id, rid)
        if (refuseHabit) {
          refuseHabit = false
          return send(401, { error: 'unauthorized' })
        }
        const response = { habit_id: id, revision_id: rid }
        const target = record.revisions.find(r => r.revision_id === rid)
        record.pending_revision_id = null
        if (action === 'reject') {
          assert.deepEqual(body, {})
          Object.assign(target, { classification: 'rejected', state: 'rejected' })
          return send(200, { ...response, status: 'rejected' })
        }
        assert.deepEqual(body, { expected_current_revision_id: record.current_revision_id })
        const old = record.revisions.find(r => r.revision_id === record.current_revision_id)
        Object.assign(old, { classification: 'historical_confirmed', state: 'historical' })
        Object.assign(target, { classification: 'current_confirmed', state: 'current', confirmed_at: time })
        record.current_revision_id = rid
        return send(200, { ...response, status: 'confirmed', current_revision_id: rid })
      }
      const m = /^\/api\/v1\/(fact|skill)s\/([^/]+)\/(confirm|reject)$/.exec(path)
      assert(m, 'Only the specified review and exploration actions may write')
      const [, tab, id, action] = m
      assert.equal(req.headers['x-rinto-approval-signature'], undefined)
      assert.equal(req.headers.cookie, undefined)
      posts.push([tab, id, body, ...(action === 'confirm' ? [] : [action])])
      const record = records[tab].find(record => record.id === id)
      if (tab === 'fact') {
        const candidate = record.pending[0]
        if (candidate?.id !== body.revision_id || (action === 'confirm' && record.current_revision_id !== body.expected_current_revision_id)) {
          return send(409, { error: 'fact_revision_conflict' })
        }
        const target = { fact_id: id, revision_id: candidate.id }
        record.pending = []
        if (action === 'reject') {
          record.history.push({ ...candidate, state: 'rejected' })
          return send(200, { ...target, current_revision_id: record.current_revision_id, status: 'rejected' })
        }
        if (record.current) record.history.push({ ...record.current, state: 'historical' })
        record.current = { ...candidate, state: 'current', confirmed_at: time }
        record.current_revision_id = candidate.id
        return send(200, { ...target, current_revision_id: candidate.id, status: 'confirmed' })
      }
      if (record.content_seq !== body.expected_content_seq) return send(409, { error: 'knowledge_content_conflict' })
      const already = record.approved
      Object.assign(record, { approved: true, approved_at: time })
      return send(200, { skill_id: id, content_seq: record.content_seq, status: already ? 'already_confirmed' : 'confirmed' })
    }
    if (path === '/api/v1/actors') return send(200, { data: [
      { id: 'enabled-agent', name: 'Researcher', source: 'multica', enabled: true },
      { id: 'disabled-agent', name: 'Disabled', source: 'multica', enabled: false },
      { id: 'human', name: 'Human', source: 'human', enabled: true },
    ] })
    const approval = /^\/api\/v1\/(facts|habits)\/([^/]+)\/revisions\/([^/]+)\/approval$/.exec(path)
    if (approval) {
      const [, type, id, revId] = approval
      assert.equal(req.method, 'GET')
      const record = records[type === 'facts' ? 'fact' : 'habit'].find(f => f.id === id)
      const target = type === 'facts'
        ? record && [record.current, ...record.pending, ...record.history].find(rev => rev?.id === revId)
        : record?.revisions.find(rev => rev.revision_id === revId)
      if (!target) return send(404, { error: 'not_found' })
      return send(200, { ...target, [type === 'facts' ? 'fact_id' : 'habit_id']: id, revision_id: revId,
        current_revision_id: record.current_revision_id, pending_revision_id: record.pending?.[0]?.id ?? record.pending_revision_id ?? null,
        classification: classifications[target.state], archived_at: inconsistentArchive ? null : record.archived_at, reviewable: target.state === 'pending',
        proposed_by: null, reviewed_by: null, reviewed_at: target.confirmed_at, snapshot_backfilled: false })
    }
    if (path === '/api/v1/knowledge-library') {
      const { tab, id, label_id, label_ids, label_match, confirmed, archived, revision_id } = Object.fromEntries(url.searchParams)
      assert(tab in records)
      assert([...url.searchParams.keys()].every(key => ['tab', 'id', 'label_id', 'label_ids', 'label_match', 'confirmed', 'archived', 'revision_id'].includes(key)))
      if (id) {
        const detail = tab === 'skill' && id === 'malformed-skill'
          ? { ...skill, id, body: null }
          : records[tab].find(record => record.id === id)
        if (!detail) return send(404, { error: 'not_found' })
        const shell = { tab, detail, labels: binding.has(id) ? [label] : [], changes: [] }
        if (tab === 'skill') return send(200, shell)
        const revisions = tab === 'fact' ? [detail.current, ...detail.pending, ...detail.history] : detail.revisions
        const selected = revision_id ?? (detail.archived_at ? null : detail.current_revision_id)
        const row = revisions.find(r => r && r.id === selected)
        if (revision_id && !row) return send(404, { error: 'not_found' })
        return send(200, { ...shell, selected_revision: row ? {
          revision_id: row.id, classification: classifications[row.state], current_revision_id: detail.current_revision_id,
          pending_revision_id: detail.pending?.[0]?.id ?? detail.pending_revision_id ?? null,
          base_revision_id: row.base_revision_id, archived_at: detail.archived_at, reviewable: row.state === 'pending',
        } : null })
      }
      const ids = label_ids?.split(',') ?? (label_id === undefined ? [] : [label_id])
      if ((label_id !== undefined && label_ids !== undefined) ||
          (label_match !== undefined && !['any', 'all'].includes(label_match)) ||
          ids.length > 50 || !ids.every(id => id.length === 36 && uuid.test(id))) {
        return send(422, { error: 'validation_error' })
      }
      const bindings = new Map([[label.id, binding], [secondLabel.id, secondBinding]])
      return send(200, { tab, labels: [label, secondLabel], records: records[tab].filter(record => (
        (!ids.length || ids[label_match === 'all' ? 'every' : 'some'](id => bindings.get(id.toLowerCase())?.has(record.id))) &&
        (!confirmed || confirmed === String(Boolean(record.current_revision_id ?? record.confirmed_at))) &&
        (!archived || archived === String(Boolean(record.archived_at)))
      )) })
    }
    if (/^\/api\/v1\/(habits|skills|facts|labels|projects\/sandbox|projects\/[^/]+\/facts)(\/|$)/.test(path)) {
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
  const toggleFor = tab => tab.getByRole('button', { name: /^(Show|Hide) context panel$/ })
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
  const labelFilter = tab => panel(tab).getByRole('region', { name: 'Label filter' })
  const addLabel = async (tab, { name, value }) => {
    await labelFilter(tab).getByRole('button', { name: 'Add label' }).press('Enter')
    await pick(tab, 'Select key', name)
    await labelFilter(tab).getByRole('button', { name: 'Select value' }).press('Enter')
    await tab.getByRole('button', { name: value, exact: true }).press('Enter')
  }
  const panelChip = (tab, caption) => labelFilter(tab).getByRole('listitem').filter({ hasText: caption })
  const resultChips = tab => main(tab).getByRole('button', { name: /^Clear label filter/ })
  const appearance = chip => chip.evaluate(el => {
    const { backgroundColor, color } = getComputedStyle(el)
    const caption = el.querySelector('span')
    return { caption: caption.textContent, transform: getComputedStyle(caption).textTransform, backgroundColor, color }
  })
  const removeLabel = (tab, caption) => labelFilter(tab).getByRole('button', { name: `Remove ${caption}`, exact: true }).press('Enter')
  const saved = async (tab, text = 'This version was confirmed.') => checkText(tab.getByRole('contentinfo'), text)

  for (const route of ['/projects', '/projects/obsolete?tab=settings', '/projects/obsolete/unknown']) {
    await page.goto(origin + route)
    await page.waitForURL(url => url.pathname === '/')
  }
  for (const [path, title, both] of [['/habits', 'Habits', bothHabit.body], ['/facts', 'Facts', archived.subject]]) {
    const rows = main(page).getByRole('region', { name: title, exact: true }).getByRole('link')
    const pair = `${label.id},${secondLabel.id}`
    for (const [search, count] of [['', 3], [`?label_id=${secondLabel.id}`, 2], [`?label_ids=${pair}`, 3], [`?label_ids=${pair}&label_match=all`, 1]]) {
      await page.goto(origin + path + search)
      await rows.first().waitFor()
      await page.reload()
      await rows.first().waitFor()
      assert.equal(await rows.count(), count, path + search)
      await checkText(main(page), both)
    }
    const habitTab = path === '/habits'
    const mixed = `${label.id},${unknownLabelId}`
    for (const [ids, mode, status, expected] of [
      [unknownLabelId, 'any', 200, []],
      [mixed, 'any', 200, [habitTab ? habit.body : first.subject, both]],
      [mixed, 'all', 200, []],
      [`${label.id},invalid`, 'any', 422, []],
    ]) {
      const search = new URLSearchParams({ label_ids: ids, label_match: mode })
      const [response] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/knowledge-library'),
        page.goto(`${origin}${path}?${search}`),
      ])
      assert.equal(response.status(), status, `${path}?${search}`)
      if (status === 422) await checkText(main(page), 'HTTP 422 · validation_error')
      else if (!expected.length) await checkText(main(page), habitTab ? 'No habits match these filters' : 'No matching facts')
      else for (const caption of expected) await checkText(rows, caption)
      assert.equal(await rows.count(), expected.length)
    }
    await page.goto(origin + path)
    for (const status of ['Confirmation status', 'Archive status']) {
      await checkText(panel(page).getByRole('button', { name: status }), 'All')
    }
    await checkText(labelFilter(page), 'No label restriction')
    const expectRows = async count => {
      await rows.nth(count - 1).waitFor()
      await rows.nth(count).waitFor({ state: 'hidden' })
      await checkText(main(page), both)
      assert.equal(await rows.count(), count, `${path} label interaction`)
    }
    await addLabel(page, label)
    await expectRows(2)
    await addLabel(page, secondLabel)
    await labelFilter(page).getByRole('button', { name: 'ANY', pressed: true }).waitFor()
    await expectRows(3)
    await labelFilter(page).getByRole('button', { name: 'ALL' }).press('Enter')
    await labelFilter(page).getByRole('button', { name: 'ALL', pressed: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('label_match'), 'all')
    await expectRows(1)
    await capture(page, `${title.toLowerCase()}-multilabel-desktop`)
    await removeLabel(page, 'topic: verification')
    await expectRows(2)
    assert.equal(new URL(page.url()).searchParams.get('label_ids'), secondLabel.id)
    await removeLabel(page, 'area: review')
    await checkText(labelFilter(page), 'No label restriction')
    await expectRows(3)
    assert.equal(new URL(page.url()).search, '')

    await page.goto(`${origin}${path}?label_id=${secondLabel.id}&confirmed=false&archived=true`)
    await checkText(main(page), both)
    await removeLabel(page, 'area: review')
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { confirmed: 'false', archived: 'true' })
    await page.goBack()
    await checkText(main(page), both)
    assert.equal(new URL(page.url()).searchParams.get('label_id'), secondLabel.id)

    // Compare actual computed colors and captions across the open panel and collapsed results.
    await addLabel(page, label)
    const captions = ['area: review', 'topic: verification']
    const open = await Promise.all(captions.map(caption => appearance(panelChip(page, caption))))
    assert.ok(open.every(row => row.transform === 'uppercase'))
    assert.notEqual(open[0].backgroundColor, open[1].backgroundColor)
    assert.equal(await resultChips(page).count(), 0)
    await capture(page, `${title.toLowerCase()}-chips-open`)
    await toggleFor(page).press('Enter')
    await panel(page).waitFor({ state: 'hidden' })
    await resultChips(page).nth(1).waitFor()
    await capture(page, `${title.toLowerCase()}-chips-collapsed`)
    const collapsed = await Promise.all((await resultChips(page).all()).map(appearance))
    assert.deepEqual(collapsed.sort((a, b) => a.caption.localeCompare(b.caption)), open)

    const resultChip = main(page).getByRole('button', { name: 'Clear label filter: topic: verification', exact: true })
    const [response] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === '/api/v1/knowledge-library' && url.searchParams.get('label_ids') === secondLabel.id
      }),
      resultChip.press('Enter'),
    ])
    assert(response.ok())
    const remaining = { label_ids: secondLabel.id, label_match: 'any', confirmed: 'false', archived: 'true' }
    assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams), {
      tab: path === '/habits' ? 'habit' : 'fact', ...remaining,
    })
    await resultChip.waitFor({ state: 'hidden' })
    await checkText(resultChips(page), 'area: review')
    assert.equal(await resultChips(page).count(), 1)
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), remaining)
    assert.equal(await main(page).getByRole('region', { name: title, exact: true }).evaluate(el => el === document.activeElement), true)
    await toggleFor(page).press('Enter')
    await panelChip(page, 'area: review').waitFor()
    assert.equal(await panelChip(page, 'topic: verification').count(), 0)
    assert.equal(await resultChips(page).count(), 0)
  }
  await other.goto(`${origin}/habits`)
  await checkText(main(other), habit.body)
  await toggleFor(other).press('Enter')
  await addLabel(other, label)
  await addLabel(other, secondLabel)
  await labelFilter(other).getByRole('button', { name: 'ALL' }).press('Enter')
  await labelFilter(other).getByRole('button', { name: 'ALL', pressed: true }).waitFor()
  await capture(other, 'habits-multilabel-mobile')
  assert.equal(await panel(other).evaluate(el => el.scrollWidth), await panel(other).evaluate(el => el.clientWidth))
  await toggleFor(other).press('Enter')
  const mobileRows = main(other).getByRole('region', { name: 'Habits', exact: true }).getByRole('link')
  await mobileRows.nth(1).waitFor({ state: 'hidden' })
  await checkText(main(other), bothHabit.body)
  assert.equal(await mobileRows.count(), 1)

  await page.goto(`${origin}/habits?archived=true`)
  await checkText(main(page), habit.body)
  assert.deepEqual(await library(page).getByRole('link').allTextContents(), ['Habits', 'Facts', 'Cases', 'Skills'])
  await addLabel(page, label)
  await checkText(main(page), habit.body)
  await main(page).getByRole('link', { name: /Preserve verification evidence/ }).click()
  await checkText(main(page), 'No confirmed content yet.')
  await panel(page).getByText('Record materials', { exact: true }).click()
  await checkText(panel(page), 'SCENE-42')
  const recordLabel = page.getByText('topic = verification', { exact: true })
  assert.equal(await recordLabel.evaluate(el => getComputedStyle(el).textTransform), 'uppercase')
  assert.equal(await page.getByRole('button', { name: 'Edit labels' }).count(), 0)
  assert.equal(await confirm(page, 'habit').count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Request exploration' }).count(), 0)
  assert.equal(posts.length, 0)
  const trail = tab => tab.getByRole('navigation', { name: 'Workbench path' })
  await trail(page).getByRole('link', { name: 'Habits', exact: true }).click()
  assert.equal(new URL(page.url()).searchParams.get('label_ids'), label.id)

  await library(page).getByRole('link', { name: 'Facts' }).click()
  await main(page).getByRole('heading', { name: 'Facts', exact: true }).waitFor()
  await checkText(main(page), first.subject)
  await pick(page, 'Archive status', 'Archived')
  await checkText(main(page), archived.subject)
  await addLabel(page, label)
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
  const listCrumb = trail(page).getByRole('link', { name: 'Facts', exact: true })
  assert.equal(new URL(await listCrumb.getAttribute('href'), origin).searchParams.get('confirmed'), 'false')
  await main(page).getByText(/First submission/).waitFor()
  assert.equal(await main(page).getByRole('region', { name: 'Previous version' }).count(), 0)
  await confirm(page, 'fact').click()
  await checkText(main(page), 'This version was confirmed.')
  assert.deepEqual(posts.at(-1), ['fact', first.id, { revision_id: vid('F'), expected_current_revision_id: null }])

  // Fact's sharded projection and Habit's version list expose the same history rules.
  for (const [kind, path, expected] of [
    ['fact', '/facts?fact=parallel&view=history', [vid('B'), vid('J'), vid('A'), vid('H')]],
    ['habit', '/habits/h2?view=history', [vid('candidate'), vid('other'), vid('base'), vid('older')]],
  ]) {
    const before = posts.length
    await page.goto(origin + path)
    await main(page).getByRole('heading', { name: 'Revision history' }).waitFor()
    const rows = main(page).getByRole('link')
    assert.deepEqual(await rows.evaluateAll(links => links.map(link => new URL(link.href).searchParams.get('review'))), expected)
    await capture(page, `${kind}-history-desktop`)
    assert.equal(await confirm(page, kind).count(), 0)
    await rows.nth(2).click()
    await checkText(main(page), 'Read-only')
    assert.equal(new URL(page.url()).searchParams.get('review'), expected[2])
    assert.equal(await confirm(page, kind).count(), 0)
    await page.goto(origin + path)
    await rows.first().click()
    await confirm(page, kind).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('review'), expected[0])
    assert.equal(posts.length, before)
  }

  // The existing evidence permalink remains read-only and does not pick another candidate.
  await other.goto(`${origin}/facts?fact=parallel&evidence=${vid('H')}`)
  await other.locator('details[open]').getByRole('link', { name: 'https://example.test/H' }).waitFor()
  assert.equal(await confirm(other, 'fact').count(), 0)
  assert.equal(await other.getByRole('button', { name: 'Request exploration' }).count(), 0)

  await other.goto(`${origin}/facts?fact=parallel`)
  await other.waitForURL(origin + noticePath(notice(vid('B'))))
  await checkText(main(other), 'Statement B')
  assert.equal(await main(other).getByText('Statement A', { exact: true }).isVisible(), false)
  await capture(other, 'fact-review-mobile')
  await main(other).getByRole('radio', { name: 'Previous version' }).check()
  await checkText(main(other), 'Statement A')
  await toggleFor(other).press('Enter')
  await confirm(other, 'fact').waitFor()
  parallel.history.push({ ...parallel.pending[0], state: 'stale' })
  parallel.pending = [latest]
  await page.goto(origin + noticePath(notice(latest.id)))
  await confirm(page, 'fact').waitFor()
  await capture(page, 'fact-review-desktop')
  await confirm(other, 'fact').click() // old, unrefreshed page
  await checkText(main(other), 'The approval state changed. This action was not applied. Check the latest status.')
  await checkText(main(other), 'Superseded')
  assert.equal(await confirm(other, 'fact').count(), 0)
  assert.deepEqual(posts.at(-1), ['fact', parallel.id, { revision_id: vid('B'), expected_current_revision_id: vid('A') }])
  assert.equal(await main(other).evaluate(el => el.scrollWidth), await main(other).evaluate(el => el.clientWidth))
  await capture(other, 'fact-conflict-mobile')

  // Opening the late notification itself doesn't post, and never redirects to the new target.
  const beforeLateOpen = posts.length
  await other.goto(origin + noticePath(notice(vid('B'))))
  await checkText(main(other), 'The linked revision is out of date and cannot be reviewed. Check the current review target.')
  await checkText(main(other), 'Statement B')
  assert.equal(posts.length, beforeLateOpen)
  assert.equal(await main(other).locator('[data-action-id^="fact."]').count(), 0)
  await main(other).getByRole('link', { name: 'Pending revision', exact: true }).press('Enter')
  await checkText(main(other), 'Statement A-prime')
  await toggleFor(other).press('Enter')
  await other.getByRole('button', { name: 'Reject this revision' }).click()
  await checkText(main(other), 'Rejected')
  assert.deepEqual(posts.at(-1), ['fact', parallel.id, { revision_id: latest.id }, 'reject'])
  assert.equal(parallel.current_revision_id, vid('A'))
  assert.equal(parallel.pending.length, 0)
  await other.goto(origin + noticePath(notice(vid('B'))))
  await checkText(main(other), 'Superseded')
  assert.equal(new URL(other.url()).searchParams.get('review'), vid('B'))
  await other.goto(origin + noticePath(notice(vid('missing'))))
  await checkText(main(other), 'HTTP 404 · not_found')
  assert.equal(new URL(other.url()).searchParams.get('review'), vid('missing'))
  assert.equal(await confirm(other, 'fact').count(), 0)

  for (const [tab, suffix] of [[page, 'desktop'], [other, 'mobile']]) {
    await tab.goto(`${origin}/facts?fact=parallel&view=current`)
    await checkText(main(tab), 'Statement A')
    await capture(tab, `fact-view-${suffix}`)
  }

  // Opening on a historical snapshot and cancelling do not send a request.
  await page.goto(origin + noticePath(notice(vid('H'))))
  await checkText(main(page), 'Previously confirmed')
  const opener = page.getByRole('button', { name: 'Request exploration', exact: true })
  const dialog = page.getByRole('dialog')
  const guidance = dialog.getByRole('textbox', { name: 'Exploration guidance' })
  const actors = dialog.getByRole('combobox')
  const explore = dialog.getByRole('button', { name: 'Confirm and request exploration' })
  const defaultGuide = 'Using PMO MCP, read and explore the latest proposal and confirmed content for this record.'
  await opener.press('Enter')
  await actors.getByRole('option', { name: 'Researcher' }).waitFor({ state: 'attached' })
  assert.deepEqual(await actors.getByRole('option').allTextContents(), ['Select an Actor', 'Researcher'])
  assert.equal(await guidance.inputValue(), defaultGuide)
  assert(await explore.isDisabled())
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await opener.and(page.locator(':focus')).waitFor()
  assert.equal(explorationPosts.length, 0)
  await opener.click()
  await actors.selectOption('enabled-agent')
  await guidance.fill('   ')
  assert(await explore.isDisabled())
  await guidance.fill(defaultGuide)
  parallel.pending = [revision(vid('E'), vid('A'))] // A proposal arrives while the history dialog is open.
  const before = JSON.stringify(parallel)
  await capture(page, 'historical-exploration-desktop')
  await explore.dblclick()
  await checkText(dialog, 'HTTP 503 · unavailable')
  assert.equal(explorationPosts.length, 1)
  assert.equal(await page.getByText('Exploration request submitted', { exact: true }).count(), 0)
  await explore.click()
  await checkText(page.getByRole('contentinfo'), 'Exploration request submitted')
  assert.deepEqual(explorationPosts[0], explorationPosts[1])
  assert.equal(explorationKeys.size, 1)
  assert.deepEqual(explorationPosts[1].slice(0, 2), ['fact', parallel.id])
  assert.equal(explorationPosts[1][2].guidance, defaultGuide)
  assert.equal(JSON.stringify(parallel), before)

  await other.goto(origin + noticePath(notice(vid('H'))))
  await checkText(main(other), 'Previously confirmed')
  await toggleFor(other).press('Enter')
  const mobileOpener = other.getByRole('button', { name: 'Request exploration', exact: true })
  await mobileOpener.press('Enter')
  const mobileDialog = other.getByRole('dialog')
  await mobileDialog.getByRole('combobox').selectOption('enabled-agent')
  await capture(other, 'historical-exploration-mobile')
  await mobileDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await mobileDialog.waitFor({ state: 'hidden' })
  await mobileOpener.and(other.locator(':focus')).waitFor()
  assert.equal(explorationPosts.length, 2)

  // Habit base is not the next revision in the history response.
  await page.goto(`${origin}/habits/h2`)
  await page.waitForURL(`**/habits/h2?review=${vid('candidate')}`)
  await checkText(main(page), 'Main text is unchanged')
  await checkText(main(page).getByRole('region', { name: 'Candidate', exact: true }), 'Updated guidance')
  await checkText(main(page).getByRole('region', { name: 'Previous version', exact: true }), 'Original guidance')
  const divider = main(page).getByRole('separator', { name: 'Resize reading panes' })
  await divider.press('ArrowRight')
  assert.equal(await divider.getAttribute('aria-valuenow'), '52')
  const box = await divider.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 65, box.y + 30)
  await page.mouse.up()
  assert(Number(await divider.getAttribute('aria-valuenow')) > 52)
  await divider.dblclick()
  assert.equal(await divider.getAttribute('aria-valuenow'), '50')
  await capture(page, 'habit-review-desktop')
  assert.equal(await main(page).getByText('RECORD-LEVEL-ONLY', { exact: true }).count(), 0)
  await panel(page).getByText('Record materials', { exact: true }).click()
  await checkText(panel(page), 'RECORD-LEVEL-ONLY')

  await other.goto(`${origin}/habits/h2?review=${vid('candidate')}`)
  await checkText(main(other), 'Updated guidance')
  await capture(other, 'habit-review-mobile')
  await toggleFor(other).click()
  await other.getByRole('link', { name: 'Current content', exact: true }).click()
  await checkText(main(other), hBase.body)
  await capture(other, 'habit-view-mobile')
  await page.getByRole('link', { name: 'Current content', exact: true }).first().click()
  await main(page).getByRole('heading', { name: 'Current content', exact: true }).waitFor()
  await checkText(main(page), hBase.body)
  await capture(page, 'habit-view-desktop')
  await page.goto(`${origin}/habits/h2?review=${vid('other')}`)
  await checkText(main(page), 'Rejected')
  await opener.click()
  await actors.selectOption('enabled-agent')
  await guidance.fill('  Explore the rejected historical version.  ')
  await explore.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(explorationPosts.at(-1).slice(0, 2), ['habit', activeHabit.id])
  assert.equal(explorationPosts.at(-1)[2].guidance, '  Explore the rejected historical version.  ')
  assert.equal(activeHabit.pending_revision_id, vid('candidate'))

  await page.goto(`${origin}/habits/h2?review=${vid('candidate')}`)
  await confirm(page, 'habit').click()
  await checkText(main(page), 'HTTP 401 · unauthorized')
  assert.equal(activeHabit.current_revision_id, vid('base'))
  assert.equal(await main(page).getByText('This version was confirmed.', { exact: true }).count(), 0)
  await confirm(page, 'habit').click()
  await checkText(main(page), 'This version was confirmed.')
  assert.deepEqual(posts.at(-1), ['habit', 'h2', vid('candidate'), { expected_current_revision_id: vid('base') }, 'confirm'])
  assert.equal(activeHabit.current_revision_id, vid('candidate'))
  activeHabit.revisions.unshift(habitVersion(vid('another'), 5, 'pending', vid('candidate'), { body: 'Proposed rewrite' }))
  activeHabit.pending_revision_id = vid('another')
  await page.goto(`${origin}/habits/h2?review=${vid('another')}`)
  await page.getByRole('button', { name: 'Reject this revision' }).click()
  await checkText(main(page), 'Rejected')
  assert.deepEqual(posts.at(-1), ['habit', 'h2', vid('another'), {}, 'reject'])
  assert.equal(activeHabit.current_revision_id, vid('candidate'))
  assert.equal(activeHabit.pending_revision_id, null)
  assert(requests.includes(`GET /api/v1/facts/parallel/revisions/${vid('B')}/approval`))
  await page.goto(`${origin}/facts?label_id=invalid`)
  await checkText(main(page), 'HTTP 422 · validation_error')
  await removeLabel(page, 'Unavailable label')
  await checkText(main(page), archived.subject)

  const beforeRetired = requests.length
  await page.goto(`${origin}/projects/sandbox?tab=facts&facts=search&factQuery=Parallel`)
  await page.waitForURL(url => url.pathname === '/' && url.search === '')
  assert(!requests.slice(beforeRetired).some(path => /\/api\/v1\/(knowledge-library|projects\/sandbox)/.test(path)))

  await page.goto(`${origin}/skills/malformed-skill`)
  await checkText(main(page), 'HTTP 200 · invalid_response')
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
  await main(page).getByRole('link', { name: /Preserve verification evidence/ }).click()
  await page.waitForURL('**/habits/h1')
  await panel(page).getByText('Record materials', { exact: true }).click()
  await checkText(panel(page), 'SCENE-42')

  await trail(other).getByRole('link', { name: 'Skills', exact: true }).click()
  await other.waitForURL('**/skills')
  await main(other).getByRole('link', { name: /Evidence review/ }).waitFor()
  const toggle = toggleFor(other)
  await toggle.press('Enter')
  await library(other).getByRole('link', { name: 'Habits', exact: true }).press('Enter')
  await panel(other).waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await main(other).evaluate(el => el.scrollWidth), await main(other).evaluate(el => el.clientWidth))
  // Archives with a retained confirmed id have a readable snapshot but no default Case selection.
  const archivedFactRev = { ...revision('00000000-0000-4000-8000-000000000091', null, 'current'), statement: 'Former confirmed fact text' }
  const archivedHabitRev = habitVersion('00000000-0000-4000-8000-000000000092', 9, 'current', null, { body: 'Former confirmed habit text' })
  records.fact.push({ ...fact('archive-kept-fact', 'Archived with confirmed fact', archivedFactRev, []), archived_at: time })
  records.habit.push({ ...habit, id: 'archive-kept-habit', body: archivedHabitRev.body, content_seq: 9,
    current_revision_id: archivedHabitRev.id, pending_revision_id: null, revisions: [archivedHabitRev] })
  const archiveReads = [
    ['fact', '/facts?fact=archive-kept-fact&view=current', archivedFactRev.statement, `/facts/archive-kept-fact/revisions/${archivedFactRev.id}/approval`],
    ['habit', '/habits/archive-kept-habit', archivedHabitRev.body, `/habits/archive-kept-habit/revisions/${archivedHabitRev.id}/approval`],
  ]
  const beforeArchive = posts.length
  for (const [kind, path, statement, approval] of archiveReads) {
    const prior = requests.length
    await page.goto(origin + path)
    await checkText(main(page), statement)
    await checkText(main(page), 'Archived')
    await checkText(main(page), 'Read-only')
    assert(requests.slice(prior).includes(`GET /api/v1${approval}`))
    assert(!requests.slice(prior).some(req => req.includes('knowledge-library') && req.includes('revision_id=')))
    assert.equal(await main(page).getByText('Linked cases', { exact: true }).count(), 0)
    assert.equal(await confirm(page, kind).count(), 0)
  }
  inconsistentArchive = true
  await page.goto(origin + archiveReads[0][1])
  await checkText(main(page), 'The knowledge reads no longer agree. Reload this revision before reviewing it.')
  assert.equal(await main(page).getByText(archivedFactRev.statement, { exact: true }).count(), 0)
  assert.equal(await confirm(page, 'fact').count(), 0)
  assert.equal(posts.length, beforeArchive)
  assert.deepEqual(unexpected, [])
  console.log('PASS: knowledge navigation, filters, bookmarks, exact Fact/Habit review, read-only archived snapshots, conflict, resource exploration, Skill replay and mobile keyboard')
} finally {
  await browser?.close()
  await new Promise(done => {
    server.close(done)
    server.closeAllConnections()
  })
}

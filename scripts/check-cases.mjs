// pnpm build; CHROME_PATH=... node scripts/check-cases.mjs
// Local synthetic data. CASE_FIXTURE_ONLY=1 serves the same fixture for UI review.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const id = (n) => '00000000-0000-7000-8000-' + String(n).padStart(12, '0')
const time = '2026-12-15T09:42:52.123456Z'
const human = { id: id(1), kind: 'human', name: 'Recorder', source: 'human', enabled: true }
const agent = { id: id(2), kind: 'agent', name: 'Atlas', source: 'multica', enabled: false }
const labels = ['atlas', 'review'].map((value, i) => ({
  id: id(10 + i),
  property_id: id(20 + i),
  name: i ? 'scope' : 'project',
  position: 0,
  value,
}))
const issue = {
  key: 's',
  kind: 'issue',
  purpose: 'decision',
  summary: 'AT-21',
  workspace_id: id(80),
  issue_id: id(81),
  description_revision: Number.MAX_SAFE_INTEGER,
}
const snapshot = {
  labels: [labels[0]],
  subject: 'Export format',
  background: 'Report',
  conditions: 'Small table',
  decision: 'CSV',
  decided_at: time,
  selected_key: 'a',
  options: [{ key: 'a', summary: 'CSV', tradeoff: 'No formatting' }],
  decision_kind: 'human',
  deciders: [human],
  attribution_basis: 'Confirmed for this report',
  sources: [issue],
  reasons: [{ key: 'r', kind: 'inferred', text: 'Portability', inferred_by: agent }],
}
function revision(n, v, patch = {}) {
  const revision_id = id(n * 10 + v)
  return {
    case_id: id(n),
    revision_id,
    version: v,
    previous_revision_id: v === 1 ? null : id(n * 10 + v - 1),
    current_revision_id: revision_id,
    registered_by: agent,
    registered_at: time,
    registered_via: 'mcp',
    authored_by: agent,
    authored_at: time,
    authored_via: 'mcp',
    change_note: v === 1 ? null : 'Correction',
    snapshot: { ...snapshot, ...patch },
  }
}
const records = [
  revision(31, 1, {
    subject: 'Small exports',
    sources: [
      {
        key: 'd',
        kind: 'draft_book',
        purpose: 'conditions',
        summary: 'Original',
        draft_book_id: id(71),
        document_id: id(72),
        version: 1,
        revision_id: id(73),
      },
    ],
  }),
  revision(31, 2, { subject: 'Corrected small exports' }),
  revision(32, 1, { subject: 'Large exports', conditions: 'Large batch' }),
  revision(33, 1, {
    subject: 'Compatibility',
    decision: 'Spreadsheet',
    options: [{ key: 'a', summary: 'Spreadsheet', tradeoff: 'Requires a reader' }],
    sources: [{ key: 's', kind: 'discussion', summary: 'Discussion', purpose: 'decision' }],
  }),
  revision(34, 1, { subject: 'Review columns', labels }),
]
const current = (cid) => records.findLast((r) => r.case_id === cid)
const audit = { channel: 'mcp' }
const habit = id(40)
const habits = [1, 2, 3].map((n) => ({
  habit_id: habit,
  revision_id: id(400 + n),
  content_seq: n,
  subject: 'Reconcile',
  body: 'Use CSV',
  evidence: 'Export decision',
  applies_to: null,
  classification: ['historical_confirmed', 'current_confirmed', 'current_pending'][n - 1],
  proposed_at: time,
  proposed_by: null,
  proposed_via: audit,
  reviewed_at: null,
  reviewed_by: null,
  snapshot_backfilled: false,
  current_revision_id: id(402),
  pending_revision_id: id(403),
  archived_at: null,
  reviewable: n === 3,
  base_revision_id: n === 1 ? null : id(399 + n),
}))
function links(h) {
  const cases = h.content_seq === 1 ? [31] : [31, 32]
  if (includePreference && h.content_seq === 3) cases.push(33)
  return cases.map((n) => {
    const row = records.find((r) => r.case_id === id(n))
    const { subject: case_subject, conditions, decision, selected_key } = row.snapshot
    return {
      habit_id: habit,
      habit_revision_id: h.revision_id,
      habit_subject: h.content_seq === 2 ? null : h.subject,
      content_seq: h.content_seq,
      classification: h.classification,
      archived_at: null,
      base_revision_id: h.base_revision_id,
      case_id: row.case_id,
      case_revision_id: row.revision_id,
      case_version: 1,
      case_subject,
      conditions,
      decision,
      selected_key,
      selected_summary: row.snapshot.options.find((o) => o.key === selected_key).summary,
      case_current_revision_id: current(row.case_id).revision_id,
      effect: n === 33 ? 'overturn' : 'exception',
      change_kind: n === 33 ? 'preference' : 'condition',
      impact_note:
        n === 33
          ? 'Same conditions, different preference'
          : n === 32 && h.content_seq === 3
            ? 'Changed last explanation'
            : 'Original explanation',
    }
  })
}
const root = resolve('dist')
const queries = [],
  posts = [],
  errors = [],
  receipts = new Map()
const manual = process.env.CASE_FIXTURE_ONLY === '1'
let nextCase = 50
let includePreference = manual
let lose = false,
  conflict = false,
  deny = false,
  failLast = false,
  validation = false
const server = createServer(async (req, res) => {
  const send = (body, status = 200) =>
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body))
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const path = url.pathname
    if (path === '/config.json') return send({ apiToken: 'fixture', resourceLinkAllowedHosts: [] })
    if (!path.startsWith('/api/')) {
      const file = resolve(root, path.includes('.') ? '.' + path : 'index.html')
      assert(file.startsWith(root + '/'))
      const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
      return res
        .writeHead(200, { 'Content-Type': types[file.split('.').at(-1)] ?? 'text/plain' })
        .end(await readFile(file))
    }
    assert.equal(req.headers.authorization, 'Bearer fixture')
    const [route, cid, sub, rid, action] = path.slice('/api/v1/'.length).split('/')
    const query = Object.fromEntries(url.searchParams)
    function page(items, extra = {}) {
      const i = Number(query.cursor ?? 0)
      return send({ ...extra, items: items.slice(i, i + 1), next_cursor: items.length > i + 1 ? String(i + 1) : null })
    }
    if (route === 'labels') return send(labels)
    if (route === 'actors') return send({ data: cid === 'me' ? human : [human, agent] })
    if (route === 'worksets')
      return send({ data: { id: id(73), document_id: id(72), version: 1, markdown: 'Archived source v1' } })
    if (route === 'knowledge-library')
      return send({
        tab: 'habit',
        labels: [],
        changes: [],
        detail: {
          ...habits[1],
          id: habit,
          registered_at: time,
          registered_via: audit,
          confirmed_at: time,
          archived_by: null,
          reference: null,
          revisions: habits,
          skills: [],
        },
      })
    if (route === 'habits') {
      const h = habits.find((r) => r.revision_id === rid)
      if (action === 'approval') return send(h)
      if (action === 'cases') {
        if (failLast && rid === id(403) && query.cursor) return send({ error: 'internal_server_error' }, 500)
        return page(links(h), { habit_id: habit, habit_revision_id: rid, base_revision_id: h.base_revision_id })
      }
    }
    if (route !== 'cases') return send({ data: [] })
    if (req.method === 'POST') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      posts.push(body)
      if (validation) {
        validation = false
        return send({ error: 'validation_error', details: { 'snapshot.sources.1.version': ['required'] } }, 422)
      }
      if (receipts.has(body.request_id)) return send(receipts.get(body.request_id))
      if (conflict) {
        conflict = false
        records.push(
          revision(32, 2, { subject: 'Large exports', conditions: 'Large batch', background: 'Concurrent change' })
        )
        return send({ error: 'case_revision_conflict', details: { current_revision_id: id(322) } }, 409)
      }
      const prior = cid && current(cid)
      if (cid && prior.revision_id !== body.expected_revision_id) {
        return send({ error: 'case_revision_conflict', details: { current_revision_id: prior.revision_id } }, 409)
      }
      const n = cid ? Number(cid.slice(-12)) : nextCase++
      const v = prior ? prior.version + 1 : 1
      const s = body.snapshot
      const row = revision(n, v, {
        ...s,
        labels: labels.filter((l) => s.label_ids.includes(l.id)),
        deciders: [human, agent].filter((a) => s.decider_ids.includes(a.id)),
        reasons: s.reasons.map((r) => {
          if (r.kind === 'stated') return { ...r, actor: [human, agent].find((a) => a.id === r.actor_id) }
          if (r.kind !== 'inferred') return r
          const old = prior && prior.snapshot.reasons.find((x) => x.key === r.key && x.text === r.text)
          return { ...r, inferred_by: old?.inferred_by ?? human }
        }),
        sources: s.sources.map((r) => (r.kind === 'draft_book' ? { ...r, revision_id: id(73) } : r)),
      })
      row.authored_by = human
      row.authored_via = 'http_api'
      row.registered_by = prior ? prior.registered_by : human
      row.registered_via = prior ? prior.registered_via : 'http_api'
      row.change_note = body.change_note ?? null
      records.push(row)
      const receipt = {
        case_id: row.case_id,
        revision_id: row.revision_id,
        version: v,
        status: v === 1 ? 'created' : 'revised',
      }
      receipts.set(body.request_id, receipt)
      if (lose) {
        lose = false
        return send({}, 502)
      }
      return send(receipt)
    }
    if (!cid) {
      queries.push(query)
      const rows = records.filter(
        (r) =>
          current(r.case_id) === r &&
          query.label_ids
            .split(',')
            [query.label_match === 'any' ? 'some' : 'every']((l) => r.snapshot.labels.some((x) => x.id === l)) &&
          (!query.issue_id ||
            r.snapshot.sources.some((s) => s.issue_id === query.issue_id && s.workspace_id === query.workspace_id)) &&
          (!query.q || r.snapshot.subject.includes(query.q))
      )
      return page(
        rows.map(({ case_id, revision_id, version, snapshot: s }) => ({
          case_id,
          revision_id,
          version,
          subject: s.subject,
          selected_key: s.selected_key,
          selected_summary: s.options.find((o) => o.key === s.selected_key).summary,
          decision: s.decision,
          decision_kind: s.decision_kind,
          decided_at: s.decided_at,
          updated_at: time,
        }))
      )
    }
    if (sub === 'habit-revisions') {
      if (deny) return send({ error: 'case_forbidden', message: 'hidden test value' }, 403)
      return page(
        habits.flatMap(links).filter((r) => r.case_revision_id === query.case_revision_id && r.case_id === cid),
        { case_id: cid, case_revision_id: query.case_revision_id, all_versions: false }
      )
    }
    if (sub === 'revisions' && !rid)
      return page(records.filter((r) => r.case_id === cid).reverse(), {
        case_id: cid,
        current_revision_id: current(cid).revision_id,
      })
    const row = rid ? records.find((r) => r.revision_id === rid && r.case_id === cid) : current(cid)
    return row ? send({ ...row, current_revision_id: current(cid).revision_id }) : send({ error: 'not_found' }, 404)
  } catch (e) {
    errors.push(e)
    res.writeHead(500).end()
  }
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
if (manual) console.log('Synthetic fixture:', origin + '/cases')
else {
  let browser
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
    const tab = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 900 } })
    tab.setDefaultTimeout(5000)
    tab.on('pageerror', (e) => errors.push(e))
    const main = tab.getByRole('main')
    const text = (s) => main.getByText(s, { exact: true }).first()
    const button = (s) => main.getByRole('button', { name: s, exact: true })
    const field = (k) => main.locator('[name="' + k + '"]')
    const desktop = { width: 1280, height: 900 }
    const shot = async (name) => {
      const overflow = await tab
        .locator('main, .case-page, .case-page form, #workbench-context, [id^="evidence-"]')
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
            .map((node) => [node.id || node.tagName, node.clientWidth, node.scrollWidth])
        )
      assert.deepEqual(overflow, [], name + ' horizontal overflow: ' + JSON.stringify(overflow))
      if (process.env.WORKBENCH_SCREENSHOTS)
        await tab.screenshot({
          path: resolve(process.env.WORKBENCH_SCREENSHOTS, name + '.png'),
          animations: 'disabled',
        })
    }
    async function screens(name, target) {
      await shot(name)
      for (const [width, height] of [
        [390, 844],
        [320, 568],
        [760, 530],
      ]) {
        await tab.emulateMedia({ colorScheme: width === 760 ? 'dark' : 'light' })
        await tab.setViewportSize({ width, height })
        await tab.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
        if (target) await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await shot(name + '-' + width)
      }
      await tab.emulateMedia({ colorScheme: 'light' })
      await tab.setViewportSize(desktop)
    }
    async function addLabel(scope, key, value) {
      await scope.getByRole('button', { name: 'Add label' }).click()
      await scope.getByRole('button', { name: 'Select key' }).click()
      await tab.getByRole('menuitemradio', { name: key, exact: true }).click()
      await scope.getByRole('button', { name: 'Select value' }).click()
      await tab.getByRole('button', { name: value, exact: true }).click()
    }
    const panel = tab.getByRole('complementary', { name: 'Context panel' })
    await tab.goto(origin + '/cases')
    await text('Select at least one property value').waitFor()
    assert.equal(queries.length, 0)
    const toggle = tab.locator('.workbench-panel-toggle')
    for (const width of [320, 390, 640, 641]) {
      await tab.setViewportSize({ width, height: width === 320 ? 568 : 844 })
      if (width <= 640) {
        await panel.waitFor({ state: 'hidden' })
        await toggle.focus()
        await tab.keyboard.press('Enter')
        await panel.waitFor()
        await tab.keyboard.press('Tab')
        assert(await panel.locator(':focus').count())
        await shot('case-drawer-' + width)
        await tab.keyboard.press('Escape')
        await toggle.and(tab.locator(':focus')).waitFor()
        await button('Filters').click()
        await panel.waitFor()
        await tab.keyboard.press('Escape')
        await button('Filters').and(tab.locator(':focus')).waitFor()
      } else await panel.waitFor()
    }
    await tab.setViewportSize(desktop)
    await addLabel(panel, 'project', 'atlas')
    await button('Next').click()
    await main.getByRole('link', { name: /Large exports/ }).click()
    const h2 = main.locator('a[href$="review=' + id(402) + '"]')
    await h2.waitFor()
    assert.match(await h2.innerText(), new RegExp(habit))
    await h2.evaluate((a) => a.scrollIntoView({ block: 'center' }))
    await screens('case-reverse', h2)
    await h2.click()
    await main.locator('#evidence-candidate-' + id(31)).click()
    await text('Small exports').waitFor()
    assert.equal(await button('Revise case').count(), 0)
    await button('Open original').click()
    await text('Archived source v1').waitFor()
    await screens('case-history')
    await button('Close').click()
    await tab.route('**/api/v1/worksets/**', (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }))
    await button('Open original').click()
    await main.getByRole('alert').filter({ hasText: 'Original unavailable' }).waitFor()
    assert.doesNotMatch(await main.innerText(), /Archived source v1/)
    assert.match(await main.innerText(), new RegExp(id(73)))
    await tab.unrouteAll({ behavior: 'wait' })
    await button('Back').click()
    await main.locator('#evidence-candidate-' + id(31) + ':focus').waitFor()
    await tab.goBack()
    await h2.and(tab.locator(':focus')).waitFor()
    await button('Back').click()
    await main.locator('#cases-results-' + id(32) + ':focus').waitFor()
    await addLabel(panel, 'scope', 'review')
    await main.getByRole('link', { name: /Review columns/ }).waitFor()
    assert.equal(queries.at(-1).label_match, 'all')
    await screens('case-list')
    await panel.getByRole('button', { name: 'ANY' }).click()
    await button('Next').waitFor()
    assert.equal(queries.at(-1).label_match, 'any')
    await toggle.click()
    await panel.waitFor({ state: 'hidden' })
    await button('Remove scope: review').click()
    await button('Remove project: atlas').click()
    await text('Select at least one property value').waitFor()
    assert.equal(await main.locator('#cases-results').count(), 0)
    await toggle.click()
    await addLabel(panel, 'project', 'atlas')
    await button('Next').waitFor()
    assert.equal(queries.at(-1).label_match, 'all')
    await main.locator('summary').click()
    await field('workspace_id').fill(id(80))
    assert(await button('Search').isDisabled())
    await field('issue_id').fill(id(81))
    await field('q').fill('Large')
    await button('Search').click()
    await main.getByRole('link', { name: /Large exports/ }).waitFor()
    assert.equal(queries.at(-1).issue_id, id(81))
    assert(!tab.url().includes('Large'))
    // Resolve an old search after switching back to the first filter.
    let release
    const hold = new Promise((done) => {
      release = done
    })
    const staleUrl = '**/api/v1/cases?*q=Corrected*'
    await tab.route(staleUrl, async (route) => {
      await hold
      await route.continue().catch(() => {}) // navigation may have aborted it already
    })
    const started = tab.waitForRequest(staleUrl)
    await field('q').fill('Corrected')
    await button('Search').click()
    await started
    await field('q').fill('Large')
    await button('Search').click()
    await main.getByRole('link', { name: /Large exports/ }).waitFor()
    release()
    await tab.unrouteAll({ behavior: 'wait' })
    assert.doesNotMatch(await main.innerText(), /Corrected small exports/)
    failLast = true
    await tab.goto(origin + '/habits/' + habit + '?review=' + id(403))
    await button('Retry').waitFor()
    assert.doesNotMatch(await main.innerText(), /No content changes/)
    await shot('case-read-failure')
    failLast = false
    await button('Retry').click()
    await text('Main text is unchanged').waitFor()
    assert.match(await main.innerText(), /Changed last explanation/)
    await screens('case-compare')
    const divider = main.getByRole('separator', { name: 'Resize reading panes' })
    await tab.setViewportSize({ width: 900, height: 760 })
    await divider.focus()
    const split = Number(await divider.getAttribute('aria-valuenow'))
    await tab.keyboard.press('ArrowLeft')
    assert(Number(await divider.getAttribute('aria-valuenow')) < split)
    await tab.keyboard.press('ArrowRight')
    await shot('case-compare-900')
    await tab.setViewportSize({ width: 899, height: 760 })
    await divider.waitFor({ state: 'hidden' })
    const candidate = main.locator('input[value="candidate"]')
    assert(await candidate.isChecked())
    await candidate.focus()
    await tab.keyboard.press('ArrowRight')
    await main.locator('#evidence-base').waitFor()
    await shot('case-base-899')
    await tab.setViewportSize({ width: 390, height: 844 })
    const fromBase = main.locator('#evidence-base-' + id(31))
    await fromBase.focus()
    await tab.keyboard.press('Enter')
    await text('Small exports').waitFor()
    await button('Back').click()
    await fromBase.and(tab.locator(':focus')).waitFor()
    await shot('case-base-return')
    await tab.setViewportSize(desktop)
    await tab.route('**/api/v1/habits/' + habit + '/revisions/' + id(403) + '/cases?cursor=*', (route) =>
      route.fulfill({ status: 403, json: { error: 'case_forbidden' } })
    )
    await tab.reload()
    await text('No information available').waitFor()
    assert.doesNotMatch(await main.innerText(), /Original explanation|Changed last explanation/)
    await main
      .locator('[id^="evidence-"]')
      .count()
      .then((count) => assert.equal(count, 0))
    await tab.unrouteAll({ behavior: 'wait' })
    includePreference = true
    await tab.goto(origin + '/cases/' + id(33))
    const h3 = main.locator('a[href$="review=' + id(403) + '"]')
    await h3.click()
    await main.locator('#evidence-candidate-' + id(33)).waitFor()
    await text('Same conditions, different preference').waitFor()
    assert.match(await main.innerText(), /Changed preference/)
    await tab.goto(origin + '/cases/' + id(32) + '/revisions/' + id(321))
    await h2.waitFor()
    deny = true
    await main.locator('#reverse').getByRole('button', { name: 'Next' }).click()
    await text('No information available').waitFor()
    assert.doesNotMatch(await main.innerText(), /hidden test value|Original explanation/)
    deny = false
    await tab.goto(origin + '/cases/new')
    await field('subject').fill('Unsubmitted')
    tab.once('dialog', (dialog) => dialog.dismiss())
    await button('Cancel').first().click()
    assert.equal(await field('subject').inputValue(), 'Unsubmitted')
    await button('Verify and save').click()
    await text('Check these fields').waitFor()
    await screens('case-validation')
    await main.locator('[data-case-error="background"]').focus()
    await tab.keyboard.press('Enter')
    await field('background').and(tab.locator(':focus')).waitFor()
    await addLabel(main, 'project', 'atlas')
    for (const [k, v] of Object.entries({
      subject: 'Independent',
      background: 'Synthetic sample',
      conditions: 'Small table',
      'options.0.summary': 'CSV',
      'options.0.tradeoff': 'Plain',
      decision: 'Keep CSV',
      'sources.0.summary': 'Approved summary',
    }))
      await field(k).fill(v)
    await field('selected_key').selectOption({ index: 1 })
    await field('decision_kind').selectOption('joint')
    await main.getByRole('checkbox', { name: /Recorder/ }).check()
    await main.getByRole('checkbox', { name: /Atlas/ }).check()
    await field('attribution_basis').fill('Both explicitly agreed')
    await field('reasons.0.kind').selectOption('unknown')
    async function verify() {
      await main.getByRole('checkbox', { name: /I participated/ }).check()
      await main.getByRole('checkbox', { name: /These minimal/ }).check()
      await button('Verify and save').click()
    }
    await button('Add · Minimal sources').click()
    await field('sources.1.kind').selectOption('draft_book')
    for (const [key, v] of Object.entries({
      summary: 'Original',
      document_id: id(72),
      draft_book_id: id(71),
      version: '1',
    }))
      await field('sources.1.' + key).fill(v)
    validation = true
    await verify()
    const secondVersion = main.getByRole('button', { name: /Source 2 · Version/ })
    assert.equal(await secondVersion.getAttribute('data-case-error'), 'sources.1.version')
    await secondVersion.click()
    await field('sources.1.version').and(tab.locator(':focus')).waitFor()
    await field('sources.1.version').fill('2')
    await button('Add · Options').click()
    await field('options.1.summary').and(tab.locator(':focus')).waitFor()
    await field('options.1.summary').fill('CSV')
    await field('options.1.tradeoff').fill('Plain')
    await tab.route(
      '**/api/v1/cases',
      (route) =>
        route.fulfill({
          status: 422,
          json: { error: 'validation_error', details: { 'snapshot.options.1.key': ['duplicate'] } },
        }),
      { times: 1 }
    )
    await verify()
    await main.getByRole('button', { name: /Option 2 · Row ID/ }).click()
    await field('options.1.summary').and(tab.locator(':focus')).waitFor()
    await button('Remove Option 2').click()
    await field('options.0.summary').and(tab.locator(':focus')).waitFor()
    assert.equal(await field('selected_key').evaluate((el) => el.selectedIndex), 1)
    posts.length = 0
    lose = true
    await verify()
    await button('Check original request').waitFor()
    await screens('case-write-recovery')
    await button('Check original request').click()
    await text('Independent').waitFor()
    assert.equal(posts.length, 2)
    assert.equal(receipts.size, 1)
    assert.deepEqual(posts[0], posts[1])
    assert(
      !JSON.stringify(await tab.evaluate(() => [localStorage, sessionStorage, history.state])).includes(
        'Synthetic sample'
      )
    )
    await tab.goto(origin + '/cases/' + id(32))
    await button('Revise case').click()
    await field('background').fill('My change')
    await field('change_note').fill('Update')
    conflict = true
    await verify()
    await button('Review and continue editing').waitFor()
    await screens('case-conflict', main.getByRole('radio', { name: /My input/ }))
    await main.getByRole('radio', { name: /My input/ }).check()
    await button('Review and continue editing').click()
    await field('change_note').and(tab.locator(':focus')).waitFor()
    await field('change_note').fill('Reconciled')
    await verify()
    await text('My change').waitFor()
    assert.equal(posts.at(-1).expected_revision_id, id(322))
    assert.equal(posts.at(-1).snapshot.decided_at, time)
    assert.deepEqual(posts.at(-1).snapshot.sources, [issue])
    assert.notEqual(posts.at(-1).request_id, posts.at(-2).request_id)
    assert(!('inferred_by' in posts.at(-1).snapshot.reasons[0]))
    // Malformed success is unknown, not a new operation. Denial on recheck clears the form.
    const revisionUrl = '**/api/v1/cases/' + id(32) + '/revisions'
    const attempts = []
    await tab.route(revisionUrl, (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      attempts.push(route.request().postDataJSON())
      return attempts.length === 1
        ? route.fulfill({ status: 200, json: {} })
        : route.fulfill({ status: 403, json: { error: 'case_forbidden' } })
    })
    await button('Revise case').click()
    await field('background').fill('Denied draft')
    await field('change_note').fill('Denied')
    await verify()
    await button('Check original request').click()
    await text('No information available').waitFor()
    assert.equal(attempts.length, 2)
    assert.deepEqual(attempts[0], attempts[1])
    assert.equal(await field('background').count(), 0)
    assert.doesNotMatch(await main.innerText(), /Denied draft|My change/)
    assert.deepEqual(errors, [])
    console.log('PASS: scoped cases, exact traversal, retries, revocation, registration, replay and revision conflict')
  } finally {
    await browser?.close()
    server.close()
  }
}

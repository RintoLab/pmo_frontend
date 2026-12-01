// Run after pnpm build: node scripts/check-knowledge-confirmation.mjs
// Uses only a loopback HTTPS fixture; no PMO credentials or services required.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const tls = mkdtempSync(resolve(tmpdir(), 'rinto28-'))
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
  '-keyout', resolve(tls, 'key.pem'), '-out', resolve(tls, 'cert.pem')], { stdio: 'ignore' })
const root = resolve('dist')
const timestamp = '2026-11-29T06:40:00.000Z'
const source = { channel: 'mcp', topic_id: 'actual-topic', source: 'caller-issue' }
const habit = { id: 'h1', body: 'Preserve verification evidence', reference: 'SCENE-42', registered_at: timestamp, registered_via: source,
  archived_at: timestamp, archived_by: 'agent-record', confirmed_at: null, confirmed_by: null,
  skills: [{ id: 's1', name: 'Recorded skill', artifact_ref: 'https://example.test/skill' }] }
const project = { id: 'p1', slug: 'sandbox', name: 'Test project', status: 'active', description: '' }
const revision = (id, base, confirmed = false) => ({
  id, base_revision_id: base, statement: `Statement ${id}`, evidence: `https://example.test/${id}`,
  proposed_at: timestamp, proposed_via: source, state: confirmed ? 'current' : 'pending', confirmed_at: confirmed ? timestamp : null, confirmed_by: confirmed ? 'human-1' : null,
})
const fact = (id, subject, current, pending) => ({
  id, subject, project_id: project.id, applies_to: '0.8.5', registered_via: source,
  current_revision_id: current?.id ?? null, current, pending, history: [], archived_at: null, archived_by: null,
})
const first = fact('first', 'First registration example', null, [revision('F', null)])
const concurrent = fact('parallel', 'Parallel correction example', revision('A', null, true), [revision('B', 'A'), revision('C', 'A')])
concurrent.history.push({ ...revision('H', null, true), state: 'historical' })
const facts = [first, concurrent]
const actions = []
let configuration = 'unconfigured'
let sessionNumber = 0
const htmlTypes = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
let origin
const server = createServer({ key: readFileSync(resolve(tls, 'key.pem')), cert: readFileSync(resolve(tls, 'cert.pem')) }, async (req, res) => {
  try {
    const url = new URL(req.url, origin)
    const path = url.pathname.slice('/api/v1'.length)
    if (!url.pathname.startsWith('/api/v1/')) {
      if (url.pathname === '/runtime-config.js') {
        res.writeHead(200, { 'content-type': 'text/javascript' })
        return res.end('globalThis.__RINTO_CONFIG__ = {apiBaseUrl:"/api/v1", apiToken:"fixture-shared-token", socketUrl:"/socket", resourceLinkAllowedHosts:[]}')
      }
      const filename = url.pathname.includes('.') ? resolve(root, '.' + url.pathname) : resolve(root, 'index.html')
      assert(filename.startsWith(root + '/'))
      const content = readFileSync(filename)
      res.writeHead(200, { 'content-type': htmlTypes[filename.split('.').at(-1)] ?? 'application/octet-stream' })
      return res.end(content)
    }

    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(body))
    }
    const data = (body, headers) => send(200, { data: body }, headers)
    const fail = (status, code) => send(status, { error: code })
    if (req.method === 'GET' && path === '/confirmation-session') {
      assert.equal(req.headers.authorization, 'Bearer fixture-shared-token')
      assert.equal(req.headers.cookie, undefined)
      assert.equal(req.headers['x-csrf-token'], undefined)
      if (configuration === 'error') return fail(503, 'service_unavailable')
      return send(200, { configured: configuration === 'configured' }, { 'Cache-Control': 'no-store' })
    }
    if (req.method === 'POST') {
      const buffers = []
      for await (const buffer of req) buffers.push(buffer)
      const input = JSON.parse(Buffer.concat(buffers))
      assert.equal(req.headers.origin, origin)
      if (path === '/confirmation-session') {
        assert.deepEqual(input, { confirmation_token: 'fixture-credential' })
        actions.push(['session'])
        const session = ++sessionNumber
        return send(200, { csrf_token: `fixture-csrf-${session}`, expires_in: 900 },
          { 'Set-Cookie': `__Secure-rinto_confirmation=${session}; Path=/api/v1; HttpOnly; Secure; SameSite=Strict` })
      }
      const session = /(?:^|; )__Secure-rinto_confirmation=(\d+)/.exec(req.headers.cookie ?? '')?.[1]
      if (!session || req.headers['x-csrf-token'] !== `fixture-csrf-${session}`) {
        actions.push(['denied', path])
        return fail(403, 'confirmation_required')
      }
      if (path === '/habits/h1/confirm') {
        actions.push(['habit'])
        habit.confirmed_at = timestamp
        habit.confirmed_by = 'human-1'
        return send(200, habit)
      }
      if (path === '/projects/p1/facts/archive') {
        if (input.ids?.[0] === 'first') {
          assert.deepEqual(input, { ids: ['first'] })
          // Synthetic HTTP conflict to exercise recovery regardless of when Phoenix emits 409.
          first.archived_by = 'other-human'
          first.archived_at = timestamp
          actions.push(['archive-conflict'])
          return fail(409, 'fact_archived')
        }
        assert.deepEqual(input, { ids: ['parallel'] })
        actions.push(['archive'])
        concurrent.archived_by = 'human-1'
        concurrent.archived_at = timestamp
        return send(200, [concurrent])
      }
      const target = /^\/projects\/p1\/facts\/([^/]+)\/revisions\/([^/]+)\/confirm$/.exec(path)
      if (target) {
        const [, id, revisionId] = target
        const record = facts.find((item) => item.id === id)
        const expected = input.expected_current_revision_id
        actions.push(['fact', revisionId, expected])
        if (expected !== record.current_revision_id) return fail(409, 'fact_revision_conflict')
        const candidate = record.pending.find((item) => item.id === revisionId)
        assert(candidate)
        if (record.current) record.history.push({ ...record.current, state: 'historical' })
        record.history.push(...record.pending.filter((item) => item !== candidate).map((item) => ({ ...item, state: 'stale' })))
        record.current = { ...candidate, state: 'current', confirmed_at: timestamp, confirmed_by: 'human-1' }
        record.current_revision_id = record.current.id
        record.pending = []
        return send(200, record)
      }
    }
    if (path === '/projects/sandbox') return data(project)
    if (path === '/projects') return data([project])
    if (path === '/habits') {
      const confirmed = url.searchParams.get('confirmed')
      const archived = url.searchParams.get('archived')
      return send(200, [habit].filter((item) => (confirmed === null || confirmed === Boolean(item.confirmed_at).toString()) &&
        (archived === null || archived === Boolean(item.archived_at).toString())))
    }
    if (path === '/habits/h1') return send(200, habit)
    if (path === '/skills') return send(200, habit.skills)
    if (path === '/skills/s1') return send(200, { ...habit.skills[0], habits: [habit] })
    if (path === '/projects/p1/facts/search') {
      const q = url.searchParams.get('q')
      if (q === 'index') return fail(503, 'fact_index_updating')
      if (q === 'offline') return fail(503, 'ai_unavailable')
      return send(200, facts.filter((item) => item.current && !item.archived_at && item.subject.includes(q))
        .map((item) => ({
          fact_id: item.id, revision_id: item.current.id, subject: item.subject,
          statement: item.current.statement, applies_to: item.applies_to,
          evidence: { fact_id: item.id, revision_id: item.current.id },
        })))
    }
    if (path === '/projects/p1/facts') return send(200, url.searchParams.has('state') ? facts.filter((item) => item.pending.length) : facts)
    if (path.startsWith('/projects/p1/facts/')) {
      const record = facts.find((item) => path.endsWith('/' + item.id))
      return record ? send(200, record) : fail(404, 'not_found')
    }
    return data([])
  } catch (err) {
    console.error(err)
    res.writeHead(500).end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
origin = 'https://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync),
    headless: true,
  })
  const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const factUrl = (id) => origin + '/projects/sandbox?tab=facts' + (id ? '&fact=' + id : '')
  const checkText = (tab, value) => tab.getByText(value, { exact: true }).first().waitFor()
  const confirm = (tab) => tab.locator('[data-action-id="fact.confirm"]')
  const archive = (tab) => tab.getByRole('button', { name: 'Archive this fact', exact: true })
  const unconfigured = 'Human confirmation credentials have not been configured.'
  const icons = page.getByRole('navigation', { name: 'Main navigation' })
  const panel = page.getByRole('complementary', { name: 'Context panel' })
  const trail = page.getByRole('navigation', { name: 'Workbench path' })
  const capture = (tab, name) => process.env.WORKBENCH_SCREENSHOTS && tab.screenshot({
    path: resolve(process.env.WORKBENCH_SCREENSHOTS, `${name}.png`), animations: 'disabled',
  })
  async function verify(tab, button) {
    if (button) await button.click()
    await tab.getByRole('dialog', { name: 'Verify human confirmation session' }).waitFor()
    if (tab === page && actions.length === 0) {
      await tab.keyboard.press('Escape')
      await tab.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(await button.evaluate((node) => node === document.activeElement), true)
      await button.click()
    }
    await tab.getByLabel('Personal credential').fill('fixture-credential')
    await tab.getByRole('button', { name: 'Verify', exact: true }).click()
    await checkText(tab, 'Session verified. Submit the original action when ready.')
  }

  let releaseConfiguration
  const configurationGate = new Promise((resolve) => { releaseConfiguration = resolve })
  await page.route('**/api/v1/confirmation-session', async (route) => {
    await configurationGate
    await route.continue()
  }, { times: 1 })
  const habitConfirm = page.locator('[data-action-id="habit.confirm"]')
  try {
    await page.goto(origin + '/skills')
    await icons.getByRole('link', { name: 'Habits', exact: true }).click()
    await panel.getByRole('link', { name: 'Recorded skills' }).waitFor()
    await page.getByRole('link', { name: habit.body }).waitFor()
    await capture(page, 'habits-list')
    await page.getByRole('link', { name: habit.body }).click()
    await trail.getByText(habit.body, { exact: true }).waitFor()
    await checkText(page, 'SCENE-42')
    await checkText(page, 'Archived')
    await checkText(page, 'mcp')
    await checkText(page, 'Checking human confirmation configuration…')
    assert.equal(await habitConfirm.isDisabled(), true)
    assert.equal(await page.getByText(unconfigured, { exact: true }).count(), 0)
  } finally {
    releaseConfiguration()
  }
  const habitUrl = page.url()
  await checkText(page, unconfigured)
  assert.equal(await habitConfirm.isDisabled(), true)

  await page.goto(factUrl('parallel'))
  await checkText(page, unconfigured)
  assert.equal(await confirm(page).isDisabled(), true)
  assert.equal(await archive(page).isDisabled(), true)
  await checkText(page, 'Statement A')
  const history = page.locator('details').filter({ has: page.getByText('Statement H', { exact: true }) })
  await history.locator('summary').click()
  await history.getByRole('link', { name: 'https://example.test/H' }).waitFor()
  await page.goto(factUrl() + '&facts=search&factQuery=Parallel')
  await page.getByRole('link', { name: 'View matched evidence' }).waitFor()
  assert.deepEqual(actions, [])
  console.log('PASS unconfigured disables all three actions; habit, fact, history and search remain readable')

  configuration = 'error'
  await page.goto(habitUrl)
  await checkText(page, 'Could not check human confirmation configuration.')
  assert.equal(await habitConfirm.isDisabled(), true)
  assert.equal(await page.getByText(unconfigured, { exact: true }).count(), 0)
  await checkText(page, 'SCENE-42')
  configuration = 'configured'
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await verify(page, habitConfirm)
  console.log('PASS failed status leaves reads available; retry unlocks verification without writing')
  assert.deepEqual(actions, [['session']])
  await habitConfirm.click()
  await checkText(page, 'Confirmed')
  await checkText(page, 'Archived')
  await checkText(page, 'SCENE-42')
  await page.getByRole('link', { name: 'Recorded skill', exact: true }).click()
  await page.getByRole('link', { name: habit.body }).click()
  await checkText(page, 'SCENE-42')
  console.log('PASS habit dual states, credential focus and explicit action, skill source round trip')

  await icons.getByRole('button', { name: 'Projects', exact: true }).click()
  await panel.getByRole('link', { name: /Test project/ }).click()
  await panel.getByRole('tab', { name: 'Project facts' }).click()
  await trail.getByText('Pending confirmation', { exact: true }).waitFor()
  await checkText(page, 'First registration')
  await checkText(page, 'Correction pending')
  await page.getByRole('link', { name: first.subject }).click()
  await checkText(page, 'No current statement')
  // In-app navigation preserves the verified session; this click is still explicit.
  await confirm(page).click()
  await checkText(page, 'Action saved.')
  assert.deepEqual(actions.at(-1), ['fact', 'F', null])
  console.log('PASS first revision confirmation sends explicit null')

  const otherContext = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true })
  const other = await otherContext.newPage()
  other.setDefaultTimeout(5000)
  await other.goto(factUrl('parallel'))
  await other.getByLabel('Candidate revision to compare').press('Enter')
  await other.getByRole('menuitemradio', { name: /^C/ }).press('Enter')
  await capture(other, 'fact-comparison')
  await other.setViewportSize({ width: 390, height: 844 })
  const mobileMenu = other.getByRole('button', { name: 'Context panel', exact: true })
  await mobileMenu.click()
  await other.getByRole('complementary', { name: 'Context panel' }).getByRole('link', { name: 'All facts' }).waitFor()
  await other.keyboard.press('Escape')
  await mobileMenu.waitFor()
  assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false')
  await capture(other, 'fact-mobile')
  const currentBox = await other.getByText('Statement A', { exact: true }).boundingBox()
  const candidateBox = await other.getByText('Statement C', { exact: true }).boundingBox()
  assert(currentBox && candidateBox && candidateBox.y >= currentBox.y + currentBox.height)
  await verify(other, confirm(other))
  await page.getByRole('link', { name: 'Back to list' }).click()
  await page.getByRole('link', { name: concurrent.subject }).click()
  // Replacing the cookie in the same browser invalidates the older tab's CSRF value.
  const renewal = await context.request.post(origin + '/api/v1/confirmation-session', {
    headers: { Origin: origin }, data: { confirmation_token: 'fixture-credential' },
  })
  assert.equal(renewal.status(), 200)
  await confirm(page).click()
  await verify(page)
  assert.equal(concurrent.current_revision_id, 'A')
  await confirm(page).click()
  await checkText(page, 'Action saved.')
  await confirm(other).click()
  await checkText(other, 'The current statement changed. Compare the revisions again.')
  assert.equal(await confirm(other).isDisabled(), true)
  await checkText(other, 'Statement A')
  await checkText(other, 'Statement C')
  await other.getByRole('button', { name: 'Reload and compare' }).click()
  await checkText(other, 'Statement B')
  await checkText(other, 'Base revision changed')
  assert.equal(await confirm(other).count(), 0)
  assert.deepEqual(actions.slice(-2), [['fact', 'B', 'A'], ['fact', 'C', 'A']])
  console.log('PASS two tabs keep reviewed A/C on 409 and reload B without retrying the mutation')

  const sharedOnly = await browser.newContext({ ignoreHTTPSErrors: true })
  const denied = await sharedOnly.request.post(origin + '/api/v1/projects/p1/facts/archive', {
    headers: { Origin: origin, Authorization: 'Bearer fixture-shared-token' }, data: { ids: ['parallel'] },
  })
  assert.equal(denied.status(), 403)
  assert.equal(concurrent.archived_at, null)
  await sharedOnly.close()
  await page.getByRole('link', { name: 'Back to list' }).click()
  await panel.getByRole('link', { name: 'Search', exact: true }).click()
  await page.getByLabel('Question to look up').fill('Parallel')
  await page.locator('form button[type="submit"]').click()
  await page.getByRole('link', { name: 'View matched evidence' }).click()
  assert.equal(new URL(page.url()).searchParams.get('evidence'), 'B')
  await checkText(page, 'Statement B')
  await page.getByRole('button', { name: 'Archive this fact', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(concurrent.archived_at, null)
  await page.getByRole('button', { name: 'Archive this fact', exact: true }).click()
  await page.locator('[data-action-id="fact.archive"]').click()
  await checkText(page, 'Action saved.')
  await page.getByText(/Archived · human-1/).waitFor()
  await page.getByRole('link', { name: 'Back to list' }).click()
  for (const [q, result] of [
    ['Parallel', 'No facts matched your search'],
    ['index', 'Search index is updating'],
    ['offline', 'Search service is temporarily unavailable'],
  ]) {
    await page.getByLabel('Question to look up').fill(q)
    await page.locator('form button[type="submit"]').click()
    await checkText(page, result)
  }
  await page.goto(factUrl('parallel'))
  await page.getByText(/Archived · human-1/).waitFor()
  await checkText(page, 'Statement B')
  const previous = page.locator('details').filter({ has: page.getByText('Statement A', { exact: true }) })
  await previous.locator('summary').first().focus()
  await page.keyboard.press('Enter')
  await checkText(page, 'Statement A')
  assert.equal(await previous.getByRole('link', { name: 'https://example.test/A' }).getAttribute('href'), 'https://example.test/A')
  console.log('PASS fact archive authority, cancel, audit, search exclusion, and both 503 states')

  await other.goto(factUrl('first'))
  const acceptArchive = other.locator('[data-action-id="fact.archive"]')
  const openArchive = archive(other)
  await openArchive.click()
  await verify(other, acceptArchive)
  await openArchive.click()
  await acceptArchive.click()
  await checkText(other, 'The action conflicted with the current record. Reload before deciding what to do next.')
  assert.equal(await openArchive.isDisabled(), true)
  assert.equal(await other.getByText('Archived', { exact: true }).count(), 0)
  const attempted = actions.length
  await other.getByRole('button', { name: 'Reload record', exact: true }).click()
  await other.getByText(/Archived · other-human/).waitFor()
  assert.equal(await openArchive.count(), 0)
  assert.equal(actions.length, attempted)
  assert.equal(actions.at(-1)?.[0], 'archive-conflict')
  console.log('PASS synthetic archive HTTP 409 blocks writes until reread; reread never replays POST')
} finally {
  await browser?.close()
  await new Promise((done) => server.close(done))
  rmSync(tls, { recursive: true, force: true })
}

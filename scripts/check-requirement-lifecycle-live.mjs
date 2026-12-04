// Called only by scripts/fixtures/requirement_lifecycle_live_test.exs inside its test DB.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [port, slug, parent, leaf, sibling] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const token = 'test-actor-token'
const vite = await createServer({ mode: 'test', cacheDir: 'node_modules/.vite-lifecycle-live',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null,
    proxy: { '/api': { target, changeOrigin: true }, '/socket': { target, ws: true, changeOrigin: true } } } })
const fetchHttp = globalThis.fetch
let browser
try {
  const client = await vite.ssrLoadModule('/src/api/requirementLifecycle.ts')
  const api = await vite.ssrLoadModule('/src/api/requirements.ts')
  globalThis.fetch = (path, init) => {
    assert.match(path, /^\/api\/v1\//)
    return fetchHttp(`${target}${path}`, { ...init, redirect: 'error', headers: { ...init?.headers, Authorization: `Bearer ${token}` } })
  }
  const latest = { optimistic: 30, likely: 60, pessimistic: 120, difficulty: 5, expected: 65 }
  const { data: detail } = await api.getRequirementById(leaf)
  assert.equal(detail.title, 'Renamed CSV')
  assert.equal(detail.workload.task_count, 0)
  assert.equal(detail.status_sequence, 10)
  assert.deepEqual(detail.tracking.estimate, latest)
  const { data: tracking } = await client.getRequirementTracking(leaf)
  assert.equal(tracking.kind, 'leaf')
  assert.equal(tracking.effective_minutes, 135)
  assert.deepEqual(tracking.estimate, latest)
  const { data: log } = await client.getRequirementStatusLog(leaf)
  assert.equal(log.effective_minutes, 135)
  assert.deepEqual(log.entries.map(e => e.sequence), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const { data: rows } = await api.listRequirementOverview(undefined, undefined, 'all')
  assert.deepEqual(rows.find(row => row.id === leaf).tracking.estimate, latest)
  const aggregate = rows.find(row => row.id === parent)
  assert.equal(aggregate.status, 'waiting_analysis')
  assert.equal(aggregate.tracking.kind, 'aggregate')
  assert.equal(aggregate.tracking.completed_leaves, 1)
  assert.equal(aggregate.tracking.missing_estimates, 1)
  assert.equal(aggregate.tracking.estimate, null) // completed leaf does not contribute remaining work
  const { data: unestimated } = await api.createRequirement(slug, { parent_id: parent, title: 'Missing estimate', description: '' })
  assert.equal(unestimated.tracking.estimate, null)
  const points = { optimistic: 1, likely: 2, pessimistic: 3, difficulty: 3 }
  assert.deepEqual((await client.setRequirementEstimate(sibling, points)).data, { ...points, expected: 2 })
  const partial = (await client.getRequirementTracking(parent)).data
  assert.equal(partial.missing_estimates, 1)
  assert.deepEqual(partial.estimate, { optimistic: 1, likely: 2, pessimistic: 3, expected: 2 })
  await assert.rejects(client.setRequirementEstimate(parent, points), { status: 422, code: 'requirement_not_leaf' })
  // Round after adding columns: each open estimate alone would round to zero.
  const small = { optimistic: 0, likely: 0, pessimistic: 2, difficulty: 1 }
  await client.setRequirementEstimate(sibling, small)
  await client.setRequirementEstimate(unestimated.id, small)
  const full = (await client.getRequirementTracking(parent)).data
  assert.equal(full.missing_estimates, 0)
  assert.deepEqual(full.estimate, { optimistic: 0, likely: 0, pessimistic: 4, expected: 1 })
  const command = { command_id: crypto.randomUUID(), expected_sequence: 1, to_status: 'analyzing' }
  const first = (await client.transitionRequirement(unestimated.id, command)).data
  assert.deepEqual((await client.transitionRequirement(unestimated.id, command)).data, first)
  await assert.rejects(client.transitionRequirement(unestimated.id, { ...command, command_id: crypto.randomUUID() }),
    { status: 409, code: 'requirement_version_conflict' })
  globalThis.fetch = fetchHttp

  await vite.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
  const page = await browser.newPage({ locale: 'en-US' })
  const obsolete = []
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', req => { if (/\/estimate-(?:history|requests)/.test(req.url())) obsolete.push(req.url()) })
  // Only the browser installation config is supplied; requirement detail and log are real HTTP reads.
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: token, resourceLinkAllowedHosts: [] } }))
  await page.goto(new URL(`requirements/${leaf}`, vite.resolvedUrls.local[0]).href)
  const panel = page.getByRole('article').getByRole('region').filter({ hasText: /135 min/ })
  await panel.getByText(/\b65 min\b/).waitFor()
  for (const value of ['30 min', '60 min', '120 min', 'Difficulty: 5']) await panel.getByText(value, { exact: true }).waitFor()
  await panel.getByText('Status log', { exact: true }).click()
  await panel.getByText('#10', { exact: true }).waitFor()
  assert.deepEqual(pageErrors, [])
  assert.deepEqual(obsolete, [])
  console.log('PASS: two MCP HTTP writers → REST list/detail/tracking → real page: 30/60/120, difficulty 5, expected 65; effective time 135, ten log entries. Partial parent, replay and 409 verified.')
} finally {
  globalThis.fetch = fetchHttp
  await browser?.close()
  await vite.close()
}

// Called only by scripts/fixtures/requirement_lifecycle_live_test.exs inside its test DB.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [port, parent, leaf, sibling] = process.argv.slice(2)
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
  const latest = { optimistic: 30, likely: 60, pessimistic: 120, difficulty: 5, complexity: 3, expected: 65 }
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
  const { data: rows } = await api.listRequirements(undefined, 'all')
  assert.deepEqual(rows.find(row => row.id === leaf).tracking.estimate, latest)
  const aggregate = rows.find(row => row.id === parent)
  assert.equal(aggregate.status, 'backlog')
  assert.equal(aggregate.tracking.kind, 'aggregate')
  assert.equal(aggregate.tracking.completed_leaves, 1)
  assert.equal(aggregate.tracking.missing_estimates, 1)
  assert.deepEqual(aggregate.tracking.estimate, { optimistic: 30, likely: 60, pessimistic: 120, expected: 65 }) // the completed leaf remains in the total
  const { data: unestimated } = await api.createRequirement({ parent_id: parent, title: 'Missing estimate', description: '' })
  assert.equal(unestimated.tracking.estimate, null)
  const points = { optimistic: 1, likely: 2, pessimistic: 3, difficulty: 3, complexity: 3 }
  assert.deepEqual((await client.setRequirementEstimate(sibling, points)).data, { ...points, expected: 2 })
  const partial = (await client.getRequirementTracking(parent)).data
  assert.equal(partial.missing_estimates, 1)
  assert.deepEqual(partial.estimate, { optimistic: 31, likely: 62, pessimistic: 123, expected: 67 })
  await assert.rejects(client.setRequirementEstimate(parent, points), { status: 422, code: 'requirement_not_leaf' })
  // Round after adding columns: each open estimate alone would round to zero.
  const small = { optimistic: 0, likely: 0, pessimistic: 2, difficulty: 1, complexity: 3 }
  await client.setRequirementEstimate(sibling, small)
  await client.setRequirementEstimate(unestimated.id, small)
  const full = (await client.getRequirementTracking(parent)).data
  assert.equal(full.missing_estimates, 0)
  assert.deepEqual(full.estimate, { optimistic: 30, likely: 60, pessimistic: 124, expected: 66 })
  const command = { command_id: crypto.randomUUID(), expected_sequence: 1, to_status: 'in_design' }
  const first = (await client.transitionRequirement(unestimated.id, command)).data
  assert.deepEqual((await client.transitionRequirement(unestimated.id, command)).data, first)
  await assert.rejects(client.transitionRequirement(unestimated.id, { ...command, command_id: crypto.randomUUID() }),
    { status: 409, code: 'requirement_version_conflict' })
  const close = { command_id: crypto.randomUUID(), expected_sequence: 2, to_status: 'todo', minutes: 0 }
  const closed = (await client.transitionRequirement(unestimated.id, close)).data
  assert.equal(closed.reported_minutes, 0)
  const beforeReplay = (await client.getRequirementStatusLog(unestimated.id)).data
  assert.deepEqual((await client.transitionRequirement(unestimated.id, close)).data, closed)
  await assert.rejects(client.transitionRequirement(unestimated.id, { ...close, minutes: 25 }), { status: 409, code: 'request_id_conflict' })
  await assert.rejects(client.transitionRequirement(unestimated.id, { ...close, to_status: 'failed' }),
    { status: 422, code: 'validation_error' })
  await assert.rejects(api.searchRequirements({ status: 'failed', name: '', labelIds: [], match: 'any' }, 'created'),
    { status: 400, code: 'bad_request' })
  const afterReplay = (await client.getRequirementStatusLog(unestimated.id)).data
  assert.equal(afterReplay.status_sequence, beforeReplay.status_sequence)
  assert.equal(afterReplay.entries.length, beforeReplay.entries.length)
  assert.equal(afterReplay.effective_minutes, beforeReplay.effective_minutes)
  const group = (await api.createRequirement({ title: 'Six-state totals', description: '' })).data
  for (const [status, minutes, budget, archived] of [
    ['todo', 10, 30], ['done', 25, null], ['cancelled', 5, 50], ['done', 7, 20, true],
  ]) {
    const { id } = (await api.createRequirement({ parent_id: group.id, title: `${status} ${minutes}m`, description: '' })).data
    if (budget !== null) await client.setRequirementEstimate(id, { ...points, optimistic: budget, likely: budget, pessimistic: budget })
    await client.transitionRequirement(id, { command_id: crypto.randomUUID(), expected_sequence: 1, to_status: 'in_progress' })
    await client.transitionRequirement(id, { command_id: crypto.randomUUID(), expected_sequence: 2, to_status: status, minutes })
    if (archived) await api.archiveRequirement(id)
  }
  const totals = (await client.getRequirementTracking(group.id)).data
  assert.deepEqual(totals, { kind: 'aggregate', as_of: totals.as_of, total_leaves: 3, completed_leaves: 1,
    cancelled_leaves: 1, effective_minutes: 40, missing_estimates: 1,
    estimate: { optimistic: 30, likely: 30, pessimistic: 30, expected: 30 } })
  globalThis.fetch = fetchHttp

  await vite.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce', viewport: { width: 1360, height: 960 } })
  const obsolete = []
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', req => { if (/\/estimate-(?:history|requests)/.test(req.url())) obsolete.push(req.url()) })
  // Requirement detail and log are real HTTP reads; configure the isolated browser token.
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: token, resourceLinkAllowedHosts: [] } }))
  // Actor menus are peripheral to this screen and the test endpoint injects an actor mock.
  await page.route('**/api/v1/actors', route => route.fulfill({ json: { data: [] } }))
  await page.goto(new URL(`requirements/${leaf}`, vite.resolvedUrls.local[0]).href)
  const panel = page.locator('#workbench-context')
  await panel.getByText('Estimate', { exact: true }).waitFor()
  await panel.getByText(/135 \/ 65/).waitFor()
  await panel.getByText('(30/60/120)', { exact: true }).waitFor()
  await panel.locator('[title="Difficulty: 5"]').waitFor()
  const article = page.getByRole('article')
  await panel.getByRole('button', { name: 'Status log', exact: true }).click()
  await article.getByText('#10', { exact: true }).waitFor()
  await article.getByText(/In Design → In Progress/).waitFor()
  if (process.env.LIFECYCLE_SCREENSHOTS) {
    await mkdir(process.env.LIFECYCLE_SCREENSHOTS, { recursive: true })
    await panel.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(process.env.LIFECYCLE_SCREENSHOTS, 'rinto-125-v017-live-leaf.png') })
  }
  await page.goto(new URL(`requirements/${group.id}`, vite.resolvedUrls.local[0]).href)
  await panel.getByText(/40 \/ 30/).waitFor()
  await panel.getByRole('button', { name: 'Unestimated leaves: 1' }).click()
  await article.getByRole('button', { name: 'done 25m', exact: true }).waitFor()
  assert.equal(await article.getByRole('button', { name: /^(todo 10m|cancelled 5m|done 7m)$/ }).count(), 0)
  console.log('PASS: 3/1/1 leaves, actual 40, budget 30, only Done missing; removed filter 400, invalid replay 422.')
  assert.deepEqual(pageErrors, [])
  assert.deepEqual(obsolete, [])
  console.log('PASS: two MCP HTTP writers → REST list/detail/tracking → real page: 30/60/120, difficulty 5, expected 65; effective time 135, ten log entries. Partial parent, replay and 409 verified.')
} finally {
  globalThis.fetch = fetchHttp
  await browser?.close()
  await vite.close()
}

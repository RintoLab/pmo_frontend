// Called by scripts/fixtures/requirement_lifecycle_live_test.exs inside its SQL sandbox.
// No external host, production credential or arbitrary path is accepted.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const [port, slug, parent, leaf, sibling, failedId] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const vite = await createServer({ configFile: false, appType: 'custom',
  resolve: { alias: { '@': fileURLToPath(new URL('../src/', import.meta.url)) } },
  server: { middlewareMode: true, hmr: false, watch: null } })
const fetchHttp = globalThis.fetch
try {
  globalThis.fetch = (path, init) => {
    assert.match(path, /^\/api\/v1\//)
    return fetchHttp(`http://127.0.0.1:${port}${path}`, { ...init, redirect: 'error',
      headers: { ...init?.headers, Authorization: 'Bearer test-actor-token' } })
  }
  const client = await vite.ssrLoadModule('/src/api/requirementLifecycle.ts')
  const api = await vite.ssrLoadModule('/src/api/requirements.ts')
  const { data: tracking } = await client.getRequirementTracking(leaf)
  assert.equal(tracking.kind, 'leaf')
  assert.equal(tracking.effective_minutes, 135)
  assert.equal(tracking.remaining_minutes, 0)
  const { data: detail } = await api.getRequirementById(leaf)
  assert.equal(detail.tracking.effective_minutes, 135)
  assert.equal(detail.workload.task_count, 0)
  const { data: log } = await client.getRequirementStatusLog(leaf)
  assert.equal(log.effective_minutes, 135)
  assert.deepEqual(log.entries.map(e => e.sequence), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const { data: history } = await client.getRequirementEstimateHistory(leaf)
  assert.deepEqual(history.snapshots.map(({ snapshot: s, comparison: c }) =>
    [s.kind, s.result.estimated_minutes, s.effective_seconds_at_cutoff, c.actual_minutes, c.error_minutes]),
  [['initial', 90, 900, 120, -30], ['reestimate', 70, 4500, 60, 10]])
  for (const { snapshot } of history.snapshots) {
    assert.deepEqual((await client.getRequirementEstimateRequest(leaf, snapshot.id)).data, snapshot)
  }
  const { data: rows } = await api.listRequirementOverview(undefined, undefined, 'all')
  const aggregate = rows.find(row => row.id === parent)
  assert.equal(aggregate.status, 'waiting_analysis')
  assert.equal(aggregate.tracking.kind, 'aggregate')
  assert.equal(aggregate.tracking.completed_leaves, 1)
  assert.equal(aggregate.tracking.total_leaves, 2)
  assert.equal(aggregate.tracking.missing_estimates, 1)
  assert.equal(aggregate.tracking.remaining_minutes, 0) // partial, not a known zero total
  const failed = (await client.getRequirementEstimateRequest(sibling, failedId)).data
  assert.equal(failed.state, 'failed')
  assert.equal((await client.getRequirementTracking(sibling)).data.remaining_minutes, null)
  const retry = (await client.retryRequirementEstimate(sibling, failedId, failed.attempt)).data
  assert.equal(retry.id, failed.id)
  assert.equal(retry.state, 'pending')
  assert.equal(retry.attempt, 2)
  assert.equal(retry.cutoff_at, failed.cutoff_at)
  assert.deepEqual(retry.input, failed.input)

  const { data: fresh } = await api.createRequirement(slug, { title: 'Client command fixture', description: '' })
  const command = { command_id: crypto.randomUUID(), expected_sequence: fresh.status_sequence, to_status: 'analyzing' }
  const entry = (await client.transitionRequirement(fresh.id, command)).data
  assert.deepEqual((await client.transitionRequirement(fresh.id, command)).data, entry)
  await assert.rejects(client.transitionRequirement(fresh.id, { ...command, command_id: crypto.randomUUID() }),
    { status: 409, code: 'requirement_version_conflict' })
  const next = (await client.transitionRequirement(fresh.id, {
    command_id: crypto.randomUUID(), expected_sequence: entry.sequence, to_status: 'waiting_execution',
  })).data
  const requested = (await client.requestRequirementEstimate(fresh.id, {
    request_id: crypto.randomUUID(), kind: 'initial', expected_sequence: next.sequence, expected_scope_revision: next.scope_revision,
  })).data
  assert.equal(requested.state, 'pending')
  assert.equal(requested.input.status, 'waiting_execution')
  console.log('PASS: seven REST operations; MCP snapshots; 135 total / 120 initial / 60 reestimate; retry, aggregate, idempotency and conflict.')
} finally {
  globalThis.fetch = fetchHttp
  await vite.close()
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRequirementById, listRequirements } from './requirements'
import {
  getRequirementEstimateHistory, getRequirementEstimateRequest, getRequirementStatusLog, getRequirementTracking,
  requestRequirementEstimate, retryRequirementEstimate, transitionRequirement,
} from './requirementLifecycle'
import type { EstimateSnapshot, RequirementEstimateRequest, RequirementLeafTracking, RequirementStatusEntry } from '@/types/requirementLifecycle'

const at = '2026-12-04T12:00:00Z'
const id = 'req/id'
const requestId = 'estimate/id'
const root = '/api/v1/requirements/req%2Fid'
const frozen = {
  id: requestId, requirement_id: id, requested_by: 'owner', kind: 'initial', basis: 'remaining',
  scope_revision: 1, status_sequence: 3, cutoff_at: at, effective_seconds_at_cutoff: 900,
  input: { title: 'CSV', description: 'Export CSV', status: 'waiting_execution' },
} as const
const pending: RequirementEstimateRequest = { ...frozen, attempt: 1, state: 'pending', resolved_at: null,
  estimated_by: null, failure_reason: null, current_at_submission: null, result: null }
const snapshot: EstimateSnapshot = { ...frozen, attempt: 1, state: 'succeeded', resolved_at: at,
  estimated_by: 'estimator', failure_reason: null, current_at_submission: true,
  result: { estimated_minutes: 90, difficulty: 'moderate', rationale: 'export and verify', uncertainty: 'no references',
    skill_version: 'fixture/v1', reference_snapshot_ids: [] } }
const emptyLeaf: RequirementLeafTracking = { kind: 'leaf', as_of: at, status_since: at, effective_minutes: 15,
  remaining_minutes: null, current_estimate: null, latest_request: null }
const evidence = { issue_id: 'main-issue', evidence: 'Whole item reviewed at verified version' }
const entry: RequirementStatusEntry = { id: 'entry', requirement_id: id, actor_id: 'reviewer', sequence: 5, scope_revision: 1,
  from_status: 'executing', to_status: 'waiting_acceptance', occurred_at: at, command_id: 'cmd', source: 'multica_review_pass',
  review_evidence: evidence, leaf_at_transition: true }

function serve(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('requirement lifecycle REST contract', () => {
  it('posts the explicit command once, with its original replay key, sequence and whole-item evidence', async () => {
    const fetcher = serve({ data: entry })
    const input = { command_id: 'cmd', expected_sequence: 4, to_status: entry.to_status, review_evidence: evidence }
    expect((await transitionRequirement(id, input)).data).toEqual(entry)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/transitions`, expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

  it('gets the ordered log, preserving the creation event and the server cutoff', async () => {
    const creation = { ...entry, sequence: 1, from_status: null, to_status: 'waiting_analysis', command_id: null, review_evidence: null, source: 'rest' }
    const data = { requirement_id: id, status: 'waiting_analysis', scope_revision: 1, status_sequence: 1, as_of: at, effective_minutes: 0, entries: [creation] }
    const fetcher = serve({ data })
    const signal = new AbortController().signal
    expect((await getRequirementStatusLog(id, signal)).data).toEqual(data)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/status-log`, expect.objectContaining({ method: 'GET', signal }))
  })

  it.each([emptyLeaf, { ...emptyLeaf, remaining_minutes: 40, current_estimate: snapshot,
    latest_request: { id: 'another', state: 'failed', attempt: 1, failure_reason: 'unavailable' } },
  { kind: 'aggregate', as_of: at, effective_minutes: 135, remaining_minutes: 0, missing_estimates: 1,
    total_leaves: 2, completed_leaves: 1, cancelled_leaves: 0 }])('keeps leaf estimates and partial descendant sums distinct', async data => {
    const fetcher = serve({ data })
    expect((await getRequirementTracking(id)).data).toEqual(data)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/tracking`, expect.objectContaining({ method: 'GET' }))
  })

  it('pairs the initial and later forecast with their own cutoff, not the total 135 minutes', async () => {
    const snapshots = [
      { snapshot, comparison: { state: 'comparable', completion_sequence: 10, actual_minutes: 120, error_minutes: -30 } },
      { snapshot: { ...snapshot, id: 'second', kind: 'reestimate', status_sequence: 5, effective_seconds_at_cutoff: 4500,
        result: { ...snapshot.result, estimated_minutes: 70 } },
      comparison: { state: 'comparable', completion_sequence: 10, actual_minutes: 60, error_minutes: 10 } },
    ]
    const fetcher = serve({ data: { requirement_id: id, snapshots, calibration: [] } })
    expect((await getRequirementEstimateHistory(id)).data.snapshots).toEqual(snapshots)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/estimate-history`, expect.objectContaining({ method: 'GET' }))
  })

  it('starts, reads and retries the same request with the observed attempt, without submitting a new forecast', async () => {
    const input = { request_id: requestId, expected_sequence: 3, expected_scope_revision: 1, kind: 'initial' } as const
    const post = serve({ data: pending }, 202)
    expect((await requestRequirementEstimate(id, input)).data).toEqual(pending)
    expect(post).toHaveBeenCalledExactlyOnceWith(`${root}/estimate-requests`, expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
    const path = `${root}/estimate-requests/estimate%2Fid`
    const failed = { ...pending, state: 'failed', failure_reason: 'unavailable', estimated_by: 'agent', resolved_at: at }
    const get = serve({ data: failed })
    expect((await getRequirementEstimateRequest(id, requestId)).data).toEqual(failed)
    expect(get).toHaveBeenCalledExactlyOnceWith(path, expect.objectContaining({ method: 'GET' }))
    const retry = serve({ data: { ...pending, attempt: 2 } }, 202)
    expect((await retryRequirementEstimate(id, requestId, 1)).data).toMatchObject({ id: requestId, attempt: 2, cutoff_at: at, result: null })
    expect(retry).toHaveBeenCalledExactlyOnceWith(`${path}/retry`, expect.objectContaining({ method: 'POST', body: '{"expected_attempt":1}' }))
  })

  it.each([[403, 'requirement_actor_forbidden'], [404, 'not_found'], [409, 'requirement_version_conflict'], [422, 'invalid_requirement_transition']] as const)(
    'preserves %i/%s without automatic replay or fallback PATCH', async (status, code) => {
      const fetcher = serve({ error: code, message: 'Rejected' }, status)
      await expect(transitionRequirement(id, { expected_sequence: 4, to_status: 'waiting_acceptance', command_id: 'cmd' })).rejects.toMatchObject({ status, code })
      expect(fetcher).toHaveBeenCalledTimes(1)
    })

  it('rejects missing tracking on detail and list, rather than falling back to Task workload', async () => {
    const legacy = { status: 'draft', workload: { task_count: 1 } }
    serve({ data: legacy })
    await expect(getRequirementById(id)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: [legacy] })
    await expect(listRequirements('project')).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('rejects invalid discriminants, a success without result, and a missing paired actual', async () => {
    serve({ data: { ...emptyLeaf, kind: 'parent' } })
    await expect(getRequirementTracking(id)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: { ...snapshot, result: null } })
    await expect(getRequirementEstimateRequest(id, requestId)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: { requirement_id: id, snapshots: [{ snapshot, comparison: { state: 'comparable', completion_sequence: 10 } }], calibration: [] } })
    await expect(getRequirementEstimateHistory(id)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

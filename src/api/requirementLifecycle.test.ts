import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRequirementById, listRequirements } from './requirements'
import {
  getRequirementStatusLog, getRequirementTracking, setRequirementEstimate, transitionRequirement,
} from './requirementLifecycle'
import type { RequirementStatusEntry } from '@/types/requirementLifecycle'

const at = '2026-12-04T12:00:00Z'
const id = 'req/id'
const root = '/api/v1/requirements/req%2Fid'
const leaf = { kind: 'leaf', as_of: at, status_since: at, effective_minutes: 135 } as const
const estimate = { optimistic: 30, likely: 60, pessimistic: 120, difficulty: 5, complexity: 3, expected: 65 } as const

const entry: RequirementStatusEntry = { id: 'entry', requirement_id: id, actor_id: 'reviewer', sequence: 5,
  from_status: 'in_progress', to_status: 'done', occurred_at: at, command_id: 'cmd', source: 'rest',
  reported_minutes: 0, leaf_at_transition: true }

function serve(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('requirement lifecycle REST contract', () => {
  it('posts the explicit command once, with its original replay key, sequence and explicit zero minutes', async () => {
    const fetcher = serve({ data: entry })
    const input = { command_id: 'cmd', expected_sequence: 4, to_status: entry.to_status, minutes: 0 }
    expect((await transitionRequirement(id, input)).data).toEqual(entry)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/transitions`, expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

  it('gets the ordered log, preserving the creation event and the server cutoff', async () => {
    const creation = { ...entry, sequence: 1, from_status: null, to_status: 'backlog', command_id: null, reported_minutes: null, source: 'rest' }
    const data = { requirement_id: id, status: 'backlog', status_sequence: 1, as_of: at, effective_minutes: 0, entries: [creation] }
    const fetcher = serve({ data })
    const signal = new AbortController().signal
    expect((await getRequirementStatusLog(id, signal)).data).toEqual(data)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/status-log`, expect.objectContaining({ method: 'GET', signal }))
  })

  it('replaces all five values with PUT; never sends read-only expected or any revision', async () => {
    const fetcher = serve({ data: estimate })
    expect((await setRequirementEstimate(id, estimate)).data).toEqual(estimate)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/estimate`, expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ optimistic: 30, likely: 60, pessimistic: 120, difficulty: 5, complexity: 3 }),
    }))
  })

  it('surfaces an atomic re-estimate refusal without any fallback write', async () => {
    const fetcher = serve({ error: 'schedule_no_capacity', message: 'No complete schedule slot was found within 52 weeks.' }, 422)
    await expect(setRequirementEstimate(id, estimate)).rejects.toMatchObject({ code: 'schedule_no_capacity', status: 422 })
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/estimate`, expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ optimistic: 30, likely: 60, pessimistic: 120, difficulty: 5, complexity: 3 }),
    }))
  })

  it('rejects a saved estimate missing its complexity', async () => {
    serve({ data: { ...estimate, complexity: undefined } })
    await expect(setRequirementEstimate(id, estimate)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  const aggregate = { kind: 'aggregate', as_of: at, effective_minutes: 135, total_leaves: 2, completed_leaves: 0,
    cancelled_leaves: 0, missing_estimates: 1 }
  it.each([{ ...leaf, estimate }, { ...leaf, estimate: null }, { ...aggregate, missing_estimates: 2, estimate: null },
    { ...aggregate, estimate: { optimistic: 0, likely: 0, pessimistic: 0, expected: 0 } },
    { ...aggregate, missing_estimates: 0, estimate: { optimistic: 0, likely: 2147483648, pessimistic: 4294967296, expected: 2147483648 } },
  ])('preserves the server estimate, including unknown versus known zero', async data => {
    const fetcher = serve({ data })
    expect((await getRequirementTracking(id)).data).toEqual(data)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${root}/tracking`, expect.objectContaining({ method: 'GET' }))
  })

  it('rejects obsolete aggregates even when the removed counter is zero', async () => {
    const tracking = { ...aggregate, estimate: null, failed_leaves: 0 }
    serve({ data: tracking })
    await expect(getRequirementTracking(id)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: [{ status: 'cancelled', status_sequence: 2, tracking }] })
    await expect(listRequirements()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('rejects a removed status on both detail and log without translating it to cancelled', async () => {
    serve({ data: { status: 'failed', status_sequence: 2, tracking: { ...leaf, estimate: null } } })
    await expect(getRequirementById(id)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: { requirement_id: id, status: 'failed', status_sequence: 2, as_of: at, effective_minutes: 0, entries: [] } })
    await expect(getRequirementStatusLog(id)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it.each([{ ...leaf }, { ...leaf, estimate: { ...estimate, difficulty: 4 } },
    { ...leaf, estimate: { ...estimate, pessimistic: 59 } }, { ...leaf, estimate: { ...estimate, optimistic: 0.5 } },
    { ...leaf, estimate: { ...estimate, pessimistic: 2147483648 } }, { ...aggregate, estimate },
  ])('rejects a malformed estimate rather than showing zero or using Task data', async data => {
    serve({ data })
    await expect(getRequirementTracking(id)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it.each([[403, 'forbidden'], [404, 'not_found'], [409, 'requirement_version_conflict'], [422, 'invalid_requirement_transition']] as const)(
    'preserves %i/%s without automatic replay or fallback PATCH', async (status, code) => {
      const fetcher = serve({ error: code, message: 'Rejected' }, status)
      await expect(transitionRequirement(id, { expected_sequence: 4, to_status: 'done', command_id: 'cmd' })).rejects.toMatchObject({ status, code })
      expect(fetcher).toHaveBeenCalledTimes(1)
    })

  it.each([
    { ...entry, from_status: 'executing' },
    { ...entry, from_status: 'failed' },
    { ...entry, to_status: 'failed' },
    { ...entry, source: 'multica_review_pass' },
    { ...entry, reported_minutes: undefined },
    { ...entry, reported_minutes: 2147483648 },
    { ...entry, review_evidence: null },
  ])('rejects incompatible status entries', async bad => {
    serve({ data: bad })
    await expect(transitionRequirement(id, { command_id: 'cmd', expected_sequence: 4, to_status: 'done' }))
      .rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('does not confuse non-JSON or broken JSON with a version mismatch', async () => {
    for (const type of ['text/html', 'application/json']) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': type } })))
      await expect(getRequirementStatusLog(id)).rejects.toMatchObject({ code: 'invalid_json' })
    }
  })

  it('rejects missing tracking on detail and list, rather than falling back to Task workload', async () => {
    const legacy = { status: 'draft', workload: { task_count: 1 } }
    serve({ data: legacy })
    await expect(getRequirementById(id)).rejects.toMatchObject({ code: 'invalid_response' })
    serve({ data: [legacy] })
    await expect(listRequirements()).rejects.toMatchObject({ code: 'invalid_response' })
  })

})

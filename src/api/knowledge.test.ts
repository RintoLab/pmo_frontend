import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadRuntimeConfig } from '@/config'
import {
  confirmFact, confirmHabit, confirmRevision, confirmSkill, getFactApproval, getKnowledge, getRevisionSnapshot,
  listKnowledge, rejectFact, rejectRevision, requestFactExploration, requestResourceExploration,
} from '@/api/knowledge'

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('knowledge API', () => {
  it.each(['habit', 'fact'] as const)('applies independent filters to the %s projection', async tab => {
    const mock = stubFetch({ tab, records: [], labels: [] })
    const { signal } = new AbortController()
    await listKnowledge(tab, {}, signal)
    await listKnowledge(tab, { confirmed: false, archived: true, labelId: 'label/id' }, signal)
    await listKnowledge(tab, { labelIds: ['A', 'B'] }, signal)
    await listKnowledge(tab, { labelIds: ['A', 'B'], labelMatch: 'all' }, signal)
    await listKnowledge(tab, { labelIds: [], labelMatch: 'all', confirmed: true, archived: false }, signal)
    expect(mock.mock.calls.map(([path, init]) => [path, init?.signal])).toEqual([
      [`/api/v1/knowledge-library?tab=${tab}`, signal],
      [`/api/v1/knowledge-library?tab=${tab}&label_id=label%2Fid&confirmed=false&archived=true`, signal],
      [`/api/v1/knowledge-library?tab=${tab}&label_ids=A%2CB&label_match=any`, signal],
      [`/api/v1/knowledge-library?tab=${tab}&label_ids=A%2CB&label_match=all`, signal],
      [`/api/v1/knowledge-library?tab=${tab}&confirmed=true&archived=false`, signal],
    ])
  })

  it('requests the management skill list with the selected label ID', async () => {
    const labels = [{ id: '00000000-0000-7000-8000-000000000001', property_id: '00000000-0000-7000-8000-000000000010', position: 0, name: 'area', value: 'release' }]
    const view = { tab: 'skill', records: [], labels }
    const mock = stubFetch(view)
    const { signal } = new AbortController()
    await expect(listKnowledge('skill', { labelId: labels[0].id }, signal)).resolves.toEqual(view)
    expect(mock).toHaveBeenCalledExactlyOnceWith('/api/v1/knowledge-library?tab=skill&label_id=00000000-0000-7000-8000-000000000001',
      expect.objectContaining({ method: 'GET', signal }))
  })

  it.each(['any', 'all'] as const)('requests skill labels with %s matching and omits both parameters when cleared', async labelMatch => {
    const mock = stubFetch({ tab: 'skill', records: [], labels: [] })
    await listKnowledge('skill', { labelIds: ['a', 'b'], labelMatch })
    await listKnowledge('skill', { labelIds: [], labelMatch })
    expect(mock.mock.calls.map(([path]) => path)).toEqual([
      `/api/v1/knowledge-library?tab=skill&label_ids=a%2Cb&label_match=${labelMatch}`,
      '/api/v1/knowledge-library?tab=skill',
    ])
  })

  it('reads a fact detail by ID only and rejects a contradictory candidate snapshot', async () => {
    const detail = { id: 'some/fact', current_revision_id: 'A', archived_at: null, current: { id: 'A' }, history: [],
      pending: [{ id: 'B', statement: 'correction', state: 'pending', confirmed_at: null, base_revision_id: 'A' }] }
    const view = { tab: 'fact', detail, labels: [], changes: [] }
    const mock = stubFetch(view)
    await expect(getKnowledge('fact', detail.id)).resolves.toEqual(view)
    expect(mock).toHaveBeenCalledExactlyOnceWith('/api/v1/knowledge-library?tab=fact&id=some%2Ffact', expect.anything())
    stubFetch({ ...view, detail: { ...detail, current: { id: 'old' } } })
    await expect(getKnowledge('fact', detail.id)).rejects.toMatchObject({ code: 'invalid_response' })
    stubFetch({ ...view, detail: { ...detail, current_revision_id: null, current: null } })
    await expect(getKnowledge('fact', detail.id)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('rejects malformed labels and unusable sequence values instead of authorizing a write', async () => {
    stubFetch({ tab: 'skill', records: [], labels: [{ id: 'uuid', name: 'topic' }] })
    await expect(listKnowledge('skill', {})).rejects.toMatchObject({ code: 'invalid_response' })
    stubFetch({ tab: 'habit', detail: { id: 'h', body: 'body', content_seq: 0, skills: [], confirmed_at: null, archived_at: null },
      labels: [], changes: [] })
    await expect(getKnowledge('habit', 'h')).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('requires exact skill content and a version for each declared source', async () => {
    const source = { habit_id: 'habit', content_seq: 1, latest_content_seq: 2, fully_covered: true, review_needed: true }
    const detail = { id: 'skill', content_seq: 2, approved: false, body: 'Verify the evidence.', sources: [source] }
    const view = { tab: 'skill', detail, labels: [], changes: [] }

    stubFetch(view)
    await expect(getKnowledge('skill', detail.id)).resolves.toEqual(view)
    stubFetch({ ...view, detail: { ...detail, body: null } })
    await expect(getKnowledge('skill', detail.id)).rejects.toMatchObject({ code: 'invalid_response' })
    stubFetch({ ...view, detail: { ...detail, sources: [{ ...source, content_seq: null }] } })
    await expect(getKnowledge('skill', detail.id)).rejects.toMatchObject({ code: 'invalid_response' })
    for (const bad of [{ habit_id: '' }, { latest_content_seq: null }, { fully_covered: 'yes' }, { review_needed: null }]) {
      stubFetch({ ...view, detail: { ...detail, sources: [{ ...source, ...bad }] } })
      await expect(getKnowledge('skill', detail.id)).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })

  const actions = [
    ['confirm a habit', () => confirmHabit('habit/one', 7), '/habits/habit%2Fone/confirm',
      { expected_content_seq: 7 }, { id: 'habit/one', content_seq: 7 }],
    ['confirm a first revision', () => confirmFact('fact/one', 'candidate/one', null), '/facts/fact%2Fone/confirm',
      { revision_id: 'candidate/one', expected_current_revision_id: null }, { fact_id: 'fact/one', revision_id: 'candidate/one', current_revision_id: 'candidate/one' }],
    ['confirm a correction', () => confirmFact('fact', 'seen-candidate', 'seen-current'), '/facts/fact/confirm',
      { revision_id: 'seen-candidate', expected_current_revision_id: 'seen-current' }, { fact_id: 'fact', revision_id: 'seen-candidate', current_revision_id: 'seen-candidate' }],
    ['confirm a skill', () => confirmSkill('skill', 8), '/skills/skill/confirm',
      { expected_content_seq: 8 }, { skill_id: 'skill', content_seq: 8 }],
  ] as const

  it.each(actions)('can %s with the rendered version and ordinary API authentication', async (_name, invoke, path, body, result) => {
    await loadRuntimeConfig(async () => Response.json({ apiToken: 'ordinary-test-token', resourceLinkAllowedHosts: [] }))
    vi.stubGlobal('location', new URL('http://localhost/habits'))
    const mock = stubFetch({ ...result, status: 'confirmed' })
    await expect(invoke()).resolves.toBe('confirmed')
    expect(mock).toHaveBeenCalledExactlyOnceWith(`/api/v1${path}`, expect.objectContaining({
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ordinary-test-token' },
      body: JSON.stringify(body),
    }))
    stubFetch({ ...result, status: 'already_confirmed' })
    await expect(invoke()).resolves.toBe('already_confirmed')
  })

  it.each(actions)('does not retry a rejected attempt to %s', async (_name, invoke) => {
    for (const status of [401, 409]) {
      const fetchMock = stubFetch({ error: status === 401 ? 'unauthorized' : 'conflict' }, status)
      await expect(invoke()).rejects.toMatchObject({ status })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  })

  it('reads the exact fact and revision with cache bypass, and refuses mismatched review targets', async () => {
    const data = { fact_id: 'fact/one', revision_id: 'candidate/one', classification: 'current_pending',
      current_revision_id: null, pending_revision_id: 'candidate/one', base_revision_id: null, archived_at: null,
      reviewable: true, subject: 'Subject', applies_to: null, statement: 'Statement', evidence: null, proposed_at: '2026-12-04',
      proposed_by: null, reviewed_at: null, reviewed_by: null, snapshot_backfilled: false }
    const { signal } = new AbortController()
    const mock = stubFetch(data)
    await expect(getFactApproval(data.fact_id, data.revision_id, signal)).resolves.toEqual(data)
    expect(mock).toHaveBeenCalledExactlyOnceWith('/api/v1/facts/fact%2Fone/revisions/candidate%2Fone/approval',
      expect.objectContaining({ method: 'GET', cache: 'no-store', signal }))
    for (const mismatch of [{ revision_id: 'another' }, { pending_revision_id: 'another' }, { reviewable: false }]) {
      stubFetch({ ...data, ...mismatch })
      await expect(getFactApproval(data.fact_id, data.revision_id)).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })

  it('rejects or requests exploration only for the exact displayed revision', async () => {
    const target = { fact_id: 'F', revision_id: 'B' }
    const reject = stubFetch({ ...target, status: 'rejected' })
    await rejectFact('F', 'B')
    expect(reject).toHaveBeenCalledExactlyOnceWith('/api/v1/facts/F/reject', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ revision_id: 'B' }),
    }))
    const explore = stubFetch({ ...target, exploration_request_id: 'exploration-id' })
    await requestFactExploration('F', 'B', 'stable-id', 'What supports the claim?')
    expect(explore).toHaveBeenCalledExactlyOnceWith('/api/v1/facts/F/explorations', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ revision_id: 'B', request_id: 'stable-id', question: 'What supports the claim?' }),
    }))
    stubFetch({ ...target, revision_id: 'C', status: 'rejected', exploration_request_id: 'other-id' })
    await expect(rejectFact('F', 'B')).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(requestFactExploration('F', 'B', 'stable-id', 'What supports the claim?')).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('reads the exact Habit snapshot and rejects an inconsistent live approval target', async () => {
    const body = { habit_id: 'habit/one', revision_id: 'r/2', classification: 'current_pending',
      current_revision_id: 'r1', pending_revision_id: 'r/2', base_revision_id: 'r1', archived_at: null,
      reviewable: true, subject: '', applies_to: null, evidence: 'Snapshot evidence', body: 'Historical rule',
      content_seq: 2, proposed_at: '2026-12-04', proposed_by: null, reviewed_at: null, reviewed_by: null, snapshot_backfilled: false }
    const read = stubFetch(body)
    await expect(getRevisionSnapshot('habit', body.habit_id, body.revision_id)).resolves.toMatchObject({
      statement: body.body, evidence: body.evidence, content_seq: 2,
    })
    expect(read).toHaveBeenCalledExactlyOnceWith('/api/v1/habits/habit%2Fone/revisions/r%2F2/approval', expect.objectContaining({ cache: 'no-store' }))
    for (const bad of [{ habit_id: 'other' }, { base_revision_id: 'old' }, { content_seq: 0 }, { archived_at: '2026-12-05' }]) {
      stubFetch({ ...body, ...bad })
      await expect(getRevisionSnapshot('habit', body.habit_id, body.revision_id)).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })

  it('uses only the precise Habit decision routes and treats conflict as a single failed write', async () => {
    const confirm = stubFetch({ habit_id: 'H', revision_id: 'R', current_revision_id: 'R', status: 'confirmed' })
    await expect(confirmRevision('habit', 'H', 'R', null)).resolves.toBe('confirmed')
    expect(confirm).toHaveBeenCalledExactlyOnceWith('/api/v1/habits/H/revisions/R/confirm', expect.objectContaining({ body: '{"expected_current_revision_id":null}' }))
    const stale = stubFetch({ error: 'habit_revision_conflict' }, 409)
    await expect(rejectRevision('habit', 'H', 'R')).rejects.toMatchObject({ code: 'habit_revision_conflict' })
    expect(stale).toHaveBeenCalledExactlyOnceWith('/api/v1/habits/H/revisions/R/reject', expect.objectContaining({ method: 'POST', body: '{}' }))
  })

  it.each(['fact', 'habit'] as const)('submits only resource-level parameters for %s exploration', async kind => {
    const post = stubFetch({ receipt_id: 'receipt', status: 'submitted' })
    const guidance = '  用户明确指定历史。  '
    await requestResourceExploration(kind, 'id/1', 'request', 'actor', guidance)
    expect(post).toHaveBeenCalledExactlyOnceWith(`/api/v1/${kind}s/id%2F1/exploration-requests`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ request_id: 'request', target_actor_id: 'actor', guidance }),
    }))
    stubFetch({ receipt_id: 'receipt', status: 'pending' })
    await expect(requestResourceExploration(kind, 'id/1', 'request', 'actor', guidance)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('accepts the exact confirmation replay even if another formal revision is now current', async () => {
    stubFetch({ fact_id: 'F', revision_id: 'B', current_revision_id: 'C', status: 'already_confirmed' })
    await expect(confirmFact('F', 'B', 'A')).resolves.toBe('already_confirmed')
  })

  it('does not turn a mismatched response into success on another version', async () => {
    stubFetch({ id: 'h', content_seq: 9, status: 'confirmed' })
    await expect(confirmHabit('h', 8)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

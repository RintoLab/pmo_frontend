import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadRuntimeConfig } from '@/config'
import { confirmFact, confirmHabit, confirmSkill, getKnowledge, listKnowledge } from '@/api/knowledge'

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
    expect(mock.mock.calls.map(([path, init]) => [path, init?.signal])).toEqual([
      [`/api/v1/knowledge-library?tab=${tab}`, signal],
      [`/api/v1/knowledge-library?tab=${tab}&label_id=label%2Fid&confirmed=false&archived=true`, signal],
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
  })

  const actions = [
    ['confirm a habit', () => confirmHabit('habit/one', 7), '/habits/habit%2Fone/confirm',
      { expected_content_seq: 7 }, { id: 'habit/one', content_seq: 7 }],
    ['confirm a first revision', () => confirmFact('fact/one', 'candidate/one', null), '/facts/fact%2Fone/confirm',
      { revision_id: 'candidate/one', expected_current_revision_id: null }, { fact_id: 'fact/one', current_revision_id: 'candidate/one' }],
    ['confirm a correction', () => confirmFact('fact', 'seen-candidate', 'seen-current'), '/facts/fact/confirm',
      { revision_id: 'seen-candidate', expected_current_revision_id: 'seen-current' }, { fact_id: 'fact', current_revision_id: 'seen-candidate' }],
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

  it('does not turn a mismatched response into success on another version', async () => {
    stubFetch({ id: 'h', content_seq: 9, status: 'confirmed' })
    await expect(confirmHabit('h', 8)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

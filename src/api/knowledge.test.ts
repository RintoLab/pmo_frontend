import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadRuntimeConfig } from '@/config'
import { archiveFact, bindHabitLabel, confirmFact, confirmHabit, getFact, listHabitLabels, listHabits, listLabels, listLibraryFacts, unbindHabitLabel } from '@/api/knowledge'

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('knowledge API', () => {
  it('keeps the habit confirmation and archive filters independent', async () => {
    const fetchMock = stubFetch([])
    await listHabits({ confirmed: false })
    await listHabits({ confirmed: false, archived: true })

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/habits?confirmed=false',
      '/api/v1/habits?confirmed=false&archived=true',
    ])
  })

  it('uses the global Facts endpoint and only sends a label when selected', async () => {
    const fetchMock = stubFetch([])
    const controller = new AbortController()
    await listLibraryFacts('', controller.signal)
    await listLibraryFacts('label/id', controller.signal)

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.signal])).toEqual([
      ['/api/v1/facts', controller.signal],
      ['/api/v1/facts?label_id=label%2Fid', controller.signal],
    ])
  })

  it('rejects malformed label responses instead of treating them as saved or empty', async () => {
    const bad = { id: 'uuid', name: 'topic' }
    stubFetch([bad])
    for (const result of [() => listLabels(), () => listHabitLabels('h')]) {
      await expect(result()).rejects.toMatchObject({ code: 'invalid_response' })
    }
    stubFetch(bad)
    await expect(bindHabitLabel('h', { name: 'topic', value: 'docs' })).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(unbindHabitLabel('h', 'uuid')).rejects.toMatchObject({ code: 'invalid_response' })
    stubFetch({ unbound: false })
    await expect(unbindHabitLabel('h', 'uuid')).resolves.toEqual({ unbound: false })
  })

  it('propagates a cleaned selection and authorization errors without replaying a write', async () => {
    const missing = stubFetch({ error: 'not_found' }, 404)
    await expect(bindHabitLabel('h', { label_id: 'gone' })).rejects.toMatchObject({ status: 404 })
    expect(missing).toHaveBeenCalledTimes(1)
    const unauthorized = stubFetch({ error: 'unauthorized' }, 401)
    await expect(unbindHabitLabel('h', 'id')).rejects.toMatchObject({ status: 401 })
    expect(unauthorized).toHaveBeenCalledTimes(1)
  })

  const actions = [
    ['confirm a habit', () => confirmHabit('habit/one'), '/habits/habit%2Fone/confirm', {}],
    ['confirm a first revision', () => confirmFact('project/one', 'fact/one', 'candidate/one', null),
      '/projects/project%2Fone/facts/fact%2Fone/revisions/candidate%2Fone/confirm', { expected_current_revision_id: null }],
    ['confirm a correction', () => confirmFact('project', 'fact', 'seen-candidate', 'seen-current'),
      '/projects/project/facts/fact/revisions/seen-candidate/confirm', { expected_current_revision_id: 'seen-current' }],
    ['archive just the selected fact', () => archiveFact('project', 'fact'),
      '/projects/project/facts/archive', { ids: ['fact'] }],
  ] as const

  it.each(actions)('can %s with ordinary API authentication only', async (_name, invoke, path, body) => {
    await loadRuntimeConfig(async () => Response.json({ apiToken: 'ordinary-test-token', resourceLinkAllowedHosts: [] }))
    vi.stubGlobal('location', new URL('http://localhost/habits'))
    const response = { id: 'fixture' }
    const fetchMock = stubFetch(response)

    await expect(invoke()).resolves.toEqual(response)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`/api/v1${path}`, expect.objectContaining({
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: 'Bearer ordinary-test-token',
      },
      body: JSON.stringify(body),
    }))
  })

  it.each(actions)('propagates ordinary authentication failure when trying to %s', async (_name, invoke) => {
    const fetchMock = stubFetch({ error: 'unauthorized' }, 401)
    await expect(invoke()).rejects.toMatchObject({ status: 401, code: 'unauthorized' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('propagates a version conflict without retrying the mutation', async () => {
    const fetchMock = stubFetch({ error: 'fact_revision_conflict' }, 409)
    await expect(confirmFact('project', 'fact', 'seen-candidate', 'seen-current'))
      .rejects.toMatchObject({ status: 409, code: 'fact_revision_conflict' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refuses to enable confirmation for an inconsistent fact snapshot', async () => {
    stubFetch({
      id: 'fact', project_id: 'project', current_revision_id: 'current', archived_at: null,
      current: { id: 'old' }, pending: [], history: [],
    })
    await expect(getFact('project', 'fact')).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

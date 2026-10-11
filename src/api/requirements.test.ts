import { afterEach, describe, expect, it, vi } from 'vitest'
import { scheduleRequirement, prioritizeRequirement, estimateRequirements, archiveRequirement, createRequirement, getRequirement, listRequirementOverview, listRequirements, updateRequirement } from './requirements'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('project requirement API', () => {
  it('requests server sorting for both lists and preserves the returned order', async () => {
    const data = [{ id: 'older', priority: 1 }, { id: 'newer', priority: 5 }]
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    expect((await listRequirementOverview(signal, 'priority')).data).toEqual(data)
    expect((await listRequirements('alpha', signal, 'all', 'updated')).data).toEqual(data)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/requirements?sort=priority', expect.objectContaining({ signal }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/projects/alpha/requirements?parent_id=all&sort=updated', expect.objectContaining({ signal }))
  })

  it('starts a direct priority update for only the named requirement', async () => {
    const job = { id: 15, status: 'running' }
    const fetchMock = vi.fn(async () => jsonResponse({ data: job }, 202))
    vi.stubGlobal('fetch', fetchMock)
    expect(await prioritizeRequirement('req/id')).toEqual({ data: job })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/req%2Fid/prioritize', expect.objectContaining({ method: 'POST', body: '{}' }))
  })

  it('estimates multiple requirements without a project scope', async () => {
    const entries = [{ requirement_id: 'a', title: 'A', job: { id: 12, status: 'running' }, reason: null }, { requirement_id: 'b', title: 'B', job: null, reason: 'no_tasks' }]
    const fetchMock = vi.fn(async () => jsonResponse({ data: entries }, 202))
    vi.stubGlobal('fetch', fetchMock)
    expect(await estimateRequirements(['a', 'b'])).toEqual({ data: entries })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/requirements/estimate', expect.objectContaining({ method: 'POST', body: JSON.stringify({ requirement_ids: ['a', 'b'] }) }))
  })

  it('creates under the selected project without any repository association', async () => {
    const input = { title: '第三方登录', description: '目标与背景' }
    const fetchMock = vi.fn(async () => jsonResponse({ data: { id: 'req-1', ...input } }, 201))
    vi.stubGlobal('fetch', fetchMock)
    await createRequirement('project with spaces', input)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects/project%20with%20spaces/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

  it('keeps list, detail, edit and archive scoped to the same project', async () => {
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => options.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : jsonResponse({ data: {} }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements('alpha')
    await getRequirement('alpha', 'req/id')
    await updateRequirement('alpha', 'req/id', { description: '' })
    await archiveRequirement('alpha', 'req/id')
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
      ['/api/v1/projects/alpha/requirements', 'GET'],
      ['/api/v1/projects/alpha/requirements/req%2Fid', 'GET'],
      ['/api/v1/projects/alpha/requirements/req%2Fid', 'PATCH'],
      ['/api/v1/projects/alpha/requirements/req%2Fid', 'DELETE'],
    ])
    expect(fetchMock.mock.calls[2][1].body).toBe('{"description":""}')
  })

  it('surfaces field validation errors without treating them as saved drafts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'validation_error', message: 'Invalid', details: { title: ['cannot be blank'] } }, 422)))
    await expect(createRequirement('alpha', { title: '', description: '' })).rejects.toMatchObject({ status: 422, fieldErrors: { title: ['cannot be blank'] } })
  })

  it('lists direct children and sends parent ownership only when creating', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements('alpha', undefined, 'parent/id')
    const input = { title: '短信登录', description: '范围与验收', parent_id: 'parent-id' }
    await createRequirement('alpha', input)
    expect(fetchMock.mock.calls).toHaveLength(2)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/projects/alpha/requirements?parent_id=parent%2Fid', expect.objectContaining({ method: 'GET' }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/projects/alpha/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

})

describe('requirement scheduling API', () => {
  it('requests the whole requirement tree without changing default list queries', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirementOverview(undefined, 'priority', 'all')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements?sort=priority&parent_id=all', expect.anything())
  })

  it.each([{ tasks: [] }, { tasks: [{ id: 'updated-task', planned_start_on: '2026-10-21' }] }])('accepts the actual updated task list, including an empty success', async ({ tasks }) => {
    const data = { requirement_id: 'req/id', planned_start_on: '2026-10-21', tasks, skipped: [{ task_id: 'existing', reason: 'already_scheduled' }] }
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await scheduleRequirement('req/id', '2026-10-21')).toEqual({ data })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/req%2Fid/schedule', expect.objectContaining({ method: 'POST', body: '{"planned_start_on":"2026-10-21"}' }))
  })

  it('preserves atomic dependency errors and exact dates for the shared error display', async () => {
    const details = { task_id: 'down', planned_start_on: '2026-10-21', depends_on_id: 'up', depends_on_planned_start_on: '2026-10-22' }
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'dependency_out_of_order', message: 'Conflict', details }, 422)))
    await expect(scheduleRequirement('root', '2026-10-21')).rejects.toMatchObject({ status: 422, code: 'dependency_out_of_order', details })
  })
})

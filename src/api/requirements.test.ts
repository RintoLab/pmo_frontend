import { afterEach, describe, expect, it, vi } from 'vitest'
import { scheduleRequirement, archiveRequirement, createRequirement, getRequirement, getRequirementById, listRequirementOverview, listRequirements, updateRequirement } from './requirements'

const created = { status: 'waiting_analysis', status_sequence: 1, scope_revision: 1, tracking: {
  kind: 'leaf', as_of: '2026-12-04T12:00:00Z', status_since: '2026-12-04T12:00:00Z',
  effective_minutes: 0, remaining_minutes: null, latest_request: null, current_estimate: null,
} }

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('project requirement API', () => {
  it('requests server sorting for both lists and preserves the returned order', async () => {
    const data = [{ ...created, id: 'older', priority: 1 }, { ...created, id: 'newer', priority: 5 }]
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    expect((await listRequirementOverview(signal, 'priority')).data).toEqual(data)
    expect((await listRequirements('alpha', signal, 'all', 'updated')).data).toEqual(data)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/requirements?sort=priority', expect.objectContaining({ signal }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/projects/alpha/requirements?parent_id=all&sort=updated', expect.objectContaining({ signal }))
  })

  it('sets priority manually without changing other requirement fields', async () => {
    const data = { ...created, id: 'req/id', priority: 2 }
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await updateRequirement('alpha', 'req/id', { priority: 2 })).toEqual({ data })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/projects/alpha/requirements/req%2Fid', expect.objectContaining({ method: 'PATCH', body: '{"priority":2}' }))
  })

  it('creates under the selected project without any repository association', async () => {
    const input = { title: '第三方登录', description: '目标与背景' }
    const fetchMock = vi.fn(async () => jsonResponse({ data: { ...created, id: 'req-1', ...input } }, 201))
    vi.stubGlobal('fetch', fetchMock)
    await createRequirement('project with spaces', input)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects/project%20with%20spaces/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

  it('keeps list, detail, edit and archive scoped to the same project', async () => {
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => options.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : jsonResponse({ data: options.method === 'GET' && _url.endsWith('/requirements') ? [] : created }))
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
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => jsonResponse({ data: init.method === 'POST' ? created : [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements('alpha', undefined, 'parent/id')
    const input = { title: '短信登录', description: '范围与验收', parent_id: 'parent-id' }
    await createRequirement('alpha', input)
    expect(fetchMock.mock.calls).toHaveLength(2)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/projects/alpha/requirements?parent_id=parent%2Fid', expect.objectContaining({ method: 'GET' }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/projects/alpha/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

})

describe.each([
  { path: '/api/v1/projects/alpha/requirements/req-1', load: () => getRequirement('alpha', 'req-1') },
  { path: '/api/v1/requirements/req-1', load: () => getRequirementById('req-1') },
])('Multica issue references on GET $path', ({ path, load }) => {
  const x = '01912345-0000-7000-8000-000000000001'
  const y = '01912345-0000-7000-8000-000000000002'

  it('returns an empty list when the requirement has no bindings', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: { ...created, multica_issues: [] } })))
    expect((await load()).data.multica_issues).toEqual([])
  })

  it('preserves every ID when the web origin is not configured', async () => {
    const issues = [{ issue_id: x, url: null }, { issue_id: y, url: null }]
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: { ...created, multica_issues: issues } })))
    expect((await load()).data.multica_issues).toEqual(issues)
  })

  it('uses the links in each detail response, including after an origin change', async () => {
    const issuesAt = (origin: string) => [x, y].map(issue_id => ({ issue_id, url: `${origin}/external/detail/${issue_id}` }))
    const before = issuesAt('https://old.example')
    const after = issuesAt('https://new.example')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { ...created, multica_issues: before } }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...created, multica_issues: after } }))
    vi.stubGlobal('fetch', fetchMock)

    expect((await load()).data.multica_issues).toEqual(before)
    expect((await load()).data.multica_issues).toEqual(after)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([path, path])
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

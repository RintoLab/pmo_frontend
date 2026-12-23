import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveRequirement, createRequirement, getRequirementById, listRequirements } from './requirements'
import { writeRequirementBody } from './requirementBody'

const created = { status: 'backlog', status_sequence: 1, tracking: {
  kind: 'leaf', as_of: '2026-12-04T12:00:00Z', status_since: '2026-12-04T12:00:00Z',
  effective_minutes: 0, estimate: null,
} }

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('requirement API', () => {
  it('requests server sorting and preserves the returned order', async () => {
    const data = [{ ...created, id: 'older', priority: 1 }, { ...created, id: 'newer', priority: 5 }]
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    expect((await listRequirements(signal, undefined, 'priority')).data).toEqual(data)
    expect((await listRequirements(signal, 'all', 'updated')).data).toEqual(data)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/requirements?sort=priority', expect.objectContaining({ signal }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/requirements?parent_id=all&sort=updated', expect.objectContaining({ signal }))
  })

  it('sets priority manually without changing other requirement fields', async () => {
    const data = { id: 'req/id', result: 'updated', priority: 2 }
    const fetchMock = vi.fn(async () => jsonResponse({ data }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await writeRequirementBody('req/id', { priority: 2 })).toEqual({ result: 'updated', bodyRevisionId: null })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/req%2Fid', expect.objectContaining({ method: 'PATCH', body: '{"priority":2}' }))
  })

  it('creates a requirement at the top-level collection without project or repository association', async () => {
    const input = { title: '第三方登录', description: '目标与背景' }
    const fetchMock = vi.fn(async () => jsonResponse({ data: { ...created, id: 'req-1', ...input } }, 201))
    vi.stubGlobal('fetch', fetchMock)
    await createRequirement(input)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

  it('uses global requirement endpoints for list, detail, edit and archive', async () => {
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => options.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : jsonResponse({ data: options.method === 'GET' && _url.endsWith('/requirements') ? [] : { ...created, id: 'req/id', result: 'updated', body_revision_id: 'next' } }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements()
    await getRequirementById('req/id')
    await writeRequirementBody('req/id', { description: '', base_body_revision_id: 'seen' })
    await archiveRequirement('req/id')
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
      ['/api/v1/requirements', 'GET'],
      ['/api/v1/requirements/req%2Fid', 'GET'],
      ['/api/v1/requirements/req%2Fid', 'PATCH'],
      ['/api/v1/requirements/req%2Fid', 'DELETE'],
    ])
    expect(fetchMock.mock.calls[2][1].body).toBe('{"description":"","base_body_revision_id":"seen"}')
  })

  it('surfaces field validation errors without treating them as saved drafts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'validation_error', message: 'Invalid', details: { title: ['cannot be blank'] } }, 422)))
    await expect(createRequirement({ title: '', description: '' })).rejects.toMatchObject({ status: 422, fieldErrors: { title: ['cannot be blank'] } })
  })

  it('lists direct children and sends parent ownership only when creating', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => jsonResponse({ data: init.method === 'POST' ? { ...created, id: 'new', title: '短信登录' } : [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements(undefined, 'parent/id')
    const input = { title: '短信登录', description: '范围与验收', parent_id: 'parent-id' }
    await createRequirement(input)
    expect(fetchMock.mock.calls).toHaveLength(2)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/requirements?parent_id=parent%2Fid', expect.objectContaining({ method: 'GET' }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/requirements', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
  })

})

describe('Multica issue references on GET /api/v1/requirements/req-1', () => {
  const path = '/api/v1/requirements/req-1'
  const load = () => getRequirementById('req-1')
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

describe('requirement tree query', () => {
  it('requests the whole requirement tree without changing default list queries', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listRequirements(undefined, 'all', 'priority')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements?parent_id=all&sort=priority', expect.anything())
  })

})

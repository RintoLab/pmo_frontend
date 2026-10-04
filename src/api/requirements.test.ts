import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveRequirement, createRequirement, getRequirement, listRequirements, updateRequirement } from './requirements'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('project requirement API', () => {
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
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { getJob, lookupJob, parseJob } from '@/api/jobs'

const job = {
  id: 4242,
  worker: 'RintoPMO.Tasks.EstimationWorker',
  status: 'running' as const,
  error: null,
  inserted_at: '2026-08-22T09:00:00.000000Z',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseJob', () => {
  it('accepts a queue row', () => {
    expect(parseJob(job)).toEqual(job)
  })

  it('drops malformed rows', () => {
    expect(parseJob({ ...job, id: 'a1' })).toBeNull()
    expect(parseJob({ ...job, id: 0 })).toBeNull()
    expect(parseJob({ ...job, status: 'pending' })).toBeNull()
    expect(parseJob({ title: 'x' })).toBeNull()
  })
})

describe('jobs API', () => {
  it('gets a job by integer id', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: job }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getJob(4242)).resolves.toEqual({ data: job })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/jobs/4242',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('treats 404 as gone', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: 'not_found', message: 'gone' }, 404),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(lookupJob(4242)).resolves.toBeNull()
  })
})

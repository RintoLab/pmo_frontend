import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateTask } from '@/api/estimations'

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

describe('estimation API', () => {
  it('posts kind on the unified estimate endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: job }, 202))
    vi.stubGlobal('fetch', fetchMock)
    await expect(estimateTask('t-work', 'difficulty')).resolves.toEqual({ data: job })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work/estimate',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ kind: 'difficulty' }),
      }),
    )
  })

  it('posts time estimates on the same route', async () => {
    const time = { ...job, id: 4243 }
    const fetchMock = vi.fn(async () => jsonResponse({ data: time }, 202))
    vi.stubGlobal('fetch', fetchMock)
    await expect(estimateTask('t-sum', 'time')).resolves.toEqual({ data: time })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-sum/estimate',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ kind: 'time' }),
      }),
    )
  })
})

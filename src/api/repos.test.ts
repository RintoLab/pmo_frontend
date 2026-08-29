import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProjectRepo, syncProjectRepo } from '@/api/repos'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('repository API', () => {
  it('queues a sync without a request body', async () => {
    const job = {
      id: 4242,
      worker: 'RintoPMO.Workspace.SyncWorker',
      status: 'running' as const,
      error: null,
      inserted_at: '2026-08-29T10:00:00Z',
    }
    const fetchMock = vi.fn(async () => jsonResponse({ data: job }, 202))
    vi.stubGlobal('fetch', fetchMock)

    await expect(syncProjectRepo('alpha project', 'repo/id')).resolves.toEqual({
      data: job,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/projects/alpha%20project/repos/repo%2Fid/sync',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })

  it('surfaces name validation errors from details.name', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: 'validation_error',
          message: 'Request validation failed.',
          details: {
            name: [
              'must start with a letter or digit and contain only letters, digits, . _ -',
            ],
          },
        },
        422,
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      createProjectRepo('alpha', {
        name: 'my repo',
        git_url: 'https://example.com/repo.git',
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'validation_error',
      fieldErrors: {
        name: [
          'must start with a letter or digit and contain only letters, digits, . _ -',
        ],
      },
    })
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestReview } from '@/api/reviews'
import { ApiError } from '@/api/errors'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('review API', () => {
  it('posts the document set to /reviews and parses the job', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { data: { id: 42, worker: 'ReviewWorker', status: 'running', error: null, inserted_at: null } },
        202,
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await requestReview(['doc-1', 'doc-2'])

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/reviews',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ document_ids: ['doc-1', 'doc-2'] }),
      }),
    )
    expect(res.data.id).toBe(42)
    expect(res.data.status).toBe('running')
  })

  it('refuses to queue an empty set client-side', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(requestReview([])).rejects.toMatchObject({ code: 'no_documents' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('propagates server limits (too_many_documents) as ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { error: 'too_many_documents', message: 'Too many documents.', details: { limit: 8 } },
          422,
        ),
      ),
    )

    const err = await requestReview(['a', 'b']).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('too_many_documents')
    expect((err as ApiError).details).toEqual({ limit: 8 })
  })

  it('rejects a non-job response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ data: { nope: true } })),
    )

    await expect(requestReview(['doc-1'])).rejects.toMatchObject({
      code: 'invalid_response',
    })
  })
})

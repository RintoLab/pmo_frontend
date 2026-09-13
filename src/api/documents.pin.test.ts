import { afterEach, describe, expect, it, vi } from 'vitest'
import { setDocumentPin } from '@/api/documents'
import { ApiError } from '@/api/errors'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('document pin API', () => {
  it.each([true, false])('sets pin to %s using the matching endpoint', async (pin) => {
    const document = { id: 'doc/1', pin }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: document }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    await expect(setDocumentPin('doc/1', pin, controller.signal)).resolves.toEqual({ data: document })
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/documents/doc%2F1/${pin ? 'pin' : 'unpin'}`,
      expect.objectContaining({ method: 'POST', signal: controller.signal }),
    )
  })

  it('propagates failures so the UI can retain the previous pin state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'not_found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })))

    await expect(setDocumentPin('missing', true)).rejects.toBeInstanceOf(ApiError)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiBlob } from '@/api/client'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('apiBlob', () => {
  it('uses a wildcard Accept header so Phoenix can serve attachment content', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(new Blob(['image'], { type: 'image/png' }), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await apiBlob('/attachments/attachment-1/content')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attachments/attachment-1/content',
      expect.objectContaining({ headers: expect.objectContaining({ Accept: '*/*' }) }),
    )
  })
})

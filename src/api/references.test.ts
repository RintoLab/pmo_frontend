import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveReferences } from '@/api/references'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('reference API', () => {
  it('posts URI batches to the resolver', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await resolveReferences(['rinto://document/doc-1'])

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/references/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ uris: ['rinto://document/doc-1'] }),
      }),
    )
  })
})

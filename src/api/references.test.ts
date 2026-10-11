import { afterEach, describe, expect, it, vi } from 'vitest'
import { listBacklinks, resolveReferences } from '@/api/references'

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

    await resolveReferences(['rinto://document/doc-1', 'rinto://requirement/req-1'])

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/references/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ uris: ['rinto://document/doc-1', 'rinto://requirement/req-1'] }),
      }),
    )
  })

  it('encodes the canonical backlink target as one query value', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: { total: 0, groups: [] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await listBacklinks('rinto://document/doc/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/backlinks?target=rinto%3A%2F%2Fdocument%2Fdoc%2F1',
      expect.objectContaining({ method: 'GET' }),
    )
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '@/lib/__fixtures__/stable-reference-v1.json'
import { listBacklinks, resolveReferences, resolveReferenceTarget } from '@/api/references'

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

  it('passes through the six server addresses, repeated entries and per-entry failures', async () => {
    const targets = fixture.cases.map(({ id, uri, type, label, web_url }) => ({
      id, uri, type, title: label, web_url, state: 'ok',
    }))
    const broken = { uri: 'rinto://document/missing', type: 'document', state: 'broken' }
    const data = [...targets, broken, targets[0]]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data })))
    expect((await resolveReferences(data.map(item => item.uri))).data).toEqual(data)
  })

  it.each(fixture.cases)('requests the authenticated $type target without following redirects or caching', async row => {
    const fetcher = vi.fn(async () => Response.json({ target_path: row.location }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    await expect(resolveReferenceTarget(row.type, row.id, signal)).resolves.toBe(row.location)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/v1/references/target/${row.type}/${row.id}`, expect.objectContaining({
      method: 'GET', redirect: 'error', cache: 'no-store', signal,
    }))
  })

  it.each([null, {}, { target_path: null }, ...['https://elsewhere.test/foo', '//elsewhere.test/foo', '/\\\\elsewhere.test/foo',
    '/other/../r/block/id', '/%72/block/id', '/r/block/id', '/R/block/id', '/', 'documents/doc'].map(target_path => ({ target_path }))])(
    'does not navigate on an invalid target response: %j', async payload => {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)))
      await expect(resolveReferenceTarget('block', 'id')).rejects.toThrow()
    },
  )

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

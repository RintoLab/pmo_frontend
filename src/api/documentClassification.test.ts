import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, listDocuments, updateDocumentMetadata } from './documents'

afterEach(() => vi.unstubAllGlobals())

function mockApi() {
  const fetchMock = vi.fn(async (_url: string, _options: RequestInit) => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('document classification and requirement filters', () => {
  it('lists independent documents by default and filters by kind, status, or requirement', async () => {
    const fetchMock = mockApi()
    await listDocuments()
    await listDocuments({ kind: 'spec', requirementId: 'requirement/1' })
    await listDocuments({ requirementId: 'all' })
    await listDocuments({ status: 'formal', kind: 'plan' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/documents',
      '/api/v1/documents?kind=spec&requirement_id=requirement%2F1',
      '/api/v1/documents?requirement_id=all',
      '/api/v1/documents?status=formal&kind=plan',
    ])
  })

  it('creates typed content in its requirement', async () => {
    const fetchMock = mockApi()
    await createDocument({ title: ' Spec ', kind: 'spec', requirement_id: 'req-1', markdown: '## Scope' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ title: 'Spec', kind: 'spec', requirement_id: 'req-1', markdown: '## Scope' })
  })

  it('sends null to unlink, while kind-only updates leave ownership untouched', async () => {
    const fetchMock = mockApi()
    await updateDocumentMetadata('doc/id', { kind: 'rfc' })
    await updateDocumentMetadata('doc/id', { requirement_id: null })
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method, JSON.parse(String(options.body))])).toEqual([
      ['/api/v1/documents/doc%2Fid', 'PATCH', { kind: 'rfc' }],
      ['/api/v1/documents/doc%2Fid', 'PATCH', { requirement_id: null }],
    ])
  })
})

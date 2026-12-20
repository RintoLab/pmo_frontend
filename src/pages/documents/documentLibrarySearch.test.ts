import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentLabelCandidates, listDocumentLibrary } from '@/api/documentLibrary'
import { changeLibrarySearch, documentLibrarySearch, nativeLibrarySearch } from './documentLibrarySearch'

const labels = ['0193a000-0000-7000-8000-000000000001', '0193a000-0000-7000-8000-000000000002']
const params = (s: string) => new URLSearchParams(s)
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('document library search', () => {
  it('uses only native filters even when following a legacy library URL', () => {
    expect(nativeLibrarySearch(params('status=formal&kind=task&locked=false&category_id=none&archived=true&pin=true'))).toEqual({
      q: '', categoryId: null, locked: false, archived: true, pin: true, labelIds: [], labelMatch: 'any',
      sort: 'revision_desc', offset: 0, limit: 20,
    })
  })
  it('sends only the library contract; total is retained even for an empty out-of-range page', async () => {
    const fetch = vi.fn(async (_url: string) => json({ data: [], total: 27 }))
    vi.stubGlobal('fetch', fetch)
    const query = documentLibrarySearch(params(`project=retired&requirements=1&fleeting=1&pin=false&q=A%25+B&kind=task&label_ids=${labels},${labels[0]}&label_match=all&sort=title_desc&page=3`))
    await expect(listDocumentLibrary(query)).resolves.toEqual({ data: [], total: 27 })
    const url = new URL(fetch.mock.calls[0][0], 'http://test')
    expect(url.pathname).toBe('/api/v1/documents/library')
    expect(Object.fromEntries(url.searchParams)).toEqual({status:'draft', pin:'false', name:'A% B', kind:'task', label_ids:labels.join(','), label_match:'all', sort:'title_desc', limit:'20', offset:'40'})
  })
  it('loads candidates independently of page and filters', async () => {
    const data = [{ id: labels[0], property_id: '00000000-0000-7000-8000-000000000010', position: 0, name: 'area', value: 'API' }]
    const fetch = vi.fn(async () => json({ data }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    await expect(documentLabelCandidates(signal)).resolves.toEqual({ data })
    expect(fetch).toHaveBeenCalledWith('/api/v1/documents/label-candidates', expect.objectContaining({ method: 'GET', signal }))
  })
  it.each(['general', 'rfc', 'spec', 'plan', 'task'])('supports standalone %s documents', kind => {
    expect(documentLibrarySearch(params(`kind=${kind}`)).kind).toBe(kind)
  })
  it('clears only basic filters, drops legacy project scope and resets paging', () => {
    const original = params(`project=p&requirements=1&fleeting=0&pin=false&kind=plan&q=q&page=2&label_ids=${labels}&label_match=all&sort=title_asc`)
    expect(Object.fromEntries(changeLibrarySearch(original, { status:'', pin:'', kind:'', q:'' }))).toEqual({label_ids:labels.join(','), label_match:'all', sort:'title_asc'})
    expect(changeLibrarySearch(original, { sort:'revision_asc' }).get('kind')).toBe('plan')
    expect(changeLibrarySearch(original, { page:'3' }).get('fleeting')).toBe('0')
  })
  it('reports a missing total or malformed candidate as a failed read, not an empty result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ data: [] })).mockResolvedValueOnce(json({ data: [{ label_id: 'old' }] })))
    await expect(listDocumentLibrary(documentLibrarySearch(params('')))).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(documentLabelCandidates()).rejects.toMatchObject({ code: 'invalid_response' })
  })
  it('omits unspecified filters and falls back safely on invalid pagination or sort', async () => {
    const fetch = vi.fn(async () => json({ data: [], total: 0 }))
    vi.stubGlobal('fetch', fetch)
    await listDocumentLibrary(documentLibrarySearch(params('page=1e20&sort=random&project=foo')))
    expect(fetch).toHaveBeenCalledWith('/api/v1/documents/library?sort=revision_desc&limit=20&offset=0', expect.anything())
  })
})

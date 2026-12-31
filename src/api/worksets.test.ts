import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWorkset, createWorksetDocument, getWorksetDocument, getWorksetRevision, listWorksetDocuments, listWorksets, updateWorkset, updateWorksetDocument } from './worksets'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('workset collections', () => {
  it('filters by completion and archive state and encodes literal search', async () => {
    const fetcher = vi.fn(async () => json({ data: [] }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    await listWorksets({ status: 'completed', q: '50%_', archived: true }, signal)
    await listWorksetDocuments('workset/id', { q: '50%_' }, signal)
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/worksets?status=completed&q=50%25_&archived=true', expect.objectContaining({ signal }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/worksets/workset%2Fid/documents?q=50%25_', expect.objectContaining({ signal }))
  })

  it('keeps the full directory separate from filter results and rejects partial label projections', async () => {
    const content_document_id = '00000000-0000-4000-8000-000000000001'
    const labelId = '00000000-0000-4000-8000-000000000002'
    const row = { id: 'manuscript', workset_id: 'book', title: 'Design', version: 2, inserted_at: 'fixture', updated_at: 'fixture', content_document_id, content_labels: [] }
    const fetcher = vi.fn().mockResolvedValueOnce(json({ data: [row] })).mockResolvedValueOnce(json({ data: [{ ...row, content_labels: undefined }] }))
    vi.stubGlobal('fetch', fetcher)
    await expect(listWorksetDocuments('book', { labelIds: [labelId, labelId], match: 'all', q: 'design' })).resolves.toMatchObject({ data: [row] })
    expect(fetcher.mock.calls[0][0]).toBe('/api/v1/worksets/book/documents?q=design&label_ids=' + labelId + '&label_match=all')
    await expect(listWorksetDocuments('book', { match: 'all' })).rejects.toMatchObject({ code: 'invalid_response' })
    expect(fetcher.mock.calls[1][0]).toBe('/api/v1/worksets/book/documents')
    await expect(listWorksetDocuments('book', { labelIds: ['a'] })).rejects.toMatchObject({ code: 'invalid_response' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('creates worksets without a project and updates completion without overwriting metadata', async () => {
    const fetcher = vi.fn(async () => json({ data: {} }))
    vi.stubGlobal('fetch', fetcher)
    await createWorkset({ title: 'Manual workset', description: 'Notes' })
    await updateWorkset('r/id', { status: 'completed' })
    await updateWorkset('r/id', { status: 'open' })
    await listWorksets()
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/worksets', expect.objectContaining({ method: 'POST', body: JSON.stringify({ title: 'Manual workset', description: 'Notes' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/worksets/r%2Fid', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/worksets/r%2Fid', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'open' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/worksets', expect.anything())
  })

  it('round-trips selection metadata and distinguishes omitted meta from null', async () => {
    const meta = { repository: 'rinto/pmo', branch: 'main', refs: ['task-1', null] }
    const fetcher = vi.fn(async () => json({ data: [{ id: 'workset-1', meta }] }))
    vi.stubGlobal('fetch', fetcher)
    await createWorkset({ title: 'Manual workset', description: 'Notes', meta })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/worksets', expect.objectContaining({ body: JSON.stringify({ title: 'Manual workset', description: 'Notes', meta }) }))
    expect((await listWorksets()).data[0].meta).toEqual(meta)
    await updateWorkset('workset-1', { meta: null })
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/worksets/workset-1', expect.objectContaining({ body: '{"meta":null}' }))
    await updateWorkset('workset-1', { description: 'Keep selection context' })
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/worksets/workset-1', expect.objectContaining({ body: '{"description":"Keep selection context"}' }))
  })

  it('directly saves Markdown, including empty bodies, with the version read', async () => {
    const fetcher = vi.fn(async () => json({ data: { version: 4 } }))
    vi.stubGlobal('fetch', fetcher)
    await createWorksetDocument('r', { title: 'Notes', markdown: '# Plan\n\n记录' })
    await updateWorksetDocument('r', 'd', { title: 'Notes', markdown: '', base_version: 3 })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/worksets/r/documents', expect.objectContaining({ method: 'POST', body: JSON.stringify({ title: 'Notes', markdown: '# Plan\n\n记录' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/worksets/r/documents/d', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ title: 'Notes', markdown: '', base_version: 3 }) }))
  })

  it('preserves parent scope for current and historical reads', async () => {
    const fetcher = vi.fn(async (_url: string) => json({ data: {} }))
    vi.stubGlobal('fetch', fetcher)
    await getWorksetDocument('r/id', 'd/id')
    await getWorksetRevision('r/id', 'd/id', 'v/id')
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/v1/worksets/r%2Fid/documents/d%2Fid', '/api/v1/worksets/r%2Fid/documents/d%2Fid/revisions/v%2Fid'])
  })

  it('surfaces a stale version without retrying or claiming the content was saved', async () => {
    const fetcher = vi.fn(async () => json({ error: 'stale_review_document', message: 'Changed', details: {} }, 409))
    vi.stubGlobal('fetch', fetcher)
    await expect(updateWorksetDocument('r', 'd', { title: 'Draft', markdown: 'keep this', base_version: 1 })).rejects.toMatchObject({ status: 409, code: 'stale_review_document' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReviewDocument, getReviewDocument, getReviewRevision, listReviewDocuments, listReviews, updateReviewDocument } from './reviewCollections'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('review collections', () => {
  it('scopes discovery and literal search without mixing in ordinary documents', async () => {
    const fetcher = vi.fn(async () => json({ data: [] }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    await listReviews({ project_slug: 'alpha beta', q: '50%_', archived: true }, signal)
    await listReviewDocuments('review/id', '50%_', signal)
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/reviews?project_slug=alpha+beta&q=50%25_&archived=true', expect.objectContaining({ signal }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/reviews/review%2Fid/documents?q=50%25_', expect.objectContaining({ signal }))
  })

  it('directly saves Markdown, including empty bodies, with the version read', async () => {
    const fetcher = vi.fn(async () => json({ data: { version: 4 } }))
    vi.stubGlobal('fetch', fetcher)
    await createReviewDocument('r', { title: 'Notes', markdown: '# Plan\n\n记录' })
    await updateReviewDocument('r', 'd', { title: 'Notes', markdown: '', base_version: 3 })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/reviews/r/documents', expect.objectContaining({ method: 'POST', body: JSON.stringify({ title: 'Notes', markdown: '# Plan\n\n记录' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/reviews/r/documents/d', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ title: 'Notes', markdown: '', base_version: 3 }) }))
  })

  it('preserves parent scope for current and historical reads', async () => {
    const fetcher = vi.fn(async (_url: string) => json({ data: {} }))
    vi.stubGlobal('fetch', fetcher)
    await getReviewDocument('r/id', 'd/id')
    await getReviewRevision('r/id', 'd/id', 'v/id')
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/v1/reviews/r%2Fid/documents/d%2Fid', '/api/v1/reviews/r%2Fid/documents/d%2Fid/revisions/v%2Fid'])
  })

  it('surfaces a stale version without retrying or claiming the content was saved', async () => {
    const fetcher = vi.fn(async () => json({ error: 'stale_review_document', message: 'Changed', details: {} }, 409))
    vi.stubGlobal('fetch', fetcher)
    await expect(updateReviewDocument('r', 'd', { title: 'Draft', markdown: 'keep this', base_version: 1 })).rejects.toMatchObject({ status: 409, code: 'stale_review_document' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

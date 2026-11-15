import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReview, createReviewDocument, getReviewDocument, getReviewRevision, listReviewDocuments, listReviews, updateReview, updateReviewDocument } from './reviewCollections'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('review collections', () => {
  it('filters by completion and archive state and encodes literal search', async () => {
    const fetcher = vi.fn(async () => json({ data: [] }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    await listReviews({ status: 'completed', q: '50%_', archived: true }, signal)
    await listReviewDocuments('review/id', '50%_', signal)
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/reviews?status=completed&q=50%25_&archived=true', expect.objectContaining({ signal }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/reviews/review%2Fid/documents?q=50%25_', expect.objectContaining({ signal }))
  })

  it('creates reviews without a project and updates completion without overwriting metadata', async () => {
    const fetcher = vi.fn(async () => json({ data: {} }))
    vi.stubGlobal('fetch', fetcher)
    await createReview({ title: 'Manual review', description: 'Notes' })
    await updateReview('r/id', { status: 'completed' })
    await updateReview('r/id', { status: 'open' })
    await listReviews()
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/reviews', expect.objectContaining({ method: 'POST', body: JSON.stringify({ title: 'Manual review', description: 'Notes' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/reviews/r%2Fid', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/reviews/r%2Fid', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ status: 'open' }) }))
    expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/reviews', expect.anything())
  })

  it('round-trips selection metadata and distinguishes omitted meta from null', async () => {
    const meta = { repository: 'rinto/pmo', branch: 'main', refs: ['task-1', null] }
    const fetcher = vi.fn(async () => json({ data: [{ id: 'review-1', meta }] }))
    vi.stubGlobal('fetch', fetcher)
    await createReview({ title: 'Manual review', description: 'Notes', meta })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/reviews', expect.objectContaining({ body: JSON.stringify({ title: 'Manual review', description: 'Notes', meta }) }))
    expect((await listReviews()).data[0].meta).toEqual(meta)
    await updateReview('review-1', { meta: null })
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/reviews/review-1', expect.objectContaining({ body: '{"meta":null}' }))
    await updateReview('review-1', { description: 'Keep selection context' })
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/reviews/review-1', expect.objectContaining({ body: '{"description":"Keep selection context"}' }))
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

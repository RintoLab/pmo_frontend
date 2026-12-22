import { afterEach, expect, it, vi } from 'vitest'
import { listRequirementBodyRevisions, readCurrentRequirementBody, readExactRequirementBody, requirementRevisionDraftMatch, requirementRevisionPath, uploadRequirementAttachment, writeRequirementBody } from './requirementBody'
import { readBusinessSearch } from './businessSearch'

const signal = () => new AbortController().signal
const stamp = '2026-12-21T19:00:00Z'
const fragment = (position: number, content: string, start = 0) => ({ position, role: position ? 'body' : 'title', block_id: `block-${position}`,
  start_byte: start, end_byte: start + new TextEncoder().encode(content).length, text: content })
const currentPage = (rid: string, fragments: unknown[], next_cursor: string | null = null) => ({
  id: 'req', body_revision_id: rid, content_source: 'dedicated', creator_id: null, inserted_at: stamp, fragments, next_cursor,
})
const exact = (rid: string, parent: string | null) => ({
  id: 'req', body_revision_id: rid, parent_body_revision_id: parent, current: true, inserted_at: stamp, creator_id: null,
  content_source: 'dedicated', blocks: [{ position: 0, role: 'title', block_id: 'title', content: '期限' }],
})
const json = (data: unknown) => new Response(JSON.stringify({ data }), { headers: { 'content-type': 'application/json' } })
const error = (status: number, code: string) => new Response(JSON.stringify({ code }), { status, headers: { 'content-type': 'application/json' } })
const rev = { source: 'requirement_body', requirementId: 'req', revisionId: 'r2' } as const

afterEach(() => vi.unstubAllGlobals())

it('matches only version prefill keys belonging to the affected requirement', () => {
  const match = requirementRevisionDraftMatch('req')
  expect(match(requirementRevisionPath(rev))).toBe(true)
  expect(match(requirementRevisionPath({ ...rev, revisionId: 'r1' }, 'note'))).toBe(true)
  expect(match(requirementRevisionPath({ ...rev, requirementId: 'req-other' }))).toBe(false)
  expect(match('/requirements/req?view=children')).toBe(false)
  expect(match('/worksets/book/documents/req?revision=r2')).toBe(false)
})

it('discards a full current chain when the head moves, starts without cursor and preserves UTF-8 source bytes', async () => {
  const fetch = vi.fn().mockImplementationOnce(() => json(currentPage('r1', [fragment(0, '旧'), fragment(1, '旧行')], 'old')))
    .mockImplementationOnce(() => error(409, 'content_read_changed'))
    .mockImplementationOnce(() => json(currentPage('r2', [fragment(0, '新'), fragment(1, '甲🙂\r\n')], 'opaque-next')))
    .mockImplementationOnce(() => json(currentPage('r2', [fragment(1, '甲🙂', 9)])))
  vi.stubGlobal('fetch', fetch)
  expect(await readCurrentRequirementBody('req', signal())).toMatchObject({ revision: rev, input: { title: '新', description: '甲🙂\r\n甲🙂' } })
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/requirements/req?page=content', '/api/v1/requirements/req?page=content&cursor=old',
    '/api/v1/requirements/req?page=content', '/api/v1/requirements/req?page=content&cursor=opaque-next',
  ])
})

it.each([401, 403, 404])('stops on denied page (%i) rather than reopening', async status => {
  const fetch = vi.fn().mockImplementationOnce(() => json(currentPage('r2', [fragment(0, 'A')], 'next')))
    .mockImplementationOnce(() => error(status, 'denied'))
  vi.stubGlobal('fetch', fetch)
  await expect(readCurrentRequirementBody('req', signal())).rejects.toMatchObject({ status })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('does not infer legacy from a missing version and preserves a verified legacy original pair', async () => {
  const legacy = { id: 'req', content_source: 'legacy', fragments: [
    { ...fragment(0, ' Old '), block_id: undefined }, { ...fragment(1, ''), block_id: undefined },
  ], next_cursor: null }
  const fetch = vi.fn().mockImplementationOnce(() => json(legacy)).mockImplementationOnce(() => json({ ...legacy, content_source: undefined }))
  vi.stubGlobal('fetch', fetch)
  expect(await readCurrentRequirementBody('req', signal())).toEqual({ format: 'legacy', input: { title: ' Old ', description: '' } })
  await expect(readCurrentRequirementBody('req', signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('reads real direct parent IDs without requiring them in the directory and rejects wrong owners', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => json([exact('r2', 'parent-not-in-list')]))
    .mockImplementationOnce(() => json(exact('r2', null)))
    .mockImplementationOnce(() => json({ ...exact('r2', 'p1'), id: 'different' })))
  expect(await listRequirementBodyRevisions('req', signal())).toMatchObject([{ revision: rev, parentId: 'parent-not-in-list' }])
  expect(await readExactRequirementBody(rev, signal())).toMatchObject({ revision: rev, parentId: null })
  await expect(readExactRequirementBody(rev, signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('decodes an already committed write without lifecycle metadata and never repeats it', async () => {
  const fetch = vi.fn(() => json({ result: 'committed' }))
  vi.stubGlobal('fetch', fetch)
  expect(await writeRequirementBody('req', { base_body_revision_id: 'r2', description: '' })).toEqual({ result: 'committed' })
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/req', expect.objectContaining({ body: '{"base_body_revision_id":"r2","description":""}' }))
})

it('stages an attachment against the exact reply root without sending API credentials to storage', async () => {
  const key = '01912345-0000-7000-8000-000000000003.txt'
  const fetch = vi.fn().mockImplementationOnce(() => json({ res_key: key, uri: `rinto://attachment/${key}`,
    upload: { method: 'PUT', url: 'https://storage.invalid/one-use', headers: { 'Content-Type': 'text/plain' } } }))
    .mockImplementationOnce(() => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  const file = new File(['only a synthetic example'], 'example.txt', { type: 'text/plain' })
  expect(await uploadRequirementAttachment('req', { body_revision_id: 'r2', annotation_id: 'root' }, file, signal())).toBe(`rinto://attachment/${key}`)
  expect(fetch).toHaveBeenNthCalledWith(1, '/api/v1/requirements/req/body/attachments/uploads', expect.objectContaining({
    body: JSON.stringify({ target: { body_revision_id: 'r2', annotation_id: 'root' }, filename: 'example.txt', content_type: 'text/plain' }),
  }))
  expect(fetch).toHaveBeenNthCalledWith(2, 'https://storage.invalid/one-use', expect.objectContaining({
    body: file, headers: [['Content-Type', 'text/plain']], credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  }))
})

it('routes two search sources by their own identity and encodes the longest keyword and opaque cursor without trimming the cursor', async () => {
  const fetch = vi.fn((_url: string) => json({
    applied_sources: ['draft_book_item', 'requirement_body'], source_counts: { draft_book_item: 1, requirement_body: 1 }, total: 2,
    items: [{ source: 'draft_book_item', draft_book_id: 'b', document_id: 'req', revision_id: 'r1', version: 1, title: 's', excerpt: 's' },
      { source: 'requirement_body', id: 'req', body_revision_id: 'r2', title: 'r', excerpt: 'r' }], next_cursor: null,
  }))
  vi.stubGlobal('fetch', fetch)
  const q = '🙂'.repeat(1024)
  const opaque = ' Z+&_=' + 'z'.repeat(900)
  expect((await readBusinessSearch({ q, sources: ['draft_book_item', 'requirement_body'], limit: 20 }, opaque, signal())).items[1].revision).toEqual(rev)
  const url = new URL(String(fetch.mock.calls[0][0]), 'http://localhost')
  expect(url.searchParams.get('q')).toBe(q)
  expect(url.searchParams.get('cursor')).toBe(opaque)
  expect(url.toString().length).toBeGreaterThan(8192)
  expect(url.toString().length).toBeLessThan(16384)
})

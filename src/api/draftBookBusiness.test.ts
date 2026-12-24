import { afterEach, expect, it, vi } from 'vitest'
import { readBusinessSearch } from './businessSearch'
import {
  createDraftBookItem, draftBookNormalization, draftBookRevisionPath,
  readDraftBookCurrent, readDraftBookExact, saveDraftBookRevision,
} from './draftBookBusiness'

const target = { bookId: 'book', itemId: 'item' }
const revision = { source: 'draft_book_item', ...target, revisionId: 'r5', version: 5 } as const
const contentRef = {
  documentId: '00000000-0000-4000-8000-000000000401',
  revisionId: '00000000-0000-4000-8000-000000000405',
} as const
const nextContentRevId = '00000000-0000-4000-8000-000000000406'
const signal = () => new AbortController().signal
const stamp = '2026-12-21T00:00:00Z'
const packet = (overrides = {}) => ({
  id: 'item', workset_id: 'book', revision_id: 'r5', version: 5, content_source: 'dedicated',
  content_document_id: contentRef.documentId, document_revision_id: contentRef.revisionId,
  creator_id: 'original-author', inserted_at: stamp, fragments: [], next_cursor: null, ...overrides,
})
const title = { role: 'title', block_id: 'title', position: 0, start_byte: 0, end_byte: 6, text: '期限' }
const body = (start_byte: number, end_byte: number, text: string) => ({ role: 'body', block_id: 'body', position: 1, start_byte, end_byte, text })
const data = (data: unknown) => Response.json({ data })
const error = (status: number, error: string) => Response.json({ error }, { status })
function stub(...responses: Response[]) {
  const fetch = vi.fn()
  responses.forEach(response => fetch.mockResolvedValueOnce(response))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

it('assembles same-revision UTF-8 fragments at offsets local to a logical block and validates contentRef', async () => {
  const fetch = stub(data(packet({ fragments: [title, body(0, 7, '甲🙂')], next_cursor: 'opaque+/=' })), data(packet({ fragments: [body(7, 16, '甲🙂\r\n')] })))
  const exact = await readDraftBookCurrent(target, signal())
  expect(exact).toMatchObject({ revision, contentRef, creatorId: 'original-author', content: { title: '期限', markdown: '甲🙂甲🙂\r\n' }, blocks: [{ id: 'title' }, { id: 'body', content: '甲🙂甲🙂\r\n' }] })
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/worksets/book/documents/item?page=content', '/api/v1/worksets/book/documents/item?page=content&cursor=opaque%2B%2F%3D',
  ])
})

it('restarts after a head change without reusing the old cursor or any old fragments', async () => {
  const fetch = stub(data(packet({ fragments: [title, body(0, 7, '甲🙂')], next_cursor: 'old' })), error(409, 'content_read_changed'),
    data(packet({ revision_id: 'r6', document_revision_id: nextContentRevId, version: 6, fragments: [title, body(0, 3, '乙')] })))
  expect(await readDraftBookCurrent(target, signal())).toMatchObject({ revision: { revisionId: 'r6' }, contentRef: { documentId: contentRef.documentId, revisionId: nextContentRevId }, content: { markdown: '乙' } })
  expect(fetch.mock.calls[2][0]).toBe(fetch.mock.calls[0][0])
})

it('does not reopen or fall back after revocation or a malformed successful partial response', async () => {
  const first = () => data(packet({ fragments: [title, body(0, 7, '甲🙂')], next_cursor: 'old' }))
  let fetch = stub(first(), error(403, 'forbidden'))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ status: 403 })
  expect(fetch).toHaveBeenCalledTimes(2)
  fetch = stub(first(), data(packet({ fragments: [body(8, 15, '甲🙂')] })))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ code: 'invalid_json' })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('does not mix authors or drifting physical contentRef across pages of a manuscript', async () => {
  stub(data(packet({ fragments: [title], next_cursor: 'older' })), data(packet({ fragments: [body(0, 7, '甲🙂')], creator_id: 'different-author' })))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ code: 'invalid_json' })
  stub(data(packet({ fragments: [title], next_cursor: 'older' })), data(packet({ fragments: [body(0, 7, '甲🙂')], document_revision_id: '00000000-0000-4000-8000-000000000999' })))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('rejects legacy responses without dedicated physical refs', async () => {
  stub(data({ ...target, id: 'item', workset_id: 'book', title: 'Legacy', markdown: '', version: 1, updated_at: stamp }))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('uses the exact version and business root routes and validates ownership returned by history', async () => {
  const fetch = stub(data({ id: 'r5', document_id: 'another-item', title: 'Legacy', markdown: 'x', version: 5, inserted_at: stamp }))
  await expect(readDraftBookExact(target, 'r5', signal())).rejects.toMatchObject({ code: 'invalid_json' })
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/worksets/book/documents/item/revisions/r5')
  expect(draftBookRevisionPath(revision, 'root')).toBe('/worksets/book/documents/item?revision=r5&annotation=root')
})

it('handles redacted committed writes on draft book item save and creation', async () => {
  stub(data({ result: 'committed' }), data({ result: 'committed' }))
  expect(await saveDraftBookRevision(revision, { base_version: 5, title: 'New' })).toBe('committed')
  expect(await createDraftBookItem('book', { title: 'New', markdown: '' })).toEqual({ kind: 'committed' })
})

it('leaves normalization pending for explicit confirmation and distinguishes unchanged from committed', async () => {
  const rejected = Response.json({ error: 'content_preview_required', details: { markdown: 'normalized' } }, { status: 422 })
  const fetch = stub(rejected, data({ id: 'item', workset_id: 'book', version: 5, result: 'unchanged' }))
  const preview = await saveDraftBookRevision(revision, { base_version: 5, markdown: 'input' }).catch(error => draftBookNormalization(error, 'markdown'))
  expect(preview).toBe('normalized')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(await saveDraftBookRevision(revision, { base_version: 5, markdown: preview })).toBe('unchanged')
})

it('accepts only the authorized A source and server-supplied counts', async () => {
  const fetch = stub(data({ applied_sources: ['draft_book_item'], source_counts: { draft_book_item: 1 }, total: 1, next_cursor: null,
    items: [{ source: 'draft_book_item', draft_book_id: 'book', document_id: 'item', revision_id: 'r5', version: 5, title: '期限', excerpt: 'Excerpt' }] }))
  const result = await readBusinessSearch({ q: '期限', sources: ['draft_book_item'], limit: 20 }, 'opaque', signal())
  expect(result).toMatchObject({ counts: { draft_book_item: 1 }, items: [{ revision, excerpt: 'Excerpt' }] })
  expect(new URL(fetch.mock.calls[0][0], 'https://example.test').searchParams.get('sources')).toBe('draft_book_item')
})

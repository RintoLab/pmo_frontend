import { afterEach, expect, it, vi } from 'vitest'
import { readBusinessSearch } from './businessSearch'
import {
  createDraftBookDiscussion, createDraftBookItem, draftBookNormalization, draftBookRevisionPath,
  listDraftBookDiscussions, readDraftBookAttachment, readDraftBookCurrent, readDraftBookDiscussion,
  readDraftBookExact, replyDraftBookDiscussion, saveDraftBookRevision,
} from './draftBookBusiness'

const target = { bookId: 'book', itemId: 'item' }
const revision = { source: 'draft_book_item', ...target, revisionId: 'r5', version: 5 } as const
const signal = () => new AbortController().signal
const stamp = '2026-12-21T00:00:00Z'
const packet = (overrides = {}) => ({ id: 'item', workset_id: 'book', revision_id: 'r5', version: 5, content_source: 'dedicated', creator_id: 'original-author', inserted_at: stamp, fragments: [], next_cursor: null, ...overrides })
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

it('assembles same-revision UTF-8 fragments at offsets local to a logical block', async () => {
  const fetch = stub(data(packet({ fragments: [title, body(0, 7, '甲🙂')], next_cursor: 'opaque+/=' })), data(packet({ fragments: [body(7, 16, '甲🙂\r\n')] })))
  const exact = await readDraftBookCurrent(target, signal())
  expect(exact).toMatchObject({ revision, creatorId: 'original-author', content: { title: '期限', markdown: '甲🙂甲🙂\r\n' }, blocks: [{ id: 'title' }, { id: 'body', content: '甲🙂甲🙂\r\n' }] })
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/worksets/book/documents/item?page=content', '/api/v1/worksets/book/documents/item?page=content&cursor=opaque%2B%2F%3D',
  ])
})

it('restarts after a head change without reusing the old cursor or any old fragments', async () => {
  const fetch = stub(data(packet({ fragments: [title, body(0, 7, '甲🙂')], next_cursor: 'old' })), error(409, 'content_read_changed'),
    data(packet({ revision_id: 'r6', version: 6, fragments: [title, body(0, 3, '乙')] })))
  expect(await readDraftBookCurrent(target, signal())).toMatchObject({ revision: { revisionId: 'r6' }, content: { markdown: '乙' } })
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

it('does not mix authors across pages of a manuscript', async () => {
  stub(data(packet({ fragments: [title], next_cursor: 'older' })), data(packet({ fragments: [body(0, 7, '甲🙂')], creator_id: 'different-author' })))
  await expect(readDraftBookCurrent(target, signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('reads the no-page baseline as legacy only when a complete old response is returned', async () => {
  stub(data({ ...target, id: 'item', workset_id: 'book', title: 'Legacy', markdown: '', version: 1, updated_at: stamp }))
  expect(await readDraftBookCurrent(target, signal())).toMatchObject({ revision: null, format: 'legacy', content: { title: 'Legacy', markdown: '' } })
})

it('uses the exact version and business root routes and validates ownership returned by history', async () => {
  const fetch = stub(data({ id: 'r5', document_id: 'another-item', title: 'Legacy', markdown: 'x', version: 5, inserted_at: stamp }))
  await expect(readDraftBookExact(target, 'r5', signal())).rejects.toMatchObject({ code: 'invalid_json' })
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/worksets/book/documents/item/revisions/r5')
  expect(draftBookRevisionPath(revision, 'root')).toBe('/worksets/book/documents/item?revision=r5&annotation=root')
})

it('serializes the candidate business discussion body and handles a redacted success as success', async () => {
  const fetch = stub(data({ result: 'committed' }), data({ result: 'committed' }), data({ result: 'committed' }))
  expect(await createDraftBookDiscussion(revision, { kind: 'selection', blockId: 'body', selection: { start: 7, end: 14, quote: '甲🙂' } }, 'example')).toEqual({ kind: 'committed' })
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ block_id: 'body', selection: { start: 7, end: 14, quote: '甲🙂' }, content: 'example' })
  expect(await saveDraftBookRevision(revision, { base_version: 5, title: 'New' })).toBe('committed')
  expect(await createDraftBookItem('book', { title: 'New', markdown: '' })).toEqual({ kind: 'committed' })
})

it('decodes the actual root/reply IDs, separate exact quote, and confirmation timestamp', async () => {
  const reply = { reply_id: 'reply', annotation_id: 'root', revision_id: 'r5', actor_id: 'actor', content: 'reply', inserted_at: stamp }
  const root = { annotation_id: 'root', revision_id: 'r5', actor_id: 'actor', content: 'root', inserted_at: stamp,
    block_id: 'body', selection: { start: 7, end: 14 }, selected_text: '甲🙂', confirmed_at: stamp, replies: [reply] }
  const fetch = stub(data([root]), data(root), data(reply), data([{ ...root, replies: [{ ...reply, revision_id: 'r4' }] }]))
  expect(await listDraftBookDiscussions(revision, signal())).toMatchObject([{ id: 'root', authorId: 'actor', closed: true,
    anchor: { kind: 'selection', blockId: 'body', selection: { start: 7, end: 14, quote: '甲🙂' } }, replies: [{ id: 'reply' }] }])
  expect((await readDraftBookDiscussion(revision, 'root', signal())).id).toBe('root')
  expect(fetch.mock.calls[1][0]).toMatch(/\/r5\/annotations\/root$/)
  expect(await replyDraftBookDiscussion(revision, 'root', 'reply')).toBe('reply')
  await expect(listDraftBookDiscussions(revision, signal())).rejects.toMatchObject({ code: 'invalid_json' })
})

it('leaves normalization pending for explicit confirmation and distinguishes unchanged from committed', async () => {
  const rejected = Response.json({ error: 'content_preview_required', details: { markdown: 'normalized' } }, { status: 422 })
  const fetch = stub(rejected, data({ id: 'item', workset_id: 'book', version: 5, result: 'unchanged' }))
  const preview = await saveDraftBookRevision(revision, { base_version: 5, markdown: 'input' }).catch(error => draftBookNormalization(error, 'markdown'))
  expect(preview).toBe('normalized')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(await saveDraftBookRevision(revision, { base_version: 5, markdown: preview })).toBe('unchanged')
})

it('fetches a reply attachment only through its exact business position and stops on denial', async () => {
  const fetch = stub(error(403, 'forbidden'))
  await expect(readDraftBookAttachment(revision, 'file', signal(), { rootId: 'root', replyId: 'reply' })).rejects.toMatchObject({ status: 403 })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/worksets/book/documents/item/revisions/r5/annotations/root/replies/reply/attachments/file/content')
})

it('accepts only the authorized A source and server-supplied counts', async () => {
  const fetch = stub(data({ applied_sources: ['draft_book_item'], source_counts: { draft_book_item: 1 }, total: 1, next_cursor: null,
    items: [{ source: 'draft_book_item', draft_book_id: 'book', document_id: 'item', revision_id: 'r5', version: 5, title: '期限', excerpt: 'Excerpt' }] }))
  const result = await readBusinessSearch({ q: '期限', sources: ['draft_book_item'], limit: 20 }, 'opaque', signal())
  expect(result).toMatchObject({ counts: { draft_book_item: 1 }, items: [{ revision, excerpt: 'Excerpt' }] })
  expect(new URL(fetch.mock.calls[0][0], 'https://example.test').searchParams.get('sources')).toBe('draft_book_item')
})

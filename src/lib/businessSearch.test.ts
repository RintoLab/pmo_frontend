import { expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import { businessSearchController, businessSearchQuery, type BusinessSearchPage, type BusinessSearchState } from './businessSearch'

const query = businessSearchQuery('期限', ['draft_book_item'], 1)!
const hit = (itemId: string, version: number) => ({
  revision: { source: 'draft_book_item', bookId: 'book', itemId, revisionId: `${itemId}/v${version}`, version } as const,
  title: '期限', excerpt: `visible v${version}`,
})
const first = (version: number) => ({
  appliedSources: ['draft_book_item'], counts: { draft_book_item: 2 }, total: 2,
  items: [hit('first', version)], nextCursor: `opaque-${version}`,
} as const)
const fail = (status: number, code: string) => new ApiError({ status, code, message: 'fixture' })

it('has no query without a source, and validates the keyword length in trimmed UTF-8', () => {
  expect(businessSearchQuery('期限', [])).toBeNull()
  expect(businessSearchQuery(` ${'🙂'.repeat(1024)} `, ['draft_book_item'])?.q).toHaveLength(2048)
  expect(businessSearchQuery('🙂'.repeat(1025), ['draft_book_item'])).toBeNull()
})

it('drops same-total old results on search_changed and reads a clean first page', async () => {
  const read = vi.fn().mockResolvedValueOnce(first(1)).mockRejectedValueOnce(fail(409, 'search_changed')).mockResolvedValueOnce(first(2))
  const seen: BusinessSearchState[] = []
  const search = businessSearchController(read, state => seen.push(state))
  await search.setQuery(query)
  await search.more()
  expect(read.mock.calls.map(([params, cursor]) => [params, cursor])).toEqual([[query, null], [query, 'opaque-1'], [query, null]])
  expect(seen.slice(-2)).toEqual([{ kind: 'loading' }, { kind: 'ready', loadingMore: false, page: first(2) }])
})

it('does not retain data or requery after denial; a successful empty page is distinct', async () => {
  const empty: BusinessSearchPage = { ...first(1), items: [], total: 0, counts: { draft_book_item: 0 }, nextCursor: null }
  const read = vi.fn().mockResolvedValueOnce(first(1)).mockRejectedValueOnce(fail(403, 'forbidden')).mockResolvedValueOnce(empty)
  const seen: BusinessSearchState[] = []
  const search = businessSearchController(read, state => seen.push(state))
  await search.setQuery(query)
  await search.more()
  expect(seen.at(-1)).toEqual({ kind: 'denied' })
  expect(read).toHaveBeenCalledTimes(2)
  await search.setQuery(query)
  expect(seen.at(-1)).toEqual({ kind: 'ready', page: empty, loadingMore: false })
})

it('reports expired credential separately from a denied business scope, without keeping or rereading rows', async () => {
  const unauthorized = fail(401, 'unauthorized')
  const read = vi.fn().mockResolvedValueOnce(first(1)).mockRejectedValueOnce(unauthorized)
  const seen: BusinessSearchState[] = []
  const search = businessSearchController(read, state => seen.push(state))
  await search.setQuery(query)
  await search.more()
  expect(seen.at(-1)).toEqual({ kind: 'unauthenticated', error: unauthorized })
  await search.more()
  expect(read).toHaveBeenCalledTimes(2)
})

it.each([[409, 'search_changed'], [401, 'unauthorized']] as const)('drops a late %i from a cleared page, even when the same filter is reopened', async (status, code) => {
  let rejectLate = (_error: ApiError) => {}
  const late = new Promise<BusinessSearchPage>((_resolve, reject) => { rejectLate = reject })
  const read = vi.fn().mockResolvedValueOnce(first(1)).mockReturnValueOnce(late).mockResolvedValueOnce(first(2))
  const seen: BusinessSearchState[] = []
  const search = businessSearchController(read, state => seen.push(state))
  await search.setQuery(query)
  const more = search.more()
  await search.setQuery(null)
  await search.setQuery(query)
  rejectLate(fail(status, code))
  await more
  expect(read).toHaveBeenCalledTimes(3)
  expect(seen.some(state => state.kind === 'unauthenticated')).toBe(false)
  expect(seen.at(-1)).toEqual({ kind: 'ready', page: first(2), loadingMore: false })
})

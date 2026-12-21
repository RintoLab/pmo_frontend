import { ApiError } from '@/api/errors'
import { readChainProblem, revisionRequestOwner, type RevisionIdentity } from './businessRevision'

export const availableBusinessSources = ['draft_book_item'] as const
export type BusinessSource = typeof availableBusinessSources[number]
export type BusinessSearchQuery = Readonly<{ q: string; sources: readonly BusinessSource[]; limit: number }>
export type BusinessSearchHit = Readonly<{ revision: RevisionIdentity; title: string; excerpt: string }>
export type BusinessSearchPage = Readonly<{
  appliedSources: readonly BusinessSource[]
  counts: Readonly<Record<BusinessSource, number>>
  total: number
  items: readonly BusinessSearchHit[]
  nextCursor: string | null
}>

export type BusinessSearchState =
  | { kind: 'idle' | 'loading' | 'denied' }
  | { kind: 'unauthenticated'; error: ApiError }
  | { kind: 'failed'; error?: unknown }
  | { kind: 'ready'; page: BusinessSearchPage; loadingMore: boolean }

export function businessSearchQuery(text: string, selected: readonly BusinessSource[], limit = 20): BusinessSearchQuery | null {
  const q = text.trim()
  if (!q || new TextEncoder().encode(q).length > 4096 || selected.length !== 1 || selected[0] !== 'draft_book_item' ||
    !Number.isInteger(limit) || limit < 1 || limit > 50) return null
  return { q, sources: ['draft_book_item'], limit }
}

type ReadSearchPage = (query: BusinessSearchQuery, cursor: string | null, signal: AbortSignal) => Promise<BusinessSearchPage>

function hitKey(hit: BusinessSearchHit) {
  return JSON.stringify([hit.revision.source, hit.revision.bookId, hit.revision.itemId])
}

function validPage(page: BusinessSearchPage, query: BusinessSearchQuery) {
  return page.appliedSources.length === 1 && page.appliedSources[0] === 'draft_book_item' &&
    Number.isSafeInteger(page.total) && page.total >= page.items.length && page.counts.draft_book_item === page.total &&
    page.items.length <= query.limit && new Set(page.items.map(hitKey)).size === page.items.length &&
    page.items.every(hit => hit.revision.source === 'draft_book_item') &&
    (page.nextCursor === null || (page.nextCursor.length > 0 && page.items.length > 0))
}

/** Owns the whole paged chain. The UI only presents server-authorized rows and counts. */
export function businessSearchController(read: ReadSearchPage, publish: (state: BusinessSearchState) => void) {
  const requests = revisionRequestOwner()
  let query: BusinessSearchQuery | null = null
  let state: BusinessSearchState = { kind: 'idle' }
  const cursors = new Set<string>()
  function update(next: BusinessSearchState) { state = next; publish(next) }

  async function load(conditions: BusinessSearchQuery, previous?: BusinessSearchPage) {
    const lease = requests.begin()
    if (!previous) { cursors.clear(); update({ kind: 'loading' }) }
    else update({ kind: 'ready', page: previous, loadingMore: true })
    try {
      const page = await read(conditions, previous?.nextCursor ?? null, lease.signal)
      if (!lease.isCurrent()) return
      if (!validPage(page, conditions) || (page.nextCursor !== null && cursors.has(page.nextCursor))) {
        update({ kind: 'failed' }); return
      }
      if (previous && previous.total !== page.total) {
        await load(conditions)
        return
      }
      const items = [...(previous?.items ?? []), ...page.items]
      if (new Set(items.map(hitKey)).size !== items.length || items.length > page.total ||
        (page.nextCursor === null ? items.length !== page.total : items.length >= page.total)) {
        update({ kind: 'failed' }); return
      }
      if (page.nextCursor !== null) cursors.add(page.nextCursor)
      update({ kind: 'ready', page: { ...page, items }, loadingMore: false })
    } catch (error) {
      if (!lease.isCurrent()) return
      const problem = readChainProblem(error)
      if (problem === 'access-lost') {
        cursors.clear()
        update(error instanceof ApiError && error.status === 401 ? { kind: 'unauthenticated', error } : { kind: 'denied' })
      } else if (problem === 'search-changed' && previous) {
        await load(conditions)
      } else {
        cursors.clear()
        update({ kind: 'failed', error })
      }
    }
  }

  return {
    async setQuery(next: BusinessSearchQuery | null) {
      requests.clear()
      query = next
      if (next) await load(next)
      else { cursors.clear(); update({ kind: 'idle' }) }
    },
    async more() {
      if (query && state.kind === 'ready' && !state.loadingMore && state.page.nextCursor !== null) await load(query, state.page)
    },
    clear() {
      requests.clear()
      query = null
      cursors.clear()
      update({ kind: 'idle' })
    },
  }
}

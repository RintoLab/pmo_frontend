import { ApiError } from '@/api/errors'
import { businessObjectKey, readChainProblem, revisionRequestOwner, type BusinessRevisionIdentity } from './businessRevision'

export const availableBusinessSources = ['draft_book_item', 'requirement_body', 'fact', 'habit'] as const
export type BusinessSource = typeof availableBusinessSources[number]
export type BusinessSearchQuery = Readonly<{ q: string; sources: readonly BusinessSource[]; limit: number }>
export type BusinessSearchHit = Readonly<{ revision: BusinessRevisionIdentity; title: string; excerpt: string }>
export type BusinessSearchPage = Readonly<{
  appliedSources: readonly BusinessSource[]
  counts: Readonly<Partial<Record<BusinessSource, number>>>
  total: number
  items: readonly BusinessSearchHit[]
  nextCursor: string | null
}>

export type BusinessSearchState =
  | { kind: 'idle' | 'loading' | 'denied' | 'request-too-long' }
  | { kind: 'unauthenticated'; error: ApiError }
  | { kind: 'failed'; error?: unknown }
  | { kind: 'ready'; page: BusinessSearchPage; loadingMore: boolean }

export function businessSearchQuery(text: string, selected: readonly BusinessSource[], limit = 20): BusinessSearchQuery | null {
  const q = text.trim()
  const sources = availableBusinessSources.filter(source => selected.includes(source))
  if (!q || q.includes('\0') || new TextEncoder().encode(q).length > 4096 || !sources.length || sources.length !== selected.length ||
    !Number.isInteger(limit) || limit < 1 || limit > 50) return null
  return { q, sources, limit }
}

type ReadSearchPage = (query: BusinessSearchQuery, cursor: string | null, signal: AbortSignal) => Promise<BusinessSearchPage>

export function hitKey(hit: BusinessSearchHit) {
  return JSON.stringify(businessObjectKey(hit.revision))
}

function validPage(page: BusinessSearchPage, query: BusinessSearchQuery) {
  const { appliedSources, counts, items, total } = page
  const sources = new Set(appliedSources)
  return sources.size > 0 && sources.size === appliedSources.length && appliedSources.every(source => query.sources.includes(source)) &&
    Object.keys(counts).length === sources.size && Number.isSafeInteger(total) && total >= items.length &&
    appliedSources.every(source => Number.isSafeInteger(counts[source]) && (counts[source] ?? -1) >= 0) &&
    appliedSources.reduce((sum, source) => sum + (counts[source] ?? 0), 0) === total &&
    items.length <= query.limit && new Set(items.map(hitKey)).size === items.length &&
    items.every((hit, index) => sources.has(hit.revision.source) && (!index ||
      availableBusinessSources.indexOf(items[index - 1].revision.source) <= availableBusinessSources.indexOf(hit.revision.source))) &&
    (page.nextCursor === null || (page.nextCursor.length > 0 && items.length > 0))
}

function sameProjection(a: BusinessSearchPage, b: BusinessSearchPage) {
  return a.total === b.total && a.appliedSources.length === b.appliedSources.length &&
    a.appliedSources.every((source, i) => b.appliedSources[i] === source && a.counts[source] === b.counts[source])
}

/** Owns the whole paged chain. The UI only presents server-authorized rows and counts. */
export function businessSearchController(read: ReadSearchPage, publish: (state: BusinessSearchState) => void) {
  const requests = revisionRequestOwner()
  let query: BusinessSearchQuery | null = null
  let state: BusinessSearchState = { kind: 'idle' }
  const cursors = new Set<string>()
  function update(next: BusinessSearchState) { state = next; publish(next) }

  async function load(conditions: BusinessSearchQuery, previous?: BusinessSearchPage, canRestart = true) {
    const lease = requests.begin()
    if (!previous) { cursors.clear(); update({ kind: 'loading' }) }
    else update({ kind: 'ready', page: previous, loadingMore: true })
    try {
      const page = await read(conditions, previous?.nextCursor ?? null, lease.signal)
      if (!lease.isCurrent()) return
      if (!validPage(page, conditions) || (page.nextCursor !== null && cursors.has(page.nextCursor))) {
        update({ kind: 'failed' }); return
      }
      if (previous && !sameProjection(previous, page)) {
        await load(conditions, undefined, false)
        return
      }
      const items = [...(previous?.items ?? []), ...page.items]
      if (new Set(items.map(hitKey)).size !== items.length || items.length > page.total ||
        items.some((item, index) => index > 0 && availableBusinessSources.indexOf(items[index - 1].revision.source) > availableBusinessSources.indexOf(item.revision.source)) ||
        page.appliedSources.some(source => {
          const seen = items.filter(hit => hit.revision.source === source).length
          return page.nextCursor === null ? seen !== page.counts[source] : seen > (page.counts[source] ?? 0)
        }) || (page.nextCursor === null ? items.length !== page.total : items.length >= page.total)) {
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
      } else if (error instanceof ApiError && error.status === 414) {
        cursors.clear()
        update({ kind: 'request-too-long' })
      } else if (problem === 'search-changed' && canRestart) {
        await load(conditions, undefined, false)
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

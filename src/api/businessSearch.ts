import { apiRequest } from './client'
import { ApiError } from './errors'
import { availableBusinessSources, type BusinessSearchPage, type BusinessSearchQuery, type BusinessSource } from '@/lib/businessSearch'

function invalid(): never {
  throw new ApiError({ status: 200, code: 'invalid_json', message: 'Invalid business search response' })
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : invalid() }
function source(value: unknown) { return availableBusinessSources.find(item => item === value) ?? invalid() }
function integer(value: unknown, min = 0) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : invalid() }
function text(value: unknown) { return typeof value === 'string' ? value : invalid() }
function id(value: unknown) { return /^[A-Za-z0-9_-]+$/.test(text(value)) ? text(value) : invalid() }

export async function readBusinessSearch(query: BusinessSearchQuery, next: string | null, signal: AbortSignal): Promise<BusinessSearchPage> {
  const params = new URLSearchParams({ q: query.q, sources: query.sources.join(','), limit: String(query.limit) })
  if (next !== null) params.set('cursor', next)
  const response = await apiRequest<{ data: unknown }>(`/business-search?${params}`, { signal, cache: 'no-store' })
  signal.throwIfAborted()
  const data = object(response.data)
  const counts: Partial<Record<BusinessSource, number>> = {}
  for (const [key, count] of Object.entries(object(data.source_counts))) counts[source(key)] = integer(count)
  return {
    appliedSources: list(data.applied_sources).map(source), counts, total: integer(data.total),
    nextCursor: data.next_cursor === null ? null : text(data.next_cursor) || invalid(),
    items: list(data.items).map(raw => {
      const hit = object(raw)
      const kind = source(hit.source)
      const projection = { title: text(hit.title), excerpt: text(hit.excerpt) }
      switch (kind) {
        case 'draft_book_item': return { ...projection, revision: { source: kind, bookId: id(hit.draft_book_id), itemId: id(hit.document_id), revisionId: id(hit.revision_id), version: integer(hit.version, 1) } }
        case 'requirement_body': return { ...projection, revision: { source: kind, requirementId: id(hit.id), revisionId: id(hit.body_revision_id) } }
        case 'fact': return { ...projection, revision: { source: kind, id: id(hit.id), revisionId: id(hit.revision_id) } }
        case 'habit': return { ...projection, revision: { source: kind, id: id(hit.id), revisionId: id(hit.revision_id), contentSeq: integer(hit.content_seq, 1) } }
      }
    }),
  }
}

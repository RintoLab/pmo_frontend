import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { isLabels, type Label } from './labels'
import { scopePrecondition } from '@/lib/documentPolicy'
import type { DocumentProjection } from '@/types/documentPolicy'
import type { Document, DocumentKind } from '@/types/docs'

export const librarySorts = ['revision_desc', 'revision_asc', 'title_asc', 'title_desc'] as const
export type DocumentLibraryQuery = {
  status?: 'formal' | 'draft'; pin?: boolean; kind?: DocumentKind; name: string
  labelIds: string[]; labelMatch: 'any' | 'all'; sort: typeof librarySorts[number]
  limit: number; offset: number
}

function invalidResponse() {
  return new ApiError({ status: 200, code: 'invalid_response', message: translate(getActiveLocale(), 'error.network.invalidJson') })
}

export async function listDocumentLibrary(query: DocumentLibraryQuery, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (query.status) params.set('status', query.status)
  if (query.pin !== undefined) params.set('pin', String(query.pin))
  if (query.kind) params.set('kind', query.kind)
  if (query.name) params.set('name', query.name)
  if (query.labelIds.length) {
    params.set('label_ids', query.labelIds.join(','))
    params.set('label_match', query.labelMatch)
  }
  params.set('sort', query.sort)
  params.set('limit', String(query.limit))
  params.set('offset', String(query.offset))
  const page = await api.get<{ data: Document[]; total: number }>(`/documents/library?${params}`, signal)
  if (!Array.isArray(page?.data) || !Number.isSafeInteger(page.total) || page.total < 0 ||
    !page.data.every(doc => typeof doc?.id === 'string' && typeof doc.latest_revision?.title === 'string')) throw invalidResponse()
  return page
}

export type NativeLibraryQuery = Pick<DocumentLibraryQuery, 'labelIds' | 'labelMatch' | 'pin' | 'sort' | 'limit' | 'offset'> & {
  categoryId?: string | null
  locked?: boolean
  archived?: boolean
  q?: string
}

export async function listNativeDocumentLibrary(query: NativeLibraryQuery, signal?: AbortSignal) {
  const params = new URLSearchParams({ scope: 'native', sort: query.sort, limit: String(query.limit), offset: String(query.offset) })
  if (query.categoryId !== undefined) params.set('category_id', query.categoryId ?? 'none')
  if (query.q) params.set('q', query.q)
  if (query.pin !== undefined) params.set('pin', String(query.pin))
  if (query.locked !== undefined) params.set('locked', String(query.locked))
  if (query.archived !== undefined) params.set('archived', String(query.archived))
  if (query.labelIds.length) {
    params.set('label_ids', query.labelIds.join(','))
    params.set('label_match', query.labelMatch)
  }
  const page = await api.get<{ data: (DocumentProjection & { scope: 'native' })[]; total: number }>(`/documents/library?${params}`, signal)
  if (!Array.isArray(page?.data) || !Number.isSafeInteger(page.total) || page.total < 0 || !page.data.every(doc =>
    doc?.scope === 'native' && scopePrecondition(doc) && typeof doc.id === 'string' &&
    typeof doc.locked === 'boolean' && (doc.category_id === null || typeof doc.category_id === 'string') &&
    (doc.publish_mode === 'direct' || doc.publish_mode === 'manual' || doc.publish_mode === 'read_only') &&
    typeof doc.latest_revision?.id === 'string' && typeof doc.latest_revision.title === 'string'
  )) throw invalidResponse()
  return page
}

export async function documentLabelCandidates(signal?: AbortSignal) {
  const labels = await api.get<{ data: Label[] }>('/documents/label-candidates', signal)
  if (!isLabels(labels?.data)) throw invalidResponse()
  return labels
}

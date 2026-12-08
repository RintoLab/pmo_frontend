import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import type { RequirementLabel } from '@/api/requirements'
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

export async function documentLabelCandidates(signal?: AbortSignal) {
  const labels = await api.get<{ data: RequirementLabel[] }>('/documents/label-candidates', signal)
  if (!Array.isArray(labels?.data) || !labels.data.every(label => typeof label?.id === 'string' &&
    typeof label.name === 'string' && typeof label.value === 'string')) throw invalidResponse()
  return labels
}

import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import { invalidDocumentResponse, isContentContext } from '@/lib/documentPolicy'
import type { ContentUpdate, ContentUpdateResult, WorkingCopy } from '@/types/docs'
import type { PublishedContentProjection, ScopedContentUpdate, ScopedContentUpdateResult, WorkingCopiesProjection } from '@/types/documentPolicy'

function contentPath(id: string, params: URLSearchParams) {
  const query = params.toString()
  return `/documents/${encodeURIComponent(id)}/content${query ? `?${query}` : ''}`
}

export function getPublishedContent(id: string, revisionId?: string, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (revisionId) params.set('revision_id', revisionId)
  return api.get<DataResponse<PublishedContentProjection>>(contentPath(id, params), signal)
}

export async function getDocumentWorkingCopies(id: string, actorId?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ working_copy: 'true' })
  if (actorId) params.set('actor_id', actorId)
  const response = await api.get<DataResponse<WorkingCopiesProjection>>(contentPath(id, params), signal)
  const row = response?.data
  if (!isContentContext(row) || row.document_id !== id || !Array.isArray(row.working_copies) ||
      row.working_copies.some(copy => !copy || copy.base_revision_id !== row.current_revision_id ||
        !Array.isArray(copy.blocks) || !Array.isArray(copy.pending))) throw invalidDocumentResponse()
  return response
}

export function getMyEditingBaseline(id: string, signal?: AbortSignal) {
  return getDocumentWorkingCopies(id, 'me', signal)
}

export async function writeDocumentContent(id: string, input: ScopedContentUpdate) {
  return (await api.put<DataResponse<ScopedContentUpdateResult>>(contentPath(id, new URLSearchParams()), input)).data
}

export async function getMyWorkingCopy(docId: string, signal?: AbortSignal) {
  const response = await api.get<DataResponse<{ working_copies: WorkingCopy[] }>>(
    `/documents/${encodeURIComponent(docId)}/content?working_copy=true&actor_id=me`, signal,
  )
  const copy = response.data.working_copies[0]
  if (!copy) throw new Error('Working copy not available')
  return copy
}

export async function updateDocumentContent(docId: string, input: ContentUpdate) {
  return (await api.put<DataResponse<ContentUpdateResult>>(
    `/documents/${encodeURIComponent(docId)}/content`, input,
  )).data
}

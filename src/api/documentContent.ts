import { api, apiRequest, apiResponse } from '@/api/client'
import { pendingResponseData } from '@/api/pendingResolutions'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse } from '@/types/api'
import { invalidDocumentResponse, isContentContext } from '@/lib/documentPolicy'
import { isOwnPendingSaveResult, ownPendingSaveAttempt, type OwnPendingSaveBaseline } from '@/lib/ownPendingSave'
import type { ContentUpdate, ContentUpdateResult, WorkingCopy } from '@/types/docs'
import type { PublishedContentProjection, ScopedContentUpdate, ScopedContentUpdateResult, WorkingCopiesProjection } from '@/types/documentPolicy'

function contentPath(id: string, params: URLSearchParams) {
  const query = params.toString()
  return `/documents/${encodeURIComponent(id)}/content${query ? `?${query}` : ''}`
}

export async function getPublishedContent(id: string, revisionId?: string, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (revisionId) params.set('revision_id', revisionId)
  const response = await apiRequest<DataResponse<PublishedContentProjection>>(contentPath(id, params), { signal, cache: 'no-store' })
  const row = response?.data
  if (!row || !isContentContext(row) || row.document_id !== id || row.revision_id !== (revisionId ?? row.current_revision_id) ||
      !Array.isArray(row.blocks)) throw invalidDocumentResponse()
  return response
}

export async function getDocumentWorkingCopies(id: string, actorId?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ working_copy: 'true' })
  if (actorId) params.set('actor_id', actorId)
  const response = await apiRequest<DataResponse<WorkingCopiesProjection>>(contentPath(id, params), { signal, cache: 'no-store' })
  const row = response?.data
  if (!isContentContext(row) || row.document_id !== id || !Array.isArray(row.working_copies) ||
      row.working_copies.some(copy => !copy || copy.base_revision_id !== row.current_revision_id ||
        !Array.isArray(copy.blocks) || !Array.isArray(copy.pending))) throw invalidDocumentResponse()
  return response
}

export function getMyEditingBaseline(id: string, signal?: AbortSignal) {
  return getDocumentWorkingCopies(id, 'me', signal)
}

export async function writeDocumentContent(id: string, input: ScopedContentUpdate, baseline?: OwnPendingSaveBaseline) {
  const needsReceipt = input.scope === 'native' && input.intent === 'proposal_only' && !!input.resolve_pending_ids?.length
  const attempt = needsReceipt ? ownPendingSaveAttempt(id, input, baseline) : null
  if (needsReceipt && !attempt) {
    // Known not sent. Do not strip the user's selection and silently save a different request.
    throw new ApiError({ status: 409, code: 'pending_receipt_unavailable', message: translate(getActiveLocale(), 'docReview.refreshBase') })
  }
  const path = contentPath(id, new URLSearchParams())
  if (!attempt) return (await api.put<DataResponse<ScopedContentUpdateResult>>(path, input))?.data
  const wire = await pendingResponseData(await apiResponse(path, { method: 'PUT', body: input }), 200)
  if (!isOwnPendingSaveResult(wire, attempt)) throw invalidDocumentResponse()
  return wire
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
  // The unscoped legacy helper cannot prove this is a requirement or receipt-capable independent draft.
  if (input.resolve_pending_ids?.length) {
    throw new ApiError({ status: 409, code: 'pending_receipt_unavailable', message: translate(getActiveLocale(), 'docReview.refreshBase') })
  }
  return (await api.put<DataResponse<ContentUpdateResult>>(
    `/documents/${encodeURIComponent(docId)}/content`, input,
  )).data
}

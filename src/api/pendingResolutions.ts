import { apiResponse } from '@/api/client'
import { parseApiError } from '@/api/errors'
import { invalidDocumentResponse } from '@/lib/documentPolicy'
import { isPendingConfirmation, isPendingHistoryPage, isPendingPreview, pendingConfirmationInput, pendingPreviewInput, pendingUuid, record } from '@/lib/pendingResolutions'
import type { PendingResolutionDecision, PendingResolutionHistoryQuery, PendingResolutionInput, PendingResolutionPlan, PendingResolutionTarget } from '@/types/pendingResolutions'

export type {
  NativePendingChange, PendingMergeEdit, PendingResolutionConfirmation, PendingResolutionDecision, PendingResolutionHistoryPage,
  PendingResolutionInput, PendingResolutionPlan, PendingResolutionPreview, PendingResolutionReceipt, PendingResolutionTarget,
} from '@/types/pendingResolutions'

function path(id: string) {
  return `/documents/${encodeURIComponent(id)}`
}

async function postResolution(target: PendingResolutionTarget, input: PendingResolutionInput, status: number, signal?: AbortSignal) {
  const response = await apiResponse(`${path(target.document_id)}/pending/${encodeURIComponent(target.pending.id)}/resolve`,
    { method: 'POST', body: input, signal })
  return pendingResponseData(response, status)
}

export async function pendingResponseData(response: Response, status: number): Promise<unknown> {
  if (!response.ok) throw await parseApiError(response)
  if (response.status !== status) throw invalidDocumentResponse()
  const value = await readJson(response)
  if (!record(value)) throw invalidDocumentResponse()
  return value.data
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.headers.get('content-type')?.includes('application/json')) throw invalidDocumentResponse()
  try { return await response.json() } catch { throw invalidDocumentResponse() }
}

export async function previewPendingResolution(target: PendingResolutionTarget, decision: PendingResolutionDecision, signal?: AbortSignal): Promise<PendingResolutionPlan | null> {
  const input = pendingPreviewInput(target, decision)
  if (!input || signal?.aborted) return null
  const preview = await postResolution(target, input, 200, signal)
  if (!isPendingPreview(preview, target, input)) throw invalidDocumentResponse()
  return { target, input, preview }
}

/** null means nothing was sent. After sending, thrown transport or invalid receipt errors are uncertain. */
export async function confirmPendingResolution(plan: PendingResolutionPlan, current: PendingResolutionTarget | null, signal?: AbortSignal) {
  const input = pendingConfirmationInput(plan, current)
  if (!input || signal?.aborted) return null
  const data = await postResolution(plan.target, input, input.decision === 'merge_publish' ? 201 : 200, signal)
  if (!isPendingConfirmation(data, plan)) throw invalidDocumentResponse()
  return data
}

export async function listPendingResolutions(documentId: string, query: PendingResolutionHistoryQuery = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (query.pending_id !== undefined) {
    if (!pendingUuid(query.pending_id) || query.limit !== undefined || query.cursor !== undefined) throw invalidDocumentResponse()
    params.set('pending_id', query.pending_id)
  } else {
    if (query.limit !== undefined) {
      if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 50) throw invalidDocumentResponse()
      params.set('limit', String(query.limit))
    }
    if (query.cursor !== undefined) {
      if (!query.cursor.trim()) throw invalidDocumentResponse()
      params.set('cursor', query.cursor)
    }
  }
  // A recovery GET must read the server, not an earlier point lookup cached by the browser.
  const response = await apiResponse(`${path(documentId)}/pending-resolutions${params.size ? `?${params}` : ''}`, { signal, cache: 'no-store' })
  if (!response.ok) throw await parseApiError(response)
  const page = await readJson(response)
  if (response.status !== 200 || !isPendingHistoryPage(page, documentId, query)) throw invalidDocumentResponse()
  return page
}

import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Review, ReviewDetail, ReviewDocument, ReviewDocumentInput, ReviewDocumentSummary, ReviewInput, ReviewMeta, ReviewRevision, ReviewRevisionSummary, ReviewStatus } from '@/types/reviews'

const reviewPath = (id: string) => `/reviews/${encodeURIComponent(id)}`
const documentPath = (id: string, documentId: string) => `${reviewPath(id)}/documents/${encodeURIComponent(documentId)}`

export function listReviews(filter: { status?: ReviewStatus; q?: string; archived?: boolean } = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (filter.status) params.set('status', filter.status)
  if (filter.q) params.set('q', filter.q)
  if (filter.archived) params.set('archived', 'true')
  return api.get<ListResponse<Review>>(`/reviews${params.size ? `?${params}` : ''}`, signal)
}
export function getReview(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<ReviewDetail>>(reviewPath(id), signal)
}
export function createReview(input: ReviewInput & { status?: ReviewStatus; meta?: ReviewMeta }) {
  return api.post<DataResponse<ReviewDetail>>('/reviews', input)
}
export function updateReview(id: string, input: Partial<ReviewInput> & { status?: ReviewStatus; meta?: ReviewMeta }) {
  return api.patch<DataResponse<ReviewDetail>>(reviewPath(id), input)
}
export function archiveReview(id: string) { return api.delete(reviewPath(id)) }
export function restoreReview(id: string) { return api.post<DataResponse<ReviewDetail>>(`${reviewPath(id)}/restore`, {}) }
export function listReviewDocuments(id: string, q = '', signal?: AbortSignal) {
  return api.get<ListResponse<ReviewDocumentSummary>>(`${reviewPath(id)}/documents${q ? `?${new URLSearchParams({ q })}` : ''}`, signal)
}
export function getReviewDocument(id: string, documentId: string, signal?: AbortSignal) {
  return api.get<DataResponse<ReviewDocument>>(documentPath(id, documentId), signal)
}
export function createReviewDocument(id: string, input: ReviewDocumentInput) {
  return api.post<DataResponse<ReviewDocument>>(`${reviewPath(id)}/documents`, input)
}
export function updateReviewDocument(id: string, documentId: string, input: ReviewDocumentInput & { base_version: number }) {
  return api.patch<DataResponse<ReviewDocument>>(documentPath(id, documentId), input)
}
export function listReviewRevisions(id: string, documentId: string, signal?: AbortSignal) {
  return api.get<ListResponse<ReviewRevisionSummary>>(`${documentPath(id, documentId)}/revisions`, signal)
}
export function getReviewRevision(id: string, documentId: string, revisionId: string, signal?: AbortSignal) {
  return api.get<DataResponse<ReviewRevision>>(`${documentPath(id, documentId)}/revisions/${encodeURIComponent(revisionId)}`, signal)
}

import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Workset, WorksetDetail, WorksetDocument, WorksetDocumentInput, WorksetDocumentSummary, WorksetInput, WorksetMeta, WorksetRevision, WorksetRevisionSummary, WorksetStatus } from '@/types/worksets'

const worksetPath = (id: string) => `/worksets/${encodeURIComponent(id)}`
const documentPath = (id: string, documentId: string) => `${worksetPath(id)}/documents/${encodeURIComponent(documentId)}`

export function listWorksets(filter: { status?: WorksetStatus; q?: string; archived?: boolean } = {}, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (filter.status) params.set('status', filter.status)
  if (filter.q) params.set('q', filter.q)
  if (filter.archived) params.set('archived', 'true')
  return api.get<ListResponse<Workset>>(`/worksets${params.size ? `?${params}` : ''}`, signal)
}
export function getWorkset(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<WorksetDetail>>(worksetPath(id), signal)
}
export function createWorkset(input: WorksetInput & { status?: WorksetStatus; meta?: WorksetMeta }) {
  return api.post<DataResponse<WorksetDetail>>('/worksets', input)
}
export function updateWorkset(id: string, input: Partial<WorksetInput> & { status?: WorksetStatus; meta?: WorksetMeta }) {
  return api.patch<DataResponse<WorksetDetail>>(worksetPath(id), input)
}
export function archiveWorkset(id: string) { return api.delete(worksetPath(id)) }
export function restoreWorkset(id: string) { return api.post<DataResponse<WorksetDetail>>(`${worksetPath(id)}/restore`, {}) }
export function listWorksetDocuments(id: string, q = '', signal?: AbortSignal) {
  return api.get<ListResponse<WorksetDocumentSummary>>(`${worksetPath(id)}/documents${q ? `?${new URLSearchParams({ q })}` : ''}`, signal)
}
export function getWorksetDocument(id: string, documentId: string, signal?: AbortSignal) {
  return api.get<DataResponse<WorksetDocument>>(documentPath(id, documentId), signal)
}
export function createWorksetDocument(id: string, input: WorksetDocumentInput) {
  return api.post<DataResponse<WorksetDocument>>(`${worksetPath(id)}/documents`, input)
}
export function updateWorksetDocument(id: string, documentId: string, input: WorksetDocumentInput & { base_version: number }) {
  return api.patch<DataResponse<WorksetDocument>>(documentPath(id, documentId), input)
}
export function listWorksetRevisions(id: string, documentId: string, signal?: AbortSignal) {
  return api.get<ListResponse<WorksetRevisionSummary>>(`${documentPath(id, documentId)}/revisions`, signal)
}
export function getWorksetRevision(id: string, documentId: string, revisionId: string, signal?: AbortSignal) {
  return api.get<DataResponse<WorksetRevision>>(`${documentPath(id, documentId)}/revisions/${encodeURIComponent(revisionId)}`, signal)
}

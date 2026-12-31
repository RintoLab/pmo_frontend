import { api, apiRequest } from '@/api/client'
import { invalidCatalogueResponse, isId, isLabels } from './labels'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Workset, WorksetDetail, WorksetDocument, WorksetDocumentInput, WorksetDocumentSummary, WorksetDirectoryRow, WorksetInput, WorksetMeta, WorksetRevision, WorksetRevisionSummary, WorksetStatus } from '@/types/worksets'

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
  return apiRequest<DataResponse<WorksetDetail>>(worksetPath(id), { signal, cache: 'no-store' })
}
export function createWorkset(input: WorksetInput & { status?: WorksetStatus; meta?: WorksetMeta }) {
  return api.post<DataResponse<WorksetDetail>>('/worksets', input)
}
export function updateWorkset(id: string, input: Partial<WorksetInput> & { status?: WorksetStatus; meta?: WorksetMeta }) {
  return api.patch<DataResponse<WorksetDetail>>(worksetPath(id), input)
}
export function archiveWorkset(id: string) { return api.delete(worksetPath(id)) }
export function restoreWorkset(id: string) { return api.post<DataResponse<WorksetDetail>>(`${worksetPath(id)}/restore`, {}) }
export type WorksetDocumentFilter = { q?: string; labelIds?: readonly string[]; match?: 'any' | 'all' }

export function readWorksetDirectory(rows: unknown, bookId: string): WorksetDirectoryRow[] | null {
  if (!Array.isArray(rows)) invalidCatalogueResponse()
  const ids = new Set<string>()
  const contents = new Set<string>()
  const result: WorksetDirectoryRow[] = []
  for (const value of rows as unknown[]) {
    if (typeof value !== 'object' || !value || Array.isArray(value)) invalidCatalogueResponse()
    const row = value as Record<string, unknown>
    const { id, workset_id, title, version, inserted_at, updated_at, content_document_id, content_labels } = row
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id) || workset_id !== bookId ||
        typeof title !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) ||
        version < 1 || ids.has(id)) invalidCatalogueResponse()
    ids.add(id)
    if (!('content_document_id' in row) && !('content_labels' in row)) continue
    if (typeof inserted_at !== 'string' || typeof updated_at !== 'string' ||
        !isId(content_document_id) || contents.has(content_document_id) || !isLabels(content_labels)) invalidCatalogueResponse()
    contents.add(content_document_id)
    result.push({ id, workset_id, title, version, inserted_at, updated_at, content_document_id, content_labels })
  }
  if (rows.length !== result.length && result.length) invalidCatalogueResponse()
  return rows.length && !result.length ? null : result
}

export async function listWorksetDocuments(id: string, { q, labelIds = [], match }: WorksetDocumentFilter = {}, signal?: AbortSignal) {
  const query = new URLSearchParams()
  if (q?.trim()) query.set('q', q.trim())
  const ids = [...new Set(labelIds.map(id => id.toLowerCase()))]
  if (ids.length > 50 || !ids.every(isId) || (match !== undefined && match !== 'any' && match !== 'all')) invalidCatalogueResponse()
  if (ids.length) {
    query.set('label_ids', ids.join(','))
    if (match) query.set('label_match', match)
  }
  const result = await apiRequest<ListResponse<WorksetDocumentSummary>>(
    `${worksetPath(id)}/documents${query.size ? `?${query}` : ''}`, { signal, cache: 'no-store' },
  )
  return { ...result, data: readWorksetDirectory(result?.data, id) ?? invalidCatalogueResponse() }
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

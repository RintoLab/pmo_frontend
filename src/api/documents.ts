/**
 * 文档域 API（顶层资源，不挂在 /projects/:slug 下）。
 *
 *   GET    /documents[?project_id=<uuid>|none]  → listDocuments
 *   POST   /documents                           → createDocument
 *   GET    /documents/:id                       → getDocument
 *   DELETE /documents/:id                       → archiveDocument（软归档）
 *   GET    /documents/:id/revisions             → listRevisions
 *   GET    /documents/:id/revisions/:revId      → getRevision
 *
 * 尚未就绪：PATCH（改归属/父节点）、backlinks、versions/diff 编号接口、取消归档。
 * 批注仍走 annotations.ts（mock）。
 */
import { api } from '@/api/client'
import {
  isDemoAnnotationDoc,
  mockGetDocumentDetail,
  mockListDocumentRevisions,
} from '@/api/mock/documents'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Document,
  DocumentCreateInput,
  DocumentDetail,
  DocumentListFilter,
  DocRevision,
  DocRevisionSummary,
} from '@/types/docs'

function listPath(filter: DocumentListFilter = { scope: 'all' }): string {
  const params = new URLSearchParams()
  if (filter.scope === 'project') {
    params.set('project_id', filter.projectId)
  } else if (filter.scope === 'unassigned') {
    params.set('project_id', 'none')
  }
  if (typeof filter.fleeting === 'boolean') {
    params.set('fleeting', String(filter.fleeting))
  }
  const qs = params.toString()
  return qs ? `/documents?${qs}` : '/documents'
}

export async function listDocuments(
  filter: DocumentListFilter = { scope: 'all' },
  signal?: AbortSignal,
): Promise<ListResponse<Document>> {
  return api.get<ListResponse<Document>>(listPath(filter), signal)
}

export async function getDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<DataResponse<DocumentDetail>> {
  // 临时批注体验页：本地 mock，不打后端
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: await mockGetDocumentDetail(docId) }
  }
  return api.get<DataResponse<DocumentDetail>>(
    `/documents/${encodeURIComponent(docId)}`,
    signal,
  )
}

export async function createDocument(
  input: DocumentCreateInput,
  signal?: AbortSignal,
): Promise<DataResponse<DocumentDetail>> {
  const body: Record<string, unknown> = {
    title: input.title.trim(),
  }
  if (input.project_id) {
    body.project_id = input.project_id
  }
  if (input.change_summary) {
    body.change_summary = input.change_summary
  }
  if (input.blocks) {
    body.blocks = input.blocks
  }
  return api.post<DataResponse<DocumentDetail>>('/documents', body, signal)
}

/** 软归档。直链仍可访问；默认列表不再出现。 */
export async function archiveDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<void> {
  await api.delete(`/documents/${encodeURIComponent(docId)}`, signal)
}

export async function listRevisions(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<DocRevisionSummary>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: await mockListDocumentRevisions(docId) }
  }
  return api.get<ListResponse<DocRevisionSummary>>(
    `/documents/${encodeURIComponent(docId)}/revisions`,
    signal,
  )
}

export async function getRevision(
  docId: string,
  revisionId: string,
  signal?: AbortSignal,
): Promise<DataResponse<DocRevision>> {
  return api.get<DataResponse<DocRevision>>(
    `/documents/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}`,
    signal,
  )
}

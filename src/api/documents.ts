/**
 * 顶层文档、元信息和修订 API。路由与参数以配套后端的 openapi.yaml 为准。
 * PATCH /documents/:id 只修改分类和需求关联；正文变更不经此接口。
 * 批注见 annotations.ts；提案与提交见 proposals.ts。
 */
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { nativeActionPermissions } from '@/lib/pendingResolutions'
import {
  isDemoAnnotationDoc,
  mockGetDocumentRevision,
  mockGetDocumentDetail,
  mockListDocumentRevisions,
} from '@/api/mock/documents'
import { parseTask } from '@/api/tasks'
import { invalidDocumentResponse } from '@/lib/documentPolicy'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Document,
  DocumentCreateInput,
  DocumentDetail,
  DocumentListFilter,
  DocumentKind,
  DocumentMetadataInput,
  DocRevision,
  DocRevisionSummary,
} from '@/types/docs'
import type { Task } from '@/types/tasks'
import type { CategoryInput, DocumentCategory, DocumentDetailProjection, DocumentProjection, NativeScope, PublishedContentProjection, PublishLockInput, RequirementHead, RequirementMetadataPrecondition, RevisionScopeProjection, ScopeTransferInput } from '@/types/documentPolicy'

export async function getDocumentProjection(id: string, signal?: AbortSignal) {
  const response = await api.get<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}`, signal)
  if (response?.data?.id !== id || response.data.latest_revision?.document_id !== id) throw invalidDocumentResponse()
  return response
}

export type NativeDocumentInput = { title: string; markdown: string; category_id?: string | null }

export function previewNativeDocument(input: NativeDocumentInput, signal?: AbortSignal) {
  return api.post<DataResponse<{ blocks: { content: string; position: number; role: 'title' | 'body' }[] }>>(
    '/documents/preview_blocks', { ...input, scope: 'native' }, signal,
  )
}

export function createNativeDocument(input: NativeDocumentInput, signal?: AbortSignal) {
  return api.post<DataResponse<DocumentDetailProjection>>('/documents', { ...input, scope: 'native' }, signal)
}

export function listDocumentCategories(signal?: AbortSignal) {
  return api.get<ListResponse<DocumentCategory>>('/document-categories', signal)
}

export function createDocumentCategory(input: CategoryInput) {
  return api.post<DataResponse<DocumentCategory>>('/document-categories', input)
}

export function updateDocumentCategory(id: string, input: Partial<CategoryInput>) {
  return api.patch<DataResponse<DocumentCategory>>(`/document-categories/${encodeURIComponent(id)}`, input)
}

export function deleteDocumentCategory(id: string) {
  return api.delete(`/document-categories/${encodeURIComponent(id)}`)
}

export function setNativeDocumentCategory(id: string, input: NativeScope & { category_id: string | null }) {
  return api.patch<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}`, input)
}

export async function setDocumentPublishLock(id: string, input: PublishLockInput, head?: PublishedContentProjection) {
  if (!input.locked && (head?.scope !== 'native' || !nativeActionPermissions(head)?.unlock ||
      head.document_id !== id || head.revision_id !== input.base_revision_id || head.current_revision_id !== input.base_revision_id ||
      head.scope_binding_id !== input.scope_binding_id || head.publish_mode !== 'manual' || !head.locked || !input.expected_locked)) {
    throw new ApiError({ status: 409, code: 'unlock_permission_unavailable', message: translate(getActiveLocale(), 'docReview.refreshBase') })
  }
  const result = await api.put<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}/publish-lock`, input)
  const data = result?.data
  if (data?.scope !== 'native' || data.id !== id || data.scope_binding_id !== input.scope_binding_id ||
      data.locked !== input.locked || data.latest_revision?.id !== input.base_revision_id) throw invalidDocumentResponse()
  return result
}

export function listRequirementDocumentCandidates(id: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ scope: 'requirement_candidates', requirement_id: id })
  return api.get<ListResponse<DocumentProjection>>(`/documents?${query}`, signal)
}

export function transferDocument(id: string, input: ScopeTransferInput) {
  return api.patch<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}`, input)
}

/** Change a requirement document's purpose without including a scope transfer. */
export function updateRequirementDocumentKind(id: string, input: RequirementMetadataPrecondition & { kind: DocumentKind }) {
  return api.patch<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}`, input)
}

export function formalizeRequirementDocument(id: string, input: RequirementHead) {
  return api.post<DataResponse<DocumentDetailProjection>>(`/documents/${encodeURIComponent(id)}/formalize`, input)
}

export async function fileRequirementBreakdown(id: string, input: RequirementHead): Promise<ListResponse<Task>> {
  const { data } = await api.post<ListResponse<unknown>>(`/documents/${encodeURIComponent(id)}/file_breakdown`, input)
  return { data: data.flatMap(row => {
    const task = parseTask(row)
    return task ? [task] : []
  }) }
}

function listPath(filter: DocumentListFilter = {}): string {
  const params = new URLSearchParams()
  if (filter.status) {
    params.set('status', filter.status)
  }
  if (filter.kind) params.set('kind', filter.kind)
  if (filter.requirementId) params.set('requirement_id', filter.requirementId)
  const qs = params.toString()
  return qs ? `/documents?${qs}` : '/documents'
}

export async function listDocuments(
  filter: DocumentListFilter = {},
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
  if (input.kind) body.kind = input.kind
  if (input.requirement_id) body.requirement_id = input.requirement_id
  if (input.change_summary) {
    body.change_summary = input.change_summary
  }
  if (input.actor_id) {
    body.actor_id = input.actor_id
  }
  if (input.markdown !== undefined) {
    body.markdown = input.markdown
  }
  return api.post<DataResponse<DocumentDetail>>('/documents', body, signal)
}

/** 分类与归属只改元信息，不生成正文修订。null 显式解除需求关联。 */
export function updateDocumentMetadata(docId: string, input: DocumentMetadataInput) {
  return api.patch<DataResponse<DocumentDetail>>(`/documents/${encodeURIComponent(docId)}`, input)
}

/** 软归档。直链仍可访问；默认列表不再出现。 */
export async function archiveDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<void> {
  await api.delete(`/documents/${encodeURIComponent(docId)}`, signal)
}

/** 设置置顶状态；两种操作均幂等，返回更新后的文档。 */
export async function setDocumentPin(
  docId: string,
  pin: boolean,
  signal?: AbortSignal,
): Promise<DataResponse<DocumentDetail>> {
  return api.post<DataResponse<DocumentDetail>>(
    `/documents/${encodeURIComponent(docId)}/${pin ? 'pin' : 'unpin'}`,
    undefined,
    signal,
  )
}

/**
 * 人采纳文档：draft → formal（幂等）。
 * applied 会被 422 拒绝。
 */
export async function formalizeDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<DataResponse<DocumentDetail>> {
  return api.post<DataResponse<DocumentDetail>>(
    `/documents/${encodeURIComponent(docId)}/formalize`,
    undefined,
    signal,
  )
}

/**
 * 把正式的任务文档落成任务。只能一次；文档随后变 applied。
 * 答 201 + 扁平任务列表。
 */
export async function fileBreakdownDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<Task>> {
  const res = await api.post<ListResponse<unknown>>(
    `/documents/${encodeURIComponent(docId)}/file_breakdown`,
    undefined,
    signal,
  )
  const rows = Array.isArray(res.data) ? res.data : []
  return {
    data: rows.flatMap((row) => {
      const task = parseTask(row)
      return task ? [task] : []
    }),
  }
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
): Promise<DataResponse<DocRevision & Partial<RevisionScopeProjection>>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: await mockGetDocumentRevision(docId, revisionId) }
  }
  const response = await api.get<DataResponse<DocRevision & Partial<RevisionScopeProjection>>>(
    `/documents/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}`,
    signal,
  )
  if (response?.data?.document_id !== docId || response.data.id !== revisionId || !Array.isArray(response.data.blocks)) {
    throw invalidDocumentResponse()
  }
  return response
}

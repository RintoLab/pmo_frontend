/**
 * 文档域 API（顶层资源，不挂在 /projects/:slug 下）。
 *
 *   GET    /documents[?project_id=<uuid>|none][&status=draft|formal|applied]
 *   POST   /documents
 *   GET    /documents/:id
 *   DELETE /documents/:id                       → 软归档
 *   POST   /documents/:id/pin                  → 置顶
 *   POST   /documents/:id/unpin                → 取消置顶
 *   POST   /documents/:id/refile                 → 纠正所属项目
 *   POST   /documents/:id/formalize             → draft → formal
 *   POST   /documents/:id/decompose             → 202 attempt
 *   GET    /documents/:id/decomposition         → 最近一次 attempt | null
 *   POST   /documents/:id/file_breakdown        → 201 扁平任务列表
 *   GET    /documents/:id/revisions
 *   GET    /documents/:id/revisions/:revId
 *
 * 批注仍走 annotations.ts；提案/提交走 proposals.ts。
 */
import { api } from '@/api/client'
import {
  isDemoAnnotationDoc,
  mockGetDocumentRevision,
  mockGetDocumentDetail,
  mockListDocumentRevisions,
} from '@/api/mock/documents'
import { parseTask } from '@/api/tasks'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Decomposition,
  Document,
  DocumentCreateInput,
  DocumentDetail,
  DocumentListFilter,
  DocumentMetadataInput,
  DocRevision,
  DocRevisionSummary,
} from '@/types/docs'
import type { Task } from '@/types/tasks'

function listPath(filter: DocumentListFilter = { scope: 'all' }): string {
  const params = new URLSearchParams()
  if (filter.scope === 'project') {
    params.set('project_id', filter.projectId)
  } else if (filter.scope === 'unassigned') {
    params.set('project_id', 'none')
  }
  if (filter.status) {
    params.set('status', filter.status)
  }
  if (filter.kind) params.set('kind', filter.kind)
  if (filter.requirementId) params.set('requirement_id', filter.requirementId)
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
 * 人工纠正刚创建文档的项目归属。
 * 这不是整理或批量移动工具；已落库任务不会跟随文档移动。
 */
export async function refileDocument(
  docId: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<DataResponse<DocumentDetail>> {
  return api.post<DataResponse<DocumentDetail>>(
    `/documents/${encodeURIComponent(docId)}/refile`,
    { project_id: projectId },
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
 * 发起拆解。答 202 + attempt，不是拆解结果。
 * 模型调用在后台跑；前端应 join `document:{id}` 看进度。
 */
export async function decomposeDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Decomposition>> {
  return api.post<DataResponse<Decomposition>>(
    `/documents/${encodeURIComponent(docId)}/decompose`,
    undefined,
    signal,
  )
}

/**
 * 最近一次拆解 attempt；从未拆过则为 null。
 * 只回答行，不回放过程输出。
 */
export async function getDecomposition(
  docId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Decomposition | null>> {
  return api.get<DataResponse<Decomposition | null>>(
    `/documents/${encodeURIComponent(docId)}/decomposition`,
    signal,
  )
}

/**
 * 把正式的任务文档落成任务。只能一次；文档随后变 applied。
 * 答 201 + 扁平任务列表（与 GET /projects/{slug}/tasks 同构）。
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
): Promise<DataResponse<DocRevision>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: await mockGetDocumentRevision(docId, revisionId) }
  }
  return api.get<DataResponse<DocRevision>>(
    `/documents/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}`,
    signal,
  )
}

/**
 * 批注域 API。
 *
 * 后端端点（design/08 §3）尚未实现，当前由 mock 驱动（T9.4 先行）：
 *
 *   GET  /documents/:id/annotations          → listAnnotations
 *   POST /documents/:id/annotations          → createAnnotation
 *   POST /annotations/:id/replies            → replyAnnotation
 *   DELETE /annotations/:id/replies/:rid     → deleteAnnotationReply
 *   POST /annotations/:id/resolve            → resolveAnnotation
 *   POST /annotations/:id/reject             → rejectAnnotation
 *   DELETE /annotations/:id                  → deleteAnnotation
 */
import { api } from '@/api/client'
import {
  mockCreateAnnotation,
  mockDeleteAnnotation,
  mockDeleteAnnotationReply,
  mockListAnnotations,
  mockRejectAnnotation,
  mockReplyAnnotation,
  mockResolveAnnotation,
  MOCK_CLOSED_ROUND_IDS,
} from '@/api/mock/annotations'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Annotation,
  AnnotationCreateInput,
  AnnotationReply,
  AnnotationReplyInput,
} from '@/types/docs'

const USE_MOCK = true

export async function listAnnotations(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<Annotation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockListAnnotations(docId) }
  }
  return api.get<ListResponse<Annotation>>(
    `/documents/${encodeURIComponent(docId)}/annotations`,
    signal,
  )
}

export async function createAnnotation(
  docId: string,
  input: AnnotationCreateInput,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockCreateAnnotation(docId, input) }
  }
  return api.post<DataResponse<Annotation>>(
    `/documents/${encodeURIComponent(docId)}/annotations`,
    input,
    signal,
  )
}

export async function replyAnnotation(
  annotationId: string,
  input: AnnotationReplyInput,
  signal?: AbortSignal,
): Promise<DataResponse<AnnotationReply>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockReplyAnnotation(annotationId, input) }
  }
  return api.post<DataResponse<AnnotationReply>>(
    `/annotations/${encodeURIComponent(annotationId)}/replies`,
    input,
    signal,
  )
}

export async function deleteAnnotationReply(
  annotationId: string,
  replyId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (USE_MOCK) {
    void signal
    await mockDeleteAnnotationReply(annotationId, replyId)
    return
  }
  await api.delete(
    `/annotations/${encodeURIComponent(annotationId)}/replies/${encodeURIComponent(replyId)}`,
    signal,
  )
}

export async function resolveAnnotation(
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockResolveAnnotation(annotationId) }
  }
  return api.post<DataResponse<Annotation>>(
    `/annotations/${encodeURIComponent(annotationId)}/resolve`,
    undefined,
    signal,
  )
}

export async function rejectAnnotation(
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockRejectAnnotation(annotationId) }
  }
  return api.post<DataResponse<Annotation>>(
    `/annotations/${encodeURIComponent(annotationId)}/reject`,
    undefined,
    signal,
  )
}

export async function deleteAnnotation(
  annotationId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (USE_MOCK) {
    void signal
    await mockDeleteAnnotation(annotationId)
    return
  }
  await api.delete(`/annotations/${encodeURIComponent(annotationId)}`, signal)
}

/**
 * 已关闭评审轮次 id 集合——用于侧栏折叠。
 * 评审轮次 API（T9.5）就绪前，mock 给一份固定集合；真实 API 由调用方传入。
 */
export async function listClosedReviewRoundIds(
  docId: string,
  signal?: AbortSignal,
): Promise<Set<string>> {
  void signal
  if (USE_MOCK) {
    void docId
    return new Set(MOCK_CLOSED_ROUND_IDS)
  }
  // 真实路径：从 review_rounds 过滤 status != open
  return new Set()
}

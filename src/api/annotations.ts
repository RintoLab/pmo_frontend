/**
 * 批注域 REST API（真实后端）。
 * demo 批注体验页（isDemoAnnotationDoc）仍走 mock。
 *
 *   GET|POST    /documents/:docId/annotations
 *   GET|PATCH|DELETE /documents/:docId/annotations/:id
 *   POST        /documents/:docId/annotations/:id/resolve|dismiss|reopen
 *   POST        /documents/:docId/annotations/:annId/replies
 *   PATCH|DELETE /documents/:docId/annotations/:annId/replies/:replyId
 */
import { listActors } from '@/api/actors'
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
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import type { Actor, DataResponse, ListResponse } from '@/types/api'
import type {
  Annotation,
  AnnotationCreateInput,
  AnnotationReply,
  AnnotationReplyInput,
  ApiAnnotation,
  ApiAnnotationReply,
} from '@/types/docs'

function actorIndex(actors: Actor[]): Map<string, Actor> {
  return new Map(actors.map((a) => [a.id, a]))
}

function normalizeReply(
  raw: ApiAnnotationReply,
  actors: Map<string, Actor>,
): AnnotationReply {
  const actor = actors.get(raw.actor_id)
  return {
    id: raw.id,
    annotation_id: raw.annotation_id,
    actor_id: raw.actor_id,
    actor_kind: actor?.kind === 'ai' ? 'ai' : 'human',
    actor_name: actor?.name ?? raw.actor_id.slice(0, 8),
    content: raw.content,
    body: raw.content,
    position: raw.position,
    source_message_id: raw.source_message_id,
    inserted_at: raw.inserted_at,
    updated_at: raw.updated_at,
  }
}

/** API → 前端 Annotation（补 anchors / body / actor 展示字段） */
export function normalizeAnnotation(
  raw: ApiAnnotation,
  actors: Map<string, Actor> = new Map(),
  opts?: { blockContents?: Map<string, string> },
): Annotation {
  const actor = actors.get(raw.actor_id)
  const anchors =
    raw.block_id != null
      ? [
          {
            block_id: raw.block_id,
            anchor_quote: raw.block_text ?? '',
            selected_text: raw.selected_text,
            position: 0,
            stale: isAnchorStale(raw, opts?.blockContents),
          },
        ]
      : []

  return {
    id: raw.id,
    document_id: raw.document_id,
    actor_id: raw.actor_id,
    actor_kind: actor?.kind === 'ai' ? 'ai' : 'human',
    actor_name: actor?.name ?? raw.actor_id.slice(0, 8),
    block_id: raw.block_id,
    block_text: raw.block_text,
    selected_text: raw.selected_text,
    content: raw.content,
    body: raw.content,
    status: raw.status,
    resolved_by_revision_id: raw.resolved_by_revision_id,
    anchors,
    replies: (raw.replies ?? []).map((r) => normalizeReply(r, actors)),
    inserted_at: raw.inserted_at,
    updated_at: raw.updated_at,
    kind: 'comment',
    review_round_id: null,
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: raw.status === 'resolved' ? raw.updated_at : null,
  }
}

function isAnchorStale(
  raw: ApiAnnotation,
  blockContents?: Map<string, string>,
): boolean {
  if (!raw.block_id) return false
  if (!blockContents) return false
  const live = blockContents.get(raw.block_id)
  if (live == null) return true
  const needle = raw.selected_text?.trim()
  if (needle && !live.includes(needle)) return true
  return false
}

async function withActors(signal?: AbortSignal): Promise<Map<string, Actor>> {
  try {
    const res = await listActors(signal)
    return actorIndex(res.data)
  } catch {
    return new Map()
  }
}

export async function listAnnotations(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: (await mockListAnnotations(docId)) as Annotation[] }
  }

  const [listRes, actors] = await Promise.all([
    api.get<ListResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations`,
      signal,
    ),
    withActors(signal),
  ])

  const details = await Promise.all(
    listRes.data.map(async (summary) => {
      try {
        const full = await api.get<DataResponse<ApiAnnotation>>(
          `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(summary.id)}`,
          signal,
        )
        return full.data
      } catch {
        return { ...summary, replies: summary.replies ?? [] }
      }
    }),
  )

  return { data: details.map((a) => normalizeAnnotation(a, actors)) }
}

export async function getAnnotation(
  docId: string,
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  const [res, actors] = await Promise.all([
    api.get<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(id)}`,
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

/**
 * 创建批注。API 只支持单 block 锚点；若传入多个 anchors，取第一个。
 * content 字段来自 input.body。
 */
export async function createAnnotation(
  docId: string,
  input: AnnotationCreateInput,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: (await mockCreateAnnotation(docId, input)) as Annotation }
  }
  if (!input.actor_id) {
    throw new Error('createAnnotation: actor_id is required')
  }
  const anchor = input.anchors[0]
  const body = {
    actor_id: input.actor_id,
    content: input.body,
    block_id: anchor?.block_id ?? null,
    block_text: anchor?.block_text ?? null,
    selected_text: anchor?.selected_text ?? null,
  }
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations`,
      body,
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

export async function replyAnnotation(
  docId: string,
  annotationId: string,
  input: AnnotationReplyInput,
  signal?: AbortSignal,
): Promise<DataResponse<AnnotationReply>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return {
      data: (await mockReplyAnnotation(annotationId, input)) as AnnotationReply,
    }
  }
  if (!input.actor_id) {
    throw new Error('replyAnnotation: actor_id is required')
  }
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotationReply>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/replies`,
      {
        actor_id: input.actor_id,
        content: input.body,
        source_message_id: input.source_message_id ?? null,
      },
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeReply(res.data, actors) }
}

export async function deleteAnnotationReply(
  docId: string,
  annotationId: string,
  replyId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    await mockDeleteAnnotationReply(annotationId, replyId)
    return
  }
  await api.delete(
    `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/replies/${encodeURIComponent(replyId)}`,
    signal,
  )
}

export async function resolveAnnotation(
  docId: string,
  annotationId: string,
  opts?: { resolved_by_revision_id?: string | null },
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    void opts
    return { data: (await mockResolveAnnotation(annotationId)) as Annotation }
  }
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/resolve`,
      opts?.resolved_by_revision_id != null
        ? { resolved_by_revision_id: opts.resolved_by_revision_id }
        : {},
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

/** dismiss = 旧 UI 的 reject */
export async function dismissAnnotation(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: (await mockRejectAnnotation(annotationId)) as Annotation }
  }
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/dismiss`,
      undefined,
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

/** @deprecated 使用 dismissAnnotation */
export async function rejectAnnotation(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  return dismissAnnotation(docId, annotationId, signal)
}

export async function reopenAnnotation(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/reopen`,
      undefined,
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

export async function deleteAnnotation(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    await mockDeleteAnnotation(annotationId)
    return
  }
  await api.delete(
    `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}`,
    signal,
  )
}

export async function listClosedReviewRoundIds(
  docId: string,
  signal?: AbortSignal,
): Promise<Set<string>> {
  void signal
  if (isDemoAnnotationDoc(docId)) {
    return new Set(MOCK_CLOSED_ROUND_IDS)
  }
  return new Set()
}

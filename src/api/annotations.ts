/**
 * 批注域 REST API（真实后端）。
 * demo 批注体验页（isDemoAnnotationDoc）仍走 mock。
 *
 *   GET|POST    /documents/:docId/annotations
 *   GET|PATCH|DELETE /documents/:docId/annotations/:id
 *   POST|DELETE /documents/:docId/annotations/:id/confirm
 *   POST        /documents/:docId/annotations/:id/reply
 *   POST        /documents/:docId/annotations/:annId/replies
 *   PATCH|DELETE /documents/:docId/annotations/:annId/replies/:replyId
 */
import { listActors } from '@/api/actors'
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { parseJob } from '@/api/jobs'
import {
  mockConfirmAnnotation,
  mockCreateAnnotation,
  mockDeleteAnnotation,
  mockDeleteAnnotationReply,
  mockListAnnotations,
  mockReplyAnnotation,
  mockRequestAnnotationReply,
  mockUnconfirmAnnotation,
} from '@/api/mock/annotations'
import { isDemoAnnotationDoc } from '@/api/mock/documents'
import { getActiveLocale, translate } from '@/i18n'
import type { Actor, DataResponse, ListResponse } from '@/types/api'
import type {
  Annotation,
  AnnotationCreateInput,
  AnnotationReply,
  AnnotationReplyInput,
  ApiAnnotation,
  ApiAnnotationReply,
} from '@/types/docs'
import type { Job } from '@/types/jobs'

function actorIndex(actors: Actor[]): Map<string, Actor> {
  return new Map(actors.map((a) => [a.id, a]))
}

function annotationAuthor(id: string, actors: Map<string, Actor>) {
  const actor = actors.get(id)
  return {
    actor_id: id,
    actor_kind: actor?.kind ?? null,
    actor_name: actor?.name ?? id.slice(0, 8),
    actor_avatar_url: actor?.avatar_url ?? null,
  }
}

function normalizeReply(
  raw: ApiAnnotationReply,
  actors: Map<string, Actor>,
): AnnotationReply {
  return {
    id: raw.id,
    annotation_id: raw.annotation_id,
    ...annotationAuthor(raw.actor_id, actors),
    content: raw.content,
    body: raw.content,
    position: raw.position,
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
    ...annotationAuthor(raw.actor_id, actors),
    block_id: raw.block_id,
    block_text: raw.block_text,
    selected_text: raw.selected_text,
    revision_id: raw.revision_id ?? null,
    proposal_id: raw.proposal_id ?? null,
    side: raw.side ?? null,
    selection: raw.selection ?? null,
    content: raw.content,
    body: raw.content,
    confirmed_at: raw.confirmed_at,
    confirmed_by_revision_id: raw.confirmed_by_revision_id,
    anchors,
    replies: (raw.replies ?? []).map((r) => normalizeReply(r, actors)),
    inserted_at: raw.inserted_at,
    updated_at: raw.updated_at,
    kind: 'comment',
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

export type AnnotationListFilter = {
  confirmed?: boolean
  /** Use the literal `none` for document-level annotations. */
  block_id?: string
}

export async function listAnnotations(
  docId: string,
  filter: AnnotationListFilter = {},
  signal?: AbortSignal,
): Promise<ListResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: (await mockListAnnotations(docId, filter)) as Annotation[] }
  }

  const query = new URLSearchParams()
  if (filter.confirmed !== undefined) {
    query.set('confirmed', String(filter.confirmed))
  }
  if (filter.block_id !== undefined) query.set('block_id', filter.block_id)
  const suffix = query.size > 0 ? `?${query}` : ''

  const [listRes, actors] = await Promise.all([
    api.get<ListResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations${suffix}`,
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
  if (isDemoAnnotationDoc(docId)) {
    void signal
    const annotation = (await mockListAnnotations(docId)).find(
      (item) => item.id === id,
    )
    if (!annotation) throw new Error(`mock: 批注不存在 ${id}`)
    return { data: annotation }
  }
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
    ...(input.target ?? {
      block_id: anchor?.block_id ?? null,
      block_text: anchor?.block_text ?? null,
      selected_text: anchor?.selected_text ?? null,
    }),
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

export async function confirmAnnotation(
  docId: string,
  annotationId: string,
  opts?: { confirmed_by_revision_id?: string | null },
  signal?: AbortSignal,
): Promise<DataResponse<Annotation>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return {
      data: (await mockConfirmAnnotation(
        annotationId,
        opts?.confirmed_by_revision_id ?? null,
      )) as Annotation,
    }
  }
  const body =
    opts?.confirmed_by_revision_id != null
      ? { confirmed_by_revision_id: opts.confirmed_by_revision_id }
      : undefined
  const [res, actors] = await Promise.all([
    api.post<DataResponse<ApiAnnotation>>(
      `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/confirm`,
      body,
      signal,
    ),
    withActors(signal),
  ])
  return { data: normalizeAnnotation(res.data, actors) }
}

export async function unconfirmAnnotation(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    await mockUnconfirmAnnotation(annotationId)
    return
  }
  await api.delete(
    `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/confirm`,
    signal,
  )
}

/** Queue one AI-authored reply. The response is a job, never reply content. */
export async function requestAnnotationReply(
  docId: string,
  annotationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Job>> {
  if (isDemoAnnotationDoc(docId)) {
    void signal
    return { data: await mockRequestAnnotationReply(annotationId) }
  }
  const res = await api.post<DataResponse<unknown>>(
    `/documents/${encodeURIComponent(docId)}/annotations/${encodeURIComponent(annotationId)}/reply`,
    undefined,
    signal,
  )
  const job = parseJob(res.data)
  if (!job) {
    throw new ApiError({
      status: 0,
      code: 'invalid_response',
      message: translate(getActiveLocale(), 'error.network.invalidJson'),
    })
  }
  return { data: job }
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


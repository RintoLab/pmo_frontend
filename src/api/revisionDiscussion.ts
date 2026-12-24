/**
 * 统一文档修订读取、批注与附件 REST API 客户端。
 * 覆盖全部 5 类资源（独立 Document、DraftBook、Fact/Habit、Requirement 正文/关联文档、Case），
 * 以物理 (documentId, revisionId) 为唯一寻址键。
 */
import { listActors } from '@/api/actors'
import { normalizeAnnotation, normalizeReply } from '@/api/annotations'
import { apiRequest, apiResponse } from '@/api/client'
import { stagePresignedUpload } from '@/api/draftBookUpload'
import { ApiError, parseApiError } from '@/api/errors'
import { isId } from '@/api/labels'
import { getActiveLocale, translate } from '@/i18n'
import type { Actor } from '@/types/api'
import {
  normalizeDocBlock,
  type Annotation,
  type AnnotationReply,
  type ApiAnnotation,
  type ApiAnnotationReply,
  type DocBlock,
  type DocRevision,
} from '@/types/docs'

export type RevisionRef = Readonly<{
  documentId: string
  revisionId: string
}>

export type RevisionDiscussionAnchor =
  | { readonly kind: 'revision' }
  | { readonly kind: 'block'; readonly blockId: string }
  | {
      readonly kind: 'selection'
      readonly blockId: string
      readonly selection: { readonly start: number; readonly end: number; readonly quote: string }
    }

export type RevisionAttachmentTarget =
  | { readonly annotationId?: undefined; readonly replyId?: undefined }
  | { readonly annotationId: string; readonly replyId?: string }

export type RevisionWriteOutcome<T> =
  | { readonly kind: 'ok'; readonly data: T }
  | { readonly kind: 'committed' }

export type RevisionAnnotationFilter = Readonly<{
  confirmed?: boolean
  block_id?: string
}>

const READ_ONLY_CODES = new Set([
  'document_read_only',
  'review_archived',
  'fact_archived',
  'habit_archived',
  'requirement_read_only',
])

const ATTACHMENT_RES_KEY_RE =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.[a-z0-9]+)?$/i

const ATTACHMENT_URI_RE =
  /rinto:\/\/attachment\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.[a-z0-9]+)?)(?![\w/-])/gi

const utf8 = new TextEncoder()

export function isReadOnlyAnnotationError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && READ_ONLY_CODES.has(error.code)
}

export function extractAttachmentKeys(content: string): string[] {
  return [...new Set([...content.matchAll(ATTACHMENT_URI_RE)].map((match) => match[1]))]
}

export function sameRevisionRef(a: RevisionRef, b: RevisionRef): boolean {
  return a.documentId === b.documentId && a.revisionId === b.revisionId
}

function invalidResponse(): never {
  throw new ApiError({
    status: 200,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'error.network.invalidJson'),
  })
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidResponse()
  return value as Record<string, unknown>
}

function str(value: unknown): string {
  if (typeof value !== 'string') invalidResponse()
  return value
}

function nullableStr(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return str(value)
}

function nonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalidResponse()
  return value
}

function validSegment(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) invalidResponse()
  return encodeURIComponent(value)
}

function validResKey(value: string): string {
  if (!ATTACHMENT_RES_KEY_RE.test(value)) invalidResponse()
  return encodeURIComponent(value)
}

function basePath(ref: RevisionRef): string {
  return `/documents/${validSegment(ref.documentId)}/revisions/${validSegment(ref.revisionId)}`
}

function annotationsPath(ref: RevisionRef): string {
  return `${basePath(ref)}/annotations`
}

function annotationPath(ref: RevisionRef, annotationId: string): string {
  return `${annotationsPath(ref)}/${validSegment(annotationId)}`
}

function replyPath(ref: RevisionRef, annotationId: string, replyId: string): string {
  return `${annotationPath(ref, annotationId)}/replies/${validSegment(replyId)}`
}

async function fetchActors(signal?: AbortSignal): Promise<Map<string, Actor>> {
  try {
    const res = await listActors(signal)
    return new Map(res.data.map((actor) => [actor.id, actor]))
  } catch {
    return new Map()
  }
}

function isCommittedEnvelope(data: Record<string, unknown>): boolean {
  return data.result === 'committed'
}

function decodeReply(raw: unknown, annotationId: string): ApiAnnotationReply {
  const row = record(raw)
  const id = str(row.id)
  if (!id || row.annotation_id !== annotationId) invalidResponse()
  return {
    id,
    annotation_id: annotationId,
    actor_id: str(row.actor_id),
    content: str(row.content),
    position: nonNegativeInt(row.position),
    inserted_at: str(row.inserted_at),
    updated_at: str(row.updated_at),
  }
}

function decodeAnnotation(raw: unknown, ref: RevisionRef): ApiAnnotation {
  const row = record(raw)
  const id = str(row.id)
  if (!id || row.document_id !== ref.documentId || row.revision_id !== ref.revisionId) {
    invalidResponse()
  }
  const blockId = nullableStr(row.block_id)
  let selection: { start: number; end: number } | null = null
  if (row.selection !== null && row.selection !== undefined) {
    const sel = record(row.selection)
    const start = nonNegativeInt(sel.start)
    const end = nonNegativeInt(sel.end)
    if (end <= start) invalidResponse()
    const selectedText = nullableStr(row.selected_text)
    if (selectedText !== null && utf8.encode(selectedText).length !== end - start) {
      invalidResponse()
    }
    selection = { start, end }
  }
  const rawReplies = row.replies === undefined ? [] : row.replies
  if (!Array.isArray(rawReplies)) invalidResponse()
  const replies = rawReplies.map((item) => decodeReply(item, id))
  return {
    id,
    document_id: ref.documentId,
    revision_id: ref.revisionId,
    actor_id: str(row.actor_id),
    block_id: blockId,
    block_text: nullableStr(row.block_text),
    selected_text: nullableStr(row.selected_text),
    selection,
    proposal_id: null,
    side: null,
    content: str(row.content),
    confirmed_at: nullableStr(row.confirmed_at),
    confirmed_by_revision_id: nullableStr(row.confirmed_by_revision_id),
    inserted_at: str(row.inserted_at),
    updated_at: str(row.updated_at),
    replies,
  }
}

function decodeBlocks(raw: unknown): DocBlock[] {
  if (!Array.isArray(raw)) invalidResponse()
  const blocks = raw.map((item) => {
    const row = record(item)
    const normalized = normalizeDocBlock(row)
    if (!normalized.id) invalidResponse()
    return normalized
  })
  if (new Set(blocks.map((block) => block.id)).size !== blocks.length) invalidResponse()
  return blocks.sort((a, b) => {
    if (typeof a.position === 'number' && typeof b.position === 'number') {
      return a.position - b.position
    }
    return String(a.position).localeCompare(String(b.position), undefined, { numeric: true })
  })
}

export async function readRevision(ref: RevisionRef, signal?: AbortSignal): Promise<DocRevision> {
  const wire = await apiRequest<{ data: unknown }>(basePath(ref), {
    method: 'GET',
    signal,
    cache: 'no-store',
  })
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (data.document_id !== ref.documentId || data.id !== ref.revisionId) {
    invalidResponse()
  }
  const blocks = decodeBlocks(data.blocks)
  const titleFromBlock = blocks.find((block) => block.role === 'title')?.content ?? ''
  return {
    id: ref.revisionId,
    document_id: ref.documentId,
    parent_id: nullableStr(data.parent_id),
    title: typeof data.title === 'string' ? data.title : titleFromBlock,
    change_summary: nullableStr(data.change_summary),
    creator_id: nullableStr(data.creator_id),
    inserted_at: str(data.inserted_at),
    blocks,
  }
}

export async function listRevisionAnnotations(
  ref: RevisionRef,
  filter: RevisionAnnotationFilter = {},
  signal?: AbortSignal,
): Promise<Annotation[]> {
  const query = new URLSearchParams()
  if (filter.confirmed !== undefined) query.set('confirmed', String(filter.confirmed))
  if (filter.block_id !== undefined) query.set('block_id', filter.block_id)
  const suffix = query.size > 0 ? `?${query}` : ''

  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(`${annotationsPath(ref)}${suffix}`, {
      method: 'GET',
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  if (!Array.isArray(wire?.data)) invalidResponse()
  return wire.data.map((row) => normalizeAnnotation(decodeAnnotation(row, ref), actors))
}

export async function getRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  signal?: AbortSignal,
): Promise<Annotation> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(annotationPath(ref, annotationId), {
      method: 'GET',
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const decoded = decodeAnnotation(wire?.data, ref)
  if (decoded.id !== annotationId) invalidResponse()
  return normalizeAnnotation(decoded, actors)
}

function serializeAnchor(anchor: RevisionDiscussionAnchor): Record<string, unknown> {
  if (anchor.kind === 'revision') return {}
  if (anchor.kind === 'block') return { block_id: anchor.blockId }
  return { block_id: anchor.blockId, selection: anchor.selection }
}

export async function createRevisionAnnotation(
  ref: RevisionRef,
  anchor: RevisionDiscussionAnchor,
  content: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<Annotation>> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(annotationsPath(ref), {
      method: 'POST',
      body: { ...serializeAnchor(anchor), content },
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  return { kind: 'ok', data: normalizeAnnotation(decodeAnnotation(data, ref), actors) }
}

export async function updateRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  content: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<Annotation>> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(annotationPath(ref, annotationId), {
      method: 'PATCH',
      body: { content },
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  const decoded = decodeAnnotation(data, ref)
  if (decoded.id !== annotationId) invalidResponse()
  return { kind: 'ok', data: normalizeAnnotation(decoded, actors) }
}

export async function deleteRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<void>> {
  await apiRequest<void>(annotationPath(ref, annotationId), {
    method: 'DELETE',
    expectEmpty: true,
    signal,
    cache: 'no-store',
  })
  signal?.throwIfAborted()
  return { kind: 'ok', data: undefined }
}

export async function replyRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  content: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<AnnotationReply>> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(`${annotationPath(ref, annotationId)}/replies`, {
      method: 'POST',
      body: { content },
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  return { kind: 'ok', data: normalizeReply(decodeReply(data, annotationId), actors) }
}

export async function updateRevisionReply(
  ref: RevisionRef,
  annotationId: string,
  replyId: string,
  content: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<AnnotationReply>> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(replyPath(ref, annotationId, replyId), {
      method: 'PATCH',
      body: { content },
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  const decoded = decodeReply(data, annotationId)
  if (decoded.id !== replyId) invalidResponse()
  return { kind: 'ok', data: normalizeReply(decoded, actors) }
}

export async function deleteRevisionReply(
  ref: RevisionRef,
  annotationId: string,
  replyId: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<void>> {
  await apiRequest<void>(replyPath(ref, annotationId, replyId), {
    method: 'DELETE',
    expectEmpty: true,
    signal,
    cache: 'no-store',
  })
  signal?.throwIfAborted()
  return { kind: 'ok', data: undefined }
}

export async function confirmRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  opts?: { confirmedByRevisionId?: string | null },
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<Annotation>> {
  const body =
    opts?.confirmedByRevisionId != null
      ? { confirmed_by_revision_id: opts.confirmedByRevisionId }
      : undefined
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(`${annotationPath(ref, annotationId)}/confirm`, {
      method: 'POST',
      body,
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  const decoded = decodeAnnotation(data, ref)
  if (decoded.id !== annotationId) invalidResponse()
  return { kind: 'ok', data: normalizeAnnotation(decoded, actors) }
}

export async function unconfirmRevisionAnnotation(
  ref: RevisionRef,
  annotationId: string,
  signal?: AbortSignal,
): Promise<RevisionWriteOutcome<Annotation>> {
  const [wire, actors] = await Promise.all([
    apiRequest<{ data: unknown }>(`${annotationPath(ref, annotationId)}/confirm`, {
      method: 'DELETE',
      signal,
      cache: 'no-store',
    }),
    fetchActors(signal),
  ])
  signal?.throwIfAborted()
  const data = record(wire?.data)
  if (isCommittedEnvelope(data)) return { kind: 'committed' }
  const decoded = decodeAnnotation(data, ref)
  if (decoded.id !== annotationId) invalidResponse()
  return { kind: 'ok', data: normalizeAnnotation(decoded, actors) }
}

export async function stageRevisionAttachment(
  ref: RevisionRef,
  target: RevisionAttachmentTarget,
  file: File,
  signal: AbortSignal,
): Promise<string> {
  if (target.replyId !== undefined && target.annotationId === undefined) {
    throw new ApiError({
      status: 422,
      code: 'validation_error',
      message: 'annotation_id is required when reply_id is provided',
    })
  }
  const payload: Record<string, unknown> = {
    content_type: file.type || 'application/octet-stream',
  }
  if (file.name) payload.filename = file.name
  if (target.annotationId !== undefined) payload.annotation_id = target.annotationId
  if (target.replyId !== undefined) payload.reply_id = target.replyId
  return stagePresignedUpload(`${basePath(ref)}/attachments/uploads`, payload, file, signal)
}

export async function readRevisionAttachment(
  ref: RevisionRef,
  resKey: string,
  signal: AbortSignal,
  location?: { readonly annotationId: string; readonly replyId?: string },
): Promise<Blob> {
  const prefix = location
    ? location.replyId
      ? replyPath(ref, location.annotationId, location.replyId)
      : annotationPath(ref, location.annotationId)
    : basePath(ref)
  const response = await apiResponse(`${prefix}/attachments/${validResKey(resKey)}/content`, {
    method: 'GET',
    signal,
    cache: 'no-store',
    headers: { Accept: '*/*' },
  })
  signal.throwIfAborted()
  if (!response.ok) throw await parseApiError(response)
  return response.blob()
}

export function isRevisionRef(value: unknown): value is RevisionRef {
  if (!value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  return isId(rec.documentId) && isId(rec.revisionId)
}

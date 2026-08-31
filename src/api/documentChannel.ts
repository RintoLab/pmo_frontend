/**
 * 文档实时频道：`document:{id}`
 *
 * - join 不启动任何东西（只读安全）
 * - 按文档寻址，不按拆解 attempt 寻址
 * - 过程输出不回放：中途 join 只能拿到当前行 + 之后的 chunk
 */
import { Channel } from 'phoenix'
import {
  acquireSocket,
  asRecord,
  extractReason,
  releaseSocket,
  waitForSocketOpen,
} from '@/api/phoenixSocket'
import type { Decomposition, DecompositionStatus } from '@/types/docs'

export type AnnotationReplyEvent = {
  job_id: number
  annotation_id: string
  status: 'succeeded' | 'failed'
  error: string | null
}

/**
 * 整体评审的终态事件。只落在被评审的那篇频道上，一次评审涉及几篇
 * 就有几个频道各推一次；count 是实际落库的条数（0 = 这篇没找出问题）。
 * 不带意见正文，收到后要重新拉批注列表。
 */
export type DocumentReviewEvent = {
  job_id: number
  document_id: string
  status: 'succeeded' | 'failed'
  error: string | null
  count: number
}

export type DocumentChannelListeners = {
  onDecomposition?: (decomposition: Decomposition | null) => void
  onDecompositionOutput?: (payload: {
    decomposition_id: string
    chunk: string
  }) => void
  onAnnotationReply?: (payload: AnnotationReplyEvent) => void
  onDocumentReview?: (payload: DocumentReviewEvent) => void
  onError?: (reason: string) => void
  onJoined?: () => void
  onClosed?: () => void
}

export type JoinResult = { ok: true } | { ok: false; reason: string }

const DECOMPOSITION_STATUSES = new Set<DecompositionStatus>([
  'pending',
  'running',
  'succeeded',
  'failed',
])

/**
 * 兼容 `{decomposition}`（频道）与 REST 同构的 attempt 行。
 * join 后立即推一次，可能是 null。
 */
export function decompositionFromPayload(raw: unknown): Decomposition | null | undefined {
  const root = asRecord(raw)
  if (!root) return undefined

  // 频道：{ decomposition: attempt | null }
  if ('decomposition' in root) {
    if (root.decomposition === null) return null
    return parseDecomposition(root.decomposition) ?? undefined
  }

  // 直接给 attempt
  return parseDecomposition(root) ?? undefined
}

export function decompositionOutputFromPayload(
  raw: unknown,
): { decomposition_id: string; chunk: string } | null {
  const root = asRecord(raw)
  if (!root) return null
  const decomposition_id =
    typeof root.decomposition_id === 'string' ? root.decomposition_id : null
  const chunk = typeof root.chunk === 'string' ? root.chunk : null
  if (!decomposition_id || chunk === null) return null
  return { decomposition_id, chunk }
}

export function annotationReplyFromPayload(
  raw: unknown,
): AnnotationReplyEvent | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (
    typeof rec.job_id !== 'number' ||
    !Number.isInteger(rec.job_id) ||
    rec.job_id <= 0 ||
    typeof rec.annotation_id !== 'string' ||
    rec.annotation_id.length === 0 ||
    (rec.status !== 'succeeded' && rec.status !== 'failed')
  ) {
    return null
  }
  return {
    job_id: rec.job_id,
    annotation_id: rec.annotation_id,
    status: rec.status,
    error: typeof rec.error === 'string' ? rec.error : null,
  }
}

/** count / error 允许缺席（分别回落 0 / null）；身份与终态字段必须齐全。 */
export function documentReviewFromPayload(raw: unknown): DocumentReviewEvent | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (
    typeof rec.job_id !== 'number' ||
    !Number.isInteger(rec.job_id) ||
    rec.job_id <= 0 ||
    typeof rec.document_id !== 'string' ||
    rec.document_id.length === 0 ||
    (rec.status !== 'succeeded' && rec.status !== 'failed')
  ) {
    return null
  }
  return {
    job_id: rec.job_id,
    document_id: rec.document_id,
    status: rec.status,
    error: typeof rec.error === 'string' ? rec.error : null,
    count: typeof rec.count === 'number' && Number.isFinite(rec.count) && rec.count >= 0 ? rec.count : 0,
  }
}

export function parseDecomposition(raw: unknown): Decomposition | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (typeof rec.id !== 'string' || rec.id.length === 0) return null
  if (typeof rec.source_document_id !== 'string') return null
  if (typeof rec.status !== 'string' || !DECOMPOSITION_STATUSES.has(rec.status as DecompositionStatus)) {
    return null
  }
  const result_document_id =
    rec.result_document_id === null || typeof rec.result_document_id === 'string'
      ? (rec.result_document_id as string | null)
      : null
  const error =
    rec.error === null || typeof rec.error === 'string'
      ? (rec.error as string | null)
      : null
  if (typeof rec.inserted_at !== 'string' || typeof rec.updated_at !== 'string') {
    return null
  }
  return {
    id: rec.id,
    source_document_id: rec.source_document_id,
    result_document_id,
    status: rec.status as DecompositionStatus,
    error,
    inserted_at: rec.inserted_at,
    updated_at: rec.updated_at,
  }
}

export class DocumentChannelClient {
  readonly documentId: string
  private channel: Channel | null = null
  private listeners: DocumentChannelListeners
  private joined = false
  private closed = false

  constructor(documentId: string, listeners: DocumentChannelListeners = {}) {
    this.documentId = documentId
    this.listeners = listeners
  }

  get isJoined(): boolean {
    return this.joined && !this.closed
  }

  async join(): Promise<JoinResult> {
    if (this.closed) return { ok: false, reason: 'closed' }
    if (this.channel) {
      return this.joined ? { ok: true } : { ok: false, reason: 'joining' }
    }

    const socket = acquireSocket()
    const opened = await waitForSocketOpen(socket)
    if (!opened || this.closed) {
      releaseSocket()
      return { ok: false, reason: 'timeout' }
    }

    const channel = socket.channel(`document:${this.documentId}`, {})
    this.channel = channel
    this.bindChannel(channel)

    return new Promise<JoinResult>((resolve) => {
      channel
        .join()
        .receive('ok', () => {
          this.joined = true
          this.listeners.onJoined?.()
          resolve({ ok: true })
        })
        .receive('error', (resp) => {
          const reason = extractReason(resp, 'join_failed')
          this.teardownChannel()
          this.listeners.onError?.(reason)
          resolve({ ok: false, reason })
        })
        .receive('timeout', () => {
          this.teardownChannel()
          this.listeners.onError?.('timeout')
          resolve({ ok: false, reason: 'timeout' })
        })
    })
  }

  /** 仅离开频道；不影响后台拆解作业 */
  detach(): void {
    if (this.closed) return
    this.closed = true
    this.teardownChannel()
    this.listeners.onClosed?.()
  }

  private bindChannel(channel: Channel): void {
    channel.on('decomposition', (payload: unknown) => {
      const parsed = decompositionFromPayload(payload)
      // undefined = 畸形，忽略；null = 明确没有 attempt
      if (parsed === undefined) return
      this.listeners.onDecomposition?.(parsed)
    })

    channel.on('decomposition_output', (payload: unknown) => {
      const out = decompositionOutputFromPayload(payload)
      if (out) this.listeners.onDecompositionOutput?.(out)
    })

    channel.on('annotation_reply', (payload: unknown) => {
      const event = annotationReplyFromPayload(payload)
      if (event) this.listeners.onAnnotationReply?.(event)
    })

    channel.on('document_review', (payload: unknown) => {
      const event = documentReviewFromPayload(payload)
      if (event) this.listeners.onDocumentReview?.(event)
    })
  }

  private teardownChannel(): void {
    const channel = this.channel
    this.channel = null
    this.joined = false
    if (channel) {
      try {
        channel.leave()
      } catch {
        /* ignore */
      }
      releaseSocket()
    }
  }
}

/**
 * 话题实时频道：`conversation:{id}`
 *
 * - join 不启动 pi 进程（只读安全）
 * - prompt 自动开热 + 落库用户消息 + 驱动 AI
 * - exit 后频道仍在，再发即起新进程
 * - 离开频道不会转冷；转冷用 close 或 REST POST .../close
 */
import { Channel } from 'phoenix'
import {
  acquireSocket,
  asRecord,
  extractReason,
  releaseSocket,
  waitForSocketOpen,
  type PushReply,
} from '@/api/phoenixSocket'
import type { Conversation, MessageRefInput } from '@/types/conversations'
import type {
  PiAnswerPayload,
  PiEventFrame,
  PiUiRequest,
} from '@/types/piSession'
import { isPiUiRequest } from '@/types/piSession'
import { PiCustomAnswerBridge } from '@/lib/piCustomAnswer'

export type ConversationChannelListeners = {
  onPendingUi?: (requests: PiUiRequest[]) => void
  onEvent?: (frame: PiEventFrame) => void
  /** 标题自动生成、手动改名等 Conversation 元数据变化。 */
  onConversationUpdated?: (conversation: Conversation) => void
  onUiRequest?: (request: PiUiRequest) => void
  onUiResolved?: (uiId: string) => void
  onExit?: (status: unknown) => void
  onError?: (reason: string) => void
  onJoined?: () => void
  onClosed?: () => void
}

export type JoinResult = { ok: true } | { ok: false; reason: string }

export type PromptPayload = {
  message: string
  /** 持久化用户消息；署名由 channel token 决定。 */
  record: true
  /** 与 REST message refs 同构；任一解析失败整条 prompt 被拒 */
  refs?: MessageRefInput[]
  images?: Array<{ type: 'image'; data: string; mimeType: string }>
  /** 失效引用：用户确认后带 skip 重发 */
  on_missing_refs?: 'skip'
  streamingBehavior?: 'steer' | 'followUp'
}

/**
 * 兼容后端直接广播 Conversation、REST 风格 `{data}`，以及 `{conversation}` 包装。
 * 正式协议使用 `{data: Conversation}`；兼容分支方便联调期间渐进接入。
 */
export function conversationFromUpdatedPayload(raw: unknown): Conversation | null {
  const root = asRecord(raw)
  if (!root) return null
  const candidate = asRecord(root.data) ?? asRecord(root.conversation) ?? root
  return typeof candidate.id === 'string' && candidate.id.length > 0
    ? (candidate as Conversation)
    : null
}

function normalizeUiRequest(raw: unknown): PiUiRequest | null {
  if (isPiUiRequest(raw)) return raw
  const rec = asRecord(raw)
  if (!rec) return null
  const id =
    (typeof rec.id === 'string' && rec.id) ||
    (typeof rec.ui_id === 'string' && rec.ui_id) ||
    null
  const method = typeof rec.method === 'string' ? rec.method : null
  if (!id || !method) return null
  const candidate = { ...rec, id, method }
  return isPiUiRequest(candidate) ? candidate : null
}

export class ConversationChannelClient {
  readonly conversationId: string
  private channel: Channel | null = null
  private listeners: ConversationChannelListeners
  private joined = false
  private closed = false
  private customAnswers: PiCustomAnswerBridge

  constructor(conversationId: string, listeners: ConversationChannelListeners = {}) {
    this.conversationId = conversationId
    this.listeners = listeners
    this.customAnswers = new PiCustomAnswerBridge(
      (payload) => this.pushRaw('answer', payload),
      (request, reason) => {
        this.listeners.onUiRequest?.(request)
        this.listeners.onError?.(reason)
      },
    )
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

    const channel = socket.channel(`conversation:${this.conversationId}`, {})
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

  async prompt(
    payload: PromptPayload,
  ): Promise<{ ok: true; response: unknown } | { ok: false; reason: string; details?: unknown }> {
    return this.pushRaw('prompt', payload)
  }

  async answer(
    payload: PiAnswerPayload,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.customAnswers.answer(payload)
  }

  /** 读取仍在运行的 pi 会话历史；用于恢复未落库的运行时错误。 */
  async getMessages(): Promise<
    { ok: true; response: unknown } | { ok: false; reason: string; details?: unknown }
  > {
    return this.pushRaw('command', { type: 'get_messages' })
  }

  async fetchPendingUi(): Promise<PiUiRequest[]> {
    const result = await this.pushRaw('pending_ui', {})
    if (!result.ok) return []
    const rec = asRecord(result.response)
    const list = rec?.pending_ui
    if (!Array.isArray(list)) return []
    return list.map(normalizeUiRequest)
      .map((request) => request && this.customAnswers.receive(request))
      .filter((x): x is PiUiRequest => x !== null)
  }

  /** 转冷：关进程，消息保留，频道仍在 */
  async closeProcess(): Promise<{ ok: true } | { ok: false; reason: string }> {
    const result = await this.pushRaw('close', {})
    return result.ok ? { ok: true } : { ok: false, reason: result.reason }
  }

  /** 仅离开频道，不转冷 */
  detach(): void {
    if (this.closed) return
    this.closed = true
    this.teardownChannel()
    this.listeners.onClosed?.()
  }

  private bindChannel(channel: Channel): void {
    channel.onError(() => this.customAnswers.reset())
    channel.on('pending_ui', (payload: unknown) => {
      const rec = asRecord(payload)
      const list = Array.isArray(rec?.pending_ui) ? rec.pending_ui : []
      const requests = list
        .map(normalizeUiRequest)
        .map((request) => request && this.customAnswers.receive(request))
        .filter((x): x is PiUiRequest => x !== null)
      this.listeners.onPendingUi?.(requests)
    })

    channel.on('event', (frame: unknown) => {
      if (frame && typeof frame === 'object') {
        this.listeners.onEvent?.(frame as PiEventFrame)
      }
    })

    channel.on('conversation_updated', (payload: unknown) => {
      const conversation = conversationFromUpdatedPayload(payload)
      if (conversation) this.listeners.onConversationUpdated?.(conversation)
    })

    channel.on('ui_request', (payload: unknown) => {
      const raw = normalizeUiRequest(payload)
      const req = raw && this.customAnswers.receive(raw)
      if (req) this.listeners.onUiRequest?.(req)
    })

    channel.on('ui_resolved', (payload: unknown) => {
      const rec = asRecord(payload)
      const uiId =
        (typeof rec?.ui_id === 'string' && rec.ui_id) ||
        (typeof rec?.id === 'string' && rec.id) ||
        null
      if (uiId) {
        this.customAnswers.resolved(uiId)
        this.listeners.onUiResolved?.(uiId)
      }
    })

    channel.on('exit', (payload: unknown) => {
      const rec = asRecord(payload)
      // 进程没了，频道还在
      this.customAnswers.reset()
      this.listeners.onExit?.(rec?.status)
    })
  }

  private pushRaw(
    event: string,
    payload: object,
  ): Promise<
    { ok: true; response: unknown } | { ok: false; reason: string; details?: unknown }
  > {
    const channel = this.channel
    if (!channel || !this.joined) {
      return Promise.resolve({ ok: false, reason: 'not_joined' })
    }

    return new Promise((resolve) => {
      const push = channel.push(event, payload) as unknown as PushReply
      push
        .receive('ok', (response) => resolve({ ok: true, response }))
        .receive('error', (response) => {
          const rec = asRecord(response)
          resolve({
            ok: false,
            reason: extractReason(response, 'push_failed'),
            details: rec?.details,
          })
        })
        .receive('timeout', () => resolve({ ok: false, reason: 'timeout' }))
    })
  }

  private teardownChannel(): void {
    this.customAnswers.reset()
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

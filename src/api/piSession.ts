import { Channel } from 'phoenix'
import {
  acquireSocket,
  asRecord,
  extractReason,
  releaseSocket,
  waitForSocketOpen,
  type PushReply,
} from '@/api/phoenixSocket'
import type {
  PiAnswerPayload,
  PiEventFrame,
  PiPromptPayload,
  PiUiRequest,
} from '@/types/piSession'
import { isPiUiRequest } from '@/types/piSession'
import { PiCustomAnswerBridge } from '@/lib/piCustomAnswer'

export type PiSessionListeners = {
  onPendingUi?: (requests: PiUiRequest[]) => void
  onEvent?: (frame: PiEventFrame) => void
  onUiRequest?: (request: PiUiRequest) => void
  onUiResolved?: (uiId: string) => void
  onExit?: (status: unknown) => void
  onError?: (reason: string) => void
  onJoined?: () => void
  onClosed?: () => void
}

export type JoinResult = { ok: true } | { ok: false; reason: string }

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

/**
 * 单例 Socket：多个会话 channel 共用一条 websocket。
 * 会话本身在服务端独立存活，与连接解耦。
 */
export class PiSessionClient {
  readonly sessionId: string
  private channel: Channel | null = null
  private listeners: PiSessionListeners
  private joined = false
  private closed = false
  private customAnswers: PiCustomAnswerBridge

  constructor(sessionId: string, listeners: PiSessionListeners = {}) {
    this.sessionId = sessionId
    this.listeners = listeners
    this.customAnswers = new PiCustomAnswerBridge(
      (payload) => this.push('answer', payload),
      (request, reason) => {
        this.listeners.onUiRequest?.(request)
        this.listeners.onError?.(reason)
      },
    )
  }

  get isJoined(): boolean {
    return this.joined && !this.closed
  }

  async join(options: { create?: boolean } = { create: true }): Promise<JoinResult> {
    if (this.closed) {
      return { ok: false, reason: 'closed' }
    }
    if (this.channel) {
      return this.joined ? { ok: true } : { ok: false, reason: 'joining' }
    }

    const socket = acquireSocket()
    const opened = await waitForSocketOpen(socket)
    if (!opened || this.closed) {
      releaseSocket()
      return { ok: false, reason: 'timeout' }
    }

    const params = options.create ? { create: true } : {}
    const channel = socket.channel(`pi_session:${this.sessionId}`, params)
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

  async prompt(payload: PiPromptPayload): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.push('prompt', payload)
  }

  async answer(payload: PiAnswerPayload): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.customAnswers.answer(payload)
  }

  /** 透传 pi RPC command，如 get_messages / get_state */
  async command(
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; response: unknown } | { ok: false; reason: string }> {
    return this.pushRaw('command', payload)
  }

  async getMessages(): Promise<
    { ok: true; messages: unknown } | { ok: false; reason: string }
  > {
    const result = await this.command({ type: 'get_messages' })
    if (!result.ok) return result
    return { ok: true, messages: result.response }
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

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.channel && this.joined) {
      try {
        await this.pushRaw('close', {})
      } catch {
        /* ignore */
      }
    }
    this.teardownChannel()
    this.listeners.onClosed?.()
  }

  /** 仅离开 channel，不结束服务端会话（刷新后可重连） */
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
      const requests = list.map(normalizeUiRequest)
        .map((request) => request && this.customAnswers.receive(request))
        .filter((x): x is PiUiRequest => x !== null)
      this.listeners.onPendingUi?.(requests)
    })

    channel.on('event', (frame: unknown) => {
      if (frame && typeof frame === 'object') {
        this.listeners.onEvent?.(frame as PiEventFrame)
      }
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
      this.joined = false
      this.listeners.onExit?.(rec?.status)
      this.teardownChannel()
    })
  }

  private push(
    event: string,
    payload: object,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.pushRaw(event, payload).then((result) =>
      result.ok ? { ok: true } : { ok: false, reason: result.reason },
    )
  }

  private pushRaw(
    event: string,
    payload: object,
  ): Promise<{ ok: true; response: unknown } | { ok: false; reason: string }> {
    const channel = this.channel
    if (!channel || !this.joined) {
      return Promise.resolve({ ok: false, reason: 'not_joined' })
    }

    return new Promise((resolve) => {
      const push = channel.push(event, payload) as unknown as PushReply
      push
        .receive('ok', (response) => resolve({ ok: true, response }))
        .receive('error', (response) =>
          resolve({ ok: false, reason: extractReason(response, 'push_failed') }),
        )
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

export function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `pi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

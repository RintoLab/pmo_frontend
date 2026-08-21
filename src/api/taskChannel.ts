/**
 * 任务实时频道：`task:{id}`
 *
 * - join 不启动任何东西，也没有 attempt 可回放
 * - 按任务订阅，不按作业订阅
 * - 只有终态事件 `estimation`；消息不回放，断线靠 GET /jobs/{id}
 */
import { Channel } from 'phoenix'
import {
  acquireSocket,
  asRecord,
  extractReason,
  releaseSocket,
  waitForSocketOpen,
} from '@/api/phoenixSocket'
import type { EstimationEvent, EstimationKind } from '@/types/tasks'

export type TaskChannelListeners = {
  onEstimation?: (event: EstimationEvent) => void
  onError?: (reason: string) => void
  onJoined?: () => void
  onClosed?: () => void
}

export type JoinResult = { ok: true } | { ok: false; reason: string }

const KINDS = new Set<EstimationKind>(['difficulty', 'time'])
const TERMINAL = new Set<EstimationEvent['status']>(['succeeded', 'failed'])

export function parseEstimationEvent(raw: unknown): EstimationEvent | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (typeof rec.job_id !== 'number' || !Number.isInteger(rec.job_id) || rec.job_id <= 0) {
    return null
  }
  if (typeof rec.kind !== 'string' || !KINDS.has(rec.kind as EstimationKind)) {
    return null
  }
  if (typeof rec.status !== 'string' || !TERMINAL.has(rec.status as EstimationEvent['status'])) {
    return null
  }
  return {
    job_id: rec.job_id,
    kind: rec.kind as EstimationKind,
    status: rec.status as EstimationEvent['status'],
    error: typeof rec.error === 'string' ? rec.error : null,
  }
}

export class TaskChannelClient {
  readonly taskId: string
  private channel: Channel | null = null
  private listeners: TaskChannelListeners
  private joined = false
  private closed = false

  constructor(taskId: string, listeners: TaskChannelListeners = {}) {
    this.taskId = taskId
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

    const channel = socket.channel(`task:${this.taskId}`, {})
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

  /** 仅离开频道；不影响后台估算作业 */
  detach(): void {
    if (this.closed) return
    this.closed = true
    this.teardownChannel()
    this.listeners.onClosed?.()
  }

  private bindChannel(channel: Channel): void {
    channel.on('estimation', (payload: unknown) => {
      if (this.closed) return
      const event = parseEstimationEvent(payload)
      if (event) this.listeners.onEstimation?.(event)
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

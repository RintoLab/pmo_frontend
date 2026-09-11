import { Socket, type Channel } from 'phoenix'
import { getApiToken } from '@/api/apiToken'
import { asRecord } from '@/api/phoenixSocket'
import { config } from '@/config'
import type { Conversation } from '@/types/conversations'

export type ConversationActivity = {
  streaming: boolean
  pendingUi: boolean
}

type ObservedConversation = {
  channel: Channel
  sessionId: string | null
  streaming: boolean
  pendingIds: Set<string>
  streamVersion: number
  uiVersion: number
  refresh: () => void
}

/** 只读订阅与聊天频道分开连接，避免同一 socket 重复 join 把聊天频道挤掉。 */
export class ConversationActivityMonitor {
  private socket: Socket | null = null
  private entries = new Map<string, ObservedConversation>()
  private disposed = false

  constructor(private onChange: (activities: Record<string, ConversationActivity>) => void) {}

  update(conversations: readonly Conversation[]) {
    if (this.disposed) return
    const hot = new Map(conversations.filter((item) => item.hot).map((item) => [item.id, item]))
    let changed = false
    for (const [id, entry] of this.entries) {
      if (!hot.has(id) || hot.get(id)!.pi_session_id !== entry.sessionId) {
        this.entries.delete(id)
        entry.channel.leave()
        changed = true
      }
    }
    for (const [id, conversation] of hot) {
      if (!this.entries.has(id)) {
        this.observe(conversation)
        changed = true
      } else {
        this.entries.get(id)!.refresh()
      }
    }
    if (this.entries.size === 0) {
      this.socket?.disconnect()
      this.socket = null
    }
    if (changed) this.publish()
  }

  dispose() {
    this.disposed = true
    this.entries.clear()
    this.socket?.disconnect()
    this.socket = null
  }

  private publish() {
    if (this.disposed) return
    this.onChange(Object.fromEntries([...this.entries].map(([id, entry]) => [id, {
      streaming: entry.streaming,
      pendingUi: entry.pendingIds.size > 0,
    }])))
  }

  private observe(conversation: Conversation) {
    if (!this.socket) {
      this.socket = new Socket(config.socketUrl, {
        params: () => {
          const token = getApiToken()
          return token ? { token } : {}
        },
      })
      this.socket.connect()
    }
    const channel = this.socket.channel(`conversation:${conversation.id}`, {})
    const entry: ObservedConversation = {
      channel,
      sessionId: conversation.pi_session_id,
      streaming: false,
      pendingIds: new Set(),
      streamVersion: 0,
      uiVersion: 0,
      refresh: () => undefined,
    }
    this.entries.set(conversation.id, entry)
    const current = () => !this.disposed && this.entries.get(conversation.id) === entry
    const setStreaming = (streaming: boolean) => {
      entry.streamVersion += 1
      if (entry.streaming === streaming) return
      entry.streaming = streaming
      this.publish()
    }
    const setPending = (payload: unknown) => {
      const requests = asRecord(payload)?.pending_ui
      if (!Array.isArray(requests)) return
      entry.uiVersion += 1
      entry.pendingIds = new Set(requests.flatMap((request) => {
        const row = asRecord(request)
        const id = row?.id ?? row?.ui_id
        return typeof id === 'string' ? [id] : []
      }))
      this.publish()
    }

    channel.on('event', (payload: unknown) => {
      if (!current()) return
      const frame = asRecord(payload)
      switch (frame?.type) {
        case 'turn_start':
        case 'message_update':
          setStreaming(true)
          break
        case 'message_start':
          if (asRecord(frame.message)?.role === 'assistant') setStreaming(true)
          break
        case 'turn_end': {
          // 后端只转发 message_* / turn_*，不转发 agent_end。
          // 工具调用结束后还要继续模型回复，只有普通回复结束才回到 ready。
          const message = asRecord(frame.message)
          const content = message?.content
          const results = frame.toolResults ?? frame.tool_results
          const hasTools = message?.stopReason === 'toolUse'
            || (Array.isArray(content) && content.some((part) => asRecord(part)?.type === 'toolCall'))
            || (Array.isArray(results) && results.length > 0)
          setStreaming(hasTools)
          break
        }
      }
    })
    channel.on('pending_ui', (payload: unknown) => {
      if (current()) setPending(payload)
    })
    channel.on('ui_request', (payload: unknown) => {
      if (!current()) return
      const request = asRecord(payload)
      const id = request?.id ?? request?.ui_id
      if (typeof id !== 'string') return
      entry.uiVersion += 1
      entry.pendingIds.add(id)
      this.publish()
    })
    channel.on('ui_resolved', (payload: unknown) => {
      if (!current()) return
      const request = asRecord(payload)
      const id = request?.ui_id ?? request?.id
      if (typeof id !== 'string') return
      entry.uiVersion += 1
      entry.pendingIds.delete(id)
      this.publish()
    })
    channel.on('exit', () => {
      if (!current()) return
      entry.streamVersion += 1
      entry.uiVersion += 1
      entry.streaming = false
      entry.pendingIds.clear()
      this.publish()
    })

    let joined = false
    let snapshotPending = false
    entry.refresh = () => {
      if (!current() || !joined || snapshotPending) return
      snapshotPending = true
      // 初次订阅、重连及定期核对都补快照，防止缺失结束事件后状态滞留。
      const streamVersion = entry.streamVersion
      const uiVersion = entry.uiVersion
      channel.push('command', { type: 'get_state' }).receive('ok', (payload: unknown) => {
        snapshotPending = false
        if (!current() || entry.streamVersion !== streamVersion) return
        const response = asRecord(payload)
        const state = asRecord(response?.data)
        if (response?.success !== false && typeof state?.isStreaming === 'boolean') {
          setStreaming(state.isStreaming)
        }
      }).receive('error', () => { snapshotPending = false })
        .receive('timeout', () => { snapshotPending = false })
      channel.push('pending_ui', {}).receive('ok', (payload: unknown) => {
        if (current() && entry.uiVersion === uiVersion) setPending(payload)
      })
    }
    channel.onError(() => {
      joined = false
      snapshotPending = false
    })
    channel.join().receive('ok', () => {
      joined = true
      snapshotPending = false
      entry.streamVersion += 1
      entry.uiVersion += 1
      entry.refresh()
    })
  }
}

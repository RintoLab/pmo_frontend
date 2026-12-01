import { chatFragment, chatMessage, chatMessagePage, chatPending, chatRealtime } from '@/api/chat'
import { acquireSocket, asRecord, releaseSocket } from '@/api/phoenixSocket'
import type { ChatChannelEvent } from '@/types/chat'

type Receive = (event: ChatChannelEvent) => void

export type ChatSubscription = {
  sync: () => boolean
  leave: () => void
}

export function decodeChatEvent(name: string, raw: unknown, sessionId: string): ChatChannelEvent | undefined {
  const row = asRecord(raw)
  if (!row) return
  switch (name) {
    case 'snapshot': {
      const history = chatMessagePage(row.history, sessionId)
      const pending = chatPending(row.pending)
      if (history && pending !== undefined) return { type: name, history, pending }
      return
    }
    case 'message': {
      const message = chatMessage(raw, sessionId)
      if (message) return { type: name, message }
      return
    }
    case 'text': {
      const fragment = chatFragment(row)
      if (typeof row.task_id === 'string' && fragment) {
        return { type: name, taskId: row.task_id, fragment }
      }
      return
    }
    case 'finished': {
      if (typeof row.task_id !== 'string') return
      const message = row.message === null ? null : chatMessage(row.message, sessionId)
      if (message === null || (message?.role === 'assistant' && message.task_id === row.task_id)) {
        return { type: name, taskId: row.task_id, message }
      }
      return
    }
    case 'realtime': {
      const status = chatRealtime(row.status)
      if (status) return { type: name, status }
      return
    }
    case 'deleted':
      if (row.error === 'chat_session_not_found') return { type: name, code: row.error }
      return
    case 'sync_error':
      if (typeof row.error === 'string') return { type: name, code: row.error }
  }
}

const events = ['snapshot', 'message', 'text', 'finished', 'realtime', 'sync_error', 'deleted']

/** Phoenix owns browser reconnect/rejoin; rejoin yields a new snapshot. */
function openTopic(sessionId: string, receive: Receive): ChatSubscription {
  const socket = acquireSocket()
  const channel = socket.channel(`chat:${sessionId}`, {})
  let live = true
  let joined = false
  const emit: Receive = (event) => {
    if (live) receive(event)
  }
  const error = (code: string) => emit({ type: 'sync_error', code })
  const disconnected = () => {
    joined = false
    emit({ type: 'realtime', status: 'disconnected' })
  }

  for (const name of events) {
    channel.on(name, (payload: unknown) => {
      const event = decodeChatEvent(name, payload, sessionId)
      if (event) emit(event)
      else error('chat_unexpected_response')
    })
  }
  channel.onError(disconnected)
  channel.onClose(disconnected)
  channel.join()
    .receive('ok', (payload: unknown) => {
      joined = true
      const status = chatRealtime(asRecord(payload)?.realtime)
      if (status) emit({ type: 'realtime', status })
      else error('chat_unexpected_response')
    })
    .receive('error', (payload: unknown) => {
      disconnected()
      const code = asRecord(payload)?.error
      if (code === 'chat_session_not_found') emit({ type: 'deleted', code })
      else error(typeof code === 'string' ? code : 'chat_unavailable')
    })
    .receive('timeout', () => {
      disconnected()
      error('chat_timeout')
    })

  return {
    sync() {
      if (!live || !joined) return false
      channel.push('sync', {})
        .receive('error', () => error('chat_unavailable'))
        .receive('timeout', () => error('chat_timeout'))
      return true
    },
    leave() {
      if (!live) return
      live = false
      channel.leave()
      releaseSocket()
    },
  }
}

type Topic = {
  listeners: Set<Receive>
  transport: ChatSubscription
  realtime?: Extract<ChatChannelEvent, { type: 'realtime' }>
}
const topics = new Map<string, Topic>()

/** Phoenix allows one live channel for a topic per socket, even with multiple mounted consumers. */
export function subscribeChat(sessionId: string, receive: Receive): ChatSubscription {
  let topic = topics.get(sessionId)
  // A unique registration allows the same callback to be subscribed independently.
  const handler: Receive = (event) => receive(event)
  if (topic) {
    topic.listeners.add(handler)
    if (topic.realtime) handler(topic.realtime)
    topic.transport.sync()
  } else {
    const listeners = new Set<Receive>([handler])
    let realtime: Topic['realtime']
    const transport = openTopic(sessionId, (event) => {
      if (event.type === 'realtime') {
        realtime = event
        const current = topics.get(sessionId)
        if (current?.listeners === listeners) current.realtime = event
      }
      for (const listener of listeners) listener(event)
    })
    topic = { listeners, transport, realtime }
    topics.set(sessionId, topic)
  }
  const subscription = topic
  return {
    sync: () => subscription.listeners.has(handler) && subscription.transport.sync(),
    leave() {
      if (!subscription.listeners.delete(handler) || subscription.listeners.size > 0) return
      topics.delete(sessionId)
      subscription.transport.leave()
    },
  }
}

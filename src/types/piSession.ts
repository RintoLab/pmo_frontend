/** Pi Session Channel 相关类型。字段对齐 pi RPC / 对接手册。 */

export type PiConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'joined'
  | 'error'
  | 'exited'
  | 'closed'

export type StreamingBehavior = 'steer' | 'followUp'

export type PiPromptPayload = {
  message: string
  images?: PiImageContent[]
  streamingBehavior?: StreamingBehavior
}

export type PiImageContent = {
  type: 'image'
  data: string
  mimeType: string
}

export type PiTextContent = { type: 'text'; text: string }
export type PiThinkingContent = { type: 'thinking'; thinking: string }
export type PiToolCallContent = {
  type: 'toolCall'
  id: string
  name: string
  arguments: Record<string, unknown>
}

export type PiContentBlock = PiTextContent | PiThinkingContent | PiToolCallContent | PiImageContent

export type PiUserMessage = {
  role: 'user'
  content: string | (PiTextContent | PiImageContent)[]
  timestamp?: number
}

export type PiAssistantMessage = {
  role: 'assistant'
  content: (PiTextContent | PiThinkingContent | PiToolCallContent)[]
  provider?: string
  model?: string
  stopReason?: string
  errorMessage?: string
  timestamp?: number
}

export type PiToolResultMessage = {
  role: 'toolResult'
  toolCallId: string
  toolName: string
  content: (PiTextContent | PiImageContent)[]
  isError?: boolean
  timestamp?: number
}

export type PiAgentMessage = PiUserMessage | PiAssistantMessage | PiToolResultMessage

/** 流式 assistantMessageEvent（wire 上可能是 camel 或 snake） */
export type PiAssistantMessageEvent = {
  type: string
  delta?: string
  content?: string
  contentIndex?: number
  [key: string]: unknown
}

/** 服务端推送的对话帧（event 事件） */
export type PiEventFrame = {
  type: string
  message?: PiAgentMessage
  toolResults?: PiToolResultMessage[]
  assistantMessageEvent?: PiAssistantMessageEvent
  /** 部分通道会把键转成 snake_case */
  assistant_message_event?: PiAssistantMessageEvent
  tool_results?: PiToolResultMessage[]
  [key: string]: unknown
}

/** 兼容 camelCase / snake_case 的流式增量字段 */
export function getAssistantMessageEvent(
  frame: PiEventFrame,
): PiAssistantMessageEvent | undefined {
  const raw = frame.assistantMessageEvent ?? frame.assistant_message_event
  if (!raw || typeof raw !== 'object') return undefined
  return raw
}

/** 阻塞型 UI 请求（仅 dialog 四类会到前端） */
export type PiUiRequest =
  | {
      id: string
      method: 'select'
      title: string
      options: string[]
      timeout?: number
    }
  | {
      id: string
      method: 'confirm'
      title: string
      message: string
      timeout?: number
    }
  | {
      id: string
      method: 'input'
      title: string
      placeholder?: string
      /** Local draft restored if automatically submitting a custom answer fails. */
      prefill?: string
      timeout?: number
    }
  | {
      id: string
      method: 'editor'
      title: string
      prefill?: string
    }

export type PiAnswerPayload =
  /** customAnswer is frontend-only; the channel bridge sends it in the follow-up input response. */
  | { ui_id: string; value: string; customAnswer?: string }
  | { ui_id: string; confirmed: boolean }
  | { ui_id: string; cancelled: true }

/** 前端会话列表里的展示项 */
export type ChatItem =
  | {
      id: string
      kind: 'user'
      text: string
      at: number
    }
  | {
      id: string
      kind: 'assistant'
      text: string
      thinking: string
      toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>
      streaming: boolean
      error?: string
      at: number
    }
  | {
      id: string
      kind: 'tool'
      toolCallId: string
      toolName: string
      text: string
      isError: boolean
      at: number
    }
  | {
      id: string
      kind: 'system'
      text: string
      level?: 'info' | 'warning' | 'error'
      at: number
    }

export function extractTextContent(
  content: string | Array<{ type: string; text?: string; thinking?: string }> | undefined,
): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text ?? '')
    .join('')
}

export function extractThinkingContent(
  content:
    | string
    | Array<{ type: string; thinking?: string; text?: string }>
    | undefined,
): string {
  if (!content || typeof content === 'string' || !Array.isArray(content)) return ''
  return content
    .filter((block) => block?.type === 'thinking')
    .map((block) => {
      if (typeof block.thinking === 'string') return block.thinking
      // 少数路径会把正文放在 text 上
      if (typeof block.text === 'string') return block.text
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

/** 新值为空时保留旧值：避免 message_end / 无 thinking 快照把热态冲掉 */
export function preferNonEmpty(next: string | undefined, prev: string | undefined): string {
  const n = next?.trim() ? next : ''
  if (n) return n
  return prev?.trim() ? prev : ''
}

/**
 * 同 turn 内多段 thinking 合并。
 * 覆盖：同一 message 快照变长、message_end 后再来新的 assistant thinking、thinking_end 兜底全文。
 */
export function mergeThinkingSegments(
  prev: string | undefined,
  next: string | undefined,
): string {
  const p = prev?.trim() ? prev : ''
  const n = next?.trim() ? next : ''
  if (!n) return p
  if (!p) return n
  if (p === n) return p
  if (n.startsWith(p)) return n
  if (p.startsWith(n)) return p
  if (p.includes(n)) return p
  if (n.includes(p)) return n

  const sep = '\n\n'
  const lastSegStart = p.lastIndexOf(sep)
  const head = lastSegStart >= 0 ? p.slice(0, lastSegStart + sep.length) : ''
  const last = lastSegStart >= 0 ? p.slice(lastSegStart + sep.length) : p
  if (n.startsWith(last)) return head + n
  if (last.startsWith(n)) return p

  return `${p}${sep}${n}`
}

/** 流式 assistant 气泡的可累加字段（RPC wire 上 message_update 常只有 delta） */
export type AssistantStreamParts = {
  text: string
  thinking: string
}

function eventDelta(event: PiAssistantMessageEvent): string {
  if (typeof event.delta === 'string') return event.delta
  // 防御：个别网关可能用 text 传增量
  if (typeof event.text === 'string') return event.text
  return ''
}

function eventContent(event: PiAssistantMessageEvent): string {
  if (typeof event.content === 'string') return event.content
  if (typeof event.thinking === 'string') return event.thinking
  if (typeof event.text === 'string') return event.text
  return ''
}

/**
 * 应用 pi RPC 的 assistantMessageEvent 增量。
 * wire 协议会去掉 cumulative `message` / `partial`，前端需自己拼 delta。
 */
export function applyAssistantMessageEvent(
  parts: AssistantStreamParts,
  event: PiAssistantMessageEvent | undefined,
): AssistantStreamParts {
  if (!event || typeof event.type !== 'string') return parts
  const delta = eventDelta(event)
  switch (event.type) {
    case 'text_delta':
      return delta ? { ...parts, text: parts.text + delta } : parts
    case 'thinking_delta':
      return delta ? { ...parts, thinking: parts.thinking + delta } : parts
    case 'text_end': {
      // end 带该 block 全文；若此前没收到 delta，用它兜底
      const content = eventContent(event)
      if (!content || parts.text.includes(content)) return parts
      return { ...parts, text: parts.text ? parts.text : content }
    }
    case 'thinking_end': {
      const content = eventContent(event)
      if (!content) return parts
      return { ...parts, thinking: mergeThinkingSegments(parts.thinking, content) }
    }
    default:
      return parts
  }
}

export function extractToolCalls(
  content: Array<{ type: string; id?: string; name?: string; arguments?: Record<string, unknown> }> | undefined,
): Array<{ id: string; name: string; arguments: Record<string, unknown> }> {
  if (!content) return []
  return content
    .filter((block) => block.type === 'toolCall' && typeof block.name === 'string')
    .map((block) => ({
      id: typeof block.id === 'string' ? block.id : crypto.randomUUID(),
      name: block.name as string,
      arguments: block.arguments ?? {},
    }))
}

export function isPiUiRequest(value: unknown): value is PiUiRequest {
  if (!value || typeof value !== 'object') return false
  const req = value as Record<string, unknown>
  if (typeof req.id !== 'string' || typeof req.method !== 'string') return false
  return (
    req.method === 'select' ||
    req.method === 'confirm' ||
    req.method === 'input' ||
    req.method === 'editor'
  )
}

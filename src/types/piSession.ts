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

/** 服务端推送的对话帧（event 事件） */
export type PiEventFrame = {
  type: string
  message?: PiAgentMessage
  toolResults?: PiToolResultMessage[]
  assistantMessageEvent?: {
    type: string
    delta?: string
    contentIndex?: number
    [key: string]: unknown
  }
  [key: string]: unknown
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
      timeout?: number
    }
  | {
      id: string
      method: 'editor'
      title: string
      prefill?: string
    }

export type PiAnswerPayload =
  | { ui_id: string; value: string }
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
  return content
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text ?? '')
    .join('')
}

export function extractThinkingContent(
  content: Array<{ type: string; thinking?: string }> | undefined,
): string {
  if (!content) return ''
  return content
    .filter((block) => block.type === 'thinking' && typeof block.thinking === 'string')
    .map((block) => block.thinking ?? '')
    .join('\n')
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

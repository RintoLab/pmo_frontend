import { createSessionId } from '@/api/piSession'
import type {
  ChatItem,
  PiAgentMessage,
  PiAssistantMessage,
  PiToolResultMessage,
} from '@/types/piSession'
import {
  extractTextContent,
  extractThinkingContent,
  extractToolCalls,
} from '@/types/piSession'

function now(): number {
  return Date.now()
}

function newId(): string {
  return createSessionId()
}

export function assistantFromMessage(
  message: PiAssistantMessage,
  streaming: boolean,
): ChatItem {
  return {
    id: newId(),
    kind: 'assistant',
    text: extractTextContent(message.content),
    thinking: extractThinkingContent(message.content),
    toolCalls: extractToolCalls(message.content),
    streaming,
    error: message.errorMessage,
    at: message.timestamp ?? now(),
  }
}

export function toolFromMessage(message: PiToolResultMessage): ChatItem {
  return {
    id: newId(),
    kind: 'tool',
    toolCallId: message.toolCallId,
    toolName: message.toolName,
    text: extractTextContent(message.content),
    isError: Boolean(message.isError),
    at: message.timestamp ?? now(),
  }
}

export function userFromMessage(message: {
  content: string | Array<{ type: string; text?: string }>
  timestamp?: number
}): ChatItem {
  return {
    id: newId(),
    kind: 'user',
    text: extractTextContent(message.content),
    at: message.timestamp ?? now(),
  }
}

/** 把 get_messages / 历史回放转成 UI 列表 */
export function agentMessagesToChatItems(messages: PiAgentMessage[]): ChatItem[] {
  const items: ChatItem[] = []
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue
    if (message.role === 'user') {
      items.push(userFromMessage(message))
    } else if (message.role === 'assistant') {
      items.push(assistantFromMessage(message, false))
    } else if (message.role === 'toolResult') {
      items.push(toolFromMessage(message))
    }
  }
  return items
}

export function isPiAgentMessage(value: unknown): value is PiAgentMessage {
  if (!value || typeof value !== 'object') return false
  const role = (value as { role?: unknown }).role
  return role === 'user' || role === 'assistant' || role === 'toolResult'
}

export function parseMessagesPayload(response: unknown): PiAgentMessage[] {
  if (Array.isArray(response)) {
    return response.filter(isPiAgentMessage)
  }
  if (response && typeof response === 'object') {
    const rec = response as Record<string, unknown>
    // command 回复常见形态：{success, data: [...]} 或 {messages: [...]} 或 data.messages
    const candidates = [rec.data, rec.messages, (rec.data as { messages?: unknown } | undefined)?.messages]
    for (const c of candidates) {
      if (Array.isArray(c)) return c.filter(isPiAgentMessage)
    }
  }
  return []
}

export function lastPreviewFromItems(items: ChatItem[]): string {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (item.kind === 'user' || item.kind === 'assistant') {
      const text = item.text.trim()
      if (text) return text
    }
  }
  return ''
}

/**
 * 话题域 REST API。
 * 实时对话走 WebSocket `conversation:{id}`，见 conversationChannel.ts。
 */
import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Conversation,
  ConversationCreateInput,
  ConversationMessage,
  ConversationUpdateInput,
  ListMessagesParams,
  MessageCreateInput,
} from '@/types/conversations'

export function listConversations(
  params?: { actor_id?: string; document_id?: string },
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams()
  if (params?.actor_id) qs.set('actor_id', params.actor_id)
  if (params?.document_id) qs.set('document_id', params.document_id)
  const suffix = qs.size > 0 ? `?${qs}` : ''
  return api.get<ListResponse<Conversation>>(`/conversations${suffix}`, signal)
}

export function getConversation(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<Conversation>>(
    `/conversations/${encodeURIComponent(id)}`,
    signal,
  )
}

export function createConversation(input: ConversationCreateInput, signal?: AbortSignal) {
  return api.post<DataResponse<Conversation>>('/conversations', input, signal)
}

export function updateConversation(
  id: string,
  input: ConversationUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<Conversation>>(
    `/conversations/${encodeURIComponent(id)}`,
    input,
    signal,
  )
}

export function deleteConversation(id: string, signal?: AbortSignal) {
  return api.delete(`/conversations/${encodeURIComponent(id)}`, signal)
}

/** 转冷：关 pi 进程，消息保留。 */
export function closeConversation(id: string, signal?: AbortSignal) {
  return api.post<DataResponse<Conversation>>(
    `/conversations/${encodeURIComponent(id)}/close`,
    undefined,
    signal,
  )
}

export function listMessages(
  conversationId: string,
  params?: ListMessagesParams,
  signal?: AbortSignal,
) {
  const qs = new URLSearchParams()
  if (params?.after_position != null) qs.set('after_position', String(params.after_position))
  if (params?.limit != null) qs.set('limit', String(params.limit))
  const suffix = qs.size > 0 ? `?${qs}` : ''
  return api.get<ListResponse<ConversationMessage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages${suffix}`,
    signal,
  )
}

/**
 * turn_end 可能略早于 Recorder 的 assistant 提交可见；只轮询当前游标之后的增量，
 * 不重新下载整段历史。complete=false 时调用方应保留本地流式结果。
 */
export async function listCompletedTurnMessages(
  conversationId: string,
  afterPosition: number,
): Promise<{ data: ConversationMessage[]; complete: boolean }> {
  const retryDelays = [0, 40, 80, 160, 320]
  let messages: ConversationMessage[] = []

  for (const delay of retryDelays) {
    if (delay > 0) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, delay))
    }
    const result = await listMessages(conversationId, {
      after_position: afterPosition >= 0 ? afterPosition : undefined,
      limit: 200,
    })
    messages = result.data
    if (messages.at(-1)?.role === 'assistant') {
      return { data: messages, complete: true }
    }
  }

  return { data: messages, complete: false }
}

export function getMessage(conversationId: string, id: string, signal?: AbortSignal) {
  return api.get<DataResponse<ConversationMessage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(id)}`,
    signal,
  )
}

/**
 * 追加一轮（REST 落库）。正常聊天应走 channel `prompt`（自动落库 + 开热 + AI 回复）。
 * 此接口留给需要直接写历史的场景。
 */
export function createMessage(
  conversationId: string,
  input: MessageCreateInput,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<ConversationMessage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    input,
    signal,
  )
}

/** 从批注反查讨论过它的话题（由 message_refs 派生，非关联表） */
export function listAnnotationConversations(
  documentId: string,
  annotationId: string,
  signal?: AbortSignal,
) {
  return api.get<ListResponse<Conversation>>(
    `/documents/${encodeURIComponent(documentId)}/annotations/${encodeURIComponent(annotationId)}/conversations`,
    signal,
  )
}

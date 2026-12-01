/**
 * PMO 文档、批注及提案的话题来源 API。实时聊天使用独立的 /chat API。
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

export function getMessage(conversationId: string, id: string, signal?: AbortSignal) {
  return api.get<DataResponse<ConversationMessage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(id)}`,
    signal,
  )
}

/**
 * 向 PMO 本地话题追加来源记录；它不是聊天 API。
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

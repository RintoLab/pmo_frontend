/**
 * 话题域 API（mock 先行）。
 */
import {
  mockAnswerQuestion,
  mockCreateConversation,
  mockDeleteConversation,
  mockInvalidateFirstRef,
  mockListConversations,
  mockMarkConversationRead,
  mockRefreshConversation,
  mockRemoveRef,
  mockRestoreConversation,
  mockSendMessage,
} from '@/api/mock/conversations'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  Conversation,
  ConversationAnswerInput,
  ConversationCreateInput,
  ConversationSendInput,
} from '@/types/conversations'

const USE_MOCK = true

export async function listConversations(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockListConversations(docId) }
  }
  throw new Error('conversations API not implemented')
}

export async function createConversation(
  input: ConversationCreateInput & {
    annotation_labels?: Record<string, string>
  },
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockCreateConversation(input) }
  }
  throw new Error('conversations API not implemented')
}

export async function sendConversationMessage(
  conversationId: string,
  input: ConversationSendInput,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockSendMessage(conversationId, input) }
  }
  throw new Error('conversations API not implemented')
}

export async function answerConversationQuestion(
  conversationId: string,
  input: ConversationAnswerInput,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockAnswerQuestion(conversationId, input) }
  }
  throw new Error('conversations API not implemented')
}

export async function markConversationRead(
  conversationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockMarkConversationRead(conversationId) }
  }
  throw new Error('conversations API not implemented')
}

export async function restoreConversation(
  conversationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockRestoreConversation(conversationId) }
  }
  throw new Error('conversations API not implemented')
}

export async function deleteConversation(
  conversationId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (USE_MOCK) {
    void signal
    await mockDeleteConversation(conversationId)
    return
  }
  throw new Error('conversations API not implemented')
}

export async function removeConversationRef(
  conversationId: string,
  refId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockRemoveRef(conversationId, refId) }
  }
  throw new Error('conversations API not implemented')
}

export async function invalidateConversationRefDemo(
  conversationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockInvalidateFirstRef(conversationId) }
  }
  throw new Error('conversations API not implemented')
}

export async function refreshConversation(
  conversationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Conversation> | null> {
  if (USE_MOCK) {
    void signal
    const data = await mockRefreshConversation(conversationId)
    return data ? { data } : null
  }
  throw new Error('conversations API not implemented')
}

import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { asRecord } from '@/api/phoenixSocket'
import type {
  ChatAgent,
  ChatCursor,
  ChatFragment,
  ChatMessage,
  ChatMessagePage,
  ChatPending,
  ChatRealtime,
  ChatSession,
  ChatSendResult,
  ImageSubmissionStatus,
  ChatSubmission,
  ChatSubmissionReceipt,
} from '@/types/chat'

type Decoder<T> = (raw: unknown) => T | undefined

function array<T>(raw: unknown, decode: Decoder<T>): T[] | undefined {
  if (!Array.isArray(raw)) return
  const result: T[] = []
  for (const item of raw) {
    const row = decode(item)
    if (row === undefined) return
    result.push(row)
  }
  return result
}

function optionalString(raw: unknown): string | null | undefined {
  return typeof raw === 'string' || raw === null ? raw : undefined
}

function agent(raw: unknown): ChatAgent | undefined {
  const row = asRecord(raw)
  if (!row || row.kind !== 'agent' || row.source !== 'multica' ||
    typeof row.id !== 'string' || typeof row.name !== 'string') return
  const description = optionalString(row.description)
  const avatar_url = optionalString(row.avatar_url)
  const archived_at = optionalString(row.archived_at)
  if (description === undefined || avatar_url === undefined || archived_at === undefined) return
  return {
    id: row.id, name: row.name, kind: row.kind, source: row.source,
    description, avatar_url, archived_at,
  }
}

function session(raw: unknown): ChatSession | undefined {
  const row = asRecord(raw)
  if (!row || typeof row.id !== 'string' || typeof row.agent_id !== 'string') return
  if (row.status !== 'active' && row.status !== 'archived') return
  return {
    id: row.id,
    agent_id: row.agent_id,
    status: row.status,
    title: optionalString(row.title),
    created_at: optionalString(row.created_at),
    updated_at: optionalString(row.updated_at),
  }
}

export function chatMessage(raw: unknown, sessionId: string): ChatMessage | undefined {
  const row = asRecord(raw)
  if (!row || row.chat_session_id !== sessionId || typeof row.id !== 'string'
    || typeof row.role !== 'string' || typeof row.content !== 'string') return
  return {
    id: row.id,
    chat_session_id: sessionId,
    role: row.role,
    content: row.content,
    task_id: optionalString(row.task_id),
    created_at: optionalString(row.created_at),
    message_kind: optionalString(row.message_kind),
    failure_reason: optionalString(row.failure_reason),
  }
}

export function chatMessagePage(raw: unknown, sessionId: string): ChatMessagePage | undefined {
  const row = asRecord(raw)
  if (!row || typeof row.has_more !== 'boolean') return
  const messages = array(row.messages, (item) => chatMessage(item, sessionId))
  if (!messages) return
  if (!row.has_more) {
    if (row.next_cursor !== null) return
    return { messages, has_more: false, next_cursor: null }
  }
  const cursor = asRecord(row.next_cursor)
  if (!cursor || typeof cursor.id !== 'string' || typeof cursor.created_at !== 'string') return
  return { messages, has_more: true, next_cursor: { id: cursor.id, created_at: cursor.created_at } }
}

export function chatFragment(raw: unknown): ChatFragment | undefined {
  const row = asRecord(raw)
  if (!row || typeof row.seq !== 'number' || !Number.isSafeInteger(row.seq)
    || row.seq < 0 || typeof row.content !== 'string') return
  return { seq: row.seq, content: row.content }
}

export function chatPending(raw: unknown): ChatPending | null | undefined {
  if (raw === null) return null
  const row = asRecord(raw)
  if (!row || typeof row.task_id !== 'string' || typeof row.status !== 'string') return
  const text = row.text === null ? null : array(row.text, chatFragment)
  if (text === undefined) return
  return { task_id: row.task_id, status: row.status, created_at: optionalString(row.created_at), text }
}

export function chatRealtime(raw: unknown): ChatRealtime | undefined {
  return raw === 'ready' || raw === 'disconnected' ? raw : undefined
}

function receipt(raw: unknown): ChatSubmissionReceipt | undefined {
  const row = asRecord(raw)
  if (!row || typeof row.message_id !== 'string' || typeof row.task_id !== 'string') return
  return {
    message_id: row.message_id,
    task_id: row.task_id,
    message_task_id: optionalString(row.message_task_id),
    message_created_at: optionalString(row.message_created_at),
    queued: typeof row.queued === 'boolean' ? row.queued : undefined,
  }
}

async function data<T>(request: Promise<unknown>, decode: Decoder<T>): Promise<T> {
  const result = decode(asRecord(await request)?.data)
  if (result === undefined) {
    throw new ApiError({ status: 502, code: 'chat_unexpected_response', message: 'Invalid PMO chat response' })
  }
  return result
}

function sessionPath(id: string): string {
  return `/chat/sessions/${encodeURIComponent(id)}`
}

function chatSignal(parent?: AbortSignal): AbortSignal {
  const deadline = AbortSignal.timeout(30_000)
  return parent ? AbortSignal.any([parent, deadline]) : deadline
}

export function listChatAgents(signal?: AbortSignal): Promise<ChatAgent[]> {
  return data(api.get('/chat/agents', chatSignal(signal)), (raw) => array(raw, agent))
}

export function listChatSessions(signal?: AbortSignal): Promise<ChatSession[]> {
  return data(api.get('/chat/sessions', chatSignal(signal)), (raw) => array(raw, session))
}

export function createChatSession(agentId: string): Promise<ChatSession> {
  return data(api.post('/chat/sessions', { agent_id: agentId }, chatSignal()), (raw) => {
    const created = session(raw)
    return created?.agent_id === agentId ? created : undefined
  })
}

export function getChatSession(id: string, signal?: AbortSignal): Promise<ChatSession> {
  return data(api.get(sessionPath(id), chatSignal(signal)), (raw) => {
    const found = session(raw)
    return found?.id === id ? found : undefined
  })
}

export function listChatMessages(id: string, cursor?: ChatCursor, signal?: AbortSignal): Promise<ChatMessagePage> {
  const query = cursor
    ? '?' + new URLSearchParams({ before_created_at: cursor.created_at, before_id: cursor.id })
    : ''
  return data(api.get(`${sessionPath(id)}/messages${query}`, chatSignal(signal)), (raw) => chatMessagePage(raw, id))
}

function imageStatus(raw: unknown, submissionId: string): ImageSubmissionStatus | undefined {
  const row = asRecord(raw)
  if (!row || row.submission_id !== submissionId) return
  const submission_id = submissionId
  switch (row.status) {
    case 'pending_confirmation':
      if (row.attachment_status === 'processing') return { submission_id, status: row.status, attachment_status: row.attachment_status }
      break
    case 'rejected':
      if (typeof row.error === 'string') return { submission_id, status: row.status, error: row.error }
      break
    case 'saved': {
      const saved = receipt(row)
      if (saved && (row.attachment_status === 'processing' || row.attachment_status === 'ready')) {
        return { ...saved, submission_id, status: row.status, attachment_status: row.attachment_status }
      }
    }
  }
}

export function getImageSubmission(id: string, submissionId: string, signal?: AbortSignal): Promise<ImageSubmissionStatus> {
  return data(api.get(`${sessionPath(id)}/submissions/${encodeURIComponent(submissionId)}`, chatSignal(signal)),
    raw => imageStatus(raw, submissionId))
}

export function sendChatMessage(id: string, submission: ChatSubmission): Promise<ChatSendResult> {
  return data(api.post(`${sessionPath(id)}/messages`, submission, chatSignal()), raw => {
    // Plain messages retain the existing upstream receipt shape.
    if (asRecord(raw)?.status === undefined) return receipt(raw)
    const status = imageStatus(raw, submission.submission_id)
    return status?.status === 'rejected' ? undefined : status
  })
}

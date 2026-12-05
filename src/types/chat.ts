import type { MessageRefInput } from '@/types/conversations'

export type ChatAgent = {
  id: string
  name: string
  kind: 'agent'
  source: 'multica'
  description: string | null
  avatar_url: string | null
  archived_at: string | null
}

export type ChatSession = {
  id: string
  agent_id: string
  status: 'active' | 'archived'
  title?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export type ChatMessage = {
  id: string
  chat_session_id: string
  role: string
  content: string
  task_id?: string | null
  created_at?: string | null
  message_kind?: string | null
  failure_reason?: string | null
}

export type ChatCursor = { created_at: string; id: string }
export type ChatMessagePage = {
  messages: ChatMessage[]
  has_more: boolean
  next_cursor: ChatCursor | null
}

export type ChatSubmission = {
  content: string
  refs?: readonly MessageRefInput[]
  submission_id: string
}

export type ChatSubmissionReceipt = {
  message_id: string
  task_id: string
  message_task_id?: string | null
  message_created_at?: string | null
  queued?: boolean
}

export type ImageSubmissionStatus =
  | { submission_id: string; status: 'pending_confirmation'; attachment_status: 'processing' }
  | ({ submission_id: string; status: 'saved'; attachment_status: 'ready' | 'processing' } & ChatSubmissionReceipt)
  | { submission_id: string; status: 'rejected'; error: string }

export type ChatSendResult = ChatSubmissionReceipt | Exclude<ImageSubmissionStatus, { status: 'rejected' }>

export type ChatFragment = { seq: number; content: string }
export type ChatPending = {
  task_id: string
  status: string
  created_at?: string | null
  text: ChatFragment[] | null
}
export type ChatRealtime = 'ready' | 'disconnected'

export type ChatChannelEvent =
  | { type: 'snapshot'; history: ChatMessagePage; pending: ChatPending | null }
  | { type: 'message'; message: ChatMessage }
  | { type: 'text'; taskId: string; fragment: ChatFragment }
  | { type: 'finished'; taskId: string; message: ChatMessage | null }
  | { type: 'realtime'; status: ChatRealtime }
  | { type: 'sync_error' | 'deleted'; code: string }

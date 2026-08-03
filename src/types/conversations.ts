/**
 * 话题（conversation）——多轮对话，可同时讨论多条批注。
 * 与批注多对多；话题本身没有文档位置。
 */

export type ConversationStatus =
  | 'waiting' // ❓ AI 在等你回答
  | 'unread' // ● 有未读
  | 'running' // ⏳ AI 进行中
  | 'idle' // ○ 闲置
  | 'cold' // ◌ 冷会话

export type ConversationRefKind =
  | 'annotation'
  | 'document'
  | 'project'
  | 'attachment'

export type ConversationRef = {
  id: string
  kind: ConversationRefKind
  /** 展示用标签 */
  label: string
  /** 引用目标 id（批注 id / 文档 id 等） */
  targetId: string
  truncated?: boolean
  invalid?: boolean
  /** 批注被解决后仍保留引用时标记 */
  resolved?: boolean
}

export type ConversationQuestionForm = 'single' | 'confirm' | 'input' | 'long'

export type ConversationQuestion = {
  form: ConversationQuestionForm
  prompt: string
  options?: string[]
  answered?: string | null
}

export type ConversationMessage = {
  id: string
  role: 'user' | 'ai'
  body: string
  inserted_at: string
  streaming?: boolean
  incomplete?: boolean
  question?: ConversationQuestion
}

export type Conversation = {
  id: string
  document_id: string | null
  title: string
  status: ConversationStatus
  annotation_ids: string[]
  refs: ConversationRef[]
  messages: ConversationMessage[]
  updated_at: string
  /** waiting 状态可展示「已等待 N 天」 */
  waiting_since?: string | null
}

export type ConversationCreateInput = {
  document_id?: string | null
  title?: string
  annotation_ids?: string[]
}

export type ConversationSendInput = {
  body: string
  /** 本条消息额外携带的引用（示意） */
  ref_ids?: string[]
}

export type ConversationAnswerInput = {
  message_id: string
  answer: string
}

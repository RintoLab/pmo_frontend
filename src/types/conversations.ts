/**
 * 话题（conversation）——过程层。
 * 字段对齐后端 / OpenAPI；UI 派生状态见 ConversationUiStatus。
 *
 * 话题不挂 document_id / annotation_id；与批注的关系由 message refs 派生（refs 后补）。
 */

export type Conversation = {
  id: string
  title: string | null
  /** 发起人 */
  actor_id: string | null
  /** 对话的 AI 人格；未设则发消息会被拒 */
  assistant_actor_id: string | null
  /** 声称在承载的 pi 进程；非空只是声称，请用 hot */
  pi_session_id: string | null
  /** 是否真有活进程 */
  hot: boolean
  /** 刚起进程，下一条还欠它最近对话；解释为何某次回复更慢 */
  replay_pending?: boolean
  inserted_at: string
  updated_at: string
}

/**
 * 列表 / 详情用的派生状态（后端不存）：
 * waiting ← 有 pending_ui；running ← 本轮流式中；cold ← !hot；其余 idle
 * unread 暂不区分（无已读语义）
 */
export type ConversationUiStatus =
  | 'waiting'
  | 'unread'
  | 'running'
  | 'idle'
  | 'cold'

export type MessageRole = 'user' | 'assistant'

/** message_refs（refs 后补；类型先占位） */
export type MessageRef = {
  id: string
  position: number
  ref_type: string
  ref_id: string | null
  ref_document_id: string | null
  payload: Record<string, unknown>
}

export type ConversationMessage = {
  id: string
  conversation_id: string
  actor_id: string
  role: MessageRole
  /** 原始文本，不是展开后的 prelude */
  content: string
  position: number
  refs: MessageRef[]
  inserted_at: string
  updated_at: string
}

/** 详情区渲染用的一轮发言（含流式中间态） */
export type ConversationTurn = {
  id: string
  role: 'user' | 'ai'
  body: string
  /**
   * 热对话期间的思考过程（仅前端内存）。
   * 不落库；冷话题 / 重新打开后可丢。
   */
  thinking?: string
  streaming?: boolean
  incomplete?: boolean
  inserted_at: string
}

export type ConversationCreateInput = {
  title?: string | null
  actor_id?: string | null
  assistant_actor_id?: string | null
}

export type ConversationUpdateInput = {
  title?: string | null
  assistant_actor_id?: string | null
}

export type MessageCreateInput = {
  actor_id: string
  role: MessageRole
  content: string
  /** refs 后补 */
  refs?: unknown[]
}

export type ListMessagesParams = {
  after_position?: number
  limit?: number
}

/** 列表行：Conversation + 派生 UI 状态 */
export type ConversationListItem = Conversation & {
  status: ConversationUiStatus
  /** refs 后补前恒为空 */
  annotation_ids: string[]
}

/**
 * 话题（conversation）——过程层。
 * 字段对齐后端 / OpenAPI；UI 派生状态见 ConversationUiStatus。
 *
 * 话题不挂 document_id / annotation_id；与批注的关系由 message refs 派生。
 */

import type { ThinkingLevel } from '@/types/api'

export type ConversationTitleSource = 'auto' | 'manual'
export type ConversationMode = 'chat' | 'actor'

export type Conversation = {
  id: string
  title: string | null
  /** 标题来源；旧后端尚未返回时为空。 */
  title_source?: ConversationTitleSource | null
  /** 自动标题生成时间；后端可以仅将其作为内部字段。 */
  title_generated_at?: string | null
  /** 发起人 */
  actor_id: string | null
  /** 省略仅兼容迁移前响应；未返回时按 actor 处理。 */
  mode?: ConversationMode
  /** Actor 模式下的 AI 人格；chat 模式必须为空。 */
  assistant_actor_id: string | null
  /** chat 模式的模型配置；actor 模式下均为空。 */
  provider?: string | null
  model?: string | null
  thinking_level?: ThinkingLevel | null
  /** Historical activity metadata on PMO provenance records. */
  hot: boolean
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

/**
 * 客户端发送的 ref（prompt / createMessage）。
 * 与落库后的 MessageRef 不同：这里是 payload 形态。
 */
export type MessageRefType =
  | 'document'
  | 'annotation'
  | 'proposal'
  | 'project'
  | 'attachment'
  | (string & {})

export type DocumentRefInput = {
  type: 'document'
  id: string
}

export type AnnotationRefInput = {
  type: 'annotation'
  id: string
  document_id: string
}

export type ProposalRefInput = {
  type: 'proposal'
  id: string
  document_id: string
}

export type ProjectRefInput = {
  type: 'project'
  slug: string
}

export type AttachmentRefInput = {
  type: 'attachment'
  id: string
}

export type RequirementRefInput = { type: 'requirement'; id: string }

export type MessageRefInput =
  | DocumentRefInput
  | RequirementRefInput
  | AnnotationRefInput
  | ProposalRefInput
  | ProjectRefInput
  | AttachmentRefInput
  | { type: string; [key: string]: unknown }

/** 落库后的 message_refs 行 */
export type MessageRef = {
  id: string
  position: number
  /** document / annotation / project / attachment / proposal；未知类型原样保留 */
  ref_type: string
  /** 规范化索引 id；project slug 失效时可为 null */
  ref_id: string | null
  /** 仅 annotation（及 proposal）有 */
  ref_document_id: string | null
  /** 客户端原样 payload，重放用这个 */
  payload: Record<string, unknown>
}

export type ConversationMessage = {
  id: string
  conversation_id: string
  /** 普通 chat 的 assistant 消息没有 actor。 */
  actor_id: string | null
  role: MessageRole
  /** 消息产生时的模型快照；迁移前消息可能均为空。 */
  provider: string | null
  model: string | null
  thinking_level: ThinkingLevel | null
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
  /** 持久化消息的位置；流式与 optimistic turn 尚未分配。 */
  position?: number
  role: 'user' | 'ai'
  body: string
  /**
   * 热对话期间的思考过程（仅前端内存）。
   * 不落库；冷话题 / 重新打开后可丢。
   */
  thinking?: string
  streaming?: boolean
  incomplete?: boolean
  /** AI 流式回复失败时由运行时返回的原始错误；仅热会话期间可用。 */
  errorMessage?: string
  /** 本轮携带的 refs（用户消息常见；流式中通常为空） */
  refs?: MessageRef[]
  /** 持久化消息的作者 / 模型快照；热态流式中可暂缺。 */
  actor_id?: string | null
  provider?: string | null
  model?: string | null
  thinking_level?: ThinkingLevel | null
  inserted_at: string
}

/** 从话题消息引用中归一出的关联资源，用于聊天窗口资源列表。 */
export type ConversationResourceRef = {
  type: string
  id: string
  /** 批注、提案等资源所属的文档。 */
  document_id: string | null
}

type ConversationCreateBase = {
  title?: string | null
  actor_id?: string | null
}

export type ConversationCreateInput = ConversationCreateBase &
  (
    | {
        mode: 'chat'
        provider: string
        model: string
        thinking_level: ThinkingLevel
        assistant_actor_id?: never
      }
    | {
        mode: 'actor'
        assistant_actor_id?: string | null
        provider?: never
        model?: never
        thinking_level?: never
      }
  )

export type ConversationUpdateInput = {
  title?: string | null
  mode?: ConversationMode
  assistant_actor_id?: string | null
  provider?: string | null
  model?: string | null
  thinking_level?: ThinkingLevel | null
}

export type MessageCreateInput = {
  actor_id: string
  role: MessageRole
  content: string
  refs?: MessageRefInput[]
}

export type ListMessagesParams = {
  after_position?: number
  limit?: number
}

/** Presentation shape shared by Multica chat and PMO provenance lists. */
export type ConversationListItem = Pick<Conversation, 'id' | 'title' | 'inserted_at' | 'updated_at'> & {
  hot?: boolean
  status: ConversationUiStatus
  /** 图标显示的交互状态，独立于用于排序/折叠的内部状态。 */
  activity?: 'ready' | 'waiting' | 'running'
  /** 由 message refs 派生；本篇文档侧栏用 */
  annotation_ids: string[]
}

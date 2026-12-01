/** Multica 聊天的视图模型和资源引用，不代表 PMO 本地消息表。 */
export type ConversationUiStatus = 'idle' | 'running' | 'waiting'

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

/** 渲染消息引用所需的信息。 */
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

/** 详情区渲染用的一轮发言（含流式中间态） */
export type ConversationTurn = {
  id: string
  role: 'user' | 'ai'
  body: string
  streaming?: boolean
  incomplete?: boolean
  /** 消息失败原因。 */
  errorMessage?: string
  /** 本轮携带的 refs（用户消息常见；流式中通常为空） */
  refs?: MessageRef[]
  inserted_at: string
}

export type ConversationListItem = {
  id: string
  title: string | null
  inserted_at: string
  updated_at: string
  status: ConversationUiStatus
}

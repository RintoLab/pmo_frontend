/**
 * 文档域类型。
 *
 * 与后端 OpenAPI 对齐：
 * - 文档是顶层资源（project_id 可空）
 * - 标题与正文在 latest_revision 上
 * - block = 写入侧切好的 markdown 片段（无 kind）；粒度由 CLI/调用方决定
 * - revision.parent_id 是修订链（上一版），不是文档树父节点
 */

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'code'
  | 'table'
  | 'quote'
  | 'image'

/**
 * 存储 / API 层的 block。
 * content 是完整 markdown 片段（可含标题、列表、表、代码围栏）。
 * kind / heading_level 仅旧 mock 阅读器用；真实 API 不提供。
 */
export interface DocBlock {
  /** 稳定身份 = API 的 block_id */
  id: string
  content: string
  /** API 为单调整数；旧 mock 可能是 fractional string */
  position: number | string
  actor_id?: string | null
  /** @deprecated 仅 mock / 渲染拆段用 */
  kind?: BlockKind | null
  /** @deprecated 仅 mock / 渲染拆段用 */
  heading_level?: number | null
}

/** API 原始 block 形状（GET document / revision） */
export type ApiDocumentBlock = {
  block_id: string
  actor_id: string
  content: string
  position: number
}

/** 修订摘要（列表项；不含 blocks） */
export interface DocRevisionSummary {
  id: string
  document_id: string
  title: string
  change_summary: string | null
  /** 修订链上的上一版；不是文档树 parent */
  parent_id: string | null
  inserted_at: string
}

/** 修订详情（含正文） */
export interface DocRevision extends DocRevisionSummary {
  blocks: DocBlock[]
}

/**
 * 文档生命周期。
 * - draft：创建时的默认态，人还没背书
 * - formal：人已采纳；可拆解成任务文档
 * - applied：已被下游消费（落库）；此前端版本通常遇不到
 */
export type DocumentLifecycleStatus = 'draft' | 'formal' | 'applied'

/** 文档列表项 / 详情共用骨架 */
export interface Document {
  id: string
  project_id: string | null
  /** 文档被认到什么程度（勿与拆解 attempt 的 status 混淆） */
  status: DocumentLifecycleStatus
  archived_at: string | null
  inserted_at: string | null
  updated_at: string | null
  latest_revision: DocRevisionSummary | DocRevision
}

// ---- 拆解任务（formal 文档 → 任务文档 draft） --------------------------------

/** 一次拆解作业的状态；终态不会再变，重试 = 新 attempt */
export type DecompositionStatus = 'pending' | 'running' | 'succeeded' | 'failed'

/**
 * 一次拆解 attempt。
 * 派生关系记在这里（source → result），不记在文档自身字段上。
 */
export interface Decomposition {
  id: string
  source_document_id: string
  /** 成功后才有；指向一篇普通 draft 文档 */
  result_document_id: string | null
  status: DecompositionStatus
  /** failed 时原样转述模型/供应商错误 */
  error: string | null
  inserted_at: string
  updated_at: string
}

export interface DocumentDetail extends Document {
  latest_revision: DocRevision
}

export type DocumentCreateInput = {
  title: string
  /** 可空：未归属任何项目 */
  project_id?: string | null
  change_summary?: string | null
  /** 正文作者；正文非空时必传。 */
  actor_id?: string
  /** 未切分的完整 Markdown 正文，由服务端决定 block 边界。 */
  markdown?: string
}

// ---- 提案 / 争用 / 提交 ------------------------------------------------------

export type ProposalStatus = 'live' | 'accepted' | 'rejected' | 'superseded'
export type ProposalScope = 'block' | 'document' | 'title'

export type DocumentBlockOperation =
  | {
      op: 'update'
      block_id: string
      actor_id: string
      content: string
    }
  | {
      op: 'insert_after'
      after_block_id: string | null
      actor_id: string
      content: string
    }
  | {
      op: 'move_after'
      block_id: string
      after_block_id: string | null
    }
  | {
      op: 'delete'
      block_id: string
    }

/** 某个话题在一个 block / 整篇正文 / 标题槽位上提出的改动。 */
export interface BlockProposal {
  id: string
  document_id: string
  scope: ProposalScope
  /** 只有 scope=block 时有值。 */
  block_id: string | null
  conversation_id: string | null
  actor_id: string
  content: string
  /** 只有 scope=document 时有值；由服务端从整篇 Markdown 编译。 */
  block_ops: DocumentBlockOperation[] | null
  change_summary: string | null
  base_revision_id: string
  status: ProposalStatus
  decided_by_actor_id: string | null
  decided_at: string | null
  inserted_at: string
  updated_at: string
}

type ProposalCreateBase = {
  conversation_id: string
  actor_id?: string
  content: string
}

export type BlockProposalCreateInput =
  | (ProposalCreateBase & { scope?: 'block'; block_id: string })
  | (ProposalCreateBase & { scope: 'title'; block_id?: never })
  | (ProposalCreateBase & {
      scope: 'document'
      block_id?: never
      change_summary?: string | null
    })

export type ProposedResponse = {
  data: BlockProposal
  live_proposals: number
  contended: boolean
}

export type Contention = {
  block_id: string
  proposals: BlockProposal[]
}

export type DocumentScopeContention = {
  scope: Exclude<ProposalScope, 'block'>
  proposals: BlockProposal[]
}

export type ProposalContentions = {
  blocks: Contention[]
  documentScopes: DocumentScopeContention[]
}

export type DocumentCommitInput = {
  /** @deprecated 服务端以 token actor 记账；新调用方不要发送。 */
  actor_id?: string
  base_revision_id: string
  /** 始终显式发送；空数组也比省略语义更精确。 */
  block_ids: string[]
  document_proposal_id?: string
  confirm_annotation_ids?: string[]
  source_conversation_id?: string | null
  title?: string
  change_summary?: string | null
}

/** GET /documents/{id}/conversations/{cid}/blocks 的话题视角块。 */
export type ConversationDocumentBlock = {
  block_id: string
  position: number
  content: string
  proposal_id: string | null
  proposed: boolean
  other_proposals: number
}

export type ConversationDocumentBlocksResponse = {
  data: ConversationDocumentBlock[]
  /** 兼容旧服务端：字段缺席时前端不声称 document 提案已过期。 */
  revision_id?: string
  document_proposal: BlockProposal | null
}

// ---- 整体评审 / 跨文档工作集（2026-08-31 批次） ------------------------------

/** 一次整体评审最多收的文档数；超了服务端整批拒，前端在选择器里就该挡住 */
export const REVIEW_MAX_DOCUMENTS = 8

/**
 * GET /conversations/{id}/proposals 的一个分组：一篇文档 + 挂在它上面的 live 提案。
 * 文档顺序 = 话题最先碰到它的顺序（服务端排好）。
 */
export interface WorkingSetEntry {
  document: Document
  proposals: (BlockProposal & {
    /** 同一个槽上还有别人的 live 提案；没裁决前这条提交不了 */
    contended: boolean
  })[]
}

/** 跨文档审核界面的一次读：整个话题现在挂着什么 */
export interface ConversationWorkingSet {
  document_count: number
  proposal_count: number
  documents: WorkingSetEntry[]
}

/** POST /commits 的单条 = 单篇 commit 入参 + document_id */
export type BatchCommitEntry = DocumentCommitInput & {
  document_id: string
}

/** 列表筛选：全部 / 某项目 / 未归属；可选按生命周期 status 过滤 */
export type DocumentListFilter = (
  | { scope: 'all' }
  | { scope: 'project'; projectId: string }
  | { scope: 'unassigned' }
) & {
  /** 缺省 = 不过滤；与 project_id 可组合 */
  status?: DocumentLifecycleStatus
}

// ---- 兼容旧阅读器 mock 的版本 / diff 类型（T9.3） ---------------------------

export type DocumentStatus = 'draft' | 'in_review' | 'baselined'

/** @deprecated 真实 API 用 Document；mock 阅读器仍引用 */
export interface DocSummary {
  id: string
  project_id: string
  parent_id: string | null
  title: string
  slug: string
  position: string
  status: DocumentStatus
  tags: string[]
  current_version: number | null
  baseline_version: number | null
  archived_at: string | null
  inserted_at: string | null
  updated_at: string | null
}

/** @deprecated 真实 API 用 DocumentDetail */
export interface DocDetail extends DocSummary {
  blocks: DocBlock[]
}

export interface DocVersion {
  id: string
  number: number
  summary: string
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  approved_at: string | null
  inserted_at: string
}

export interface DocVersionDetail extends DocVersion {
  blocks: DocBlock[]
}

export type BlockChangeKind =
  | 'unchanged'
  | 'added'
  | 'removed'
  | 'modified'
  | 'moved'

export interface BlockChange {
  block_id: string
  change: BlockChangeKind
  before: string | null
  after: string | null
  from_index: number | null
  to_index: number | null
  /** 可选：旧 mock typed block 残留 */
  kind?: BlockKind | null
  heading_level?: number | null
}

export interface DocDiff {
  from: number
  to: number
  changes: BlockChange[]
}

// ---- 批注（对齐 OpenAPI：单 block 锚点 + 可撤销确认） ---------------------------

/** UI 快捷创建意图；后端不存 kind，一律落成 content */
export type AnnotationKind = 'agree' | 'comment' | 'disagree' | 'remove'

export interface AnnotationAnchor {
  block_id: string
  /** 创建时 block 正文快照（API: block_text） */
  anchor_quote: string
  selected_text: string | null
  position: number
  stale: boolean
}

export interface AnnotationReply {
  id: string
  annotation_id: string
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  /** API 字段 content */
  content: string
  /** 兼容旧 UI 的别名 = content */
  body: string
  position: number
  inserted_at: string
  updated_at: string
}

export interface Annotation {
  id: string
  document_id: string
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  block_id: string | null
  block_text: string | null
  selected_text: string | null
  /** API 字段 */
  content: string
  /** 兼容旧 UI = content */
  body: string
  /** null = 未确认；非 null = 已确认。批注没有其他状态。 */
  confirmed_at: string | null
  confirmed_by_revision_id: string | null
  /** 由 block_id/selected_text 派生，供高亮与卡片使用 */
  anchors: AnnotationAnchor[]
  replies: AnnotationReply[]
  inserted_at: string
  updated_at: string
  /** UI only：后端无此字段，默认 comment */
  kind: AnnotationKind
}

export type AnnotationAnchorInput = {
  block_id: string
  selected_text?: string | null
  /** 可选：创建时写入 block_text 快照 */
  block_text?: string | null
}

/** 前端创建入参（API 层会转成 actor_id + content + 单锚点） */
export type AnnotationCreateInput = {
  body: string
  kind?: AnnotationKind
  anchors: AnnotationAnchorInput[]
  actor_id?: string
}

export type AnnotationReplyInput = {
  body: string
  actor_id?: string
}

/** API 原始 summary / detail（归一前） */
export type ApiAnnotation = {
  id: string
  document_id: string
  actor_id: string
  block_id: string | null
  block_text: string | null
  selected_text: string | null
  content: string
  confirmed_at: string | null
  confirmed_by_revision_id: string | null
  inserted_at: string
  updated_at: string
  replies?: ApiAnnotationReply[]
}

export type ApiAnnotationReply = {
  id: string
  annotation_id: string
  actor_id: string
  content: string
  position: number
  inserted_at: string
  updated_at: string
}

// ---- 展示辅助 ----------------------------------------------------------------

export function documentTitle(doc: Document): string {
  return doc.latest_revision?.title?.trim() || doc.id
}

/** 把 API / mock 的 block 归一成 DocBlock（id 稳定、按 position 排序）。 */
export function normalizeDocBlock(raw: DocBlock | ApiDocumentBlock | Record<string, unknown>): DocBlock {
  const rec = raw as Record<string, unknown>
  const id =
    (typeof rec.block_id === 'string' && rec.block_id) ||
    (typeof rec.id === 'string' && rec.id) ||
    ''
  const content = typeof rec.content === 'string' ? rec.content : ''
  const position =
    typeof rec.position === 'number' || typeof rec.position === 'string'
      ? rec.position
      : 0
  const actor_id =
    typeof rec.actor_id === 'string' || rec.actor_id === null
      ? (rec.actor_id as string | null)
      : undefined
  const kind =
    typeof rec.kind === 'string' ? (rec.kind as DocBlock['kind']) : undefined
  const heading_level =
    typeof rec.heading_level === 'number' || rec.heading_level === null
      ? (rec.heading_level as number | null)
      : undefined
  return { id, content, position, actor_id, kind, heading_level }
}

function normalizedBlocks(
  raw: Array<DocBlock | ApiDocumentBlock>,
): DocBlock[] {
  return [...raw]
    .map((b) => normalizeDocBlock(b as DocBlock | ApiDocumentBlock))
    .filter((b) => b.id.length > 0)
    .sort((a, b) => {
      if (typeof a.position === 'number' && typeof b.position === 'number') {
        return a.position - b.position
      }
      const cmp = String(a.position).localeCompare(String(b.position), undefined, {
        numeric: true,
      })
      if (cmp !== 0) return cmp
      return a.id.localeCompare(b.id)
    })
}

export function documentBlocks(doc: DocumentDetail): DocBlock[] {
  return normalizedBlocks(doc.latest_revision?.blocks ?? [])
}

/** 历史修订与当前文档使用同一套 block 归一化与排序规则。 */
export function revisionBlocks(revision: DocRevision): DocBlock[] {
  return normalizedBlocks(revision.blocks ?? [])
}

export function isDocumentArchived(doc: Document): boolean {
  return doc.archived_at != null
}

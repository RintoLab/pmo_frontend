/**
 * 文档域类型。
 *
 * 与后端 OpenAPI 对齐：
 * - 文档是顶层资源（可选关联 requirement_id）
 * - 标题与正文在 latest_revision 上
 * - block = 写入侧切好的 markdown 片段（无 kind）；粒度由调用方决定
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
  role?: 'title' | 'body'
  actor_id?: string | null
  /** @deprecated 仅 mock / 渲染拆段用 */
  kind?: BlockKind | null
  /** @deprecated 仅 mock / 渲染拆段用 */
  heading_level?: number | null
}

/** API 原始 block 形状（GET document / revision） */
export type ApiDocumentBlock = {
  block_id: string
  actor_id: string | null
  content: string
  position: number
  role?: 'title' | 'body'
}

/** 修订摘要（列表项；不含 blocks） */
export interface DocRevisionSummary {
  id: string
  document_id: string
  title: string
  change_summary: string | null
  /** 修订链上的上一版；不是文档树 parent */
  parent_id: string | null
  /** Legacy revisions may have no authenticated creator recorded. */
  creator_id?: string | null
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
export const DOCUMENT_KINDS = ['general', 'rfc', 'spec', 'plan', 'task'] as const
export type DocumentKind = typeof DOCUMENT_KINDS[number]
export type DocumentMetadataInput = { kind?: DocumentKind; requirement_id?: string | null }

/** 文档列表项 / 详情共用骨架 */
export interface Document {
  id: string
  kind: DocumentKind
  requirement_id: string | null
  /** Only populated by the server. Missing means the old projection cannot authorize a scoped write. */
  scope?: 'native' | 'requirement'
  scope_binding_id?: string | null
  /** 是否置顶；置顶文档优先显示。 */
  pin: boolean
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
  kind?: DocumentKind
  requirement_id?: string | null
  change_summary?: string | null
  /** 正文作者；正文非空时必传。 */
  actor_id?: string
  /** 未切分的完整 Markdown 正文，由服务端决定 block 边界。 */
  markdown?: string
}

// ---- 提案 / 争用 / 发布 ------------------------------------------------------

export type ProposalOperation = 'update' | 'insert' | 'delete' | 'move'

export interface DocumentProposal {
  id: string
  document_id: string
  actor_id: string
  base_revision_id: string
  block_id: string | null
  operation: ProposalOperation | 'title'
  before: string | null
  after: string | null
  after_block_id?: string | null
  before_after_block_id?: string | null
  anchors?: (string | null)[]
  gap_ordinal?: number
  computed_at: string
  captured_at: string | null
  published_revision_id: string | null
}

export type ReviewProposal = DocumentProposal & { conflicting_proposal_ids: string[] }
export type ProposalListResponse = {
  data: ReviewProposal[]
  meta: { current_revision_id: string }
}
export type ProposalCommitInput = {
  base_revision_id: string
  proposal_ids: string[]
  confirm_annotation_ids?: string[]
  change_summary?: string
}
export type ProposalCommitResponse = {
  data: DocRevision
  meta: { accepted_proposal_ids: string[] }
}
export const REVIEW_MAX_DOCUMENTS = 8

export type WorkingBlock = Pick<ApiDocumentBlock, 'block_id' | 'content'>
export type PendingChange = {
  id: string
  base_revision_id: string
  reason: string
  operation: DocumentProposal['operation']
  block_id: string | null
  before: string | null
  after: string | null
}
export type WorkingCopy = {
  id: string | null
  actor_id: string
  base_revision_id: string
  title: string
  version: number
  blocks: WorkingBlock[]
  pending: PendingChange[]
}

export type BlockOperation =
  | { op: 'update'; block_id: string; content: string }
  | { op: 'delete'; block_id: string }
  | { op: 'move_after'; block_id: string; after_block_id: string | null }
  | { op: 'insert_after'; block_id: string; after_block_id: string | null; content: string }

export type ContentUpdate = {
  base_revision_id: string
  working_copy_version?: number
  title?: string
  block_ops?: BlockOperation[]
  resolve_pending_ids?: string[]
}

export type ContentUpdateResult =
  | { outcome: 'published'; revision: DocRevision }
  | { outcome: 'working_copy_saved'; working_copy: WorkingCopy }

/** 列表筛选：可选按生命周期 status、类型 kind、需求关联 requirementId 过滤 */
export type DocumentListFilter = {
  /** 缺省 = 不过滤 */
  status?: DocumentLifecycleStatus
  kind?: DocumentKind
  /** 缺省只列公共文档；all 包含需求文档；UUID 只列该需求的直接文档。 */
  requirementId?: string
}

// ---- 兼容旧阅读器 mock 的版本 / diff 类型（T9.3） ---------------------------

export type DocumentStatus = 'draft' | 'in_review' | 'baselined'

/** @deprecated 真实 API 用 Document；mock 阅读器仍引用 */
export interface DocSummary {
  id: string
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
  actor_kind: 'agent' | 'human' | null
  actor_avatar_url?: string | null
  actor_name: string
  /** API 字段 content */
  content: string
  /** 兼容旧 UI 的别名 = content */
  body: string
  position: number
  inserted_at: string
  updated_at: string
}

export type AnnotationSelection = { start: number; end: number }
export type AnnotationTarget =
  | { revision_id: string; block_id?: string; selection?: AnnotationSelection }
  | { proposal_id: string; side?: 'before' | 'after'; selection?: AnnotationSelection }

type AnnotationVersion = {
  revision_id?: string | null
  proposal_id?: string | null
  side?: 'before' | 'after' | null
  selection?: AnnotationSelection | null
}

export interface Annotation extends AnnotationVersion {
  id: string
  document_id: string
  actor_id: string
  actor_kind: 'agent' | 'human' | null
  actor_avatar_url?: string | null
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
  target?: AnnotationTarget
  actor_id?: string
}

export type AnnotationReplyInput = {
  body: string
  actor_id?: string
}

/** API 原始 summary / detail（归一前） */
export type ApiAnnotation = AnnotationVersion & {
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
  const role =
    rec.role === 'title' || rec.role === 'body' ? rec.role : undefined
  const kind =
    typeof rec.kind === 'string' ? (rec.kind as DocBlock['kind']) : undefined
  const heading_level =
    typeof rec.heading_level === 'number' || rec.heading_level === null
      ? (rec.heading_level as number | null)
      : undefined
  return { id, content, position, role, actor_id, kind, heading_level }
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

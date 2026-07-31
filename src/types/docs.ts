/**
 * 文档域类型。
 *
 * 列表 / 详情 / 修订与当前后端实现对齐：
 * - 文档是顶层资源（project_id 可空）
 * - 标题与正文在 latest_revision 上
 * - revision.parent_id 是修订链（上一版），不是文档树父节点
 *
 * 批注 / diff 类型仍按 design 预留；对应 API 未就绪前由 mock 或前端计算驱动。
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
 * block 内容约定（content 即该 block 的 Markdown 源）：
 * - heading：纯文本，层级在 heading_level
 * - paragraph：行内 Markdown
 * - list：每行一个列表项（`- ` / `1. `）
 * - code：带语言标记的围栏块（```lang … ```）
 * - table：Markdown 管道表格
 * - quote：每行以 `> ` 开头
 * - image：JSON 字符串 `{attachment_id, alt}`（alt 必填）
 */
export interface DocBlock {
  id: string
  kind: BlockKind
  content: string
  heading_level: number | null
  /** fractional index 序键；不得拿 id 当排序依据 */
  position: string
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

/** 文档列表项 / 详情共用骨架 */
export interface Document {
  id: string
  project_id: string | null
  archived_at: string | null
  inserted_at: string | null
  updated_at: string | null
  latest_revision: DocRevisionSummary | DocRevision
}

export interface DocumentDetail extends Document {
  latest_revision: DocRevision
}

export type DocumentCreateInput = {
  title: string
  /** 可空：未归属任何项目 */
  project_id?: string | null
}

/** 列表筛选：全部 / 某项目 / 未归属 */
export type DocumentListFilter =
  | { scope: 'all' }
  | { scope: 'project'; projectId: string }
  | { scope: 'unassigned' }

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
  kind: BlockKind
  heading_level: number | null
  before: string | null
  after: string | null
  from_index: number | null
  to_index: number | null
}

export interface DocDiff {
  from: number
  to: number
  changes: BlockChange[]
}

// ---- 批注（design/02 §5、04 §2；T9.4，API 未就绪前 mock） -------------------

export type AnnotationStatus =
  | 'open'
  | 'addressed'
  | 'resolved'
  | 'obsolete'
  | 'swept'

export type AnnotationKind = 'agree' | 'comment' | 'disagree' | 'remove'

export interface AnnotationAnchor {
  block_id: string
  anchor_quote: string
  selected_text: string | null
  position: number
  stale: boolean
}

export interface AnnotationReply {
  id: string
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  body: string
  inserted_at: string
}

export interface Annotation {
  id: string
  document_id: string
  review_round_id: string | null
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  anchor_version: number
  kind: AnnotationKind
  body: string
  status: AnnotationStatus
  addressed_note: string | null
  addressed_in_version: number | null
  resolved_at: string | null
  anchors: AnnotationAnchor[]
  replies: AnnotationReply[]
  inserted_at: string
}

export type AnnotationAnchorInput = {
  block_id: string
  selected_text?: string | null
}

export type AnnotationCreateInput = {
  body: string
  kind?: AnnotationKind
  anchors: AnnotationAnchorInput[]
  review_round_id?: string | null
}

export type AnnotationReplyInput = {
  body: string
}

// ---- 展示辅助 ----------------------------------------------------------------

export function documentTitle(doc: Document): string {
  return doc.latest_revision?.title?.trim() || doc.id
}

export function documentBlocks(doc: DocumentDetail): DocBlock[] {
  return doc.latest_revision?.blocks ?? []
}

export function isDocumentArchived(doc: Document): boolean {
  return doc.archived_at != null
}

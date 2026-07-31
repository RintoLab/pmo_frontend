/**
 * 文档域类型。字段与 pmo_doc design/02 §4、03、08 §3 对齐。
 * 后端文档 API 就绪后这些类型不变，只换数据来源。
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
 * - image：JSON 字符串 `{attachment_id, alt}`（alt 必填，见 03 §1）
 */
export interface DocBlock {
  id: string
  kind: BlockKind
  content: string
  heading_level: number | null
  /** fractional index 序键；不得拿 id 当排序依据（Q17） */
  position: string
}

export type DocumentStatus = 'draft' | 'in_review' | 'baselined'

export interface DocSummary {
  id: string
  project_id: string
  parent_id: string | null
  title: string
  slug: string
  position: string
  status: DocumentStatus
  tags: string[]
  /** 最新版本号；null 表示刚建还没有任何内容 */
  current_version: number | null
  /** 最近一次定稿的版本号；只能前移 */
  baseline_version: number | null
  archived_at: string | null
  inserted_at: string | null
  updated_at: string | null
}

export interface DocDetail extends DocSummary {
  /** 当前版本正文（物化快照，非回放） */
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
  /** 该版本回放出的完整 block 集合（含已删 block 在其存活版本的内容） */
  blocks: DocBlock[]
}

/** 五种块级变化，见 design/03 §5 */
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
  /** from 版本内容；added 时为 null */
  before: string | null
  /** to 版本内容；removed 时为 null */
  after: string | null
  /** 在 from 版本中的序号（0 起）；added 时为 null */
  from_index: number | null
  /** 在 to 版本中的序号（0 起）；removed 时为 null */
  to_index: number | null
}

export interface DocDiff {
  from: number
  to: number
  changes: BlockChange[]
}

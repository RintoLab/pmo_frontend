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

// ---- 批注（design/02 §5、04 §2；T9.4） -------------------------------------

/** 批注状态机，见 design/04 §2 */
export type AnnotationStatus =
  | 'open'
  | 'addressed'
  | 'resolved'
  | 'obsolete'
  | 'swept'

/**
 * 划选动作意图（前端先行；后端字段就绪后对齐）。
 * - agree / remove：偏「仅标注」
 * - comment / disagree：偏「要沟通的批注」
 */
export type AnnotationKind = 'agree' | 'comment' | 'disagree' | 'remove'

/**
 * 锚点 0..N。记的是 block 集合，不是「从 A 到 B」的范围
 *（block 重排后范围锚点会圈进无关内容）。
 *
 * 两层语义（前端展示与将来喂 AI 共用）：
 * - `anchor_quote`：整段快照 → **上下文背景**（发给 AI 的段落全文；UI 不主推）
 * - `selected_text`：划选重点 → **批注焦点**（侧栏摘录 + 正文马克笔高亮）
 */
export interface AnnotationAnchor {
  block_id: string
  /** 提出时该 block 全文快照（上下文；UI 默认折叠） */
  anchor_quote: string
  /**
   * 该 block 内被划选的重点文本。
   * - 非空：批注焦点，正文高亮这段字
   * - null：锚定整段（文档级批注则 anchors 为空数组）
   */
  selected_text: string | null
  /** 在这条批注里的序号，保证展示顺序稳定 */
  position: number
  /**
   * 派生字段：当前版本里该 block 是否仍存在。
   * 部分失效时仍有效的批注靠它标记被删段落，用 anchor_quote 展示原文。
   */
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
  /** 在哪一轮评审中提出的；nil = 平时随手提的 */
  review_round_id: string | null
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  /** 提出时文档的版本号（前端展示用；后端对应 anchor_version_id） */
  anchor_version: number
  /** 划选意图：赞同 / 写批注 / 不赞同 / 建议删除 */
  kind: AnnotationKind
  body: string
  status: AnnotationStatus
  addressed_note: string | null
  /** AI 在哪个版本处理的 */
  addressed_in_version: number | null
  resolved_at: string | null
  anchors: AnnotationAnchor[]
  replies: AnnotationReply[]
  inserted_at: string
}

/** 创建时每个锚点：block + 可选划选焦点 */
export type AnnotationAnchorInput = {
  block_id: string
  /** 该 block 内划选的文本；null/空 = 锚定整段 */
  selected_text?: string | null
}

export type AnnotationCreateInput = {
  body: string
  kind?: AnnotationKind
  /** 0 = 文档级；1/N = 锚定这些 block（可带各自划选焦点） */
  anchors: AnnotationAnchorInput[]
  /** 可选：挂到当前 open 轮次 */
  review_round_id?: string | null
}

export type AnnotationReplyInput = {
  body: string
}

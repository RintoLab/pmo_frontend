/** @deprecated 批注已接真实 API。 */
// @ts-nocheck
/**
 * 批注域 mock 数据层（T9.4）。
 *
 * 覆盖 design/02 §5 / 04 §2 的关键场景：
 * - 0 / 1 / N 锚点
 * - open / addressed / resolved / obsolete / swept
 * - 部分锚点失效（被删 block 用 anchor_quote 展示）
 * - 回复、addressed_note、已关闭轮次
 *
 * 端点就绪后只换 src/api/annotations.ts，页面不动。
 */
import type {
  Annotation,
  AnnotationCreateInput,
  AnnotationReply,
  AnnotationReplyInput,
  DocBlock,
} from '@/types/docs'
import { mockGetDocument } from '@/api/mock/documents'

// 与 documents.ts 中的 id 对齐
const DOC_ID = '01JYB0DOC0000000000000D1'
const EMPTY_DOC_ID = '01JYB0DOC0000000000000D2'

const B = {
  title: '01JYB0A0000000000000000T1T',
  intro: '01JYB0A0000000000000000P1P',
  hTopo: '01JYB0A0000000000000000H2H',
  pTopo: '01JYB0A0000000000000000P2P', // v4 已删 → 用于 obsolete / 部分失效
  compList: '01JYB0A0000000000000000L1L',
  code: '01JYB1C0000000000000000C1C',
  hModel: '01JYB1C0000000000000000H3H',
  pModel: '01JYB1C0000000000000000P3P',
  table: '01JYB2E0000000000000000TB1',
  quote: '01JYB3G0000000000000000Q1Q',
} as const

const HUMAN = {
  id: '01JYB0ACT0000000000HUMAN1',
  kind: 'human' as const,
  name: '我',
}

const AI = {
  id: '01JYB0ACT00000000000AI1',
  kind: 'ai' as const,
  name: '架构师',
}

/** 已关闭的评审轮次（折叠策略用） */
export const MOCK_CLOSED_ROUND_IDS = new Set(['01JYB0RND0000000000000R1'])

const OPEN_ROUND_ID = '01JYB0RND0000000000000R2'
const CLOSED_ROUND_ID = '01JYB0RND0000000000000R1'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function nowIso(): string {
  return new Date().toISOString()
}

function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase()
  return `01MOCK${prefix}${rand}`.padEnd(26, '0').slice(0, 26)
}

/** 内存态；写操作会改它 */
let store: Annotation[] = [
  {
    id: '01JYB0ANN0000000000000A01',
    document_id: DOC_ID,
    review_round_id: OPEN_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 5,
    kind: 'comment',
    body: '开篇第二句有点绕，「通过批注迭代与定稿审批达成共识」可以拆成两句。',
    status: 'open',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [
      {
        block_id: B.intro,
        anchor_quote:
          '本文档描述 PMO 系统的整体架构。系统以**文档**为中心，人与 AI 通过对话产出文档，通过批注迭代与定稿审批达成共识，定稿后分解为任务执行。',
        // 划选焦点：只标出有问题的那半句；整段仍作上下文
        selected_text: '通过批注迭代与定稿审批达成共识',
        position: 0,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-07-30T07:10:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A02',
    document_id: DOC_ID,
    review_round_id: OPEN_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 5,
    kind: 'disagree',
    body: '「数据模型」这一节和后面的实体表有重叠，建议表只留约束、正文只讲概念边界。',
    status: 'open',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [
      {
        block_id: B.hModel,
        anchor_quote: '数据模型与存储',
        selected_text: '数据模型与存储',
        position: 0,
        stale: false,
      },
      {
        block_id: B.pModel,
        anchor_quote: '核心实体包括项目、文档、版本、block 与批注。block 是文档正文的最小单位。',
        selected_text: 'block 是文档正文的最小单位',
        position: 1,
        stale: false,
      },
      {
        block_id: B.table,
        anchor_quote:
          '| 实体 | 说明 | 关键约束 |\n| --- | --- | --- |\n| documents | 文档树节点 | 不可删除，只能归档 |\n| blocks | block 身份注册表 | 不存内容 |\n| block_revisions | 按版本存内容与 op | (block_id, version_id) 唯一 |',
        selected_text: '关键约束',
        position: 2,
        stale: false,
      },
    ],
    replies: [
      {
        id: '01JYB0RPL0000000000000P01',
        actor_id: AI.id,
        actor_kind: AI.kind,
        actor_name: AI.name,
        body: '收到。我准备把正文缩成两句边界说明，表头改成「实体 / 职责 / 不变量」。先等你确认方向。',
        inserted_at: '2026-07-30T07:25:00Z',
      },
    ],
    inserted_at: '2026-07-30T07:18:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A03',
    document_id: DOC_ID,
    review_round_id: null,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 5,
    kind: 'agree',
    body: '整体方向对，但还缺「人机职责边界」的总述——现在只散落在引用块里。',
    status: 'open',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [], // 零锚点 = 文档级
    replies: [],
    inserted_at: '2026-07-30T08:00:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A04',
    document_id: DOC_ID,
    review_round_id: OPEN_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 4,
    kind: 'remove',
    body: 'Repo 示例可以再补一行 `config :pmo, Pmo.Repo, …` 的关键配置，不然新人不知道要改哪。',
    status: 'addressed',
    addressed_note: '已在代码块下追加配置说明段落（本 mock 只改状态，未真改正文）。',
    addressed_in_version: 5,
    resolved_at: null,
    anchors: [
      {
        block_id: B.code,
        anchor_quote:
          '```elixir\ndefmodule Pmo.Repo do\n  use Ecto.Repo,\n    otp_app: :pmo,\n    adapter: Ecto.Adapters.Postgres\nend\n```',
        selected_text: 'otp_app: :pmo',
        position: 0,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-07-29T10:00:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A05',
    document_id: DOC_ID,
    review_round_id: CLOSED_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 3,
    kind: 'comment',
    body: '上一轮：组件清单放在拓扑后面更顺。',
    status: 'resolved',
    addressed_note: '已调整顺序。',
    addressed_in_version: 3,
    resolved_at: '2026-07-29T04:10:00Z',
    anchors: [
      {
        block_id: B.compList,
        anchor_quote: '- Phoenix API 服务\n- PostgreSQL 数据库\n- Web 前端',
        selected_text: 'Web 前端',
        position: 0,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-07-29T03:50:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A06',
    document_id: DOC_ID,
    review_round_id: null,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 3,
    kind: 'comment',
    body: '「总体拓扑」那段写得太短，至少要提 Channels 与 REST 的分工。',
    status: 'obsolete',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [
      {
        block_id: B.pTopo,
        anchor_quote: '服务端使用 Phoenix 提供 REST API 与 Channels，数据库为 PostgreSQL。',
        selected_text: 'REST API 与 Channels',
        position: 0,
        stale: true, // 整段被删
      },
    ],
    replies: [],
    inserted_at: '2026-07-29T03:55:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A07',
    document_id: DOC_ID,
    review_round_id: OPEN_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 3,
    kind: 'agree',
    body: '拓扑说明 + 组件清单要一起看：现在清单里有的，正文里没交代职责。',
    status: 'open',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [
      {
        block_id: B.pTopo,
        anchor_quote: '服务端使用 Phoenix 提供 REST API 与 Channels，数据库为 PostgreSQL。',
        selected_text: 'REST API 与 Channels',
        position: 0,
        stale: true, // 部分失效
      },
      {
        block_id: B.compList,
        anchor_quote:
          '- Phoenix API 服务（REST + Channels）\n- PostgreSQL 数据库\n- Oban 任务队列\n- pi Runner 进程池\n- Web 前端',
        selected_text: 'pi Runner 进程池',
        position: 1,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-07-29T04:00:00Z',
  },
  {
    id: '01JYB0ANN0000000000000A08',
    document_id: DOC_ID,
    review_round_id: CLOSED_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: 2,
    kind: 'comment',
    body: '标题「总体拓扑」在定稿前的过程意见，已随轮次翻篇。',
    status: 'swept',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [
      {
        block_id: B.hTopo,
        anchor_quote: '总体拓扑',
        selected_text: '总体拓扑',
        position: 0,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-07-28T08:00:00Z',
  },
]

function assertDoc(docId: string) {
  if (docId !== DOC_ID && docId !== EMPTY_DOC_ID) {
    throw new Error(`mock: 文档不存在 ${docId}`)
  }
}

function findAnn(id: string): Annotation {
  const ann = store.find((a) => a.id === id)
  if (!ann) throw new Error(`mock: 批注不存在 ${id}`)
  return ann
}

/** 按当前正文刷新 stale 标记（创建时用；读时也兜底一次） */
function refreshStale(ann: Annotation, liveBlockIds: Set<string>): Annotation {
  if (ann.anchors.length === 0) return ann
  return {
    ...ann,
    anchors: ann.anchors.map((a) => ({
      ...a,
      stale: !liveBlockIds.has(a.block_id),
    })),
  }
}

async function liveBlockIdSet(docId: string): Promise<Set<string>> {
  const doc = await mockGetDocument(docId)
  return new Set(doc.blocks.map((b) => b.id))
}

async function quoteForBlocks(
  docId: string,
  blockIds: string[],
): Promise<{ block_id: string; quote: string; stale: boolean }[]> {
  const doc = await mockGetDocument(docId)
  const byId = new Map<string, DocBlock>(doc.blocks.map((b) => [b.id, b]))
  return blockIds.map((block_id) => {
    const block = byId.get(block_id)
    return {
      block_id,
      quote: block?.content ?? '',
      stale: !block,
    }
  })
}

export async function mockListAnnotations(docId: string): Promise<Annotation[]> {
  // 真实文档 id 不在 mock 集合里：返回空，避免拖垮阅读页
  if (docId !== DOC_ID && docId !== EMPTY_DOC_ID) return []
  if (docId === EMPTY_DOC_ID) return []
  const live = await liveBlockIdSet(docId)
  return clone(store.filter((a) => a.document_id === docId).map((a) => refreshStale(a, live)))
}

export async function mockCreateAnnotation(
  docId: string,
  input: AnnotationCreateInput,
): Promise<Annotation> {
  assertDoc(docId)
  const kind = input.kind ?? 'comment'
  let body = input.body.trim()
  if (!body) {
    if (kind === 'comment') throw new Error('mock: body 不能为空')
    body = kind // 占位；UI 用 kind 展示
  }

  const doc = await mockGetDocument(docId)
  if (doc.current_version === null) throw new Error('mock: 空文档不能批注')

  const anchorInputs = input.anchors ?? []
  const quotes = await quoteForBlocks(
    docId,
    anchorInputs.map((a) => a.block_id),
  )
  // 创建时不允许全部 stale（锚了已删 block）
  if (anchorInputs.length > 0 && quotes.every((q) => q.stale)) {
    throw new Error('mock: 锚点 block 均不存在')
  }

  const selectedByBlock = new Map(
    anchorInputs.map((a) => [
      a.block_id,
      a.selected_text?.replace(/\s+/g, ' ').trim() || null,
    ]),
  )

  const ann: Annotation = {
    id: newId('ANN'),
    document_id: docId,
    review_round_id: input.review_round_id ?? OPEN_ROUND_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    anchor_version: doc.current_version,
    kind: input.kind ?? 'comment',
    body,
    status: 'open',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: quotes.map((q, i) => ({
      block_id: q.block_id,
      anchor_quote: q.quote,
      selected_text: selectedByBlock.get(q.block_id) ?? null,
      position: i,
      stale: q.stale,
    })),
    replies: [],
    inserted_at: nowIso(),
  }
  store = [ann, ...store]
  return clone(ann)
}

export async function mockReplyAnnotation(
  annotationId: string,
  input: AnnotationReplyInput,
): Promise<AnnotationReply> {
  const ann = findAnn(annotationId)
  const body = input.body.trim()
  if (!body) throw new Error('mock: body 不能为空')
  const reply: AnnotationReply = {
    id: newId('RPL'),
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    body,
    inserted_at: nowIso(),
  }
  ann.replies = [...ann.replies, reply]
  return clone(reply)
}

/** 删除某条批注下的单条回复 */
export async function mockDeleteAnnotationReply(
  annotationId: string,
  replyId: string,
): Promise<void> {
  const ann = findAnn(annotationId)
  const next = ann.replies.filter((r) => r.id !== replyId)
  if (next.length === ann.replies.length) {
    throw new Error(`mock: 回复不存在 ${replyId}`)
  }
  ann.replies = next
}

export async function mockResolveAnnotation(annotationId: string): Promise<Annotation> {
  const ann = findAnn(annotationId)
  if (ann.status !== 'addressed') {
    throw new Error('mock: 只能确认 addressed 状态的批注')
  }
  ann.status = 'resolved'
  ann.resolved_at = nowIso()
  return clone(ann)
}

export async function mockRejectAnnotation(annotationId: string): Promise<Annotation> {
  const ann = findAnn(annotationId)
  if (ann.status !== 'addressed') {
    throw new Error('mock: 只能驳回 addressed 状态的批注')
  }
  // 驳回回 open；addressed_note 保留在历史里
  ann.status = 'open'
  ann.resolved_at = null
  return clone(ann)
}

export async function mockDeleteAnnotation(annotationId: string): Promise<void> {
  const idx = store.findIndex((a) => a.id === annotationId)
  if (idx < 0) throw new Error(`mock: 批注不存在 ${annotationId}`)
  store = store.filter((a) => a.id !== annotationId)
}

/** 测试用：重置内存态 */
export function __resetMockAnnotations(next?: Annotation[]) {
  if (next) {
    store = clone(next)
    return
  }
  // 重新加载模块级初始值较麻烦；测试里按需覆盖
  store = store.map((a) => clone(a))
}

/** @deprecated 批注体验页使用的本地内存实现；真实文档走 REST API。 */
import { mockGetDocument } from '@/api/mock/documents'
import type {
  Annotation,
  AnnotationCreateInput,
  AnnotationKind,
  AnnotationReply,
  AnnotationReplyInput,
  DocBlock,
} from '@/types/docs'
import type { Job } from '@/types/jobs'

const DOC_ID = '01JYB0DOC0000000000000D1'
const EMPTY_DOC_ID = '01JYB0DOC0000000000000D2'

const B = {
  intro: '01JYB0A0000000000000000P1P',
  hTopo: '01JYB0A0000000000000000H2H',
  pTopo: '01JYB0A0000000000000000P2P',
  compList: '01JYB0A0000000000000000L1L',
  code: '01JYB1C0000000000000000C1C',
  hModel: '01JYB1C0000000000000000H3H',
  pModel: '01JYB1C0000000000000000P3P',
  table: '01JYB2E0000000000000000TB1',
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

function makeReply(
  annotationId: string,
  id: string,
  content: string,
  insertedAt: string,
  position: number,
  actor: { id: string; kind: 'ai' | 'human'; name: string } = AI,
): AnnotationReply {
  return {
    id,
    annotation_id: annotationId,
    actor_id: actor.id,
    actor_kind: actor.kind,
    actor_name: actor.name,
    content,
    body: content,
    position,
    inserted_at: insertedAt,
    updated_at: insertedAt,
  }
}

type Seed = {
  id: string
  body: string
  insertedAt: string
  kind?: AnnotationKind
  anchors?: Annotation['anchors']
  replies?: AnnotationReply[]
  confirmedAt?: string | null
  revisionId?: string | null
}

function makeAnnotation(seed: Seed): Annotation {
  const anchors = seed.anchors ?? []
  const first = anchors[0]
  return {
    id: seed.id,
    document_id: DOC_ID,
    actor_id: HUMAN.id,
    actor_kind: HUMAN.kind,
    actor_name: HUMAN.name,
    block_id: first?.block_id ?? null,
    block_text: first?.anchor_quote ?? null,
    selected_text: first?.selected_text ?? null,
    content: seed.body,
    body: seed.body,
    confirmed_at: seed.confirmedAt ?? null,
    confirmed_by_revision_id: seed.revisionId ?? null,
    anchors,
    replies: seed.replies ?? [],
    inserted_at: seed.insertedAt,
    updated_at: seed.insertedAt,
    kind: seed.kind ?? 'comment',
  }
}

function initialStore(): Annotation[] {
  const a02 = '01JYB0ANN0000000000000A02'
  const a04 = '01JYB0ANN0000000000000A04'
  return [
    makeAnnotation({
      id: '01JYB0ANN0000000000000A01',
      body: '开篇第二句有点绕，「通过批注迭代与定稿审批达成共识」可以拆成两句。',
      insertedAt: '2026-07-30T07:10:00Z',
      anchors: [
        {
          block_id: B.intro,
          anchor_quote:
            '本文档描述 PMO 系统的整体架构。系统以**文档**为中心，人与 AI 通过对话产出文档，通过批注迭代与定稿审批达成共识，定稿后分解为任务执行。',
          selected_text: '通过批注迭代与定稿审批达成共识',
          position: 0,
          stale: false,
        },
      ],
    }),
    makeAnnotation({
      id: a02,
      body: '「数据模型」这一节和后面的实体表有重叠，建议表只留约束、正文只讲概念边界。',
      insertedAt: '2026-07-30T07:18:00Z',
      kind: 'disagree',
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
          anchor_quote: '| 实体 | 说明 | 关键约束 |',
          selected_text: '关键约束',
          position: 2,
          stale: false,
        },
      ],
      replies: [
        makeReply(
          a02,
          '01JYB0RPL0000000000000P01',
          '收到。我会结合整篇文档检查概念边界，再给出意见。',
          '2026-07-30T07:25:00Z',
          1,
        ),
      ],
    }),
    makeAnnotation({
      id: '01JYB0ANN0000000000000A03',
      body: '整体方向对，但还缺「人机职责边界」的总述——现在只散落在引用块里。',
      insertedAt: '2026-07-30T08:00:00Z',
      kind: 'agree',
    }),
    makeAnnotation({
      id: a04,
      body: 'Repo 示例可以再补一行 `config :pmo, Pmo.Repo, …` 的关键配置，不然新人不知道要改哪。',
      insertedAt: '2026-07-29T10:00:00Z',
      kind: 'remove',
      anchors: [
        {
          block_id: B.code,
          anchor_quote: '```elixir\ndefmodule Pmo.Repo do\n  use Ecto.Repo\nend\n```',
          selected_text: 'use Ecto.Repo',
          position: 0,
          stale: false,
        },
      ],
      replies: [
        makeReply(
          a04,
          '01JYB0RPL0000000000000P04',
          '补充配置说明会更完整；建议同时解释 otp_app 的来源。',
          '2026-07-29T10:08:00Z',
          1,
        ),
      ],
    }),
    makeAnnotation({
      id: '01JYB0ANN0000000000000A05',
      body: '上一轮：组件清单放在拓扑后面更顺。',
      insertedAt: '2026-07-29T03:50:00Z',
      confirmedAt: '2026-07-29T04:10:00Z',
      revisionId: '01JYB0REV00000000000000003',
      anchors: [
        {
          block_id: B.compList,
          anchor_quote: '- Phoenix API 服务\n- PostgreSQL 数据库\n- Web 前端',
          selected_text: 'Web 前端',
          position: 0,
          stale: false,
        },
      ],
    }),
    makeAnnotation({
      id: '01JYB0ANN0000000000000A06',
      body: '「总体拓扑」那段写得太短，至少要提 Channels 与 REST 的分工。',
      insertedAt: '2026-07-29T03:55:00Z',
      anchors: [
        {
          block_id: B.pTopo,
          anchor_quote: '服务端使用 Phoenix 提供 REST API 与 Channels，数据库为 PostgreSQL。',
          selected_text: 'REST API 与 Channels',
          position: 0,
          stale: true,
        },
      ],
    }),
    makeAnnotation({
      id: '01JYB0ANN0000000000000A07',
      body: '拓扑说明 + 组件清单要一起看：现在清单里有的，正文里没交代职责。',
      insertedAt: '2026-07-29T04:00:00Z',
      kind: 'agree',
      anchors: [
        {
          block_id: B.pTopo,
          anchor_quote: '服务端使用 Phoenix 提供 REST API 与 Channels，数据库为 PostgreSQL。',
          selected_text: 'REST API 与 Channels',
          position: 0,
          stale: true,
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
    }),
    makeAnnotation({
      id: '01JYB0ANN0000000000000A08',
      body: '标题「总体拓扑」的上一轮意见已经了结。',
      insertedAt: '2026-07-28T08:00:00Z',
      confirmedAt: '2026-07-28T09:00:00Z',
      anchors: [
        {
          block_id: B.hTopo,
          anchor_quote: '总体拓扑',
          selected_text: '总体拓扑',
          position: 0,
          stale: false,
        },
      ],
    }),
  ]
}

let store: Annotation[] = initialStore()
let jobSequence = 4200

function assertDoc(docId: string) {
  if (docId !== DOC_ID && docId !== EMPTY_DOC_ID) {
    throw new Error(`mock: 文档不存在 ${docId}`)
  }
}

function findAnn(id: string): Annotation {
  const annotation = store.find((item) => item.id === id)
  if (!annotation) throw new Error(`mock: 批注不存在 ${id}`)
  return annotation
}

function refreshStale(
  annotation: Annotation,
  liveBlockIds: Set<string>,
): Annotation {
  if (annotation.anchors.length === 0) return annotation
  return {
    ...annotation,
    anchors: annotation.anchors.map((anchor) => ({
      ...anchor,
      stale: !liveBlockIds.has(anchor.block_id),
    })),
  }
}

async function liveBlockIdSet(docId: string): Promise<Set<string>> {
  const doc = await mockGetDocument(docId)
  return new Set(doc.blocks.map((block) => block.id))
}

async function quoteForBlocks(
  docId: string,
  blockIds: string[],
): Promise<{ block_id: string; quote: string; stale: boolean }[]> {
  const doc = await mockGetDocument(docId)
  const byId = new Map<string, DocBlock>(doc.blocks.map((block) => [block.id, block]))
  return blockIds.map((block_id) => {
    const block = byId.get(block_id)
    return { block_id, quote: block?.content ?? '', stale: !block }
  })
}

export async function mockListAnnotations(
  docId: string,
  filter: { confirmed?: boolean; block_id?: string } = {},
): Promise<Annotation[]> {
  if (docId !== DOC_ID && docId !== EMPTY_DOC_ID) return []
  if (docId === EMPTY_DOC_ID) return []
  const live = await liveBlockIdSet(docId)
  const rows = store
    .filter((item) => item.document_id === docId)
    .filter((item) =>
      filter.confirmed === undefined
        ? true
        : (item.confirmed_at !== null) === filter.confirmed,
    )
    .filter((item) => {
      if (filter.block_id === undefined) return true
      if (filter.block_id === 'none') return item.block_id === null
      return item.block_id === filter.block_id
    })
    .map((item) => refreshStale(item, live))
  return clone(rows)
}

export async function mockCreateAnnotation(
  docId: string,
  input: AnnotationCreateInput,
): Promise<Annotation> {
  assertDoc(docId)
  const kind = input.kind ?? 'comment'
  let content = input.body.trim()
  if (!content) {
    if (kind !== 'comment') content = kind
    else if (!input.anchors.some((anchor) => anchor.selected_text?.trim())) {
      throw new Error('mock: body 不能为空')
    }
  }

  const doc = await mockGetDocument(docId)
  if (doc.current_version === null) throw new Error('mock: 空文档不能批注')

  const anchorInputs = input.anchors ?? []
  const quotes = await quoteForBlocks(
    docId,
    anchorInputs.map((anchor) => anchor.block_id),
  )
  if (anchorInputs.length > 0 && quotes.every((quote) => quote.stale)) {
    throw new Error('mock: 锚点 block 均不存在')
  }

  const selectedByBlock = new Map(
    anchorInputs.map((anchor) => [
      anchor.block_id,
      anchor.selected_text?.replace(/\s+/g, ' ').trim() || null,
    ]),
  )
  const insertedAt = nowIso()
  const created = makeAnnotation({
    id: newId('ANN'),
    body: content,
    insertedAt,
    kind,
    anchors: quotes.map((quote, index) => ({
      block_id: quote.block_id,
      anchor_quote: quote.quote,
      selected_text: selectedByBlock.get(quote.block_id) ?? null,
      position: index,
      stale: quote.stale,
    })),
  })
  store = [created, ...store]
  return clone(created)
}

export async function mockReplyAnnotation(
  annotationId: string,
  input: AnnotationReplyInput,
): Promise<AnnotationReply> {
  const annotation = findAnn(annotationId)
  const content = input.body.trim()
  if (!content) throw new Error('mock: body 不能为空')
  const position = Math.max(0, ...annotation.replies.map((reply) => reply.position)) + 1
  const reply = makeReply(
    annotation.id,
    newId('RPL'),
    content,
    nowIso(),
    position,
    HUMAN,
  )
  annotation.replies = [...annotation.replies, reply]
  annotation.updated_at = reply.updated_at
  return clone(reply)
}

export async function mockDeleteAnnotationReply(
  annotationId: string,
  replyId: string,
): Promise<void> {
  const annotation = findAnn(annotationId)
  const next = annotation.replies.filter((reply) => reply.id !== replyId)
  if (next.length === annotation.replies.length) {
    throw new Error(`mock: 回复不存在 ${replyId}`)
  }
  annotation.replies = next
  annotation.updated_at = nowIso()
}

export async function mockConfirmAnnotation(
  annotationId: string,
  revisionId: string | null = null,
): Promise<Annotation> {
  const annotation = findAnn(annotationId)
  annotation.confirmed_at ??= nowIso()
  if (revisionId !== null) annotation.confirmed_by_revision_id = revisionId
  annotation.updated_at = nowIso()
  return clone(annotation)
}

export async function mockUnconfirmAnnotation(annotationId: string): Promise<void> {
  const annotation = findAnn(annotationId)
  annotation.confirmed_at = null
  annotation.confirmed_by_revision_id = null
  annotation.updated_at = nowIso()
}

export async function mockRequestAnnotationReply(
  annotationId: string,
): Promise<Job> {
  const annotation = findAnn(annotationId)
  const position = Math.max(0, ...annotation.replies.map((reply) => reply.position)) + 1
  const insertedAt = nowIso()
  const reply = makeReply(
    annotation.id,
    newId('RPL'),
    '这是示例 AI 追评。我结合批注锚点和整篇文档后，建议先明确这一处与上下文的关系，再决定是否修改。',
    insertedAt,
    position,
  )
  annotation.replies = [...annotation.replies, reply]
  annotation.updated_at = insertedAt
  jobSequence += 1
  return {
    id: jobSequence,
    worker: 'RintoPMO.Annotations.ReplyWorker',
    status: 'succeeded',
    error: null,
    inserted_at: insertedAt,
  }
}

export async function mockDeleteAnnotation(annotationId: string): Promise<void> {
  const before = store.length
  store = store.filter((item) => item.id !== annotationId)
  if (store.length === before) throw new Error(`mock: 批注不存在 ${annotationId}`)
}

/** 测试用：恢复初始内存态，或注入指定数据。 */
export function __resetMockAnnotations(next?: Annotation[]) {
  store = next ? clone(next) : initialStore()
  jobSequence = 4200
}

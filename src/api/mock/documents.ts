/**
 * 文档域 mock 数据层。
 *
 * 后端文档 API（design/08 §3）就绪前，由它驱动 T9.3 阅读/diff 与 T9.4 批注。
 * mock 的 diff 由 src/lib/docDiff.ts 按 design/03 §5 的算法实时计算，
 * 与将来服务端产出结构一致。
 *
 * 切换真实 API 时只需改 src/api/documents.ts 里的实现，页面代码不动。
 */
import { computeDocDiff } from '@/lib/docDiff'
import type {
  DocBlock,
  DocDetail,
  DocDiff,
  DocRevision,
  DocRevisionSummary,
  DocSummary,
  DocVersion,
  DocVersionDetail,
  DocumentDetail,
} from '@/types/docs'

// ---- block id（ULID 形态，仅示例） ----------------------------------------

const B = {
  title: '01JYB0A0000000000000000T1T',
  intro: '01JYB0A0000000000000000P1P',
  hTopo: '01JYB0A0000000000000000H2H',
  pTopo: '01JYB0A0000000000000000P2P',
  compList: '01JYB0A0000000000000000L1L',
  code: '01JYB1C0000000000000000C1C',
  topoFlow: '01JYB4MM000000000000000MM1',
  hModel: '01JYB1C0000000000000000H3H',
  pModel: '01JYB1C0000000000000000P3P',
  table: '01JYB2E0000000000000000TB1',
  quote: '01JYB3G0000000000000000Q1Q',
  image: '01JYB4H0000000000000000IM1',
} as const

// ---- 各版本正文快照（position 为 fractional index 序键） -------------------

const v1: DocBlock[] = [
  {
    id: B.title,
    kind: 'heading',
    heading_level: 1,
    content: 'PMO 系统架构设计',
    position: 'a0',
  },
  {
    id: B.intro,
    kind: 'paragraph',
    heading_level: null,
    content:
      '本文档描述 PMO 系统的整体架构。系统以文档为中心，人与 AI 通过对话产出文档，通过批注迭代达成共识。',
    position: 'a1',
  },
  {
    id: B.hTopo,
    kind: 'heading',
    heading_level: 2,
    content: '总体拓扑',
    position: 'a2',
  },
  {
    id: B.pTopo,
    kind: 'paragraph',
    heading_level: null,
    content: '服务端使用 Phoenix 提供 REST API 与 Channels，数据库为 PostgreSQL。',
    position: 'a3',
  },
  {
    id: B.compList,
    kind: 'list',
    heading_level: null,
    content: '- Phoenix API 服务\n- PostgreSQL 数据库\n- Web 前端',
    position: 'a4',
  },
]

const v2: DocBlock[] = [
  { ...v1[0] },
  {
    ...v1[1],
    content:
      '本文档描述 PMO 系统的整体架构。系统以**文档**为中心，人与 AI 通过对话产出文档，通过批注迭代与定稿审批达成共识，定稿后分解为任务执行。',
  },
  { ...v1[2] },
  { ...v1[3] },
  {
    id: B.code,
    kind: 'code',
    heading_level: null,
    content:
      '```elixir\ndefmodule Pmo.Repo do\n  use Ecto.Repo,\n    otp_app: :pmo,\n    adapter: Ecto.Adapters.Postgres\nend\n```',
    position: 'a3V',
  },
  {
    id: B.hModel,
    kind: 'heading',
    heading_level: 2,
    content: '数据模型',
    position: 'a3V1',
  },
  {
    id: B.pModel,
    kind: 'paragraph',
    heading_level: null,
    content: '核心实体包括项目、文档、版本、block 与批注。block 是文档正文的最小单位。',
    position: 'a3V2',
  },
  { ...v1[4], position: 'a4' },
]

const v3: DocBlock[] = [
  v2[0],
  v2[1],
  v2[2],
  v2[3],
  v2[4],
  v2[5],
  v2[6],
  {
    id: B.table,
    kind: 'table',
    heading_level: null,
    content:
      '| 实体 | 说明 | 关键约束 |\n| --- | --- | --- |\n| documents | 文档树节点 | 不可删除，只能归档 |\n| blocks | block 身份注册表 | 不存内容 |\n| block_revisions | 按版本存内容与 op | (block_id, version_id) 唯一 |',
    position: 'a3V3',
  },
  { ...v2[7], position: 'a3w' }, // move：组件清单挪到数据模型之后
]

const v4: DocBlock[] = [
  v3[0],
  v3[1],
  v3[2],
  v3[4], // 保留 code；pTopo（v3[3]）在本版被删除
  { ...v3[5], content: '数据模型与存储' },
  v3[6],
  v3[7],
  {
    id: B.quote,
    kind: 'quote',
    heading_level: null,
    content:
      '> 文档只能由 AI 修改，人只能批注与审批。\n> 版本单向演化，没有分支与合并。',
    position: 'a3wV',
  },
  v3[8],
]

const v5: DocBlock[] = [
  v4[0],
  v4[1],
  v4[2],
  v4[3],
  {
    id: B.topoFlow,
    kind: 'code',
    heading_level: null,
    content:
      '```mermaid\nflowchart LR\n  web[Web 前端] -->|REST + Channels| api[Phoenix API]\n  cli[CLI] -->|REST| api\n  api --> db[(PostgreSQL)]\n  api --> queue[Oban 任务队列]\n  queue --> runner[pi Runner]\n```',
    position: 'a3V0',
  },
  v4[4],
  v4[5],
  v4[6],
  {
    id: B.image,
    kind: 'image',
    heading_level: null,
    content: JSON.stringify({
      attachment_id: '01JYB5ATT0000000000000A1',
      alt: '部署拓扑图：浏览器与 CLI 经 REST 访问 Phoenix API，下接 PostgreSQL 与 pi Runner',
    }),
    position: 'a3wU',
  },
  v4[7],
  {
    ...v4[8],
    content:
      '- Phoenix API 服务（REST + Channels）\n- PostgreSQL 数据库\n- Oban 任务队列\n- pi Runner 进程池\n- Web 前端',
  },
]

// ---- 文档与版本元信息 -------------------------------------------------------

/** 批注体验示例文档 id（与 annotations mock 对齐；不落库） */
export const DEMO_ANNOTATION_DOC_ID = '01JYB0DOC0000000000000D1'
const DOC_ID = DEMO_ANNOTATION_DOC_ID
const EMPTY_DOC_ID = '01JYB0DOC0000000000000D2'
const PROJECT_ID = '019fb3a5-cbeb-7996-8ac1-ba690e10d6ab' // pro 项目

export function isDemoAnnotationDoc(docId: string): boolean {
  return docId === DEMO_ANNOTATION_DOC_ID || docId === EMPTY_DOC_ID
}

const versionsByNumber: Record<number, DocBlock[]> = { 1: v1, 2: v2, 3: v3, 4: v4, 5: v5 }

const versionMeta: DocVersion[] = [
  {
    id: '01JYB0VER00000000000000V1',
    number: 1,
    summary: '初稿：总体拓扑与组件清单',
    actor_id: '01JYB0ACT00000000000AI1',
    actor_kind: 'ai',
    actor_name: '架构师',
    approved_at: null,
    inserted_at: '2026-07-28T02:30:00Z',
  },
  {
    id: '01JYB1VER00000000000000V2',
    number: 2,
    summary: '补充数据模型章节与 Repo 配置示例',
    actor_id: '01JYB0ACT00000000000AI1',
    actor_kind: 'ai',
    actor_name: '架构师',
    approved_at: null,
    inserted_at: '2026-07-28T07:12:00Z',
  },
  {
    id: '01JYB2VER00000000000000V3',
    number: 3,
    summary: '组件清单移到数据模型之后，补实体约束表',
    actor_id: '01JYB0ACT00000000000AI1',
    actor_kind: 'ai',
    actor_name: '架构师',
    approved_at: null,
    inserted_at: '2026-07-29T03:45:00Z',
  },
  {
    id: '01JYB3VER00000000000000V4',
    number: 4,
    summary: '删去过时段落，补两条设计立场引用',
    actor_id: '01JYB0ACT00000000000AI1',
    actor_kind: 'ai',
    actor_name: '架构师',
    approved_at: null,
    inserted_at: '2026-07-29T09:20:00Z',
  },
  {
    id: '01JYB4VER00000000000000V5',
    number: 5,
    summary: '更新组件清单，补请求链路图，加入部署拓扑图占位',
    actor_id: '01JYB0ACT00000000000AI2',
    actor_kind: 'ai',
    actor_name: '文案',
    approved_at: null,
    inserted_at: '2026-07-30T06:05:00Z',
  },
]

const docSummaries: DocSummary[] = [
  {
    id: DOC_ID,
    project_id: PROJECT_ID,
    parent_id: null,
    title: 'PMO 系统架构设计',
    slug: 'architecture',
    position: 'a0',
    status: 'draft',
    tags: ['架构', '核心'],
    current_version: 5,
    baseline_version: null,
    archived_at: null,
    inserted_at: '2026-07-28T02:30:00Z',
    updated_at: '2026-07-30T06:05:00Z',
  },
  {
    id: EMPTY_DOC_ID,
    project_id: PROJECT_ID,
    parent_id: null,
    title: '空文档示例',
    slug: 'empty-doc',
    position: 'a1',
    status: 'draft',
    tags: [],
    current_version: null,
    baseline_version: null,
    archived_at: null,
    inserted_at: '2026-07-30T08:00:00Z',
    updated_at: '2026-07-30T08:00:00Z',
  },
]

// ---- mock 读接口（异步以贴近真实调用） ----------------------------------------

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function findDoc(docId: string): DocSummary {
  const doc = docSummaries.find((d) => d.id === docId)
  if (!doc) throw new Error(`mock: 文档不存在 ${docId}`)
  return doc
}

export async function mockListDocuments(projectSlug: string): Promise<DocSummary[]> {
  void projectSlug
  return clone(docSummaries)
}

export async function mockGetDocument(docId: string): Promise<DocDetail> {
  const doc = findDoc(docId)
  const current = doc.current_version
  return clone({
    ...doc,
    blocks: current === null ? [] : versionsByNumber[current],
  })
}

export async function mockListVersions(docId: string): Promise<DocVersion[]> {
  const doc = findDoc(docId)
  if (doc.id !== DOC_ID) return []
  return clone(versionMeta)
}

export async function mockGetVersion(
  docId: string,
  number: number,
): Promise<DocVersionDetail> {
  findDoc(docId)
  const meta = versionMeta.find((v) => v.number === number)
  const blocks = versionsByNumber[number]
  if (!meta || !blocks) throw new Error(`mock: 版本不存在 v${number}`)
  return clone({ ...meta, blocks })
}

export async function mockGetDiff(
  docId: string,
  from: number,
  to: number,
): Promise<DocDiff> {
  findDoc(docId)
  const fromBlocks = versionsByNumber[from]
  const toBlocks = versionsByNumber[to]
  if (!fromBlocks || !toBlocks) throw new Error(`mock: 版本不存在 v${from} / v${to}`)
  return { from, to, changes: computeDocDiff(fromBlocks, toBlocks) }
}

// ---- 供阅读器 / 批注体验页使用的「现行」文档形态（DocumentDetail） ------------

function revisionIdFor(number: number): string {
  return versionMeta.find((v) => v.number === number)?.id ?? `01JYB0VER00000000000000V${number}`
}

/** 把旧版 mock 快照转成现行 DocumentDetail，供临时批注体验页使用 */
export async function mockGetDocumentDetail(docId: string): Promise<DocumentDetail> {
  const doc = findDoc(docId)
  const current = doc.current_version
  const meta = current === null ? null : versionMeta.find((v) => v.number === current)
  const parentNumber = current !== null && current > 1 ? current - 1 : null

  return clone({
    id: doc.id,
    // 示例页不挂真实项目，避免依赖后端项目列表
    project_id: null,
    kind: 'general',
    requirement_id: null,
    pin: false,
    // 示例页视为已采纳文档
    status: 'formal',
    archived_at: doc.archived_at,
    inserted_at: doc.inserted_at,
    updated_at: doc.updated_at,
    latest_revision: {
      id: meta?.id ?? `${doc.id}-rev-empty`,
      document_id: doc.id,
      title: doc.title,
      change_summary: meta?.summary ?? null,
      parent_id: parentNumber === null ? null : revisionIdFor(parentNumber),
      inserted_at: meta?.inserted_at ?? doc.updated_at ?? doc.inserted_at ?? new Date().toISOString(),
      blocks: current === null ? [] : versionsByNumber[current],
    },
  })
}

/** 修订列表（最新在前），对齐真实 listRevisions 的常见展示顺序 */
export async function mockListDocumentRevisions(
  docId: string,
): Promise<DocRevisionSummary[]> {
  const doc = findDoc(docId)
  if (doc.id !== DOC_ID) return []

  const rows: DocRevisionSummary[] = versionMeta.map((meta, index, arr) => {
    const parent = index > 0 ? arr[index - 1] : null
    return {
      id: meta.id,
      document_id: DOC_ID,
      title: doc.title,
      change_summary: meta.summary,
      parent_id: parent?.id ?? null,
      inserted_at: meta.inserted_at,
    }
  })

  return clone(rows.reverse())
}

export async function mockGetDocumentRevision(
  docId: string,
  revisionId: string,
): Promise<DocRevision> {
  const doc = findDoc(docId)
  const index = versionMeta.findIndex((version) => version.id === revisionId)
  const meta = versionMeta[index]
  const blocks = meta ? versionsByNumber[meta.number] : null
  if (!meta || !blocks) throw new Error(`mock: 修订不存在 ${revisionId}`)
  const parent = index > 0 ? versionMeta[index - 1] : null
  return clone({
    id: meta.id,
    document_id: doc.id,
    title: doc.title,
    change_summary: meta.summary,
    parent_id: parent?.id ?? null,
    inserted_at: meta.inserted_at,
    blocks,
  })
}

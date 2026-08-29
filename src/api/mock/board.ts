/**
 * 项目详情看板示例数据。
 * 结构对齐 design/05 §7：叶子扁平卡片、四态列 + 默认可隐藏的 cancelled、
 * 卡片详情（正文 / 三点估时 / 依赖 / 来源 / 时间戳）。
 * 任务/迭代 API 就绪后替换数据源即可。
 *
 * backlog 列（「知道但还没打算做」）后端状态机尚无此状态，先在这里垫数据，
 * 由 /demo/board 体验页展示；不计入迭代进度。
 */
import type { BoardCard, BoardTaskRef, TaskBoard } from '@/types/board'

function isoDaysFromToday(offset: number): string {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}

function isoHoursFromNow(offsetHours: number): string {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + offsetHours)
  return d.toISOString()
}

function pert(o: number, m: number, p: number): number {
  return Math.round(((o + p + 4 * m) / 6) * 10) / 10
}

type Seed = Omit<
  BoardCard,
  | 'estimateHours'
  | 'blocked'
  | 'blockedBy'
  | 'dependsOn'
  | 'dependents'
  | 'parent'
  | 'children'
  | 'assigneeId'
  | 'difficulty'
  | 'unratedTasks'
  | 'unestimatedTasks'
  | 'actualMinutes'
  | 'unmeasuredTasks'
  | 'plannedStartOn'
  | 'firstPlannedOn'
  | 'unscheduledTasks'
  | 'priority'
> & {
  parentId?: string | null
  /** 上游依赖 id 列表 */
  dependsOnIds?: string[]
  childrenIds?: string[]
}

const SEEDS: Seed[] = [
  {
    id: 't1',
    title: '领域模型定稿',
    status: 'done',
    body: '把项目 / 文档 / 任务 / 迭代的核心实体与不变量写进领域模型文档并定稿，作为后续分解的依据。',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 8,
    estimateConfirmed: true,
    parentId: null,
    dependsOnIds: [],
    childrenIds: [],
    sources: [
      {
        id: 'b-domain-1',
        docTitle: '领域模型',
        excerpt: '任务必须有来源；看板只展示叶子……',
      },
    ],
    sourceChanged: false,
    startedAt: isoHoursFromNow(-120),
    completedAt: isoHoursFromNow(-96),
    position: 10,
  },
  {
    id: 't4',
    title: '仓库同步与凭据',
    status: 'done',
    body: '项目仓库配置 CRUD 与凭据管理；同步逻辑可后接，先把挂载配置做完。',
    estimateOptimistic: 3,
    estimateLikely: 5,
    estimatePessimistic: 7,
    estimateConfirmed: true,
    parentId: null,
    dependsOnIds: ['t1'],
    childrenIds: [],
    sources: [
      {
        id: 'b-repo-1',
        docTitle: '仓库与凭据',
        excerpt: '只读挂载给 AI 阅读真实代码……',
      },
    ],
    sourceChanged: false,
    startedAt: isoHoursFromNow(-110),
    completedAt: isoHoursFromNow(-90),
    position: 20,
  },
  {
    id: 't2a',
    title: '文档列表与筛选',
    status: 'done',
    body: '顶层文档库：全部 / 按项目 / 未归属筛选，新建与归档。',
    estimateOptimistic: 3,
    estimateLikely: 4,
    estimatePessimistic: 5,
    estimateConfirmed: true,
    parentId: 'p-docs',
    dependsOnIds: ['t1'],
    childrenIds: [],
    sources: [
      {
        id: 'b-docs-list',
        docTitle: '文档顶层入口',
        excerpt: '项目只是筛选器；未归属是正常状态……',
      },
    ],
    sourceChanged: false,
    startedAt: isoHoursFromNow(-88),
    completedAt: isoHoursFromNow(-70),
    position: 30,
  },
  {
    id: 't2b',
    title: '阅读器与历史 diff',
    status: 'in_progress',
    body: '文档阅读页：block 渲染、修订列表、历史对比。编号 diff 待后端。',
    estimateOptimistic: 7,
    estimateLikely: 10,
    estimatePessimistic: 14,
    estimateConfirmed: true,
    parentId: 'p-docs',
    dependsOnIds: ['t2a'],
    childrenIds: [],
    sources: [
      {
        id: 'b-docs-read',
        docTitle: '文档阅读与版本',
        excerpt: '阅读 / 历史两种模式；diff 选两个修订……',
      },
    ],
    sourceChanged: false,
    startedAt: isoHoursFromNow(-48),
    completedAt: null,
    position: 40,
  },
  {
    id: 't2c',
    title: '批注侧栏与话题入口',
    status: 'pending_review',
    body: '划选批注、侧栏列表、多选开话题。批注数据仍 mock。',
    estimateOptimistic: 6,
    estimateLikely: 8,
    estimatePessimistic: 11,
    estimateConfirmed: true,
    parentId: 'p-docs',
    dependsOnIds: ['t2b'],
    childrenIds: [],
    sources: [
      {
        id: 'b-ann-1',
        docTitle: '批注与话题',
        excerpt: '划选 → 赞同/写批注/不赞同；勾选开话题……',
      },
    ],
    sourceChanged: true,
    startedAt: isoHoursFromNow(-36),
    completedAt: null,
    position: 50,
  },
  {
    id: 't3a',
    title: '评审轮次状态机',
    status: 'todo',
    body: '文档评审轮次：open / approved / changes_requested 等状态与 API。',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 10,
    estimateConfirmed: false,
    parentId: 'p-review',
    dependsOnIds: ['t2c', 't1'],
    childrenIds: [],
    sources: [
      {
        id: 'b-review-1',
        docTitle: '文档评审',
        excerpt: '一轮评审对应一个目标版本……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 60,
  },
  {
    id: 't3b',
    title: '定稿后任务分解触发',
    status: 'todo',
    body: '文档 baselined 后触发 AI 分解任务树（pmo_create_tasks）。',
    estimateOptimistic: 2,
    estimateLikely: 4,
    estimatePessimistic: 7,
    estimateConfirmed: false,
    parentId: 'p-review',
    dependsOnIds: ['t3a'],
    childrenIds: [],
    sources: [
      {
        id: 'b-decomp-1',
        docTitle: '任务从哪来',
        excerpt: '任务必须有来源；定稿后 AI 基于 block 分解……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 70,
  },
  {
    id: 't5a',
    title: '看板泳道只读视图',
    status: 'todo',
    body: 'Trello 式状态泳道，只展示当前迭代叶子任务；cancelled 默认可隐藏。',
    estimateOptimistic: 3,
    estimateLikely: 5,
    estimatePessimistic: 7,
    estimateConfirmed: true,
    parentId: 'p-board',
    dependsOnIds: ['t1'],
    childrenIds: [],
    sources: [
      {
        id: 'b-board-1',
        docTitle: '任务、看板与进度',
        excerpt: '看板是状态泳道图；列 = 四态；卡片 = 叶子……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 80,
  },
  {
    id: 't5b',
    title: '领取与拖拽状态转移',
    status: 'todo',
    body: 'claim 与拖拽改列；被阻塞拒绝进入进行中；乐观锁 expected_status。',
    estimateOptimistic: 5,
    estimateLikely: 8,
    estimatePessimistic: 12,
    estimateConfirmed: false,
    parentId: 'p-board',
    dependsOnIds: ['t5a'],
    childrenIds: [],
    sources: [
      {
        id: 'b-board-2',
        docTitle: '任务、看板与进度',
        excerpt: '领取是纯状态转移；拖拽约束见 §7……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 90,
  },
  {
    id: 't5c',
    title: '任务裂解入口',
    status: 'todo',
    body: '卡片详情「裂解」：以当前任务为 parent 建子任务，原卡从板上下架。',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 9,
    estimateConfirmed: false,
    parentId: 'p-board',
    dependsOnIds: ['t5a', 't5b'],
    childrenIds: [],
    sources: [
      {
        id: 'b-split-1',
        docTitle: '任务、看板与进度',
        excerpt: '做不到一口气做完就该裂解……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 100,
  },
  {
    id: 't6',
    title: '迭代收尾与复盘',
    status: 'todo',
    body: '关闭迭代：未完成任务 fork 到下一迭代，保留历史，不搬迁篡改。',
    estimateOptimistic: 2,
    estimateLikely: 3,
    estimatePessimistic: 4,
    estimateConfirmed: true,
    parentId: null,
    dependsOnIds: ['t2c', 't3b', 't5b', 't5c'],
    childrenIds: [],
    sources: [
      {
        id: 'b-iter-1',
        docTitle: '迭代',
        excerpt: '关闭时 fork 新任务，不搬旧任务……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 110,
  },
  {
    id: 't7',
    title: '自定义看板列配置',
    status: 'cancelled',
    body: '一度考虑允许自定义列；与「列 = 状态机」冲突，取消。',
    estimateOptimistic: 8,
    estimateLikely: 12,
    estimatePessimistic: 16,
    estimateConfirmed: true,
    parentId: 'p-board',
    dependsOnIds: ['t5a'],
    childrenIds: [],
    sources: [
      {
        id: 'b-board-1',
        docTitle: '任务、看板与进度',
        excerpt: '列是固定的——就是状态机的四态……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 120,
  },
  {
    id: 't8',
    title: '按负责人汇总进度',
    status: 'cancelled',
    body: 'MVP 不分人，无 assignee；规模化后再加。本迭代不做。',
    estimateOptimistic: 3,
    estimateLikely: 4,
    estimatePessimistic: 6,
    estimateConfirmed: false,
    parentId: null,
    dependsOnIds: [],
    childrenIds: [],
    sources: [],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 130,
  },
  {
    id: 't9',
    title: '看板列拖拽排序',
    status: 'backlog',
    body: '列内拖拽调整 position。交互依赖任务 API 的乐观锁，等 API 就绪再排期。',
    estimateOptimistic: 2,
    estimateLikely: 3,
    estimatePessimistic: 5,
    estimateConfirmed: false,
    parentId: 'p-board',
    dependsOnIds: ['t5a', 't5b'],
    childrenIds: [],
    sources: [
      {
        id: 'b-board-2',
        docTitle: '任务、看板与进度',
        excerpt: '领取是纯状态转移；拖拽约束见 §7……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 140,
  },
  {
    id: 't10',
    title: '多迭代并行',
    status: 'backlog',
    body: '允许一个项目同时开多个迭代。当前模型是单迭代串行，需要先在领域模型里想清楚语义。',
    estimateOptimistic: 5,
    estimateLikely: 8,
    estimatePessimistic: 13,
    estimateConfirmed: false,
    parentId: null,
    dependsOnIds: [],
    childrenIds: [],
    sources: [
      {
        id: 'b-iter-1',
        docTitle: '迭代',
        excerpt: '关闭时 fork 新任务，不搬旧任务……',
      },
    ],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 150,
  },
  {
    id: 't11',
    title: '个人工作量日历视图',
    status: 'backlog',
    body: '把估时摊到日历上看负载。需要先有负责人维度，远在 MVP 之后。',
    estimateOptimistic: 8,
    estimateLikely: 12,
    estimatePessimistic: 20,
    estimateConfirmed: false,
    parentId: null,
    dependsOnIds: [],
    childrenIds: [],
    sources: [],
    sourceChanged: false,
    startedAt: null,
    completedAt: null,
    position: 160,
  },
]

/** 不上板的容器，仅作 parent 引用 */
const CONTAINERS: Record<string, BoardTaskRef> = {
  'p-docs': {
    id: 'p-docs',
    title: '文档 API 与阅读页',
    status: 'in_progress',
  },
  'p-review': {
    id: 'p-review',
    title: '批注与评审轮次',
    status: 'todo',
  },
  'p-board': {
    id: 'p-board',
    title: '看板与任务分解',
    status: 'todo',
  },
}

function buildCards(): BoardCard[] {
  const byId = new Map(SEEDS.map((s) => [s.id, s]))

  function refOf(id: string): BoardTaskRef {
    const seed = byId.get(id)
    if (seed) {
      return { id: seed.id, title: seed.title, status: seed.status }
    }
    const container = CONTAINERS[id]
    if (container) return container
    return { id, title: id, status: 'todo' }
  }

  const openStatuses = new Set(['todo', 'in_progress', 'pending_review'])

  return SEEDS.map((seed) => {
    const dependsOn = (seed.dependsOnIds ?? []).map(refOf)
    const blockedBy = dependsOn.filter((d) => openStatuses.has(d.status))
    const blocked = seed.status === 'todo' && blockedBy.length > 0
    const dependents = SEEDS.filter((s) =>
      (s.dependsOnIds ?? []).includes(seed.id),
    ).map((s) => refOf(s.id))
    const parent = seed.parentId ? refOf(seed.parentId) : null
    const children = (seed.childrenIds ?? []).map(refOf)

    return {
      id: seed.id,
      title: seed.title,
      status: seed.status,
      body: seed.body,
      estimateOptimistic: seed.estimateOptimistic,
      estimateLikely: seed.estimateLikely,
      estimatePessimistic: seed.estimatePessimistic,
      estimateHours: pert(
        seed.estimateOptimistic,
        seed.estimateLikely,
        seed.estimatePessimistic,
      ),
      estimateConfirmed: seed.estimateConfirmed,
      difficulty: null,
      unratedTasks: null,
      unestimatedTasks: null,
      actualMinutes: null,
      unmeasuredTasks: null,
      plannedStartOn: seed.status === 'backlog' ? null : isoDaysFromToday(-6),
      firstPlannedOn: seed.status === 'backlog' ? null : isoDaysFromToday(-6),
      unscheduledTasks: null,
      priority: 3,
      assigneeId: null,
      blocked,
      blockedBy,
      dependsOn,
      dependents,
      parent,
      children,
      sources: seed.sources,
      sourceChanged: seed.sourceChanged,
      startedAt: seed.startedAt,
      completedAt: seed.completedAt,
      position: seed.position,
    }
  })
}

/**
 * 预计算加权进度（design/05 §10 简化版）。
 * in_progress 取中位 0.45（真实环境用 elapsed/estimate）；
 * cancelled 与 backlog（未计划）都从分母剔除。
 */
function weightedProgress(cards: BoardCard[]): number {
  let contrib = 0
  let total = 0
  for (const c of cards) {
    if (c.status === 'cancelled' || c.status === 'backlog') continue
    const w = c.estimateHours
    total += w
    const completion =
      c.status === 'done'
        ? 1
        : c.status === 'pending_review'
          ? 0.9
          : c.status === 'in_progress'
            ? 0.45
            : 0
    contrib += w * completion
  }
  if (total <= 0) return 0
  return contrib / total
}

export function mockProjectBoard(_projectSlug?: string): TaskBoard {
  const cards = buildCards().sort((a, b) => a.position - b.position)
  return {
    sample: true,
    iterationName: 'Iteration 3',
    startsOn: isoDaysFromToday(-6),
    endsOn: isoDaysFromToday(8),
    goal: '文档闭环 + 看板只读泳道上线，为任务 API 铺路。',
    progress: weightedProgress(cards),
    cards,
  }
}

/** 详情跳转用：板上卡片 + 容器引用一起索引（容器状态静态，不影响展示） */
export function mockBoardCardsById(): Map<string, BoardCard> {
  return new Map(mockProjectBoard().cards.map((card) => [card.id, card]))
}

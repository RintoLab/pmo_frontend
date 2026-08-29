/**
 * 项目 WBS 示例数据。
 * 结构对齐 design/05 §8：全量任务树、容器合计估时、子树上卷进度、未排期分组。
 * 已排期部分与 mockProjectBoard / mockProjectGanttSchedule 同一任务树。
 * 任务 API 就绪后替换数据源即可。
 */
import type { WbsForest, WbsNode, WbsTaskStatus } from '@/types/wbs'

function pert(o: number, m: number, p: number): number {
  return Math.round(((o + p + 4 * m) / 6) * 10) / 10
}

function isoDaysFromToday(offset: number): string {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}

type Seed = {
  id: string
  title: string
  status: WbsTaskStatus
  estimateOptimistic: number
  estimateLikely: number
  estimatePessimistic: number
  estimateConfirmed: boolean
  parentId: string | null
  /** 未完成上游 id（仅用于叶子 blocked 推导） */
  openUpstreamIds?: string[]
  /** false = 未排期（backlog） */
  scheduled: boolean
}

/**
 * 与 board/gantt mock 对齐的已排期任务 + 一批未排期 backlog。
 * 容器本身也作为 seed（status 会被子任务覆盖推导）。
 */
const SEEDS: Seed[] = [
  // ── 已排期：顶层叶子 ──
  {
    id: 't1',
    title: '领域模型定稿',
    status: 'done',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 8,
    estimateConfirmed: true,
    parentId: null,
    scheduled: true,
  },
  {
    id: 't4',
    title: '仓库同步与凭据',
    status: 'done',
    estimateOptimistic: 3,
    estimateLikely: 5,
    estimatePessimistic: 7,
    estimateConfirmed: true,
    parentId: null,
    scheduled: true,
  },
  // ── 已排期：文档子树 ──
  {
    id: 'p-docs',
    title: '文档 API 与阅读页',
    status: 'in_progress',
    estimateOptimistic: 0,
    estimateLikely: 0,
    estimatePessimistic: 0,
    estimateConfirmed: true,
    parentId: null,
    scheduled: true,
  },
  {
    id: 't2a',
    title: '文档列表与筛选',
    status: 'done',
    estimateOptimistic: 3,
    estimateLikely: 4,
    estimatePessimistic: 5,
    estimateConfirmed: true,
    parentId: 'p-docs',
    scheduled: true,
  },
  {
    id: 't2b',
    title: '阅读器与历史 diff',
    status: 'in_progress',
    estimateOptimistic: 7,
    estimateLikely: 10,
    estimatePessimistic: 14,
    estimateConfirmed: true,
    parentId: 'p-docs',
    scheduled: true,
  },
  {
    id: 't2c',
    title: '批注侧栏与话题入口',
    status: 'pending_review',
    estimateOptimistic: 6,
    estimateLikely: 8,
    estimatePessimistic: 11,
    estimateConfirmed: true,
    parentId: 'p-docs',
    openUpstreamIds: ['t2b'],
    scheduled: true,
  },
  // ── 已排期：评审子树 ──
  {
    id: 'p-review',
    title: '批注与评审轮次',
    status: 'todo',
    estimateOptimistic: 0,
    estimateLikely: 0,
    estimatePessimistic: 0,
    estimateConfirmed: true,
    parentId: null,
    scheduled: true,
  },
  {
    id: 't3a',
    title: '评审轮次状态机',
    status: 'todo',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 10,
    estimateConfirmed: false,
    parentId: 'p-review',
    openUpstreamIds: ['t2c'],
    scheduled: true,
  },
  {
    id: 't3b',
    title: '定稿后任务分解触发',
    status: 'todo',
    estimateOptimistic: 2,
    estimateLikely: 4,
    estimatePessimistic: 7,
    estimateConfirmed: false,
    parentId: 'p-review',
    openUpstreamIds: ['t3a'],
    scheduled: true,
  },
  // ── 已排期：看板子树 ──
  {
    id: 'p-board',
    title: '看板与任务分解',
    status: 'todo',
    estimateOptimistic: 0,
    estimateLikely: 0,
    estimatePessimistic: 0,
    estimateConfirmed: true,
    parentId: null,
    scheduled: true,
  },
  {
    id: 't5a',
    title: '看板泳道只读视图',
    status: 'todo',
    estimateOptimistic: 3,
    estimateLikely: 5,
    estimatePessimistic: 7,
    estimateConfirmed: true,
    parentId: 'p-board',
    scheduled: true,
  },
  {
    id: 't5b',
    title: '领取与拖拽状态转移',
    status: 'todo',
    estimateOptimistic: 5,
    estimateLikely: 8,
    estimatePessimistic: 12,
    estimateConfirmed: false,
    parentId: 'p-board',
    openUpstreamIds: ['t5a'],
    scheduled: true,
  },
  {
    id: 't5c',
    title: '任务裂解入口',
    status: 'todo',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 9,
    estimateConfirmed: false,
    parentId: 'p-board',
    openUpstreamIds: ['t5a', 't5b'],
    scheduled: true,
  },
  {
    id: 't7',
    title: '自定义看板列配置',
    status: 'cancelled',
    estimateOptimistic: 8,
    estimateLikely: 12,
    estimatePessimistic: 16,
    estimateConfirmed: true,
    parentId: 'p-board',
    scheduled: true,
  },
  {
    id: 't6',
    title: '迭代收尾与复盘',
    status: 'todo',
    estimateOptimistic: 2,
    estimateLikely: 3,
    estimatePessimistic: 4,
    estimateConfirmed: true,
    parentId: null,
    openUpstreamIds: ['t2c', 't3b', 't5b', 't5c'],
    scheduled: true,
  },
  {
    id: 't8',
    title: '按负责人汇总进度',
    status: 'cancelled',
    estimateOptimistic: 3,
    estimateLikely: 4,
    estimatePessimistic: 6,
    estimateConfirmed: false,
    parentId: null,
    scheduled: true,
  },

  // ── 未排期（backlog）：AI 刚分解、尚未塞进迭代 ──
  {
    id: 'p-notify',
    title: '通知与提醒',
    status: 'todo',
    estimateOptimistic: 0,
    estimateLikely: 0,
    estimatePessimistic: 0,
    estimateConfirmed: true,
    parentId: null,
    scheduled: false,
  },
  {
    id: 'b1',
    title: '站内通知模型与 API',
    status: 'todo',
    estimateOptimistic: 4,
    estimateLikely: 6,
    estimatePessimistic: 10,
    estimateConfirmed: false,
    parentId: 'p-notify',
    scheduled: false,
  },
  {
    id: 'b2',
    title: '批注被回复时推送',
    status: 'todo',
    estimateOptimistic: 2,
    estimateLikely: 3,
    estimatePessimistic: 5,
    estimateConfirmed: false,
    parentId: 'p-notify',
    openUpstreamIds: ['b1'],
    scheduled: false,
  },
  {
    id: 'b3',
    title: '迭代边界临近提醒',
    status: 'todo',
    estimateOptimistic: 1,
    estimateLikely: 2,
    estimatePessimistic: 4,
    estimateConfirmed: false,
    parentId: 'p-notify',
    openUpstreamIds: ['b1'],
    scheduled: false,
  },
  {
    id: 'b4',
    title: '来源 block 变更摘要邮件',
    status: 'todo',
    estimateOptimistic: 3,
    estimateLikely: 5,
    estimatePessimistic: 8,
    estimateConfirmed: false,
    parentId: null,
    scheduled: false,
  },
  {
    id: 'b5',
    title: '跨项目个人容量视图',
    status: 'todo',
    estimateOptimistic: 6,
    estimateLikely: 10,
    estimatePessimistic: 16,
    estimateConfirmed: false,
    parentId: null,
    scheduled: false,
  },
]

function leafCompletion(status: WbsTaskStatus): number | null {
  // null = 从分母剔除（cancelled）
  switch (status) {
    case 'done':
      return 1
    case 'pending_review':
      return 0.9
    case 'in_progress':
      // mock 简化：与 board 一致取中位 0.45（真实环境用 elapsed/estimate）
      return 0.45
    case 'cancelled':
      return null
    default:
      return 0
  }
}

function deriveContainerStatus(children: WbsNode[]): WbsTaskStatus {
  if (children.length === 0) return 'todo'
  const active = children.filter((c) => c.status !== 'cancelled')
  if (active.length === 0) return 'done'
  if (active.every((c) => c.status === 'done')) return 'done'
  if (
    active.some(
      (c) => c.status === 'in_progress' || c.status === 'pending_review',
    )
  ) {
    return 'in_progress'
  }
  return 'todo'
}

type Built = {
  node: WbsNode
  /** 计入进度的叶子 weight / contribution */
  leafWeight: number
  leafContribution: number
}

function seedIndex(id: string): number {
  return SEEDS.findIndex((s) => s.id === id)
}

function buildNode(seed: Seed, childSeeds: Seed[]): Built {
  const childrenBuilt = childSeeds
    .map((child) => {
      const grandchildren = SEEDS.filter(
        (s) => s.parentId === child.id && s.scheduled === seed.scheduled,
      )
      return buildNode(child, grandchildren)
    })
    .sort((a, b) => seedIndex(a.node.id) - seedIndex(b.node.id))

  const children = childrenBuilt.map((c) => c.node)
  const isContainer = children.length > 0

  if (isContainer) {
    const leafWeight = childrenBuilt.reduce((s, c) => s + c.leafWeight, 0)
    const leafContribution = childrenBuilt.reduce(
      (s, c) => s + c.leafContribution,
      0,
    )
    // cancelled 不计入容器合计（与进度分母一致）
    const activeChildren = children.filter((c) => c.status !== 'cancelled')
    const estimateHours =
      Math.round(
        activeChildren.reduce((s, c) => s + c.estimateHours, 0) * 10,
      ) / 10
    const estimateConfirmed =
      activeChildren.length === 0
        ? true
        : activeChildren.every((c) => c.estimateConfirmed)
    const progress = leafWeight > 0 ? leafContribution / leafWeight : 0
    const blocked = activeChildren.some((c) => c.blocked)
    return {
      leafWeight,
      leafContribution,
      node: {
        id: seed.id,
        title: seed.title,
        status: deriveContainerStatus(children),
        isContainer: true,
        hasEstimate: activeChildren.some((c) => c.hasEstimate),
        estimateOptimistic: activeChildren.reduce((s, c) => s + c.estimateOptimistic, 0),
        estimateLikely: activeChildren.reduce((s, c) => s + c.estimateLikely, 0),
        estimatePessimistic: activeChildren.reduce((s, c) => s + c.estimatePessimistic, 0),
        estimateHours,
        estimateConfirmed,
        difficulty: null,
        unratedTasks: null,
        unestimatedTasks: null,
        actualMinutes: null,
        unmeasuredTasks: null,
        plannedStartOn: seed.scheduled ? isoDaysFromToday(-6) : null,
        firstPlannedOn: seed.scheduled ? isoDaysFromToday(-6) : null,
        unscheduledTasks: seed.scheduled ? 0 : children.length,
        priority: 3,
        progress,
        blocked,
        children,
      },
    }
  }

  const estimateHours = pert(
    seed.estimateOptimistic,
    seed.estimateLikely,
    seed.estimatePessimistic,
  )
  const completion = leafCompletion(seed.status)
  const leafWeight = completion === null ? 0 : estimateHours
  const leafContribution = completion === null ? 0 : estimateHours * completion
  const blocked =
    seed.status === 'todo' && (seed.openUpstreamIds?.length ?? 0) > 0

  return {
    leafWeight,
    leafContribution,
    node: {
      id: seed.id,
      title: seed.title,
      status: seed.status,
      isContainer: false,
      hasEstimate: seed.estimateConfirmed || estimateHours > 0,
      estimateOptimistic: seed.estimateOptimistic,
      estimateLikely: seed.estimateLikely,
      estimatePessimistic: seed.estimatePessimistic,
      estimateHours,
      estimateConfirmed: seed.estimateConfirmed,
      difficulty: null,
      unratedTasks: null,
      unestimatedTasks: null,
      actualMinutes: null,
      unmeasuredTasks: null,
      plannedStartOn: seed.scheduled ? isoDaysFromToday(-6) : null,
      firstPlannedOn: seed.scheduled ? isoDaysFromToday(-6) : null,
      unscheduledTasks: null,
      priority: 3,
      progress: completion ?? 0,
      blocked,
      children: [],
    },
  }
}

function buildForest(scheduled: boolean): WbsNode[] {
  const pool = SEEDS.filter((s) => s.scheduled === scheduled)
  const roots = pool.filter((s) => {
    if (s.parentId == null) return true
    // 父不在同一分组 → 升为该分组根
    return !pool.some((p) => p.id === s.parentId)
  })
  return roots
    .map((root) => {
      const kids = pool.filter((s) => s.parentId === root.id)
      return buildNode(root, kids).node
    })
    .sort((a, b) => {
      // cancelled 沉底；其余保持 SEEDS 出现顺序
      if (a.status === 'cancelled' && b.status !== 'cancelled') return 1
      if (b.status === 'cancelled' && a.status !== 'cancelled') return -1
      const ai = SEEDS.findIndex((s) => s.id === a.id)
      const bi = SEEDS.findIndex((s) => s.id === b.id)
      return ai - bi
    })
}

export function mockProjectWbs(_projectSlug?: string): WbsForest {
  return {
    sample: true,
    iterationName: 'Iteration 3',
    startsOn: isoDaysFromToday(-6),
    endsOn: isoDaysFromToday(8),
    scheduled: buildForest(true),
    unscheduled: buildForest(false),
  }
}

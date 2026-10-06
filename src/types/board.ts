/**
 * 看板展示模型（design/05 §7）。
 *
 * 看板是状态泳道：默认列 = 状态机四态，卡片 = 迭代内叶子任务（扁平）。
 * 容器不上板；:cancelled 默认不上板，可由筛选打开第五列查看。
 * blocked 是推导展示态。真实数据经 tasksToBoard；无迭代时 ungrouped，列不含 pending_review。
 *
 * :backlog 是「知道但还没排期」的任务，排在 todo 左侧，默认隐藏、可切换显示，
 * 可见性持久化到 localStorage。后端状态机尚无此状态，真实 open 任务按是否排期推导。
 */
import type { TaskDifficulty, TaskPriority } from '@/types/tasks'

/** 任务状态（含 cancelled / backlog；板视图默认两者都过滤掉） */
export type BoardTaskStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'pending_review'
  | 'done'
  | 'cancelled'

/** 默认可视列（不含 backlog / cancelled，两者都由开关额外打开） */
export type BoardColumnStatus = Exclude<
  BoardTaskStatus,
  'backlog' | 'cancelled'
>

export const BOARD_COLUMN_ORDER: BoardColumnStatus[] = [
  'todo',
  'in_progress',
  'pending_review',
  'done',
]

/** 真实任务状态机没有 pending_review */
export const BOARD_LIVE_COLUMN_ORDER: BoardColumnStatus[] = [
  'todo',
  'in_progress',
  'done',
]

/** 详情里引用其他任务（父/子/依赖），可点跳转 */
export interface BoardTaskRef {
  id: string
  title: string
  status: BoardTaskStatus
}

/** 来源 block（design/05 §7 卡片详情） */
export interface BoardSourceBlock {
  id: string
  docTitle: string
  /** 截断摘录，便于识别来自哪段 */
  excerpt: string
}

export interface BoardCard {
  id: string
  /** 跨项目看板用；项目内看板可忽略。 */
  projectId?: string
  title: string
  status: BoardTaskStatus
  /** 完整正文 */
  body: string
  /** 看板展示 work；历史汇总任务的详情仍可能是 summary */
  kind?: 'work' | 'summary'
  assigneeId: string | null
  /** 三点估时 O / M / P（分钟） */
  estimateOptimistic: number
  estimateLikely: number
  estimatePessimistic: number
  /**
   * 期望估时（分钟），PERT：(O+P+4M)/6。
   */
  estimateHours: number
  /** estimate_confirmed == false */
  estimateConfirmed: boolean
  difficulty: TaskDifficulty | null
  unratedTasks: number | null
  unestimatedTasks: number | null
  actualMinutes: number | null
  unmeasuredTasks: number | null
  /** 当前选择进入的周；null = Backlog。 */
  plannedStartOn: string | null
  /** 最早承诺日期，只读。 */
  firstPlannedOn: string | null
  /** summary 后代中未排期的 work 数。 */
  unscheduledTasks: number | null
  priority: TaskPriority
  /**
   * 推导：status==todo 且存在未完成上游依赖。
   * 不写进 status 字段。
   */
  blocked: boolean
  /** 未完成的上游（阻塞源） */
  blockedBy: BoardTaskRef[]
  /** 全部上游依赖 */
  dependsOn: BoardTaskRef[]
  /** 下游依赖（谁在等我） */
  dependents: BoardTaskRef[]
  /** 有 parent_id 时 */
  parent: BoardTaskRef | null
  /**
   * 直接子任务。看板上的叶子通常为空；
   * 若裂解前点开容器会有（本 mock 仅叶子上板）。
   */
  children: BoardTaskRef[]
  /** task_sources */
  sources: BoardSourceBlock[]
  /** source_changed_at 非空 */
  sourceChanged: boolean
  startedAt: string | null
  completedAt: string | null
  /** 迭代内全局优先序；列内按此排 */
  position: number
  /** 落库任务指向方案文档；手写为 null */
  documentId?: string | null
}

export interface TaskBoard {
  /** 展示用迭代名 */
  iterationName: string
  startsOn: string
  endsOn: string
  goal: string | null
  /**
   * 加权进度 0–1（design/05 §10；cancelled 不计入分母）。
   * mock 阶段由数据源预计算；API 就绪后由服务端或同一公式算出。
   */
  progress: number
  /** 该迭代叶子任务卡片（扁平，已按 position 排序；可含 cancelled） */
  cards: BoardCard[]
  /** 是否为示例数据（甘特仍用 mock） */
  sample?: boolean
  /** 无迭代：列对齐 API，不展示迭代条 */
  ungrouped?: boolean
}

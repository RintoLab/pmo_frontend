/**
 * WBS 树展示模型。
 *
 * 项目全部任务始终按 parent_id 拼成完整树；planned_start_on 只作为每行元数据。
 * 甘特只画真正装进日期的 work；WBS 负责通览容器、已排期与 Backlog 工作。
 */
import type { TaskDifficulty, TaskPriority } from '@/types/tasks'

export type WbsTaskStatus =
  | 'todo'
  | 'in_progress'
  | 'pending_review'
  | 'done'
  | 'cancelled'

export interface WbsNode {
  id: string
  title: string
  /**
   * 叶子：自身 status。
   * 容器：由子任务推导（design/05 §2）。
   */
  status: WbsTaskStatus
  /** 有子任务 → 容器；估时为叶子合计，进度为子树上卷 */
  isContainer: boolean
  /** 后端是否给了三点估时。0 小时和「没填」不是一回事。 */
  hasEstimate: boolean
  estimateOptimistic: number
  estimateLikely: number
  estimatePessimistic: number
  /**
   * 期望估时（分钟）。
   * 容器 = Σ 非 cancelled 叶子后代；叶子 = PERT 期望值。
   */
  estimateHours: number
  /**
   * 叶子：自身 estimate_confirmed。
   * 容器：全部计入估时的叶子后代均已确认。
   */
  estimateConfirmed: boolean
  difficulty: TaskDifficulty | null
  unratedTasks: number | null
  unestimatedTasks: number | null
  actualMinutes: number | null
  unmeasuredTasks: number | null
  plannedStartOn: string | null
  firstPlannedOn: string | null
  unscheduledTasks: number | null
  priority: TaskPriority
  /** 子树加权进度 0–1（design/05 §10）；cancelled 不计入分母 */
  progress: number
  /**
   * 叶子：status==todo 且存在未完成上游。
   * 容器：任一叶子后代 blocked。
   */
  blocked: boolean
  children: WbsNode[]
}

export interface WbsForest {
  /** 仅旧示例数据使用；真实排期没有持久化迭代名。 */
  iterationName: string
  startsOn: string
  endsOn: string
  /** planned_start_on 非空的任务树；父不在同一分组时子任务升为根。 */
  scheduled: WbsNode[]
  /** planned_start_on 为空的 Backlog 任务树。 */
  unscheduled: WbsNode[]
  /** 是否为示例数据。 */
  sample?: boolean
  /** 旧数据无排期字段时可只渲染一棵树。 */
  ungrouped?: boolean
}

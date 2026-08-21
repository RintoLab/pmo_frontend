/**
 * 甘特图展示模型（design/05 §9）。
 *
 * 日期由 CPM 从迭代起点 + 依赖 + 估时推导，任务本身没有 planned_start/end。
 * 项目排期由扁平 Task[] 经 tasksToGantt 拼出（无迭代时 ungrouped）。
 * 首页个人橱窗仍用 mock。
 */

export type GanttTaskStatus =
  | 'todo'
  | 'in_progress'
  | 'pending_review'
  | 'done'
  | 'cancelled'

export interface GanttBar {
  id: string
  title: string
  /** WBS 缩进层级，0 为顶层 */
  depth: number
  status: GanttTaskStatus
  /** 计划条：有 due_on 才有。相对 startsOn 的天数。 */
  planStart: number | null
  planEnd: number | null
  /**
   * 实际条：started_at → completed_at|now。
   * null = 尚未开始。
   */
  actualStart: number | null
  actualEnd: number | null
  /** σ = (P−O)/6，单位天；画在计划条尾部误差范围 */
  sigma: number
  /** 是否在关键路径上 */
  critical: boolean
  /** estimate_confirmed == false */
  unconfirmed: boolean
}

export interface GanttSchedule {
  /** 展示用迭代名 */
  iterationName: string
  /** 迭代起点（ISO date） */
  startsOn: string
  /** 迭代终点（ISO date）；边界线位置 */
  endsOn: string
  /** 时间轴总长度（天），通常 ≥ 迭代跨度 */
  horizonDays: number
  /** 迭代边界在时间轴上的位置（天） */
  boundaryDay: number
  bars: GanttBar[]
  /** 是否为示例数据（首页橱窗仍用 mock） */
  sample?: boolean
  /** 无迭代：不画迭代边界，计划条仅来自 due_on */
  ungrouped?: boolean
}

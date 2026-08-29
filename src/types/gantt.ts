/**
 * 计划 / 实际甘特展示模型。
 *
 * 计划条来自 GET /schedule 的任务首尾日切片，实际条来自 GET /history，
 * 箭头来自 GET /dependencies。前端不再用 due_on 或估时自行推算落点。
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
  /** 计划条：服务端实际装箱的首尾切片。相对 startsOn 的天数。 */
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
  projectId?: string
  slipWeeks?: number | null
  expectedMinutes?: number | null
  actualMinutes?: number | null
}

export interface GanttEdge {
  taskId: string
  dependsOnId: string
  /** 两端都在当前图中时才能画线。 */
  visible: boolean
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
  edges?: GanttEdge[]
  /** 当前筛选下伸到图外的真实依赖边。 */
  externalEdges?: GanttEdge[]
  /** 是否为示例数据（首页橱窗仍用 mock） */
  sample?: boolean
  /** 无持久化迭代实体：不画虚构的迭代边界。 */
  ungrouped?: boolean
}

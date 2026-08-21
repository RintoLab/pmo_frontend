/**
 * WBS 树展示模型（design/05 §8）。
 *
 * 项目全部任务的只读结构视图：含容器、含未排期（backlog）。
 * 看板只看迭代内叶子；甘特只看排得进时间轴的任务——WBS 是唯一能通览全量的视图。
 * 真实数据由扁平 Task[] 经 tasksToWbsForest 拼出；无迭代时 ungrouped。
 */
import type { TaskDifficulty } from '@/types/tasks'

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
  /** 当前活跃迭代名（已排期分组标题用） */
  iterationName: string
  startsOn: string
  endsOn: string
  /**
   * 已排入当前迭代的任务树根（含容器与叶子）。
   * 只含 iteration 内节点；父在迭代外时子任务仍按自身 parent 挂。
   */
  scheduled: WbsNode[]
  /**
   * 未排期（iteration_id 为 nil）——即 backlog。
   * 甘特画不出来、看板默认也不展示的那批。
   */
  unscheduled: WbsNode[]
  /** 是否为示例数据（看板 / 甘特仍用 mock） */
  sample?: boolean
  /** 无迭代分组：只渲染一棵树 */
  ungrouped?: boolean
}

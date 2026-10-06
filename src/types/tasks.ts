/**
 * 任务域（执行层）。
 *
 * 与文档编辑循环正交：任务消费文档，不参与批注 / 提案。
 * `GET /projects/{slug}/tasks` 与 `POST /documents/{id}/file_breakdown` 同构：
 * 扁平一维、按创建（文档）顺序，带 `parent_id`，前端自己拼树。
 */

export type TaskKind = 'work' | 'summary'
export type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled'

/** 排期优先级：1 最高，3 普通，永不为空。 */
export const TASK_PRIORITIES = [1, 2, 3, 4, 5] as const
export type TaskPriority = (typeof TASK_PRIORITIES)[number]
export type TaskSort = 'oldest' | 'plan'

/** 三点估时，单位分钟。`expected` 是 PERT 加权，只读。 */
export interface TaskEstimate {
  optimistic: number
  likely: number
  pessimistic: number
  expected: number
}

/** 写估时不传 `expected`，服务端按 PERT 算。 */
export type TaskEstimateInput = {
  optimistic: number
  likely: number
  pessimistic: number
}

export type TaskUpdateInput = {
  repo_id?: string
  title?: string
  description?: string | null
  parent_id?: string | null
  document_id?: string | null
  due_on?: string | null
  estimate?: TaskEstimateInput | null
  difficulty?: TaskDifficulty | null
  actual_minutes?: number | null
  /** 选入该日期所在周；null = Backlog。 */
  planned_start_on?: string | null
}

/**
 * 任务难度（Fibonacci 故事点）。不是时长。
 * work 手填；summary 永远是 null，只看 unrated_tasks。
 */
export const TASK_DIFFICULTIES = [1, 2, 3, 5, 8, 13, 21] as const
export type TaskDifficulty = (typeof TASK_DIFFICULTIES)[number]

export interface TaskDependencies {
  depends_on: Task[]
  dependents: Task[]
}

export type EstimationKind = 'difficulty' | 'time'

/** 频道 `estimation` 终态。数字不在消息里，succeeded 之后要重新拉任务。 */
export interface EstimationEvent {
  job_id: number
  kind: EstimationKind
  status: 'succeeded' | 'failed'
  error: string | null
}

export interface Task {
  id: string
  project_id: string
  requirement_id: string
  repo_id: string
  parent_id: string | null
  /**
   * 实现依据。落库任务指向**被拆解的方案文档**，不是任务清单本身。
   * 手写任务为 null。
   */
  document_id: string | null
  /** 纯文本，不要当 markdown 渲染。 */
  title: string
  /** Markdown。字面下划线会写成 `document\_id`。 */
  description: string | null
  kind: TaskKind
  status: TaskStatus
  assignee_id: string | null
  estimate: TaskEstimate | null
  /** work：1/2/3/5/8/13/21 或 null。summary：永远 null。 */
  difficulty: TaskDifficulty | null
  /** summary：底下还有几条 work 没打点。work：永远 null。 */
  unrated_tasks: number | null
  /**
   * 汇总节点：底下有几条 work 后代没填估时。work 行为 null。
   * 和 estimate 一起读：estimate 为 null 不是 0。
   */
  unestimated_tasks: number | null
  /** work：记下的分钟。summary：有值后代求和，全空则 null。 */
  actual_minutes: number | null
  /** summary：底下还有几条 work 没记实际耗时。work：永远 null。 */
  unmeasured_tasks: number | null
  /** 不早于该日；null = Backlog。summary 上是后代最早值。 */
  planned_start_on: string | null
  /** 第一次被选入任何一周的日期，只读且不会随改期移动。 */
  first_planned_on: string | null
  /** summary：后代中仍在 Backlog 的 work 数；work 为 null。 */
  unscheduled_tasks: number | null
  /** 继承所属需求的当前优先级，只读。1 最高，3 普通。 */
  priority: TaskPriority
  due_on: string | null
  started_at: string | null
  completed_at: string | null
  assigned_at: string | null
  inserted_at: string | null
  updated_at: string | null
}

export type TaskListFilter = {
  repo_id?: string
  kind?: TaskKind
  status?: TaskStatus
  parent_id?: string | 'none'
  assignee_id?: string | 'none'
  document_id?: string
  live?: boolean
  overdue?: boolean
  priority?: TaskPriority
  scheduled?: boolean
  sort?: TaskSort
}

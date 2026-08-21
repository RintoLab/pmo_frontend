/**
 * 任务域（执行层）。
 *
 * 与文档编辑循环正交：任务消费文档，不参与批注 / 提案。
 * `GET /projects/{slug}/tasks` 与 `POST /documents/{id}/file_breakdown` 同构：
 * 扁平一维、按创建（文档）顺序，带 `parent_id`，前端自己拼树。
 */

export type TaskKind = 'work' | 'summary'
export type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled'

/** 三点估时，单位分钟。`expected` 是 PERT 加权，只读。 */
export interface TaskEstimate {
  optimistic: number
  likely: number
  pessimistic: number
  expected: number
}

export interface Task {
  id: string
  project_id: string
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
  /**
   * 汇总节点：底下有几条 work 后代没填估时。work 行为 null。
   * 和 estimate 一起读：estimate 为 null 不是 0。
   */
  unestimated_tasks: number | null
  due_on: string | null
  started_at: string | null
  completed_at: string | null
  assigned_at: string | null
  inserted_at: string | null
  updated_at: string | null
}

export type TaskListFilter = {
  kind?: TaskKind
  status?: TaskStatus
  parent_id?: string | 'none'
  assignee_id?: string | 'none'
  document_id?: string
  live?: boolean
  overdue?: boolean
}

import type { Task, TaskDifficulty } from '@/types/tasks'

export interface ScheduleAllocation {
  /** 该任务在这一天占用的分钟，不是任务总估时。 */
  minutes: number
  task: Task
}

export interface ScheduleDay {
  day: string
  allocated: number
  capacity: number
  tasks: ScheduleAllocation[]
}

export interface ScheduleWeek {
  /** 周一，亦是这一周迭代的唯一标识。 */
  week: string
  /** 该周仍可用于预测的总分钟；当前周不含已经过去的天。 */
  capacity: number
  calendar_known: boolean
  allocated: number
  days: ScheduleDay[]
  /** 本周容量不足而未装下。 */
  overflow: Task[]
  /** 因未装下的前置而无法装箱。 */
  blocked: Task[]
}

export type ScheduleResponse = { data: ScheduleWeek[] }

export interface HistoryRecord {
  task: Task
  started_on: string
  completed_on: string | null
  planned_on: string | null
  first_planned_on: string | null
  /** 负数提前、0 准时、正数延后、null 从未排期。 */
  slip_weeks: number | null
  expected_minutes: number | null
  actual_minutes: number | null
}

export type HistoryResponse = { data: HistoryRecord[] }

/** `task_id` 要等待 `depends_on_id`。 */
export interface TaskEdge {
  task_id: string
  depends_on_id: string
}

export type TaskEdgeListResponse = { data: TaskEdge[] }

export interface CalibrationWeek {
  week: string
  completed: number
  comparable: number
  expected_minutes: number
  actual_minutes: number
  unestimated: number
  unmeasured: number
}

export interface CalibrationRung {
  difficulty: TaskDifficulty
  tasks: number
  measured: number
  median_actual_minutes: number | null
}

export interface CalibrationData {
  weeks: CalibrationWeek[]
  difficulty: CalibrationRung[]
}

export type CalibrationResponse = { data: CalibrationData }

export type CalendarDayKind = 'holiday' | 'workday'

export interface CalendarLeave {
  /** 从基础容量中扣除的分钟；全天请假由客户端写入 1440。 */
  minutes: number
  name: string | null
  inserted_at: string | null
  updated_at: string | null
}

export interface CalendarDay {
  day: string
  /** 导入日历的例外；仅请假时为 null。 */
  kind: CalendarDayKind | null
  name: string | null
  leave: CalendarLeave | null
  base_capacity_minutes: number
  capacity_minutes: number
  inserted_at: string | null
  updated_at: string | null
}

export interface CalendarImport {
  year: number
  source: string
  updated_at: string | null
}

export interface CalendarDaysResponse {
  data: CalendarDay[]
  imports: CalendarImport[]
}

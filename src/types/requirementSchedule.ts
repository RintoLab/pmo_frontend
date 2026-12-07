import type { RequirementOverview } from './requirements'

export interface RequirementScheduleIntent {
  requirement_id: string
  /** Earliest requested civil date; use allocations for the assigned days. */
  planned_start_on: string
}

export interface RequirementScheduleResult extends RequirementScheduleIntent {
  added: RequirementScheduleIntent[]
  skipped: { requirement_id: string; reason: 'unestimated' | 'already_scheduled' | 'no_capacity' }[]
  added_count: number
  skipped_count: number
}

export interface RequirementAllocation {
  requirement_id: string
  day: string
  minutes: number
}

export interface RequirementScheduleDay {
  day: string
  conflict_minutes: number
  capacity: number
  allocated: number
  calendar_known: boolean
  allocations: RequirementAllocation[]
}

export interface RequirementScheduleWeek {
  week: string
  /** Sum of daily overages, even when the week has spare capacity overall. */
  conflict_minutes: number
  capacity: number
  allocated: number
  calendar_known: boolean
  days: RequirementScheduleDay[]
}

export interface RequirementScheduleResponse {
  /** Current Asia/Shanghai civil date, independent of the selected window. */
  today: string
  data: RequirementScheduleWeek[]
}

/** Planning uses requirement tracking, never Task workload, to show estimates and actuals. */
export type PlanningRequirement = Pick<RequirementOverview,
  'id' | 'parent_id' | 'project_id' | 'project' | 'child_count' | 'title' | 'priority' | 'status' |
  'tracking' | 'archived_at'> & { planned_start_on: string | null }

export type AllocatedRequirement = PlanningRequirement & { allocations: RequirementAllocation[] }

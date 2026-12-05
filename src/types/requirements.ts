import type { ProjectSummary } from '@/types/api'
import type { TaskPriority } from '@/types/tasks'
import type { RequirementStatus, RequirementTracking } from './requirementLifecycle'
import type { Document } from '@/types/docs'

export type RequirementSort = 'created' | 'updated' | 'priority'

export type RequirementProject = Pick<ProjectSummary, 'id' | 'slug' | 'name' | 'status'>
export type { RequirementStatus } from './requirementLifecycle'
export type RequirementOverview = Requirement & { project: RequirementProject }
export type RequirementByIdDetail = Requirement & {
  project?: RequirementProject
  documents: Document[]
  multica_issues: { issue_id: string; url: string | null }[]
}
export type RequirementDetail = RequirementByIdDetail & { project: RequirementProject }

export interface Requirement {
  id: string
  project_id: string
  parent_id: string | null
  child_count: number
  priority: TaskPriority
  workload: RequirementWorkload
  title: string
  description: string
  status: RequirementStatus
  status_sequence: number
  tracking: RequirementTracking
  stage: 'spec' | 'plan' | 'task' | null
  archived_at: string | null
  inserted_at: string
  updated_at: string
}

export interface RequirementInput {
  priority?: TaskPriority
  title: string
  description: string
}

export type RequirementUpdateInput = Partial<RequirementInput> & { status?: never }

/** Parent assignment is supported on creation only. */
export type RequirementCreateInput = RequirementInput & { parent_id?: string | null }

export interface RequirementWorkload {
  task_count: number
  remaining_task_count: number
  unplanned_requirement_count: number
  estimate: {
    total: RequirementEstimate | null
    remaining: RequirementEstimate | null
    unestimated_tasks: number
    unestimated_tasks_remaining: number
  }
}

export interface RequirementEstimate {
  optimistic: number
  likely: number
  pessimistic: number
  expected: number
}

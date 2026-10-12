import type { ProjectSummary } from '@/types/api'
import type { TaskPriority } from '@/types/tasks'
import type { Job } from '@/types/jobs'
import type { Document } from '@/types/docs'

export type RequirementSort = 'created' | 'updated' | 'priority'

export type RequirementProject = Pick<ProjectSummary, 'id' | 'slug' | 'name' | 'status'>
export type RequirementStatus = 'draft' | 'analyzed' | 'active' | 'completed' | 'cancelled'
export type RequirementOverview = Requirement & { project: RequirementProject }
export type RequirementDetail = RequirementOverview & { documents: Document[] }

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

export type RequirementUpdateInput = Partial<RequirementInput> & { status?: 'draft' | 'analyzed' | 'active' | 'completed' }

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

export interface RequirementEstimationEntry {
  requirement_id: string
  title: string
  job: Job | null
  reason: 'no_tasks' | 'no_pending_tasks' | 'already_estimated' | null
}

export type RequirementStatus = 'draft' | 'active' | 'completed' | 'cancelled'

export interface Requirement {
  id: string
  project_id: string
  title: string
  description: string
  status: RequirementStatus
  archived_at: string | null
  inserted_at: string
  updated_at: string
}

export interface RequirementInput {
  title: string
  description: string
}

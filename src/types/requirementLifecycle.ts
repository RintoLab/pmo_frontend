/** REST contract: pmo_backend/openapi.yaml, RINTO-125. Workload is a separate Task metric. */
export const requirementStatuses = [
  'waiting_analysis', 'analyzing', 'waiting_execution', 'executing',
  'waiting_acceptance', 'accepting', 'completed', 'cancelled',
] as const
export type RequirementStatus = typeof requirementStatuses[number]

export function isOpenRequirement(status: RequirementStatus) {
  return status !== 'completed' && status !== 'cancelled'
}

export interface RequirementReviewEvidence {
  issue_id: string
  evidence: string
}

export interface RequirementTransitionInput {
  command_id: string
  expected_sequence: number
  to_status: RequirementStatus
  review_evidence?: RequirementReviewEvidence
}

export interface RequirementStatusEntry {
  id: string
  requirement_id: string
  actor_id: string | null
  sequence: number
  from_status: RequirementStatus | null
  to_status: RequirementStatus
  occurred_at: string
  command_id: string | null
  source: 'rest' | 'mcp' | 'internal' | 'multica_review_pass'
  review_evidence: RequirementReviewEvidence | null
  leaf_at_transition: boolean
}

export interface RequirementStatusLog {
  requirement_id: string
  status: RequirementStatus
  status_sequence: number
  as_of: string
  effective_minutes: number
  entries: RequirementStatusEntry[]
}

export const requirementComplexities = [1, 2, 3, 4, 5] as const
export const requirementDifficulties = [1, 2, 3, 5, 8, 13, 21] as const
/** Full-duration effective minutes, from start to delivery, excluding waits. */
export interface RequirementEstimateInput {
  optimistic: number
  likely: number
  pessimistic: number
  difficulty: typeof requirementDifficulties[number]
  complexity: typeof requirementComplexities[number]
}

/** Fields used by the tracking display (a projection, not an estimate write payload). */
export type RequirementLeafEstimate = Omit<RequirementEstimateInput, 'complexity'> & { readonly expected: number }
export type RequirementSavedEstimate = RequirementEstimateInput & { readonly expected: number }
export type RequirementAggregateEstimate = Omit<RequirementLeafEstimate, 'difficulty'>

export interface RequirementLeafTracking {
  kind: 'leaf'
  as_of: string
  status_since: string | null
  effective_minutes: number
  /** Last successful estimate, retained after closure; null only if unestimated. */
  estimate: RequirementLeafEstimate | null
}

export interface RequirementAggregateTracking {
  kind: 'aggregate'
  as_of: string
  total_leaves: number
  completed_leaves: number
  cancelled_leaves: number
  missing_estimates: number
  /** Known full-duration estimates across the rollup's leaves, including completed ones; null if all are unestimated. */
  estimate: RequirementAggregateEstimate | null
  effective_minutes: number
}

export type RequirementTracking = RequirementLeafTracking | RequirementAggregateTracking

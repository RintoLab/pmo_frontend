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
  scope_revision: number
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
  scope_revision: number
  as_of: string
  effective_minutes: number
  entries: RequirementStatusEntry[]
}

export type EstimateKind = 'initial' | 'reestimate'
export interface RequirementEstimateInput {
  request_id: string
  kind: EstimateKind
  expected_sequence: number
  expected_scope_revision: number
}

export interface EstimateResult {
  estimated_minutes: number
  difficulty: string
  rationale: string
  uncertainty: string
  skill_version: string
  reference_snapshot_ids: string[]
}

interface FrozenEstimateRequest {
  id: string
  requirement_id: string
  requested_by: string
  kind: EstimateKind
  basis: 'remaining'
  attempt: number
  scope_revision: number
  status_sequence: number
  cutoff_at: string
  effective_seconds_at_cutoff: number
  input: { title: string; description: string; status: RequirementStatus }
}

export type EstimateSnapshot = FrozenEstimateRequest & {
  state: 'succeeded'
  result: EstimateResult
  failure_reason: null
  estimated_by: string
  resolved_at: string
  current_at_submission: boolean
}

export type RequirementEstimateRequest = EstimateSnapshot | (FrozenEstimateRequest & (
  | { state: 'pending'; result: null; failure_reason: null; estimated_by: null; resolved_at: null; current_at_submission: null }
  | { state: 'failed'; result: null; failure_reason: string; estimated_by: string; resolved_at: string; current_at_submission: null }
))

export interface RequirementLeafTracking {
  kind: 'leaf'
  as_of: string
  status_since: string | null
  effective_minutes: number
  /** Null is an unknown balance, not zero. Closed leaves have zero remaining. */
  remaining_minutes: number | null
  current_estimate: EstimateSnapshot | null
  latest_request: Pick<RequirementEstimateRequest, 'id' | 'state' | 'attempt' | 'failure_reason'> | null
}

export interface RequirementAggregateTracking {
  kind: 'aggregate'
  as_of: string
  total_leaves: number
  completed_leaves: number
  cancelled_leaves: number
  missing_estimates: number
  /** Only the known leaf balances; a partial sum when missing_estimates > 0. */
  remaining_minutes: number
  effective_minutes: number
}

export type RequirementTracking = RequirementLeafTracking | RequirementAggregateTracking

export type EstimateComparison =
  | { state: 'awaiting_completion' }
  | { state: 'incomparable'; reason: 'scope_changed'; completion_sequence: number }
  | { state: 'comparable'; completion_sequence: number; actual_minutes: number; error_minutes: number }

export interface RequirementEstimateHistory {
  requirement_id: string
  snapshots: { snapshot: EstimateSnapshot; comparison: EstimateComparison }[]
  calibration: {
    kind: EstimateKind
    skill_version: string
    sample_count: number
    mean_error_minutes: number
    mean_absolute_error_minutes: number
  }[]
}

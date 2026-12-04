import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { requirementStatuses, type RequirementEstimateRequest, type RequirementStatusEntry, type RequirementStatusLog,
  type RequirementTracking, type RequirementEstimateHistory, type EstimateSnapshot } from '@/types/requirementLifecycle'

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string'
const nullableText = (v: unknown) => v === null || text(v)
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const nonnegative = (v: unknown) => number(v) && v >= 0
const count = (v: unknown) => nonnegative(v) && Number.isSafeInteger(v)
const version = (v: unknown) => count(v) && v !== 0
const status = (v: unknown) => requirementStatuses.some(s => s === v)
const estimateKind = (v: unknown) => v === 'initial' || v === 'reestimate'
const every = (v: unknown, check: (item: unknown) => boolean) => Array.isArray(v) && v.every(check)

export function invalidLifecycleResponse(): never {
  throw new ApiError({ status: 200, code: 'invalid_response', message: translate(getActiveLocale(), 'error.network.invalidJson') })
}

export async function readData<T>(response: Promise<unknown>, check: (v: unknown) => v is T) {
  const envelope = await response
  if (!record(envelope) || !check(envelope.data)) invalidLifecycleResponse()
  return { data: envelope.data }
}

export function isStatusEntry(v: unknown): v is RequirementStatusEntry {
  return record(v) && text(v.id) && text(v.requirement_id) && nullableText(v.actor_id) && version(v.sequence) &&
    version(v.scope_revision) && (v.from_status === null || status(v.from_status)) && status(v.to_status) &&
    text(v.occurred_at) && nullableText(v.command_id) && typeof v.leaf_at_transition === 'boolean' &&
    ['rest', 'mcp', 'internal', 'multica_review_pass'].some(s => s === v.source) &&
    (v.review_evidence === null || (record(v.review_evidence) && text(v.review_evidence.issue_id) && text(v.review_evidence.evidence)))
}

export function isStatusLog(v: unknown): v is RequirementStatusLog {
  return record(v) && text(v.requirement_id) && status(v.status) && version(v.status_sequence) && version(v.scope_revision) &&
    text(v.as_of) && nonnegative(v.effective_minutes) && every(v.entries, isStatusEntry)
}

export function isEstimateRequest(v: unknown): v is RequirementEstimateRequest {
  if (!record(v) || !text(v.id) || !text(v.requirement_id) || !text(v.requested_by) || !estimateKind(v.kind) ||
      v.basis !== 'remaining' || !version(v.attempt) || !version(v.scope_revision) || !version(v.status_sequence) ||
      !text(v.cutoff_at) || !nonnegative(v.effective_seconds_at_cutoff) || !record(v.input) ||
      !text(v.input.title) || !text(v.input.description) || !status(v.input.status)) return false
  if (v.state === 'pending') return v.failure_reason === null && v.result === null && v.resolved_at === null &&
    v.estimated_by === null && v.current_at_submission === null
  if (!text(v.resolved_at) || !text(v.estimated_by)) return false
  if (v.state === 'failed') return text(v.failure_reason) && v.result === null && v.current_at_submission === null
  const r = v.result
  return v.state === 'succeeded' && v.failure_reason === null && typeof v.current_at_submission === 'boolean' && record(r) &&
    count(r.estimated_minutes) && text(r.difficulty) && text(r.rationale) && text(r.uncertainty) && text(r.skill_version) &&
    every(r.reference_snapshot_ids, text)
}

const snapshot = (v: unknown): v is EstimateSnapshot => isEstimateRequest(v) && v.state === 'succeeded'

export function isTracking(v: unknown): v is RequirementTracking {
  if (!record(v) || !text(v.as_of) || !nonnegative(v.effective_minutes)) return false
  if (v.kind === 'aggregate') return count(v.total_leaves) && count(v.completed_leaves) && count(v.cancelled_leaves) &&
    count(v.missing_estimates) && nonnegative(v.remaining_minutes)
  const latest = v.latest_request
  return v.kind === 'leaf' && nullableText(v.status_since) && (v.remaining_minutes === null || nonnegative(v.remaining_minutes)) &&
    (v.current_estimate === null || snapshot(v.current_estimate)) && (latest === null || (record(latest) && text(latest.id) &&
      version(latest.attempt) && (latest.state === 'failed' ? text(latest.failure_reason) :
        (latest.state === 'succeeded' || latest.state === 'pending') && latest.failure_reason === null)))
}

function comparison(v: unknown) {
  if (!record(v)) return false
  if (v.state === 'awaiting_completion') return true
  if (!version(v.completion_sequence)) return false
  if (v.state === 'incomparable') return v.reason === 'scope_changed'
  return v.state === 'comparable' && nonnegative(v.actual_minutes) && number(v.error_minutes)
}

export function isHistory(v: unknown): v is RequirementEstimateHistory {
  return record(v) && text(v.requirement_id) &&
    every(v.snapshots, row => record(row) && snapshot(row.snapshot) && comparison(row.comparison)) &&
    every(v.calibration, row => record(row) && estimateKind(row.kind) && text(row.skill_version) &&
      count(row.sample_count) && number(row.mean_error_minutes) && nonnegative(row.mean_absolute_error_minutes))
}

export function hasLifecycleFields(v: unknown) {
  return record(v) && status(v.status) && version(v.scope_revision) && version(v.status_sequence) && isTracking(v.tracking)
}

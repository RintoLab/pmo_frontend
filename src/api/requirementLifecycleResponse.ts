import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { requirementStatuses, requirementDifficulties, requirementComplexities, maxReportedMinutes, type RequirementSavedEstimate, type RequirementLeafEstimate, type RequirementStatusEntry, type RequirementStatusLog,
  type RequirementTracking, type RequirementAggregateEstimate } from '@/types/requirementLifecycle'

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string'
const nullableText = (v: unknown) => v === null || text(v)
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const nonnegative = (v: unknown) => number(v) && v >= 0
const count = (v: unknown): v is number => nonnegative(v) && Number.isSafeInteger(v)
const version = (v: unknown) => count(v) && v !== 0
const status = (v: unknown) => requirementStatuses.some(s => s === v)
const every = (v: unknown, check: (item: unknown) => boolean) => Array.isArray(v) && v.every(check)

export function invalidLifecycleResponse(): never {
  throw new ApiError({ status: 200, code: 'invalid_response', message: translate(getActiveLocale(), 'requirements.lifecycle.refreshVersion') })
}

export async function readData<T>(response: Promise<unknown>, check: (v: unknown) => v is T) {
  const envelope = await response
  if (!record(envelope) || !check(envelope.data)) invalidLifecycleResponse()
  return { data: envelope.data }
}

export function isStatusEntry(v: unknown): v is RequirementStatusEntry {
  return record(v) && text(v.id) && text(v.requirement_id) && nullableText(v.actor_id) && version(v.sequence) &&
    (v.from_status === null || status(v.from_status)) && status(v.to_status) &&
    text(v.occurred_at) && nullableText(v.command_id) && typeof v.leaf_at_transition === 'boolean' &&
    ['rest', 'mcp', 'internal'].some(s => s === v.source) && !('review_evidence' in v) &&
    (v.reported_minutes === null || (count(v.reported_minutes) && v.reported_minutes <= maxReportedMinutes))
}

export function isStatusLog(v: unknown): v is RequirementStatusLog {
  return record(v) && text(v.requirement_id) && status(v.status) && version(v.status_sequence) &&
    text(v.as_of) && nonnegative(v.effective_minutes) && every(v.entries, isStatusEntry)
}

function isTimeEstimate(v: unknown): v is RequirementAggregateEstimate {
  return record(v) && count(v.optimistic) && count(v.likely) && count(v.pessimistic) && count(v.expected) &&
    v.optimistic <= v.likely && v.likely <= v.pessimistic && v.optimistic <= v.expected && v.expected <= v.pessimistic
}

export function isLeafEstimate(v: unknown): v is RequirementLeafEstimate {
  return isTimeEstimate(v) && v.pessimistic <= 2147483647 && 'difficulty' in v && requirementDifficulties.some(d => d === v.difficulty)
}

export function isSavedEstimate(v: unknown): v is RequirementSavedEstimate {
  return isLeafEstimate(v) && 'complexity' in v && requirementComplexities.some(c => c === v.complexity)
}

export function isTracking(v: unknown): v is RequirementTracking {
  if (!record(v) || !text(v.as_of) || !nonnegative(v.effective_minutes)) return false
  if (v.kind === 'leaf') return nullableText(v.status_since) && (v.estimate === null || isLeafEstimate(v.estimate))
  return v.kind === 'aggregate' && count(v.total_leaves) && count(v.completed_leaves) && !('failed_leaves' in v) && count(v.cancelled_leaves) &&
    count(v.missing_estimates) && (v.estimate === null || (isTimeEstimate(v.estimate) && !('difficulty' in v.estimate)))
}

export function hasLifecycleFields(v: unknown) {
  return record(v) && status(v.status) && version(v.status_sequence) && isTracking(v.tracking)
}

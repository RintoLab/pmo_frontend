import { api } from '@/api/client'
import type { RequirementEstimateInput, RequirementTransitionInput } from '@/types/requirementLifecycle'
import { isEstimateRequest, isHistory, isStatusEntry, isStatusLog, isTracking, readData } from './requirementLifecycleResponse'

const base = (id: string) => `/requirements/${encodeURIComponent(id)}`
const requestPath = (id: string, requestId: string) => `${base(id)}/estimate-requests/${encodeURIComponent(requestId)}`

/** Use the caller's command ID and observed sequence, including on replay. */
export function transitionRequirement(id: string, input: RequirementTransitionInput) {
  return readData(api.post<unknown>(`${base(id)}/transitions`, input), isStatusEntry)
}

export function getRequirementStatusLog(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${base(id)}/status-log`, signal), isStatusLog)
}

export function getRequirementTracking(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${base(id)}/tracking`, signal), isTracking)
}

export function getRequirementEstimateHistory(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${base(id)}/estimate-history`, signal), isHistory)
}

export function requestRequirementEstimate(id: string, input: RequirementEstimateInput) {
  return readData(api.post<unknown>(`${base(id)}/estimate-requests`, input), isEstimateRequest)
}

export function getRequirementEstimateRequest(id: string, requestId: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(requestPath(id, requestId), signal), isEstimateRequest)
}

/** Same request and frozen cutoff, not a new reestimate. Resolution is MCP-only. */
export function retryRequirementEstimate(id: string, requestId: string, expectedAttempt: number) {
  return readData(api.post<unknown>(`${requestPath(id, requestId)}/retry`, { expected_attempt: expectedAttempt }), isEstimateRequest)
}

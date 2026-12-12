import { api } from '@/api/client'
import type { RequirementEstimateInput, RequirementTransitionInput } from '@/types/requirementLifecycle'
import { isSavedEstimate, isStatusEntry, isStatusLog, isTracking, readData } from './requirementLifecycleResponse'

const base = (id: string) => `/requirements/${encodeURIComponent(id)}`

/** Use the caller's command ID and observed sequence, including on replay. */
export function transitionRequirement(id: string, input: RequirementTransitionInput, signal?: AbortSignal) {
  return readData(api.post<unknown>(`${base(id)}/transitions`, input, signal), isStatusEntry)
}

export function getRequirementStatusLog(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${base(id)}/status-log`, signal), isStatusLog)
}

export function getRequirementTracking(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${base(id)}/tracking`, signal), isTracking)
}

/** Replace the complete group. Read-only PERT and other response fields never go on the wire. */
export function setRequirementEstimate(id: string, { optimistic, likely, pessimistic, difficulty, complexity }: RequirementEstimateInput) {
  return readData(api.put<unknown>(`${base(id)}/estimate`, { optimistic, likely, pessimistic, difficulty, complexity }), isSavedEstimate)
}

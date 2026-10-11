import { api } from '@/api/client'
import type { Job } from '@/types/jobs'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Task } from '@/types/tasks'
import type { Requirement, RequirementCreateInput, RequirementDetail, RequirementUpdateInput, RequirementOverview, RequirementEstimationEntry, RequirementSort } from '@/types/requirements'

function collectionPath(slug: string) {
  return `/projects/${encodeURIComponent(slug)}/requirements`
}

function requirementPath(slug: string, id: string) {
  return `${collectionPath(slug)}/${encodeURIComponent(id)}`
}

export function listRequirementOverview(signal?: AbortSignal, sort?: RequirementSort, parentId?: string) {
  const params = new URLSearchParams()
  if (sort) params.set('sort', sort)
  if (parentId) params.set('parent_id', parentId)
  const query = params.size ? `?${params}` : ''
  return api.get<ListResponse<RequirementOverview>>(`/requirements${query}`, signal)
}

export type RequirementScheduleResult = {
  requirement_id: string
  planned_start_on: string
  tasks: Task[]
  skipped: Array<{ task_id: string; reason: 'not_live' | 'already_scheduled' }>
}

export function scheduleRequirement(id: string, plannedStartOn: string) {
  return api.post<DataResponse<RequirementScheduleResult>>(
    `/requirements/${encodeURIComponent(id)}/schedule`,
    { planned_start_on: plannedStartOn },
  )
}

export function listRequirements(slug: string, signal?: AbortSignal, parentId?: string, sort?: RequirementSort) {
  const params = new URLSearchParams()
  if (parentId) params.set('parent_id', parentId)
  if (sort) params.set('sort', sort)
  const query = params.size ? `?${params}` : ''
  return api.get<ListResponse<Requirement>>(`${collectionPath(slug)}${query}`, signal)
}

export function getRequirement(slug: string, id: string, signal?: AbortSignal) {
  return api.get<DataResponse<RequirementDetail>>(requirementPath(slug, id), signal)
}

export function createRequirement(slug: string, input: RequirementCreateInput) {
  return api.post<DataResponse<RequirementDetail>>(collectionPath(slug), input)
}

export function updateRequirement(slug: string, id: string, input: RequirementUpdateInput) {
  return api.patch<DataResponse<RequirementDetail>>(requirementPath(slug, id), input)
}

export function archiveRequirement(slug: string, id: string) {
  return api.delete(requirementPath(slug, id))
}

export function estimateRequirements(ids: string[]) {
  return api.post<ListResponse<RequirementEstimationEntry>>('/requirements/estimate', { requirement_ids: ids })
}

export function prioritizeRequirement(id: string) {
  return api.post<DataResponse<Job>>(`/requirements/${encodeURIComponent(id)}/prioritize`, {})
}

export function getRequirementById(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<RequirementDetail>>(`/requirements/${encodeURIComponent(id)}`, signal)
}

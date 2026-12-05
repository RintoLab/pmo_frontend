import { hasLifecycleFields, invalidLifecycleResponse } from './requirementLifecycleResponse'
import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Task } from '@/types/tasks'
import type { Requirement, RequirementCreateInput, RequirementByIdDetail, RequirementDetail, RequirementUpdateInput, RequirementOverview, RequirementSort } from '@/types/requirements'

// A legacy response cannot safely drive a sequence-checked command or a tracking display.
async function detail<T extends Requirement>(response: Promise<DataResponse<T>>) {
  const body = await response
  if (!hasLifecycleFields(body?.data)) invalidLifecycleResponse()
  return body
}

async function list<T extends Requirement>(response: Promise<ListResponse<T>>) {
  const body = await response
  if (!Array.isArray(body?.data) || !body.data.every(hasLifecycleFields)) invalidLifecycleResponse()
  return body
}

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
  return list(api.get<ListResponse<RequirementOverview>>(`/requirements${query}`, signal))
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
  return list(api.get<ListResponse<Requirement>>(`${collectionPath(slug)}${query}`, signal))
}

export function getRequirement(slug: string, id: string, signal?: AbortSignal) {
  return detail(api.get<DataResponse<RequirementDetail>>(requirementPath(slug, id), signal))
}

export function createRequirement(slug: string, input: RequirementCreateInput) {
  return detail(api.post<DataResponse<RequirementDetail>>(collectionPath(slug), input))
}

export function updateRequirement(slug: string, id: string, input: RequirementUpdateInput) {
  return detail(api.patch<DataResponse<RequirementDetail>>(requirementPath(slug, id), input))
}

export function archiveRequirement(slug: string, id: string) {
  return api.delete(requirementPath(slug, id))
}

export function getRequirementById(id: string, signal?: AbortSignal) {
  return detail(api.get<DataResponse<RequirementByIdDetail>>(`/requirements/${encodeURIComponent(id)}`, signal))
}

import { hasLifecycleFields, invalidLifecycleResponse, readData } from './requirementLifecycleResponse'
import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import { DOCUMENT_KINDS, type DocumentKind } from '@/types/docs'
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

export type RequirementLabel = { id: string; name: string; value: string }
export type RequirementReference = { id: string; title: string; kind: DocumentKind }
export type RequirementSearch = {
  name: string; priority?: Requirement['priority']; status?: Requirement['status'];
  labelIds: readonly string[]; match: 'any' | 'all'
}

const withSlug = (slug?: string) => slug ? collectionPath(slug) : '/requirements'

// The complete matched tree (no limit) uses the same all-level scope as the candidates.
export function searchRequirements(filters: RequirementSearch, sort: RequirementSort, slug?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ parent_id: 'all', sort })
  if (filters.name.trim()) params.set('name', filters.name.trim())
  if (filters.priority) params.set('priority', String(filters.priority))
  if (filters.status) params.set('status', filters.status)
  if (filters.labelIds.length) {
    params.set('label_ids', filters.labelIds.join(','))
    params.set('label_match', filters.match)
  }
  return list(api.get<ListResponse<Requirement>>(`${withSlug(slug)}?${params}`, signal))
}

export function listRequirementLabels(slug?: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${withSlug(slug)}/label-candidates?parent_id=all`, signal),
    (rows): rows is RequirementLabel[] => Array.isArray(rows) && rows.every(row => row && typeof row.id === 'string' && typeof row.name === 'string' && typeof row.value === 'string'))
}

export function listRequirementReferences(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`/requirements/${encodeURIComponent(id)}/document-references`, signal),
    (rows): rows is RequirementReference[] => Array.isArray(rows) && rows.every(row => row && typeof row.id === 'string' && typeof row.title === 'string' && DOCUMENT_KINDS.some(kind => kind === row.kind)))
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

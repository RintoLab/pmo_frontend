import { hasLifecycleFields, invalidLifecycleResponse, readData } from './requirementLifecycleResponse'
import { isLabels, type Label } from './labels'
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import type { DataResponse, ListResponse } from '@/types/api'
import { DOCUMENT_KINDS, type DocumentKind } from '@/types/docs'
import type { Requirement, RequirementCreateInput, RequirementDetail, RequirementSort } from '@/types/requirements'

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

function requirementPath(id: string) {
  return `/requirements/${encodeURIComponent(id)}`
}

export type RequirementLabel = Label
export type RequirementReference = { id: string; title: string; kind: DocumentKind }
export type RequirementSearch = {
  name: string; priority?: Requirement['priority']; status?: Requirement['status'];
  labelIds: readonly string[]; match: 'any' | 'all'
}

// The complete matched tree (no limit) uses the same all-level scope as the candidates.
export function searchRequirements(filters: RequirementSearch, sort: RequirementSort, signal?: AbortSignal) {
  const params = new URLSearchParams({ parent_id: 'all', sort })
  if (filters.name.trim()) params.set('name', filters.name.trim())
  if (filters.priority) params.set('priority', String(filters.priority))
  if (filters.status) params.set('status', filters.status)
  if (filters.labelIds.length) {
    params.set('label_ids', filters.labelIds.join(','))
    params.set('label_match', filters.match)
  }
  return list(api.get<ListResponse<Requirement>>(`/requirements?${params}`, signal))
}

export function listRequirementLabels(signal?: AbortSignal) {
  return readData(api.get<unknown>('/requirements/label-candidates?parent_id=all', signal), isLabels)
}

export function listRequirementReferences(id: string, signal?: AbortSignal) {
  return readData(api.get<unknown>(`${requirementPath(id)}/document-references`, signal),
    (rows): rows is RequirementReference[] => Array.isArray(rows) && rows.every(row => row && typeof row.id === 'string' && typeof row.title === 'string' && DOCUMENT_KINDS.some(kind => kind === row.kind)))
}

export function listRequirements(signal?: AbortSignal, parentId?: string, sort?: RequirementSort) {
  const params = new URLSearchParams()
  if (parentId) params.set('parent_id', parentId)
  if (sort) params.set('sort', sort)
  const query = params.size ? `?${params}` : ''
  return list(api.get<ListResponse<Requirement>>(`/requirements${query}`, signal))
}

export async function createRequirement(input: RequirementCreateInput) {
  const { data } = await api.post<DataResponse<unknown>>('/requirements', input)
  if (data && typeof data === 'object') {
    if ('result' in data && data.result === 'committed') return { result: 'committed' } as const
    if ('id' in data && typeof data.id === 'string' && data.id && 'title' in data && typeof data.title === 'string') {
      return { result: 'created', id: data.id, title: data.title } as const
    }
  }
  throw new ApiError({ status: 201, code: 'invalid_json', message: 'Invalid requirement creation receipt' })
}

export function archiveRequirement(id: string) {
  return api.delete(requirementPath(id))
}

export function getRequirementById(id: string, signal?: AbortSignal) {
  return detail(api.get<DataResponse<RequirementDetail>>(requirementPath(id), signal))
}

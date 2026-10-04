import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type { Requirement, RequirementInput } from '@/types/requirements'

function collectionPath(slug: string) {
  return `/projects/${encodeURIComponent(slug)}/requirements`
}

function requirementPath(slug: string, id: string) {
  return `${collectionPath(slug)}/${encodeURIComponent(id)}`
}

export function listRequirements(slug: string, signal?: AbortSignal) {
  return api.get<ListResponse<Requirement>>(collectionPath(slug), signal)
}

export function getRequirement(slug: string, id: string, signal?: AbortSignal) {
  return api.get<DataResponse<Requirement>>(requirementPath(slug, id), signal)
}

export function createRequirement(slug: string, input: RequirementInput) {
  return api.post<DataResponse<Requirement>>(collectionPath(slug), input)
}

export function updateRequirement(slug: string, id: string, input: Partial<RequirementInput>) {
  return api.patch<DataResponse<Requirement>>(requirementPath(slug, id), input)
}

export function archiveRequirement(slug: string, id: string) {
  return api.delete(requirementPath(slug, id))
}

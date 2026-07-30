import { api } from '@/api/client'
import type {
  DataResponse,
  ListResponse,
  Project,
  ProjectCreateInput,
  ProjectSummary,
  ProjectUpdateInput,
} from '@/types/api'

export function listProjects(signal?: AbortSignal) {
  return api.get<ListResponse<ProjectSummary>>('/projects', signal)
}

export function getProject(slug: string, signal?: AbortSignal) {
  return api.get<DataResponse<Project>>(`/projects/${encodeURIComponent(slug)}`, signal)
}

export function createProject(project: ProjectCreateInput, signal?: AbortSignal) {
  return api.post<DataResponse<Project>>('/projects', { project }, signal)
}

export function updateProject(
  slug: string,
  project: ProjectUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<Project>>(
    `/projects/${encodeURIComponent(slug)}`,
    { project },
    signal,
  )
}

export function archiveProject(slug: string, signal?: AbortSignal) {
  return api.delete(`/projects/${encodeURIComponent(slug)}`, signal)
}

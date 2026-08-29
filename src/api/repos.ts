import { api } from '@/api/client'
import type {
  DataResponse,
  ListResponse,
  ProjectRepo,
  ProjectRepoCreateInput,
  ProjectRepoUpdateInput,
} from '@/types/api'
import type { Job } from '@/types/jobs'

function base(slug: string) {
  return `/projects/${encodeURIComponent(slug)}/repos`
}

export function listProjectRepos(slug: string, signal?: AbortSignal) {
  return api.get<ListResponse<ProjectRepo>>(base(slug), signal)
}

export function getProjectRepo(slug: string, id: string, signal?: AbortSignal) {
  return api.get<DataResponse<ProjectRepo>>(`${base(slug)}/${id}`, signal)
}

export function createProjectRepo(
  slug: string,
  repo: ProjectRepoCreateInput,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<ProjectRepo>>(base(slug), repo, signal)
}

export function updateProjectRepo(
  slug: string,
  id: string,
  repo: ProjectRepoUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<ProjectRepo>>(`${base(slug)}/${id}`, repo, signal)
}

export function deleteProjectRepo(slug: string, id: string, signal?: AbortSignal) {
  return api.delete(`${base(slug)}/${id}`, signal)
}

export function syncProjectRepo(slug: string, id: string, signal?: AbortSignal) {
  return api.post<DataResponse<Job>>(
    `${base(slug)}/${encodeURIComponent(id)}/sync`,
    undefined,
    signal,
  )
}

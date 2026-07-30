import { api } from '@/api/client'
import type {
  DataResponse,
  ListResponse,
  RepoCredential,
  RepoCredentialCreateInput,
  RepoCredentialUpdateInput,
} from '@/types/api'

export function listRepoCredentials(signal?: AbortSignal) {
  return api.get<ListResponse<RepoCredential>>('/repo_credentials', signal)
}

export function getRepoCredential(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<RepoCredential>>(`/repo_credentials/${id}`, signal)
}

export function createRepoCredential(
  repo_credential: RepoCredentialCreateInput,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<RepoCredential>>(
    '/repo_credentials',
    { repo_credential },
    signal,
  )
}

export function updateRepoCredential(
  id: string,
  repo_credential: RepoCredentialUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<RepoCredential>>(
    `/repo_credentials/${id}`,
    { repo_credential },
    signal,
  )
}

export function deleteRepoCredential(id: string, signal?: AbortSignal) {
  return api.delete(`/repo_credentials/${id}`, signal)
}

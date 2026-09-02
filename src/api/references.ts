import { api } from '@/api/client'
import type {
  BacklinksResponse,
  ResolveReferencesResponse,
} from '@/types/references'

export const MAX_REFERENCES_PER_REQUEST = 200

export async function resolveReferences(
  uris: readonly string[],
  signal?: AbortSignal,
): Promise<ResolveReferencesResponse> {
  return api.post<ResolveReferencesResponse>('/references/resolve', { uris }, signal)
}

export async function listBacklinks(
  target: string,
  signal?: AbortSignal,
): Promise<BacklinksResponse> {
  const params = new URLSearchParams({ target })
  return api.get<BacklinksResponse>(`/backlinks?${params.toString()}`, signal)
}

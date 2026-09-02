import { api } from '@/api/client'
import type { ResolveReferencesResponse } from '@/types/references'

export const MAX_REFERENCES_PER_REQUEST = 200

export async function resolveReferences(
  uris: readonly string[],
  signal?: AbortSignal,
): Promise<ResolveReferencesResponse> {
  return api.post<ResolveReferencesResponse>('/references/resolve', { uris }, signal)
}

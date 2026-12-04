import { api, apiRequest } from '@/api/client'
import { getActiveLocale, translate } from '@/i18n'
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

// Navigate only to a root-relative resource page. The server owns the ID-to-page
// mapping; the client never treats an absolute URL or another /r/ as a destination.
export async function resolveReferenceTarget(type: string, id: string, signal?: AbortSignal): Promise<string> {
  const result = await apiRequest<unknown>(`/references/target/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, {
    signal, cache: 'no-store', redirect: 'error',
  })
  if (result && typeof result === 'object' && 'target_path' in result && typeof result.target_path === 'string') {
    const path = result.target_path
    // Resource page paths contain named segments, IDs and optional query parameters.
    // Reject non-paths, path normalization and stable-entry loops, without deriving a route by type.
    if (/^\/[a-z][a-z\d_-]*\/[a-z\d_-]+(?:\/[a-z\d_-]+)*(?:\?[a-z\d_=&-]+)?$/i.test(path) && !/^\/r\//i.test(path)) return path
  }
  throw new Error(translate(getActiveLocale(), 'reference.invalidTarget'))
}

export async function listBacklinks(
  target: string,
  signal?: AbortSignal,
): Promise<BacklinksResponse> {
  const params = new URLSearchParams({ target })
  return api.get<BacklinksResponse>(`/backlinks?${params.toString()}`, signal)
}

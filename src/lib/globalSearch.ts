import { api } from '@/api/client'
import { resolveReferences, resolveReferenceTarget } from '@/api/references'
import { parseInternalResourceLink } from '@/lib/resourceLinks'
import { documentIdFromLink } from '@/lib/documentLinks'
import { referenceRoute } from '@/lib/contentReferences'

export const searchTypes = ['document', 'block', 'annotation', 'task'] as const
export type SearchType = typeof searchTypes[number]
export interface SearchHit { uri: string; title?: string | null; excerpt?: string | null }

export function searchResources(q: string, type: SearchType, signal: AbortSignal) {
  const params = new URLSearchParams({ q, type, limit: '20' })
  if (type !== 'task') params.set('requirement_id', 'all')
  return api.get<{ data: SearchHit[] }>(`/search?${params}`, signal)
}

// Validate the pasted host but resolve only through the configured API.
export async function searchDestination(value: string, signal: AbortSignal) {
  if (/^rinto:\/\//i.test(value)) {
    const [ref] = (await resolveReferences([value], signal)).data
    return ref?.uri === value ? referenceRoute(ref) : null
  }
  const url = parseInternalResourceLink(value)
  if (!url) return null
  const document = documentIdFromLink(value)
  if (document && !url.search && !url.hash) return resolveReferenceTarget('document', document, signal)
  const match = /^\/r\/([a-z_]+)\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(url.pathname)
  if (!match || url.search || url.hash) return null
  return resolveReferenceTarget(match[1], match[2], signal)
}

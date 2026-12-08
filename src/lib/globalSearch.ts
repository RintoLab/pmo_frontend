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

const uuid = '[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}'
const stable = new RegExp(`^/r/([a-z_]+)/(${uuid})$`, 'i')
const resource = new RegExp(`^/(requirements|draft-books)/(${uuid})$`, 'i')
const child = new RegExp(`^/documents/(${uuid})(?:[?](block|annotation)=|/proposals/)(${uuid})$`, 'i')
const task = new RegExp(`^/planning[?]task=(${uuid})$`, 'i')

async function resolveUri(uri: string, signal: AbortSignal, owner?: string) {
  const [ref] = (await resolveReferences([uri], signal)).data
  return ref?.uri === uri && (!owner || ref.document_id?.toLowerCase() === owner.toLowerCase()) ? referenceRoute(ref) : null
}

// Validate the pasted host but resolve only through the configured API.
export async function searchDestination(value: string, signal: AbortSignal) {
  if (/^rinto:\/\//i.test(value)) {
    return resolveUri(value, signal)
  }
  const url = parseInternalResourceLink(value)
  if (!url || url.hash) return null
  const document = documentIdFromLink(value)
  if (document && !url.search && !url.hash) return resolveReferenceTarget('document', document, signal)
  const path = url.pathname + url.search
  const match = stable.exec(path)
  if (match) return resolveReferenceTarget(match[1], match[2], signal)
  const page = resource.exec(path)
  if (page) return resolveReferenceTarget(page[1] === 'requirements' ? 'requirement' : 'draft_book', page[2], signal)
  const nested = child.exec(path)
  if (nested) return resolveUri(`rinto://${nested[2] || 'proposal'}/${nested[3]}`, signal, nested[1])
  const planned = task.exec(path)
  return planned ? resolveUri(`rinto://task/${planned[1]}`, signal) : null
}

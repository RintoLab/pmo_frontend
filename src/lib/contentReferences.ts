import { parseMarkdownSegments } from '@/lib/markdownSegments'
import { requirementHomeLocation } from '@/lib/requirementLocation'
import { BARE_WORKSET_URI_SOURCE, worksetIdFromUri } from '@/lib/worksetLinks'
import type { BlockKind } from '@/types/docs'
import type { Backlink, ResolvedReference } from '@/types/references'

export type ReferenceMarkdownSource = {
  content: string
  kind?: BlockKind | null
}

const RINTO_LINK_RE = new RegExp(String.raw`\[[^\]\n]+\]\((rinto:\/\/[^)\s]+)\)|<(rinto:\/\/[^>\s]+)>|(${BARE_WORKSET_URI_SOURCE})`, 'gi')
const INLINE_CODE_RE = /`[^`\n]*`/g

function inlineReferenceUris(text: string): string[] {
  const visibleMarkdown = text.replace(INLINE_CODE_RE, '')
  const uris: string[] = []
  for (const match of visibleMarkdown.matchAll(RINTO_LINK_RE)) {
    const uri = match[1] ?? match[2] ?? match[3]
    if (uri) uris.push(uri)
  }
  return uris
}

/** Extract link destinations that the block renderer can actually render. */
export function referenceUrisFromMarkdown(source: ReferenceMarkdownSource): string[] {
  if (source.kind === 'code') return []
  return parseMarkdownSegments(source.content).flatMap((segment) =>
    segment.kind === 'code' ? [] : inlineReferenceUris(segment.content),
  )
}

export function collectReferenceUris(sources: readonly ReferenceMarkdownSource[]): string[] {
  return sources.flatMap(referenceUrisFromMarkdown)
}

export function referenceKey(uri: string): string | null {
  const match = uri.match(/^rinto:\/\/[^/]+\/(.+)$/i)
  return match?.[1] ?? null
}

export function referenceRoute(reference: ResolvedReference): string | null {
  if (reference.state !== 'ok') return null
  const key = referenceKey(reference.uri)
  switch (reference.type) {
    case 'workset': {
      const id = worksetIdFromUri(reference.uri)
      return id ? `/worksets/${encodeURIComponent(id)}` : null
    }
    case 'requirement': {
      if (!reference.project_slug?.trim() || !/^rinto:\/\/requirement\/[^/?#\s%]+$/i.test(reference.uri) || !key) return null
      const params = new URLSearchParams({ project: reference.project_slug, requirement: key })
      const location = requirementHomeLocation(params.toString())
      return `${location.pathname}${location.search}`
    }
    case 'document':
      return key ? `/documents/${encodeURIComponent(key)}` : null
    case 'block':
      return reference.document_id && key
        ? `/documents/${encodeURIComponent(reference.document_id)}?block=${encodeURIComponent(key)}`
        : null
    case 'annotation':
      return reference.document_id && key
        ? `/documents/${encodeURIComponent(reference.document_id)}?annotation=${encodeURIComponent(key)}`
        : null
    case 'proposal':
      return reference.document_id && key
        ? `/documents/${encodeURIComponent(reference.document_id)}/proposals/${encodeURIComponent(key)}`
        : null
    case 'project':
      return key ? `/projects/${encodeURIComponent(key)}` : null
    case 'task':
      return key ? `/planning?task=${encodeURIComponent(key)}` : null
    case 'conversation':
      return '/conversations'
    case 'attachment':
    default:
      return null
  }
}

/** Backlink responses do not expose a conversation id for message sources. */
export function backlinkRoute(backlink: Backlink): string | null {
  switch (backlink.source_type) {
    case 'document_block':
    case 'annotation':
    case 'annotation_reply':
      return backlink.document_id
        ? `/documents/${encodeURIComponent(backlink.document_id)}`
        : null
    case 'task':
      return `/planning?task=${encodeURIComponent(backlink.source_id)}`
    case 'message':
    default:
      return null
  }
}

import { parseMarkdownSegments } from '@/lib/markdownSegments'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const WORKSET_URI_SOURCE = `rinto://draft_book/${UUID}`
const WORKSET_URI = new RegExp(`^${WORKSET_URI_SOURCE}$`, 'i')

/** Only complete addresses become bare links; punctuation around pasted URLs stays outside. */
export const BARE_WORKSET_URI_SOURCE = String.raw`(?<![a-z0-9_/:])${WORKSET_URI_SOURCE}(?=$|[\s.,;:!"'<>()[\]{}，。！？；、（）])`

export function worksetUri(id: string): string {
  return `rinto://draft_book/${encodeURIComponent(id)}`
}

export function worksetIdFromUri(uri: string): string | null {
  return WORKSET_URI.test(uri) ? uri.slice('rinto://draft_book/'.length) : null
}

const TEXT_LINKS = new RegExp(
  '`+[^`]*`+' + String.raw`|\[([^\]\n]+)\]\((${WORKSET_URI_SOURCE})\)|<(${WORKSET_URI_SOURCE})>|(${BARE_WORKSET_URI_SOURCE})`,
  'gi',
)

/** Preserve chat prose and mention tokens while making workset references clickable. */
export function worksetTextLinks(text: string): { start: number; end: number; uri: string; label: string }[] {
  const code = parseMarkdownSegments(text).filter((segment) => segment.kind === 'code')
  const links = []
  for (const match of text.matchAll(TEXT_LINKS)) {
    const uri = match[2] ?? match[3] ?? match[4]
    if (!uri || code.some((segment) => match.index >= segment.sourceStart && match.index < segment.sourceEnd)) continue
    links.push({ start: match.index, end: match.index + match[0].length, uri, label: match[1] ?? uri })
  }
  return links
}

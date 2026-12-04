import { parseMarkdownSegments } from '@/lib/markdownSegments'
import { BARE_WORKSET_URI_SOURCE, worksetIdFromUri } from '@/lib/worksetLinks'

const RINTO = String.raw`rinto:\/\/[^\s)<>]+`
const CHAT_LINKS = new RegExp(
  '`+[^\x60]*`+' + String.raw`|\[([^\]\n]+)\]\((${RINTO})\)|<(${RINTO})>|(${BARE_WORKSET_URI_SOURCE})`,
  'gi',
)

/** Find rendered reference spans in plain chat text. Skip both fenced and inline code. */
export function chatTextLinks(text: string): { start: number; end: number; uri: string; label: string }[] {
  if (!/rinto:\/\//i.test(text)) return []
  const code = parseMarkdownSegments(text).filter((segment) => segment.kind === 'code')
  return Array.from(text.matchAll(CHAT_LINKS)).flatMap((match) => {
    const uri = match[2] ?? match[3] ?? match[4]
    if (!uri || (/^rinto:\/\/draft_book\//i.test(uri) && !worksetIdFromUri(uri)) ||
      code.some((segment) => match.index >= segment.sourceStart && match.index < segment.sourceEnd)) return []
    return [{ start: match.index, end: match.index + match[0].length, uri, label: match[1] ?? uri }]
  })
}

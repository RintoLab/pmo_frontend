import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { inlineRefToken } from '@/lib/inlineRefs'
import { parseInternalResourceLink } from '@/lib/resourceLinks'
import { documentTitle, type Document } from '@/types/docs'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const DOCUMENT_PATH = new RegExp(`^/(?:projects/[^/]+/)?documents/(${UUID})(?:/review)?/?$`, 'i')
const INTERNAL_PATH = new RegExp(`^/(${UUID})/?$`, 'i')
const URL_SOURCE = String.raw`(?<![a-z0-9_/:])(?:https?://|rinto://|/documents/|/projects/)[^\s<>\[\]()"'，。！？；、（）]+`
const LINKS = new RegExp(
  `\`{3}[\\s\\S]*?\`{3}|\`[^\`\\n]*\`|\\[[^\\]\\n]+\\]\\((${URL_SOURCE})\\)|<(${URL_SOURCE})>|(${URL_SOURCE})`,
  'gi',
)

export type DocumentLink = { start: number; end: number; id: string }

/** 先校验共享域名白名单，再识别文档路径；始终从当前环境的 API 查询。 */
export function documentIdFromLink(value: string): string | null {
  const url = parseInternalResourceLink(value)
  if (!url) return null
  if (url.protocol === 'rinto:') {
    return url.hostname === 'document'
      ? url.pathname.match(INTERNAL_PATH)?.[1]?.toLowerCase() ?? null
      : null
  }
  return url.pathname.match(DOCUMENT_PATH)?.[1]?.toLowerCase() ?? null
}

export function findDocumentLinks(content: string): DocumentLink[] {
  const links: DocumentLink[] = []
  for (const match of content.matchAll(LINKS)) {
    const rawUrl = match[1] ?? match[2] ?? match[3]
    if (!rawUrl) continue // Keep inline and fenced code literal.
    const url = rawUrl.replace(/[.,;:!?]+$/, '')
    const id = documentIdFromLink(url)
    if (!id) continue
    links.push({
      start: match.index,
      end: match.index + match[0].length - (match[3] ? rawUrl.length - url.length : 0),
      id,
    })
  }
  return links
}

export function documentResource(document: Document): ComposerResourceRef {
  return {
    key: `document:${document.id}`,
    type: 'document',
    id: document.id,
    title: documentTitle(document),
    href: `/documents/${encodeURIComponent(document.id)}`,
    ref: { type: 'document', id: document.id },
  }
}

/** Keep existing ref indices stable; sending will compact them by appearance. */
export function replaceDocumentLinks(
  content: string,
  refs: readonly ComposerResourceRef[],
  resolved: ReadonlyMap<string, ComposerResourceRef | null>,
  caret: number,
): { content: string; refs: ComposerResourceRef[]; caret: number } {
  const nextRefs = [...refs]
  let nextContent = ''
  let cursor = 0
  let nextCaret = caret
  for (const link of findDocumentLinks(content)) {
    const resource = resolved.get(link.id)
    if (!resource) continue
    let index = nextRefs.findIndex((item) => item.key === resource.key)
    if (index < 0) {
      index = nextRefs.length
      nextRefs.push(resource)
    }
    const token = inlineRefToken(index, 'document')
    nextContent += content.slice(cursor, link.start) + token
    cursor = link.end
    if (caret >= link.end) {
      nextCaret += token.length - (link.end - link.start)
    } else if (caret > link.start) {
      nextCaret += token.length - (caret - link.start)
    }
  }
  nextContent += content.slice(cursor)
  return { content: nextContent, refs: nextRefs, caret: nextCaret }
}

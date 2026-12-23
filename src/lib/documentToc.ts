import { parseMarkdownSegments } from '@/lib/markdownSegments'
import type { DocBlock } from '@/types/docs'

export type DocumentTocHeading = {
  id: string
  blockId: string
  text: string
  level: number
}

function plainHeadingText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(`+|\*\*|__|~~|\*)/g, '')
    .replace(/\\([\\`*_[\]{}()#+\-.!])/g, '$1')
    .trim()
}

export function documentTocHeadings<T extends Pick<DocBlock, 'id' | 'content' | 'kind' | 'heading_level'>>(
  blocks: readonly T[],
): DocumentTocHeading[] {
  return blocks.flatMap((block) => {
    const segments = block.kind
      ? block.kind === 'heading'
        ? [
            {
              kind: block.kind,
              content: block.content,
              heading_level: block.heading_level ?? 2,
            },
          ]
        : []
      : parseMarkdownSegments(block.content).filter(
          (segment) => segment.kind === 'heading',
        )

    return segments.map((segment, index) => ({
      id: `doc-heading-${encodeURIComponent(block.id)}-${index + 1}`,
      blockId: block.id,
      text: plainHeadingText(segment.content),
      level: segment.heading_level ?? 2,
    }))
  })
}

export function tocHeadingIdsByBlock(
  headings: readonly DocumentTocHeading[],
): Map<string, string[]> {
  const result = new Map<string, string[]>()
  for (const heading of headings) {
    const ids = result.get(heading.blockId) ?? []
    ids.push(heading.id)
    result.set(heading.blockId, ids)
  }
  return result
}

import { BlockView } from '@/components/docs/BlockView'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { parseMarkdownSegments } from '@/lib/markdownSegments'
import { cn } from '@/lib/utils'

/** Shared document rendering for descriptions and their editor previews. */
export function MarkdownContent({
  text,
  className,
  linkifyBareHttp,
  enableReferenceResolution = true,
}: {
  text: string
  className?: string
  linkifyBareHttp?: boolean
  /** Dedicated domains must pass false so attachment URIs never call /references/resolve. */
  enableReferenceResolution?: boolean
}) {
  return (
    <div className={cn('doc-reader min-w-0 break-words leading-relaxed [overflow-wrap:anywhere]', className)}>
      {enableReferenceResolution ? (
        <ReferenceResolutionProvider sources={[{ content: text }]}>
          <BlockView block={{ content: text }} linkifyBareHttp={linkifyBareHttp} />
        </ReferenceResolutionProvider>
      ) : (
        <BlockView block={{ content: text }} renderLinks={false} linkifyBareHttp={linkifyBareHttp} />
      )}
    </div>
  )
}

/** A single-line excerpt without interactive children, safe inside a card button. */
export function MarkdownSummary({ text }: { text: string }) {
  const segment = parseMarkdownSegments(text)[0]
  if (!segment) return null
  if (segment.kind === 'code') {
    return <code>{segment.content.split('\n')[1] ?? ''}</code>
  }
  let line = segment.content.split('\n')[0]
  if (segment.kind === 'list') line = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
  if (segment.kind === 'quote') line = line.replace(/^\s*>\s?/, '')
  if (segment.kind === 'table') line = line.trim().replace(/^\|\s*/, '').replace(/\s*\|$/, '').replace(/\s*\|\s*/g, ' · ')
  return <InlineMarkdown text={line} renderLinks={false} />
}

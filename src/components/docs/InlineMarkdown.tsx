import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isId } from '@/api/labels'
import { RintoReference } from '@/components/docs/ReferenceResolution'
import { INLINE_DIFF_CLASSES } from '@/lib/documentReview'
import { tokenizeInlineMarkdown } from '@/lib/inlineMarkdownTokens'
import { cn } from '@/lib/utils'
import { worksetIdFromUri } from '@/lib/worksetLinks'

export type MarkdownLinks = boolean | 'source' | 'case'

export type InlineHighlight = { start: number; end: number; change?: 'add' | 'del' }

// Chromium can spend tens of seconds wrapping a single multi-MiB text run.
// Bound the work per layout box without changing the text or Markdown tokens.
function caseTextBoxes(text: string): ReactNode {
  if (text.length <= 32_768 || typeof Intl.Segmenter !== 'function') return text
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)
  const boxes: ReactNode[] = []
  for (let start = 0; start < text.length;) {
    const boundary = graphemes.containing(start + 4096)
    const end = !boundary ? text.length : boundary.index > start ? boundary.index : boundary.index + boundary.segment.length
    boxes.push(<span className="block" key={start}>{text.slice(start, end)}</span>)
    start = end
  }
  return boxes
}

function renderToken(
  token: string,
  key: number,
  renderRintoReferences: boolean,
  renderLinks: MarkdownLinks,
  restoreEscapes: (value: string) => string,
  renderContent: (start: number, end: number) => ReactNode,
): ReactNode {
  if (token.startsWith('**') && token.endsWith('**')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {renderContent(2, token.length - 2)}
      </strong>
    )
  }
  if (token.startsWith('__') && token.endsWith('__')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {renderContent(2, token.length - 2)}
      </strong>
    )
  }
  if (token.startsWith('*') && token.endsWith('*')) {
    return <em key={key}>{renderContent(1, token.length - 1)}</em>
  }
  if (token.startsWith('~~') && token.endsWith('~~')) {
    return <s key={key}>{renderContent(2, token.length - 2)}</s>
  }
  if (token.startsWith('`') && token.endsWith('`')) {
    return (
      <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]">
        {renderContent(1, token.length - 1)}
      </code>
    )
  }
  if (renderLinks === 'case') {
    const link = token.match(/^\[([^\]]+)\]\(rinto:\/\/case\/([^/\s)]+)\)$/)
    const auto = token.match(/^<rinto:\/\/case\/([^/\s>]+)>$/)
    const id = link?.[2] ?? auto?.[1]
    if (isId(id)) return <Link key={key} to={`/cases/${id.toLowerCase()}`}>{link ? restoreEscapes(link[1]) : token}</Link>
  }
  // Diffs and Case projections never load a link destination or embed.
  if (renderLinks === 'source' || renderLinks === 'case') {
    return <Fragment key={key}>{renderContent(0, token.length)}</Fragment>
  }
  if (/^https?:\/\//i.test(token)) {
    const url = restoreEscapes(token)
    return <a key={key} href={url} target="_blank" rel="noreferrer">{url}</a>
  }
  if (worksetIdFromUri(token)) {
    return renderRintoReferences
      ? <RintoReference key={key} label={token} uri={token} />
      : <Fragment key={key}>{token}</Fragment>
  }
  const image = token.match(/^!\[([^\]]+)\]\((rinto:\/\/[^)\s]+)\)$/i)
  if (image) {
    const alt = restoreEscapes(image[1])
    const uri = restoreEscapes(image[2])
    return renderRintoReferences ? (
      <RintoReference key={key} label={alt} uri={uri} fallback={alt} embed />
    ) : (
      <span key={key}>{alt}</span>
    )
  }
  const link = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
  if (link) {
    const text = restoreEscapes(link[1])
    const href = restoreEscapes(link[2])
    if (/^rinto:\/\//i.test(href)) {
      return renderRintoReferences ? (
        <RintoReference key={key} label={text} uri={href} fallback={text} />
      ) : (
        <span key={key}>{text}</span>
      )
    }
    const safe = /^https?:\/\//i.test(href)
    return safe && renderLinks ? (
      <a
        key={key}
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
      >
        {text}
      </a>
    ) : (
      <span key={key}>{text}</span>
    )
  }
  const autolink = token.match(/^<(rinto:\/\/[^>\s]+)>$/i)
  if (autolink) {
    const uri = restoreEscapes(autolink[1])
    const fallback = restoreEscapes(token)
    return renderRintoReferences ? (
      <RintoReference key={key} label={uri} uri={uri} fallback={fallback} />
    ) : (
      <span key={key}>{fallback}</span>
    )
  }
  return <Fragment key={key}>{restoreEscapes(token)}</Fragment>
}

export function InlineMarkdown({
  text,
  renderRintoReferences = true,
  renderLinks = true,
  linkifyBareHttp = false,
  highlights = [],
  highlightClassName,
}: {
  text: string
  renderRintoReferences?: boolean
  linkifyBareHttp?: boolean
  /** false: labels only; source: retain link syntax and destinations for review. */
  renderLinks?: MarkdownLinks
  /** UTF-16 offsets in the original Markdown, before unescaping or hiding delimiters. */
  highlights?: readonly InlineHighlight[]
  highlightClassName?: string
}) {
  const { parts, maskedText, restore, sourceOffsets, escapes } = tokenizeInlineMarkdown(text, linkifyBareHttp && renderLinks === true)
  const overlap = (start: number, end: number) =>
    highlights.find((range) => range.start < end && start < range.end)
  let offset = 0

  const renderPart = (part: string, i: number) => {
    const partStart = offset
    offset += part.length
    const partEnd = offset
    const renderContent = (from: number, to: number): ReactNode => {
      const start = partStart + from
      const end = partStart + to
      if (highlights.length === 0) {
        const value = restore(maskedText.slice(start, end))
        return renderLinks === 'case' ? caseTextBoxes(value) : value
      }

      // A formatting-only edit still needs a visible mark on its formatted contents.
      const syntax = overlap(sourceOffsets[start], sourceOffsets[end]) ? undefined : (
        overlap(sourceOffsets[partStart], sourceOffsets[start]) ??
        overlap(sourceOffsets[end], sourceOffsets[partEnd])
      )
      const runs: { text: string; mark?: 'add' | 'del' | 'highlight' }[] = []
      for (let cursor = start; cursor < end;) {
        const escape = escapes.get(cursor)
        const value = escape?.text ?? String.fromCodePoint(maskedText.codePointAt(cursor)!)
        const next = cursor + (escape?.length ?? value.length)
        const range = syntax ?? overlap(sourceOffsets[cursor], sourceOffsets[next])
        const mark = range ? range.change ?? 'highlight' : undefined
        const last = runs.at(-1)
        if (last && last.mark === mark) last.text += value
        else runs.push({ text: value, mark })
        cursor = next
      }
      return runs.map((run, key) => {
        if (!run.mark) return <Fragment key={key}>{run.text}</Fragment>
        const Tag = run.mark === 'del' ? 'del' : run.mark === 'add' ? 'ins' : 'mark'
        return <Tag key={key} className={cn('rounded-[3px] px-0.5', run.mark === 'highlight' ? highlightClassName : INLINE_DIFF_CLASSES[run.mark])}>{run.text}</Tag>
      })
    }

    return i % 2 === 1
      ? renderToken(part, i, renderRintoReferences && renderLinks === true, renderLinks, restore, renderContent)
      : <Fragment key={i}>{renderContent(0, part.length)}</Fragment>
  }
  return (
    <>
      {parts.map(renderPart)}
    </>
  )
}

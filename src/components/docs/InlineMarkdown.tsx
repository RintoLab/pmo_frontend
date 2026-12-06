import { Fragment, type ReactNode } from 'react'
import { RintoReference } from '@/components/docs/ReferenceResolution'
import { cn } from '@/lib/utils'
import { BARE_WORKSET_URI_SOURCE, worksetIdFromUri } from '@/lib/worksetLinks'

import { INLINE_DIFF_CLASSES } from '@/lib/documentReview'

export type InlineHighlight = { start: number; end: number; change?: 'add' | 'del' }


/**
 * 行内 Markdown 渲染：加粗、斜体、删除线、行内代码、链接。
 * 不支持嵌套，刻意保持小子集——block 内容由 AI 产出，复杂排版走块级。
 */
const INLINE_MARKDOWN_RE = /\*\*[^*]+\*\*|\*[^*\n]+\*|__[^_]+__|~~[^~]+~~|`[^`]+`|!\[[^\]\n]+\]\(rinto:\/\/[^)\s]+\)|\[[^\]\n]+\]\([^)\s]+\)|<rinto:\/\/[^>\s]+>/
const INLINE_RE = new RegExp(`(${INLINE_MARKDOWN_RE.source}|${BARE_WORKSET_URI_SOURCE})`, 'gi')

// Knowledge records historically made pasted web addresses clickable. Tokenize them
// alongside Markdown so code spans and explicit links still take precedence.
const BARE_HTTP_RE = /https?:\/\/[^\s<>"\]`]+/i
const INLINE_WITH_HTTP_RE = new RegExp(`(${INLINE_MARKDOWN_RE.source}|${BARE_WORKSET_URI_SOURCE}|${BARE_HTTP_RE.source})`, 'gi')

function isAsciiPunctuation(char: string): boolean {
  const code = char.charCodeAt(0)
  return (
    (code >= 0x21 && code <= 0x2f) ||
    (code >= 0x3a && code <= 0x40) ||
    (code >= 0x5b && code <= 0x60) ||
    (code >= 0x7b && code <= 0x7e)
  )
}

function maskMarkdownEscapes(text: string): {
  text: string
  restore: (value: string) => string
  sourceOffsets: number[]
  escapes: Map<number, { text: string; length: number }>
} {
  let marker = '\ue000'
  while (text.includes(marker)) marker += '\ue000'

  const escapedChars: string[] = []
  const sourceOffsets: number[] = []
  const escapes = new Map<number, { text: string; length: number }>()
  let masked = ''

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '`') {
      const closingIndex = text.indexOf('`', i + 1)
      if (closingIndex > i + 1) {
        for (let j = i; j <= closingIndex; j += 1) sourceOffsets.push(j)
        masked += text.slice(i, closingIndex + 1)
        i = closingIndex
        continue
      }
    }
    if (char === '\\' && isAsciiPunctuation(text[i + 1] ?? '')) {
      const escapedChar = text[i + 1]
      const placeholder = `${marker}${escapedChars.length}${marker}`
      escapes.set(masked.length, { text: escapedChar, length: placeholder.length })
      for (let j = 0; j < placeholder.length; j += 1) sourceOffsets.push(i)
      masked += placeholder
      escapedChars.push(escapedChar)
      i += 1
      continue
    }
    sourceOffsets.push(i)
    masked += char
  }
  sourceOffsets.push(text.length)

  const placeholderRe = new RegExp(`${marker}(\\d+)${marker}`, 'g')
  return {
    text: masked,
    sourceOffsets,
    escapes,
    restore: (value) =>
      value.replace(placeholderRe, (_, index: string) => escapedChars[Number(index)]),
  }
}

function renderToken(
  token: string,
  key: number,
  renderRintoReferences: boolean,
  renderLinks: boolean | 'source',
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
  // Diffs must expose destinations, including changes that leave a label identical.
  if (renderLinks === 'source') {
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
  renderLinks?: boolean | 'source'
  /** UTF-16 offsets in the original Markdown, before unescaping or hiding delimiters. */
  highlights?: readonly InlineHighlight[]
  highlightClassName?: string
}) {
  const { text: maskedText, restore, sourceOffsets, escapes } = maskMarkdownEscapes(text)
  const parts = maskedText.split(linkifyBareHttp && renderLinks === true ? INLINE_WITH_HTTP_RE : INLINE_RE)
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
      if (highlights.length === 0) return restore(maskedText.slice(start, end))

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

import { Fragment, type ReactNode } from 'react'
import { RintoReference } from '@/components/docs/ReferenceResolution'

/**
 * 行内 Markdown 渲染：加粗、斜体、删除线、行内代码、链接。
 * 不支持嵌套，刻意保持小子集——block 内容由 AI 产出，复杂排版走块级。
 */
const INLINE_RE =
  /(\*\*[^*]+\*\*|\*[^*\n]+\*|__[^_]+__|~~[^~]+~~|`[^`]+`|!\[[^\]\n]+\]\(rinto:\/\/[^)\s]+\)|\[[^\]\n]+\]\([^)\s]+\)|<rinto:\/\/[^>\s]+>)/gi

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
} {
  let marker = '\ue000'
  while (text.includes(marker)) marker += '\ue000'

  const escapedChars: string[] = []
  let masked = ''

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '`') {
      const closingIndex = text.indexOf('`', i + 1)
      if (closingIndex > i + 1) {
        masked += text.slice(i, closingIndex + 1)
        i = closingIndex
        continue
      }
    }
    if (char === '\\' && isAsciiPunctuation(text[i + 1] ?? '')) {
      const escapedChar = text[i + 1]
      masked += `${marker}${escapedChars.length}${marker}`
      escapedChars.push(escapedChar)
      i += 1
      continue
    }
    masked += char
  }

  const placeholderRe = new RegExp(`${marker}(\\d+)${marker}`, 'g')
  return {
    text: masked,
    restore: (value) =>
      value.replace(placeholderRe, (_, index: string) => escapedChars[Number(index)]),
  }
}

function renderToken(
  token: string,
  key: number,
  renderRintoReferences: boolean,
  renderLinks: boolean,
  restoreEscapes: (value: string) => string,
): ReactNode {
  if (token.startsWith('**') && token.endsWith('**')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {restoreEscapes(token.slice(2, -2))}
      </strong>
    )
  }
  if (token.startsWith('__') && token.endsWith('__')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {restoreEscapes(token.slice(2, -2))}
      </strong>
    )
  }
  if (token.startsWith('*') && token.endsWith('*')) {
    return <em key={key}>{restoreEscapes(token.slice(1, -1))}</em>
  }
  if (token.startsWith('~~') && token.endsWith('~~')) {
    return <s key={key}>{restoreEscapes(token.slice(2, -2))}</s>
  }
  if (token.startsWith('`') && token.endsWith('`')) {
    return (
      <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]">
        {token.slice(1, -1)}
      </code>
    )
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
}: {
  text: string
  renderRintoReferences?: boolean
  /** Selection buttons need formatted labels without nested links or reference controls. */
  renderLinks?: boolean
}) {
  const { text: maskedText, restore } = maskMarkdownEscapes(text)
  const parts = maskedText.split(INLINE_RE)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1
          ? renderToken(part, i, renderRintoReferences && renderLinks, renderLinks, restore)
          : <Fragment key={i}>{restore(part)}</Fragment>,
      )}
    </>
  )
}

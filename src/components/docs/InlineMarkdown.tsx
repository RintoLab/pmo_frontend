import { Fragment, type ReactNode } from 'react'
import { RintoReference } from '@/components/docs/ReferenceResolution'

/**
 * 行内 Markdown 渲染：加粗、斜体、删除线、行内代码、链接。
 * 不支持嵌套，刻意保持小子集——block 内容由 AI 产出，复杂排版走块级。
 */
const INLINE_RE =
  /(\*\*[^*]+\*\*|\*[^*\n]+\*|__[^_]+__|~~[^~]+~~|`[^`]+`|!\[[^\]\n]+\]\(rinto:\/\/[^)\s]+\)|\[[^\]\n]+\]\([^)\s]+\)|<rinto:\/\/[^>\s]+>)/gi

function renderToken(token: string, key: number, renderRintoReferences: boolean): ReactNode {
  if (token.startsWith('**') && token.endsWith('**')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {token.slice(2, -2)}
      </strong>
    )
  }
  if (token.startsWith('__') && token.endsWith('__')) {
    return (
      <strong key={key} className="font-semibold text-heading">
        {token.slice(2, -2)}
      </strong>
    )
  }
  if (token.startsWith('*') && token.endsWith('*')) {
    return <em key={key}>{token.slice(1, -1)}</em>
  }
  if (token.startsWith('~~') && token.endsWith('~~')) {
    return <s key={key}>{token.slice(2, -2)}</s>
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
    const [, alt, uri] = image
    return renderRintoReferences ? (
      <RintoReference key={key} label={alt} uri={uri} fallback={alt} embed />
    ) : (
      <span key={key}>{alt}</span>
    )
  }
  const link = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
  if (link) {
    const [, text, href] = link
    if (/^rinto:\/\//i.test(href)) {
      return renderRintoReferences ? (
        <RintoReference key={key} label={text} uri={href} fallback={text} />
      ) : (
        <span key={key}>{text}</span>
      )
    }
    const safe = /^https?:\/\//i.test(href)
    return safe ? (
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
    const uri = autolink[1]
    return renderRintoReferences ? (
      <RintoReference key={key} label={uri} uri={uri} fallback={token} />
    ) : (
      <span key={key}>{token}</span>
    )
  }
  return <Fragment key={key}>{token}</Fragment>
}

export function InlineMarkdown({
  text,
  renderRintoReferences = true,
}: {
  text: string
  renderRintoReferences?: boolean
}) {
  const parts = text.split(INLINE_RE)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1
          ? renderToken(part, i, renderRintoReferences)
          : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  )
}

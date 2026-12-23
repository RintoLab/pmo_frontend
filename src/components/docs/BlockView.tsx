import { Fragment, useEffect, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { InlineMarkdown, type InlineHighlight, type MarkdownLinks } from '@/components/docs/InlineMarkdown'
import { HtmlBlock } from '@/components/docs/HtmlBlock'
import { MermaidBlock } from '@/components/docs/MermaidBlock'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useT } from '@/i18n/context'
import {
  highlightCode,
  type HighlightedLine,
} from '@/lib/codeHighlight'
import { resolveShikiTheme } from '@/lib/codeThemes'
import { INLINE_DIFF_CLASSES } from '@/lib/documentReview'
import { parseMarkdownSegments } from '@/lib/markdownSegments'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import type { BlockKind } from '@/types/docs'

/** 渲染所需的最小 block 形状（diff 视图渲染 before/after 内容时复用） */
export interface RenderableBlock {
  content: string
  /** 有 kind = 旧 mock typed 块；无 kind = 整段 markdown，块内再拆段渲染 */
  kind?: BlockKind | null
  heading_level?: number | null
}

type BlockPresentation = {
  linkifyBareHttp?: boolean
  highlights?: readonly InlineHighlight[]
  highlightClassName?: string
  renderLinks?: MarkdownLinks
}

function slicePresentation(presentation: BlockPresentation, start: number, end: number): BlockPresentation {
  return {
    ...presentation,
    highlights: presentation.highlights
      ?.filter((range) => range.start < end && start < range.end)
      .map((range) => ({ ...range, start: Math.max(0, range.start - start), end: Math.min(end, range.end) - start })),
  }
}

function contentLines(content: string) {
  let offset = 0
  return content.split('\n').map((text) => {
    const start = offset
    offset += text.length + 1
    return { text, start }
  })
}

function LiteralContent({ content, presentation }: { content: string; presentation: BlockPresentation }) {
  let offset = 0
  const parts = []
  for (const [index, range] of (presentation.highlights ?? []).entries()) {
    parts.push(content.slice(offset, range.start))
    const Tag = range.change === 'del' ? 'del' : range.change === 'add' ? 'ins' : 'mark'
    parts.push(
      <Tag key={index} className={cn('rounded-[3px] px-0.5', range.change ? INLINE_DIFF_CLASSES[range.change] : presentation.highlightClassName)}>
        {content.slice(range.start, range.end)}
      </Tag>,
    )
    offset = range.end
  }
  parts.push(content.slice(offset))
  return <>{parts}</>
}

// 标题字号由 .doc-reader hN 的 CSS 控制（跟随 --doc-heading-size）；这里只负责间距
const HEADING_STYLE: Record<number, string> = {
  1: 'mt-2 mb-3',
  2: 'mt-5 mb-2',
  3: 'mt-4 mb-2',
  4: 'mt-3 mb-1.5',
  5: 'mt-3 mb-1',
  6: 'mt-3 mb-1',
}

function HeadingBlock({
  content,
  level,
  id,
  contentStart,
  presentation,
}: {
  content: string
  level: number
  id?: string
  contentStart?: number
  presentation: BlockPresentation
}) {
  const clamped = Math.min(Math.max(level, 1), 6)
  const Tag = `h${clamped}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
  return (
    <Tag
      id={id}
      data-source-start={contentStart}
      data-source-end={contentStart == null ? undefined : contentStart + content.length}
      className={cn(
        'scroll-mt-5 font-serif font-bold text-heading',
        HEADING_STYLE[clamped],
      )}
    >
      <InlineMarkdown text={content} {...presentation} />
    </Tag>
  )
}

function ListBlock({ content, presentation }: { content: string; presentation: BlockPresentation }) {
  const lines = contentLines(content).filter((line) => line.text.trim().length > 0)
  const ordered =
    lines.length > 0 && lines.every((line) => /^\s*\d+[.)]\s+/.test(line.text))
  const items = lines.map(({ text, start }) => {
    const prefix = text.match(/^\s*(?:[-*+]|\d+[.)])\s+/)?.[0].length ?? 0
    return { text: text.slice(prefix), presentation: slicePresentation(presentation, start + prefix, start + text.length) }
  })
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag
      className={cn(
        'my-2 flex flex-col gap-1 pl-6 leading-relaxed',
        ordered ? 'list-decimal' : 'list-disc',
      )}
    >
      {items.map((item, i) => (
        <li key={i} className="pl-1">
          <InlineMarkdown text={item.text} {...item.presentation} />
        </li>
      ))}
    </Tag>
  )
}

function CodeBlock({ content, presentation }: { content: string; presentation: BlockPresentation }) {
  // In comparison mode retain code source, including language/fence edits.
  if (presentation.renderLinks === 'source' || presentation.renderLinks === 'case') {
    return (
      <pre className="my-3 overflow-x-auto rounded-lg border border-border bg-muted/40 p-3.5 font-mono text-[0.91em] leading-relaxed">
        <code><LiteralContent content={content} presentation={presentation} /></code>
      </pre>
    )
  }
  const opening = content.match(/^ {0,3}(`{3,}|~{3,})([^\n]*)\n/)
  const lang = opening?.[2].trim() ?? ''
  const code = opening
    ? content.slice(opening[0].length).replace(new RegExp(`\\n? {0,3}${opening[1][0]}{${opening[1].length},}\\s*$`), '')
    : content
  if (lang.toLowerCase() === 'mermaid') {
    return <MermaidBlock code={code} />
  }
  if (/^(html|htm)$/i.test(lang.split(/\s+/)[0])) {
    return <HtmlBlock code={code} source={<HighlightedCode code={code} lang="html" />} />
  }
  return <HighlightedCode code={code} lang={lang} />
}

/** Shiki 高亮；加载中 / 失败时回退为等宽纯文本，避免布局跳动。 */
function HighlightedCode({ code, lang }: { code: string; lang: string }) {
  const { settings } = useDocReaderSettings()
  const { resolved } = useTheme()
  // auto → 应用主题配套；具体选项为覆盖（见 theme/companions）
  const shikiTheme = resolveShikiTheme(settings.codeTheme, resolved)
  const [highlighted, setHighlighted] = useState<{
    lines: HighlightedLine[]
    fg: string
    bg: string
  } | null>(null)

  useEffect(() => {
    let cancelled = false
    setHighlighted(null)
    highlightCode(code, lang, shikiTheme).then((result) => {
      if (!cancelled && result) {
        setHighlighted({ lines: result.tokens, fg: result.fg, bg: result.bg })
      }
    })
    return () => {
      cancelled = true
    }
  }, [code, lang, shikiTheme])

  const bg = highlighted?.bg ?? '#1d2021'
  const fg = highlighted?.fg ?? '#ebdbb2'
  const darkBg = isDarkHex(bg)
  const captionBorder = darkBg ? 'border-white/10' : 'border-black/10'
  // ≥4.5:1 on typical shiki backgrounds (white/50 and black/45 fail AA)
  const captionColor = darkBg ? 'text-white/70' : 'text-black/60'

  return (
    <figure
      className="my-3 overflow-hidden rounded-lg border border-border"
      style={{ backgroundColor: bg }}
    >
      {lang ? (
        <figcaption
          className={cn(
            'border-b px-3 py-1 font-mono text-[0.72rem] tracking-wide uppercase',
            captionBorder,
            captionColor,
          )}
        >
          {lang}
        </figcaption>
      ) : null}
      <pre
        tabIndex={0}
        className="overflow-x-auto p-3.5 font-mono text-[0.91em] leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
        style={{ color: fg }}
      >
        <code>
          {highlighted
            ? highlighted.lines.map((line, i) => (
                <Fragment key={i}>
                  {line.map((token, j) => (
                    <span key={j} style={{ color: token.color, ...token.htmlStyle }}>
                      {token.content}
                    </span>
                  ))}
                  {i < highlighted.lines.length - 1 ? '\n' : null}
                </Fragment>
              ))
            : code}
        </code>
      </pre>
    </figure>
  )
}

/** 粗判背景明暗，用于语言标签对比色（不引入完整色彩库）。 */
function isDarkHex(color: string): boolean {
  const hex = color.trim().replace(/^#/, '')
  if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(hex)) return true
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  // 相对亮度近似（sRGB）
  return (r * 299 + g * 587 + b * 114) / 1000 < 140
}

function TableBlock({ content, presentation }: { content: string; presentation: BlockPresentation }) {
  const rows = contentLines(content)
    .filter((line) => line.text.trim().length > 0)
    .map(({ text, start }) => {
      const trimmed = text.trim()
      let offset = start + text.indexOf(trimmed) + (trimmed.startsWith('|') ? 1 : 0)
      return trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => {
        const value = cell.trim()
        const cellStart = offset + cell.indexOf(value)
        offset += cell.length + 1
        return { text: value, presentation: slicePresentation(presentation, cellStart, cellStart + value.length) }
      })
    })
  const [head, , ...body] = rows
  if (!head) return null
  return (
    <div className="my-3 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-[0.98em]">
        <thead>
          <tr className="bg-muted">
            {head.map((cell, i) => (
              <th
                key={i}
                className="border-b border-border px-3 py-2 text-left font-semibold text-heading"
              >
                <InlineMarkdown text={cell.text} {...cell.presentation} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r} className="border-b border-border last:border-0">
              {row.map((cell, c) => (
                <td key={c} className="px-3 py-2 align-top leading-relaxed">
                  <InlineMarkdown text={cell.text} {...cell.presentation} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function QuoteBlock({ content, presentation }: { content: string; presentation: BlockPresentation }) {
  const lines = contentLines(content).map(({ text, start }) => {
    const prefix = text.match(/^\s*>\s?/)?.[0].length ?? 0
    return { text: text.slice(prefix), presentation: slicePresentation(presentation, start + prefix, start + text.length) }
  }).filter((line) => line.text.length > 0)
  return (
    <blockquote className="my-3 flex flex-col gap-1.5 border-l-[3px] border-primary/50 bg-primary-soft/40 px-4 py-2.5 leading-relaxed text-muted-foreground">
      {lines.map((line, i) => (
        <p key={i}>
          <InlineMarkdown text={line.text} {...line.presentation} />
        </p>
      ))}
    </blockquote>
  )
}

function ImageBlock({ content }: { content: string }) {
  const t = useT()
  let alt = ''
  let valid = false
  try {
    const parsed = JSON.parse(content) as { attachment_id?: string; alt?: string }
    alt = parsed.alt ?? ''
    valid = Boolean(parsed.attachment_id)
  } catch {
    valid = false
  }
  return (
    <figure className="my-3">
      <div className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/60 px-4 py-6 text-center">
        <ImageIcon className="size-6 text-muted-foreground" />
        <span className="text-[0.9rem] text-muted-foreground">
          {valid ? alt : t('doc.block.image.invalid')}
        </span>
        <span className="text-[0.75rem] text-muted-foreground">
          {t('doc.block.image.pending')}
        </span>
      </div>
    </figure>
  )
}

function TypedBlock({
  block,
  headingId,
  presentation,
}: {
  block: RenderableBlock & { kind: BlockKind; contentStart?: number }
  headingId?: string
  presentation: BlockPresentation
}) {
  switch (block.kind) {
    case 'heading':
      return (
        <HeadingBlock
          content={block.content}
          level={block.heading_level ?? 2}
          id={headingId}
          contentStart={block.contentStart}
          presentation={presentation}
        />
      )
    case 'list':
      return <ListBlock content={block.content} presentation={presentation} />
    case 'code':
      return <CodeBlock content={block.content} presentation={presentation} />
    case 'table':
      return <TableBlock content={block.content} presentation={presentation} />
    case 'quote':
      return <QuoteBlock content={block.content} presentation={presentation} />
    case 'image':
      return <ImageBlock content={block.content} />
    case 'paragraph':
    default:
      return (
        <p className="my-2 leading-relaxed" data-source-start={block.contentStart}
          data-source-end={block.contentStart == null ? undefined : block.contentStart + block.content.length}>
          <InlineMarkdown text={block.content} {...presentation} />
        </p>
      )
  }
}

/**
 * 渲染一个存储层 block。
 * - 真实 API：content 为 markdown 片段，无 kind → 块内拆段渲染
 * - 旧 mock：带 kind 的原子块 → 直接按 kind 渲染
 */
export function BlockView({
  block,
  headingIds,
  ...presentation
}: {
  block: RenderableBlock
  headingIds?: readonly string[]
} & BlockPresentation) {
  if (block.kind) {
    return (
      <TypedBlock
        block={{ ...block, kind: block.kind }}
        headingId={block.kind === 'heading' ? headingIds?.[0] : undefined}
        presentation={presentation}
      />
    )
  }

  const segments = parseMarkdownSegments(block.content)
  if (segments.length === 0) return null
  const segmentPresentation = (segment: typeof segments[number]) => {
    const sliced = slicePresentation(presentation, segment.contentStart, segment.contentStart + segment.content.length)
    // Heading syntax is hidden by rendering, so mark its text on a level-only edit.
    const headingChange = presentation.highlights?.find(
      (range) => range.start < segment.contentStart && segment.sourceStart < range.end,
    )
    if (!sliced.highlights?.length && headingChange) sliced.highlights = [{ start: 0, end: segment.content.length, change: headingChange.change }]
    return sliced
  }
  if (segments.length === 1) {
    return (
      <TypedBlock
        block={segments[0]}
        headingId={segments[0].kind === 'heading' ? headingIds?.[0] : undefined}
        presentation={segmentPresentation(segments[0])}
      />
    )
  }
  let headingIndex = 0
  return (
    <div className="doc-md-block flex flex-col">
      {segments.map((seg, i) => {
        const headingId =
          seg.kind === 'heading' ? headingIds?.[headingIndex++] : undefined
        return <TypedBlock key={i} block={seg} headingId={headingId} presentation={segmentPresentation(seg)} />
      })}
    </div>
  )
}

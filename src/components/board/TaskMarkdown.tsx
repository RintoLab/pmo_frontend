import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { parseMarkdownSegments, type MarkdownSegment } from '@/lib/markdownSegments'
import { cn } from '@/lib/utils'

/** 任务 description 是 Markdown；字面下划线会写成 `document\_id`。 */
export function TaskMarkdown({
  text,
  className,
}: {
  text: string
  /** 覆盖根容器样式（如放大字号）；段落会继承根字号 */
  className?: string
}) {
  const segments = parseMarkdownSegments(text)
  if (segments.length === 0) return null
  return (
    <div
      className={cn(
        'flex flex-col text-[0.95rem] leading-relaxed text-card-foreground',
        className,
      )}
    >
      {segments.map((segment, i) => (
        <Segment key={i} segment={segment} />
      ))}
    </div>
  )
}

function Segment({ segment }: { segment: MarkdownSegment }) {
  switch (segment.kind) {
    case 'list':
      return <ListBlock content={segment.content} />
    case 'code':
      return (
        <pre className="my-2 overflow-x-auto rounded-md border border-border bg-muted px-3 py-2 font-mono text-[0.85rem]">
          {stripFence(segment.content)}
        </pre>
      )
    case 'heading':
      return (
        <p className="my-2 font-semibold text-heading">
          <InlineMarkdown text={unescapeMd(segment.content)} />
        </p>
      )
    default:
      return (
        <p className="my-2">
          <InlineMarkdown text={unescapeMd(segment.content)} />
        </p>
      )
  }
}

function ListBlock({ content }: { content: string }) {
  const lines = content.split('\n').filter((line) => line.trim().length > 0)
  const ordered = lines.length > 0 && lines.every((line) => /^\s*\d+[.)]\s+/.test(line))
  const items = lines.map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''))
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag
      className={cn(
        'my-2 flex flex-col gap-1 pl-6',
        ordered ? 'list-decimal' : 'list-disc',
      )}
    >
      {items.map((item, i) => (
        <li key={i} className="pl-1">
          <InlineMarkdown text={unescapeMd(item)} />
        </li>
      ))}
    </Tag>
  )
}

function stripFence(content: string): string {
  const fenced = content.match(/^```\S*\r?\n([\s\S]*?)\r?\n?```\s*$/)
  return fenced?.[1] ?? content
}

function unescapeMd(text: string): string {
  return text.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
}

import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { cn } from '@/lib/utils'

/** Task descriptions use the same Markdown rendering as requirement documents. */
export function TaskMarkdown({ text, className }: { text: string; className?: string }) {
  if (!text.trim()) return null
  return <MarkdownContent text={text} className={cn('text-card-foreground', className)} />
}

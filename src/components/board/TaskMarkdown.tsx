import { MarkdownReader } from '@/components/docs/MarkdownReader'
import { cn } from '@/lib/utils'

/** Task descriptions use the same Markdown rendering as requirement documents. */
export function TaskMarkdown({ text, className }: { text: string; className?: string }) {
  if (!text.trim()) return null
  return <MarkdownReader text={text} className={cn('text-card-foreground', className)} />
}

import { BlockView } from '@/components/docs/BlockView'
import { cn } from '@/lib/utils'

/** Questions can contain paragraphs, lists, code and option previews. */
export function UiRequestMarkdown({
  text,
  id,
  className,
}: {
  text: string
  id?: string
  className?: string
}) {
  return (
    <div
      id={id}
      className={cn(
        'min-w-0 break-words text-[0.9rem] leading-relaxed [&_h1]:text-[1.1rem] [&_h2]:text-base [&_h3]:text-base [&_h4]:text-[0.95rem] [&_h5]:text-[0.9rem] [&_h6]:text-[0.85rem] [&_p]:my-1.5 [&_p]:whitespace-pre-wrap [&_li]:whitespace-pre-wrap',
        className,
      )}
    >
      <BlockView block={{ content: text }} />
    </div>
  )
}

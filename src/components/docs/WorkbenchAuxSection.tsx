import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Default-collapsed collapsible section mounted inside a host WorkbenchPanel's
 * auxTarget slot (used for Fact/Habit materials & linkedCases and CaseRelations).
 */
export function WorkbenchAuxSection({
  title,
  count,
  defaultOpen = false,
  className,
  children,
}: {
  title: ReactNode
  count?: number
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn('border-t border-border', className)}
    >
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-xs font-semibold text-heading hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary max-[640px]:min-h-11 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90',
          )}
        />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {count !== undefined ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
            {count}
          </span>
        ) : null}
      </summary>
      {open ? (
        <div className="space-y-2.5 px-3 pb-3 text-xs text-foreground [overflow-wrap:anywhere]">
          {children}
        </div>
      ) : null}
    </details>
  )
}

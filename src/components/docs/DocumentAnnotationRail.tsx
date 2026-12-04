import { useId, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, MessageSquare } from 'lucide-react'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

export function DocumentAnnotationRail({ open, count, onToggle, children }: {
  open: boolean
  count: number
  onToggle: () => void
  children: ReactNode
}) {
  const t = useT()
  const id = useId()
  const label = t(open ? 'ann.sidebar.collapse' : 'ann.sidebar.expand', { n: count })
  return (
    <div className={cn(
      'relative min-h-0 shrink-0 border-border bg-background max-xl:border-t xl:border-l',
      open ? 'h-[min(18rem,36dvh)] xl:h-full xl:w-[21rem]'
        : 'flex h-11 justify-end xl:h-full xl:w-12 xl:justify-center',
    )}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        title={label}
        className={cn('workbench-icon bg-muted/65', open
          ? 'absolute top-0.5 right-2 z-10 min-[641px]:top-2.5'
          : 'mr-2 min-w-9 min-[641px]:mt-1 xl:mt-2.5 xl:mr-0')}
        onClick={onToggle}
      >
        {open ? <>
          <ChevronRight className="max-xl:hidden" aria-hidden />
          <ChevronDown className="xl:hidden" aria-hidden />
        </> : <span aria-hidden="true" className="relative grid h-6 min-w-7 place-items-center px-1 text-[9px] font-semibold tabular-nums">
          <MessageSquare preserveAspectRatio="none" className="absolute inset-0 !h-full !w-full stroke-[1.5]" />
          <span className="relative -top-0.5">{count}</span>
        </span>}
      </button>
      <div id={id} hidden={!open} className="h-full">{children}</div>
    </div>
  )
}

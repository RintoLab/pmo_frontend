import { useId, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react'
import { useT } from '@/i18n/context'

export const DOCUMENT_INFO_ROW_CLASS_NAME = 'flex min-h-7 w-full items-center gap-1.5 rounded-sm px-1.5 text-left text-xs text-muted-foreground'
export const DOCUMENT_INFO_ACTION_CLASS_NAME = `${DOCUMENT_INFO_ROW_CLASS_NAME} cursor-pointer hover:bg-card hover:text-heading focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-50`

export function DocumentInfoCount({ label, count, action }: { label: string; count?: number; action?: boolean }) {
  return <>
    <span className="min-w-0 flex-1">{label}</span>
    {count !== undefined && <strong className="font-semibold text-heading tabular-nums">{count}</strong>}
    {action && <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
  </>
}

export function DocumentInfo({ children, toggleRef }: { children: ReactNode; toggleRef: RefObject<HTMLButtonElement | null> }) {
  const t = useT()
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const label = t(expanded ? 'docs.info.collapse' : 'docs.info.expand')
  const Chevron = expanded ? ChevronUp : ChevronDown
  return (
    <section aria-label={t('docs.info.title')} className="shrink-0 border-b border-border px-2 py-1">
      <h2 className="font-sans text-[13px]">
        <button ref={toggleRef} type="button" className="workbench-filter justify-between font-semibold text-heading min-[641px]:min-h-10"
          aria-label={label} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
          {t('docs.info.title')}
          <Chevron aria-hidden />
        </button>
      </h2>
      <div id={id} hidden={!expanded} className="h-[min(11.5rem,26dvh)] overflow-y-auto px-2.5 pb-2">
        {children}
      </div>
    </section>
  )
}

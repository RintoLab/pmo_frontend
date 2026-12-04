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
    <section aria-labelledby={`${id}-title`} className="shrink-0 border-b border-border bg-muted">
      <header className="flex h-11 items-center justify-between gap-2 px-3 min-[641px]:h-10">
        <h2 id={`${id}-title`} className="font-sans font-semibold text-heading">{t('docs.info.title')}</h2>
        <button ref={toggleRef} type="button" className="workbench-icon shrink-0" aria-label={label} title={label}
          aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
          <Chevron aria-hidden />
        </button>
      </header>
      <div id={id} hidden={!expanded} className="h-[min(11.5rem,26dvh)] overflow-y-auto px-2.5 pb-2">
        {children}
      </div>
    </section>
  )
}

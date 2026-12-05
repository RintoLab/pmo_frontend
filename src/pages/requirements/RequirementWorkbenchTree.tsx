import { ChevronDown, ChevronRight, FileText, GitBranch, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TreeExpansionControls } from '@/components/ui/tree-expansion-controls'
import { useTreeExpansion } from '@/hooks/useTreeExpansion'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement } from '@/types/requirements'
import { RequirementPriorityLabel, RequirementStatusLabel } from './RequirementListIndicators'
import { requirementDetailPath } from './requirementWorkspaceLocation'

export function RequirementTimeValue({ requirement }: { requirement: Requirement }) {
  const { t, locale } = useI18n()
  const { estimate, effective_minutes: actual } = requirement.tracking
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const fmt = (value: number) => number.format(value)
  return <span className="inline-flex flex-wrap items-center gap-x-1 whitespace-normal tabular-nums">
    {fmt(actual)} / {estimate ? fmt(estimate.expected) : t('requirements.lifecycle.unestimated')}
    {estimate ? <span title={t('requirements.workbench.threePoints')} className="whitespace-nowrap text-muted-foreground">({fmt(estimate.optimistic)}/{fmt(estimate.likely)}/{fmt(estimate.pessimistic)})</span> : null}
  </span>
}

export function RequirementWorkbenchTree({ rows, all, filtered, onOpen, actions }: {
  rows: Requirement[]; all: Requirement[]; filtered: boolean; onOpen: (id: string) => void; actions?: React.ReactNode
}) {
  const { t } = useI18n()
  const expansion = useTreeExpansion(false)
  const index = new Map(all.map((row) => [row.id, row]))
  const children = new Map<string, Requirement[]>()
  for (const item of all) if (item.parent_id) {
    const siblings = children.get(item.parent_id) ?? []
    siblings.push(item)
    children.set(item.parent_id, siblings)
  }
  const matches = new Set(rows.map((row) => row.id))
  const roots = filtered ? rows.filter(({ parent_id }) => !parent_id || !matches.has(parent_id)) : rows
  const childrenFor = (id: string) => (children.get(id) ?? []).filter((item) => !filtered || matches.has(item.id))
  const showExpansion = roots.some(({ id }) => childrenFor(id).length > 0)
  const columns = 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 lg:grid-cols-[minmax(0,1fr)_5.5rem_10.5rem_clamp(10rem,24vw,21rem)] lg:gap-x-4'

  function branch(row: Requirement, legs: boolean[], last: boolean) {
    const subitems = childrenFor(row.id)
    const expanded = subitems.length > 0 && expansion.isExpanded(row.id)
    const tracking = row.tracking
    const parent = filtered && legs.length === 0 && row.parent_id ? index.get(row.parent_id) : undefined
    return <li key={row.id}>
      <div className={cn('flex min-w-0 items-stretch border-b border-border/60 hover:bg-muted/50', expanded && !legs.length && 'bg-muted/65')}>
        <div className="flex shrink-0 items-stretch" aria-hidden>
          {legs.map((continues, level) => <span key={level} className="relative w-3 sm:w-5">
            {level === legs.length - 1
              ? <span className={cn('absolute left-1/2 right-0 top-0 border-l border-border', last ? 'h-1/2 border-b' : 'h-full after:absolute after:top-1/2 after:right-0 after:left-0 after:border-t after:border-border')} />
              : continues ? <span className="absolute inset-y-0 left-1/2 border-l border-border" /> : null}
          </span>)}
        </div>
        <div className="flex w-6 shrink-0 items-start justify-center pt-2.5 sm:w-7">
          {subitems.length ? <button type="button" aria-expanded={expanded} aria-controls={expanded ? `workbench-children-${row.id}` : undefined}
            aria-label={t(expanded ? 'project.tasks.collapse' : 'project.tasks.expand', { title: row.title })}
            onClick={() => expansion.toggle(row.id)} className="workbench-icon">
            {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          </button> : !legs.length ? <FileText aria-hidden className="mt-1 size-3.5 text-muted-foreground" /> : null}
        </div>
        <Link to={requirementDetailPath(row.id)} data-requirement-link={row.id}
          className={cn(columns, 'min-w-0 flex-1 px-1 py-2.5 text-inherit no-underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring')}
          onClick={(event) => {
            if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            event.preventDefault()
            onOpen(row.id)
          }}>
          <span className="col-span-3 min-w-0 break-words [overflow-wrap:anywhere] lg:col-span-1">
            <span className={cn('text-heading', !legs.length && 'font-semibold')}>{row.title}</span>
            {row.child_count > 0 ? <span className="ml-2 inline-flex gap-1 rounded bg-muted px-1 text-xs text-muted-foreground"><GitBranch aria-hidden className="mt-0.5 size-3" />{row.child_count}</span> : null}
            {parent ? <span className="block text-xs text-muted-foreground">{parent.title}</span> : null}
          </span>
          <RequirementPriorityLabel priority={row.priority} className="col-start-2 row-start-2 lg:row-start-auto" />
          <RequirementStatusLabel status={row.status} className="col-start-3 row-start-2 lg:row-start-auto" />
          <span className="col-span-3 col-start-1 row-start-3 flex flex-wrap items-center gap-1.5 text-xs lg:col-span-1 lg:col-start-4 lg:row-start-auto">
            <RequirementTimeValue requirement={row} />
            {tracking.kind === 'aggregate' && tracking.missing_estimates > 0 ? <TriangleAlert role="img" aria-label={t('requirements.lifecycle.missing', { count: tracking.missing_estimates })} className="size-3.5 text-destructive" /> : null}
          </span>
        </Link>
      </div>
      {expanded ? <ul id={`workbench-children-${row.id}`}>{subitems.map((child, i) => branch(child, [...legs.slice(0, -1), ...(legs.length ? [!last] : []), false], i === subitems.length - 1))}</ul> : null}
    </li>
  }

  return <>
    <div className="sticky top-0 z-10 bg-background">
    <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-border px-3 sm:px-5">
      <h1 data-requirement-list-heading tabIndex={-1} className="font-sans text-base font-semibold text-heading">{t('requirements.title')} <span className="text-xs font-normal text-muted-foreground">{t('requirements.workbench.results', { count: rows.length })}</span></h1>
      <div className="flex items-center gap-2">{showExpansion ? <TreeExpansionControls {...expansion} /> : null}{actions}</div>
    </header>
    {rows.length ? <div aria-hidden className={cn(columns, 'hidden border-b border-border bg-muted/65 py-2 pr-2 pl-9 text-xs text-muted-foreground lg:grid')}>
      <span>{t('requirements.form.title')}</span><span>{t('task.priority')}</span><span>{t('requirements.list.status')}</span><span>{t('requirements.workbench.time')}</span>
    </div> : null}
    </div>
    <ul aria-label={t('requirements.title')} className="px-1 sm:px-2">{roots.map((row, i) => branch(row, [], i === roots.length - 1))}</ul>
  </>
}

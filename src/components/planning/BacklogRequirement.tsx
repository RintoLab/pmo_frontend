import { useContext, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronDown, ChevronRight, GripVertical, LoaderCircle } from 'lucide-react'
import { formatMinutes, formatPriority } from '@/components/board/format'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'
import type { PlanningRequirementGroup } from '@/lib/planningRequirements'
import { cn } from '@/lib/utils'
import { dragRequirement } from './requirementDragData'
import { PlanningRequirementFacts } from './PlanningRequirementFacts'
import { PlanningActions } from './planningActions'

export function BacklogRequirement({ group }: { group: PlanningRequirementGroup }) {
  const { t } = useI18n()
  const actions = useContext(PlanningActions)
  const [expanded, setExpanded] = useState(false)
  const childrenId = useId()
  const { requirement: row, children, pendingCount, estimatedMinutes, unestimatedCount } = group
  const busy = actions?.busy ?? false
  const moving = actions?.movingId === row.id
  const manual = t(children.length ? 'planning.pickGroup' : 'planning.pickTask')
  return <section className="mb-2 min-w-0 rounded-md border border-border" data-requirement-id={row.id}>
    <div draggable={!busy} aria-busy={moving} onDragStart={event => dragRequirement(event, row.id, false, busy)}
      title={t('planning.requirementDragHint')}
      className={cn('rounded-md bg-primary-soft/35 p-2 text-[0.72rem]', busy ? 'opacity-60' : 'cursor-grab active:cursor-grabbing')}>
      <div className="flex items-start gap-1">
        {moving ? <LoaderCircle className="mt-0.5 size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
          : <GripVertical className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        {children.length ? <button type="button" aria-expanded={expanded} aria-controls={expanded ? childrenId : undefined}
          onClick={() => setExpanded(value => !value)}
          className="flex min-w-0 flex-1 items-start gap-1 text-left font-semibold text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring/25">
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{row.title}</span>
          {expanded ? <ChevronDown className="size-3.5 shrink-0" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
        </button> : <Link to={`/requirements/${encodeURIComponent(row.id)}`} draggable={false}
          className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-semibold text-heading hover:underline">{row.title}</Link>}
      </div>
      <p className="mt-1 text-muted-foreground">{row.project.name} · {formatPriority(row.priority)} · {t(`requirements.status.${row.status}`)}</p>
      {children.length ? <div className="mt-1">
        <p>{t('planning.requirementPending', { n: pendingCount })}</p>
        {pendingCount > unestimatedCount && <p className="text-muted-foreground">{t('planning.requirementEstimate', { minutes: formatMinutes(estimatedMinutes) })}</p>}
        {unestimatedCount > 0 && <p className="text-warning">{t('planning.requirementUnestimated', { n: unestimatedCount })}</p>}
      </div> : <div className="mt-1"><PlanningRequirementFacts tracking={row.tracking} /></div>}
      {actions && <div className="mt-1 flex flex-wrap items-center gap-1">
        <Button size="sm" disabled={busy} aria-label={t('planning.autoTarget', { title: row.title })} onClick={() => actions.autoPlace(row.id)}>{t('planning.autoPlace')}</Button>
        <Button size="icon" variant="ghost" disabled={busy} aria-label={`${manual}: ${row.title}`} title={manual}
          onClick={() => actions.chooseDate({ kind: 'add', id: row.id, title: row.title })}><CalendarDays aria-hidden /></Button>
      </div>}
    </div>
    {expanded && <div id={childrenId} className="border-t border-border p-1.5">
      {children.map(child => <BacklogRequirement key={child.requirement.id} group={child} />)}
    </div>}
  </section>
}

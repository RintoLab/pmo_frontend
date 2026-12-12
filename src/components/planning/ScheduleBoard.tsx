import { useContext, useEffect, useRef, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CalendarDays, GripVertical } from 'lucide-react'
import { formatMinutes } from '@/components/board/format'
import { PriorityBadge } from '@/components/board/PriorityBadge'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'
import { formatIsoDay, formatWeekRange, mondayOf, weekdayLabel } from '@/lib/date'
import { cn } from '@/lib/utils'
import { requirementAncestry } from '@/lib/requirementAncestry'
import { RequirementStatusLabel } from '@/pages/requirements/RequirementListIndicators'
import type { PlanningPlacement } from '@/lib/planningPlacement'
import type { PlanningRequirement, RequirementAllocation, RequirementScheduleDay, RequirementScheduleWeek } from '@/types/requirementSchedule'
import type { CalendarDay } from '@/types/schedule'
import { PlanningActions } from './planningActions'
import { PlanningDropZone } from './PlanningDrag'
import { dragRequirement } from './requirementDragData'
import { PlanningRequirementFacts } from './PlanningRequirementFacts'
import { RemoveFromScheduleButton } from './RemoveFromScheduleButton'

export function ScheduleBoard({ weeks, today, requirements, calendarDays, placement, onPlacementVisible, onAdd, onMove }: {
  weeks: readonly RequirementScheduleWeek[]
  today: string
  requirements: ReadonlyMap<string, PlanningRequirement>
  calendarDays: readonly CalendarDay[]
  placement?: PlanningPlacement | null
  onPlacementVisible?: () => void
  onAdd: (id: string, day: string) => void
  onMove: (id: string, day: string) => void
}) {
  const { t, locale } = useI18n()
  const busy = useContext(PlanningActions)?.busy ?? false
  const calendarByDay = new Map(calendarDays.map(day => [day.day, day]))
  const thisWeek = mondayOf(today)
  const placedLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    const link = placedLink.current
    if (!placement || !link) return
    link.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    link.focus({ preventScroll: true })
    onPlacementVisible?.()
  }, [weeks, placement, onPlacementVisible])
  return <div className="planning-week-scroll @container flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-x-scroll overscroll-x-contain pb-2">
    <div className="flex h-full min-h-0 min-w-max items-stretch gap-3">
      {weeks.map(week => {
        const isCurrent = week.week === thisWeek
        // Only the week header's implicit date changes; existing and explicit day allocations stay intact.
        const dropDate = isCurrent ? today : week.week
        const workdaysLeft = isCurrent ? week.days.filter(day => day.day >= today && day.capacity > 0).length : null
        const full = week.allocated >= week.capacity && week.capacity > 0
        const pct = week.capacity > 0 ? Math.min(100, Math.round(100 * week.allocated / week.capacity)) : 0
        return <section key={week.week} className="flex h-full min-h-0 w-[min(330px,100cqw)] shrink-0 flex-col overflow-hidden rounded-[3px] border border-border bg-card">
          <PlanningDropZone className="shrink-0 border-b border-border bg-muted px-3 py-2" disabled={busy}
            onAdd={id => onAdd(id, dropDate)} onMove={id => onMove(id, dropDate)}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-mono text-[13px] font-semibold text-heading">{formatWeekRange(week.week, locale)}</h2>
                <p className="mt-0.5 whitespace-nowrap text-[0.72rem] text-muted-foreground">{t('planning.weekStarts', { date: week.week })}</p>
              </div>
              {!week.calendar_known && <span title={t('planning.calendarUnknown')} className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-1 text-[0.68rem] font-semibold text-warning">
                <AlertTriangle className="size-3" aria-hidden />{t('planning.calendarUnknownShort')}
              </span>}
            </div>
            {workdaysLeft !== null && <p className="mt-2.5 text-[0.82rem] font-semibold tabular-nums text-heading">
              {t('planning.workdaysLeft', { n: workdaysLeft })}
            </p>}
            <div className={cn('flex items-baseline justify-between gap-1', isCurrent ? 'mt-1.5 text-[0.68rem]' : 'mt-3 text-[0.75rem]')}>
              <span className="text-muted-foreground">{t(isCurrent ? 'planning.wholeWeekCapacity' : 'planning.capacity')}</span>
              <span className="font-mono tabular-nums text-heading">{formatMinutes(week.allocated)} / {formatMinutes(week.capacity)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <div aria-hidden className={cn('h-full rounded-full transition-[width] motion-reduce:transition-none', full ? 'bg-warning' : 'bg-primary')} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
              {t('planning.capacityHint')}
            </p>
            {week.conflict_minutes > 0 && <p className="mt-1.5 flex items-center gap-1 text-[0.72rem] font-semibold text-warning">
              <AlertTriangle className="size-3 shrink-0" aria-hidden />
              {t('planning.capacityConflict', { minutes: formatMinutes(week.conflict_minutes) })}
            </p>}
          </PlanningDropZone>
          <div className="flex min-h-0 flex-1 flex-col divide-y divide-border/70 overflow-y-auto">
            {week.days.map(day => <ScheduleDayCell key={day.day} {...{ day, today, requirements, busy, onAdd, onMove }}
              calendar={calendarByDay.get(day.day)} placedId={placement?.day === day.day ? placement.requirementId : undefined} placedLink={placedLink} />)}
          </div>
        </section>
      })}
    </div>
  </div>
}

function ScheduleDayCell({ day, today, calendar, requirements, busy, placedId, placedLink, onAdd, onMove }: {
  day: RequirementScheduleDay
  today: string
  calendar?: CalendarDay
  requirements: ReadonlyMap<string, PlanningRequirement>
  busy: boolean
  placedId?: string
  placedLink: Ref<HTMLAnchorElement>
  onAdd: (id: string, day: string) => void
  onMove: (id: string, day: string) => void
}) {
  const { t, locale } = useI18n()
  const date = day.day
  const isPast = date < today
  const isToday = date === today
  const fullDayLeave = Boolean(calendar?.leave && calendar.base_capacity_minutes > 0 && calendar.capacity_minutes === 0)
  // Use the content as the flex minimum; keep the empty-day floor inside it.
  return <PlanningDropZone date={date} className={cn('min-h-min flex-1',
    isToday ? 'bg-primary-soft/45 ring-1 ring-inset ring-primary/35' : day.capacity === 0 && 'bg-muted/25')}
    disabled={busy} onAdd={id => onAdd(id, date)} onMove={id => onMove(id, date)}>
    <div className="min-h-[88px] px-2.5 py-2">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.72rem]">
        <time dateTime={date} aria-current={isToday ? 'date' : undefined} className="flex items-center gap-1.5">
          <span className="font-semibold text-heading">{weekdayLabel(date, locale)}</span>
          <span className="text-muted-foreground">{formatIsoDay(date, locale)}</span>
          {isToday && <span className="rounded bg-primary-soft px-1 py-0.5 text-[0.65rem] font-semibold text-primary">
            {t('planning.businessToday')}
          </span>}
        </time>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {calendar?.kind && <span title={calendar.name ?? undefined}
            className={cn('rounded px-1 py-0.5 text-[0.65rem] font-semibold', calendar.kind === 'workday' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
            {t(`planning.calendar.${calendar.kind}`)}
          </span>}
          {calendar?.leave && <span className="rounded bg-info-soft px-1 py-0.5 text-[0.65rem] font-semibold text-info" title={calendar.leave.name ?? undefined}>
            {fullDayLeave ? t('planning.leaveFullDay') : t('planning.leaveMinutesBadge', { minutes: calendar.leave.minutes })}
          </span>}
          <span className="font-mono tabular-nums text-muted-foreground">{day.allocated}/{day.capacity}m</span>
          {day.conflict_minutes > 0 && <span className="rounded bg-warning-soft px-1 py-0.5 text-[0.65rem] font-semibold text-warning">
            {t('planning.capacityConflict', { minutes: formatMinutes(day.conflict_minutes) })}
          </span>}
        </div>
      </div>
      {day.allocations.length ? <ul className="flex flex-col gap-1.5">
        {day.allocations.map(allocation => <li key={allocation.requirement_id}>
          <ScheduledRequirementCard allocation={allocation} requirement={requirements.get(allocation.requirement_id)} requirements={requirements}
            linkRef={allocation.requirement_id === placedId ? placedLink : undefined} />
        </li>)}
      </ul> : <p className="py-2 text-center text-[0.7rem] text-muted-foreground">
        {isPast ? t('planning.dayPast') : fullDayLeave ? (calendar?.leave?.name ?? t('planning.leaveFullDay'))
          : day.capacity === 0 ? (calendar?.name ?? t('planning.noDayCapacity')) : t('planning.dayEmpty')}
      </p>}
    </div>
  </PlanningDropZone>
}

function ScheduledRequirementCard({ allocation, requirement, requirements, linkRef }: {
  allocation: RequirementAllocation
  requirement?: PlanningRequirement
  requirements: ReadonlyMap<string, PlanningRequirement>
  linkRef?: Ref<HTMLAnchorElement>
}) {
  const { t } = useI18n()
  const actions = useContext(PlanningActions)
  const id = allocation.requirement_id
  const title = requirement?.title ?? t('planning.requirementDetailsMissing')
  const ancestry = requirement && requirementAncestry(requirement, requirements)
  const disabled = ancestry !== 'open' || !actions || actions.busy
  const moving = actions?.movingId === id
  const label = t('planning.rescheduleTarget', { title })
  return <article data-scheduled-requirement-id={id} draggable={!disabled} aria-busy={moving}
    onDragStart={event => dragRequirement(event, id, true, disabled)}
    className={cn('rounded-md border border-border bg-card px-2 py-1.5 shadow-sm', !disabled && 'cursor-grab active:cursor-grabbing', moving && 'opacity-60')}>
    <div className="flex items-start gap-1.5">
      <GripVertical className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/55" aria-hidden />
      <div className="min-w-0 flex-1">
        <Link ref={linkRef} to={`/requirements/${encodeURIComponent(id)}`} draggable={false} className="block text-[0.78rem] leading-snug font-medium break-words [overflow-wrap:anywhere] text-heading hover:underline">{title}</Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.65rem] text-muted-foreground">
          {requirement && <><PriorityBadge priority={requirement.priority} className="px-1 py-0 text-[0.65rem]" />
            <RequirementStatusLabel status={requirement.status} /></>}
          <span className="ml-auto font-mono tabular-nums text-primary">{t('planning.allocatedMinutes', { minutes: formatMinutes(allocation.minutes) })}</span>
        </div>
      </div>
      {actions && requirement && <div className="flex shrink-0 items-center">
        <Button size="icon" variant="ghost" className="size-7" disabled={disabled} aria-label={label} title={label}
          onClick={() => actions.chooseDate({ kind: 'move', id, title, currentDay: requirement.planned_start_on ?? allocation.day })}>
          <CalendarDays aria-hidden />
        </Button>
        <RemoveFromScheduleButton title={title} disabled={disabled} onConfirm={() => actions.remove(id)} />
      </div>}
    </div>
    {ancestry === 'closed' ? <p>{t('requirements.lifecycle.closedAncestor')}</p> : null}
    {requirement && <div className="ml-5 mt-1 text-[0.65rem]"><PlanningRequirementFacts tracking={requirement.tracking} /></div>}
  </article>
}

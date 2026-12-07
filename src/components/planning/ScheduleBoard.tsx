import { useContext, useId, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleOff,
  Clock3,
  GripVertical,
  LoaderCircle,
  LockKeyhole,
} from 'lucide-react'
import { formatMinutes, formatPriority } from '@/components/board/format'
import { PriorityBadge } from '@/components/board/PriorityBadge'
import { RemoveFromScheduleButton } from './RemoveFromScheduleButton'
import { PlanningActions, type DateTarget } from './planningActions'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'
import {
  eachDay,
  formatIsoDay,
  formatWeekRange,
  mondayOf,
  todayIso,
  weekdayLabel,
} from '@/lib/date'
import { cn } from '@/lib/utils'
import type { PlanningRequirementGroup } from '@/lib/planningRequirements'
import { completedHistoryByWeek } from '@/lib/planningHistory'
import type { CalendarDay, HistoryRecord, ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

export const TASK_DRAG_MIME = 'application/x-rinto-task-id'
export const REQUIREMENT_DRAG_MIME = 'application/x-rinto-requirement-id'

export function ScheduleBoard({
  weeks,
  history,
  unestimated,
  calendarDays,
  projectNames,
  movingTaskId,
  movingRequirementId = null,
  onScheduleRequirement,
  onMoveTask,
  onOpenTask,
}: {
  weeks: ScheduleWeek[]
  history: HistoryRecord[]
  unestimated: Task[]
  calendarDays: CalendarDay[]
  projectNames: Map<string, string>
  movingTaskId: string | null
  movingRequirementId?: string | null
  onScheduleRequirement?: (requirementId: string, plannedStartOn: string) => void
  onMoveTask: (taskId: string, plannedStartOn: string | null) => void
  onOpenTask: (taskId: string) => void
}) {
  const completedByWeek = useMemo(
    () => completedHistoryByWeek(history, weeks.map((week) => week.week)),
    [history, weeks],
  )
  const busy = Boolean(movingTaskId || movingRequirementId)
  const calendarByDay = useMemo(
    () => new Map(calendarDays.map((day) => [day.day, day])),
    [calendarDays],
  )
  const unestimatedByWeek = useMemo(() => {
    const grouped = new Map<string, Task[]>()
    const firstVisibleWeek = weeks[0]?.week
    const lastVisibleWeek = weeks[weeks.length - 1]?.week
    for (const task of unestimated) {
      if (!task.planned_start_on) continue
      const selectedWeek = mondayOf(task.planned_start_on)
      const week = firstVisibleWeek && selectedWeek < firstVisibleWeek
        ? firstVisibleWeek
        : selectedWeek
      if (lastVisibleWeek && week > lastVisibleWeek) continue
      grouped.set(week, [...(grouped.get(week) ?? []), task])
    }
    return grouped
  }, [unestimated, weeks])

  return (
      <div className="planning-week-scroll w-full min-w-0 overflow-x-scroll overscroll-x-contain pb-2">
        <div className="flex min-w-max items-start gap-3">
          {weeks.map((week) => (
            <WeekColumn
              key={week.week}
              week={week}
              completed={completedByWeek.get(week.week) ?? []}
              unestimated={unestimatedByWeek.get(week.week) ?? []}
              calendarByDay={calendarByDay}
              projectNames={projectNames}
              movingTaskId={movingTaskId}
              busy={busy}
              onScheduleRequirement={onScheduleRequirement}
              onMoveTask={onMoveTask}
              onOpenTask={onOpenTask}
            />
          ))}
        </div>
      </div>
  )
}

function WeekColumn({
  week,
  completed,
  unestimated,
  calendarByDay,
  projectNames,
  movingTaskId,
  busy,
  onScheduleRequirement,
  onMoveTask,
  onOpenTask,
}: {
  week: ScheduleWeek
  completed: HistoryRecord[]
  unestimated: Task[]
  calendarByDay: Map<string, CalendarDay>
  projectNames: Map<string, string>
  movingTaskId: string | null
  busy: boolean
  onScheduleRequirement?: (requirementId: string, plannedStartOn: string) => void
  onMoveTask: (taskId: string, plannedStartOn: string | null) => void
  onOpenTask: (taskId: string) => void
}) {
  const { t, locale } = useI18n()
  const daysByDate = new Map(week.days.map((day) => [day.day, day]))
  const capacityPct = week.capacity > 0
    ? Math.min(100, Math.round((week.allocated / week.capacity) * 100))
    : week.allocated > 0
      ? 100
      : 0
  const overCapacity = week.allocated >= week.capacity && week.capacity > 0
  const completedMinutes = completed.reduce((total, record) => total + (record.actual_minutes ?? 0), 0)
  const unmeasured = completed.filter((record) => record.actual_minutes === null).length
  const completedSummary = [
    t('planning.completedMinutes', { minutes: formatMinutes(completedMinutes) }),
    ...(unmeasured > 0 ? [t('task.unmeasured', { n: unmeasured })] : []),
  ].join(' · ')

  return (
    <section className="w-[330px] shrink-0 overflow-hidden rounded-[3px] border border-border bg-card">
      <DropZone
        className="border-b border-border bg-muted px-3 py-2"
        disabled={busy}
        onDropRequirement={onScheduleRequirement && ((id) => onScheduleRequirement(id, week.week))}
        onDropTask={(id) => onMoveTask(id, week.week)}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-mono text-[13px] font-semibold text-heading">
              {formatWeekRange(week.week, locale)}
            </h2>
            <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
              {t('planning.weekStarts', { date: week.week })}
            </p>
          </div>
          {!week.calendar_known ? (
            <span
              title={t('planning.calendarUnknown')}
              className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-1 text-[0.68rem] font-semibold text-warning"
            >
              <AlertTriangle className="size-3" aria-hidden />
              {t('planning.calendarUnknownShort')}
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex items-baseline justify-between text-[0.75rem]">
          <span className="text-muted-foreground">{t('planning.capacity')}</span>
          <span className="font-mono tabular-nums text-heading">
            {formatMinutes(week.allocated)} / {formatMinutes(week.capacity)}
          </span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              'h-full rounded-full transition-[width]',
              overCapacity ? 'bg-warning' : 'bg-primary',
            )}
            style={{ width: `${capacityPct}%` }}
          />
        </div>
        <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
          {t('planning.capacityHint')}
          {week.week === mondayOf(todayIso()) ? ` ${t('planning.currentWeekCapacityHint')}` : null}
        </p>
      </DropZone>

      <div className="flex flex-col divide-y divide-border/70">
        {eachDay(week.week, 7).map((date) => {
          const packed = daysByDate.get(date)
          const calendar = calendarByDay.get(date)
          return (
            <ScheduleDayCell
              key={date}
              date={date}
              packed={packed}
              calendar={calendar}
              projectNames={projectNames}
              movingTaskId={movingTaskId}
              busy={busy}
              onScheduleRequirement={onScheduleRequirement}
              onMoveTask={onMoveTask}
              onOpenTask={onOpenTask}
            />
          )
        })}
      </div>

      {unestimated.length > 0 ? (
        <FactSection
          icon={Clock3}
          title={t('planning.unestimatedTitle')}
          description={t('planning.unestimatedHint')}
          tone="warning"
          tasks={unestimated}
          projectNames={projectNames}
          movingTaskId={movingTaskId}
          onOpenTask={onOpenTask}
        />
      ) : null}

      {week.overflow.length > 0 ? (
        <FactSection
          icon={CircleOff}
          title={t('planning.overflowTitle')}
          description={t('planning.overflowHint')}
          tone="danger"
          tasks={week.overflow}
          projectNames={projectNames}
          movingTaskId={movingTaskId}
          onOpenTask={onOpenTask}
        />
      ) : null}

      {week.blocked.length > 0 ? (
        <FactSection
          icon={LockKeyhole}
          title={t('planning.blockedTitle')}
          description={t('planning.blockedHint')}
          tone="warning"
          tasks={week.blocked}
          projectNames={projectNames}
          movingTaskId={movingTaskId}
          onOpenTask={onOpenTask}
        />
      ) : null}

      <FactSection
        icon={CheckCircle2}
        title={t('planning.completedTitle', { n: completed.length })}
        description={completed.length > 0 ? completedSummary : t('planning.completedEmpty')}
        tone="success"
        tasks={completed.map((record) => record.task)}
        projectNames={projectNames}
        movingTaskId={movingTaskId}
        onOpenTask={onOpenTask}
      />
    </section>
  )
}

function ScheduleDayCell({
  date,
  packed,
  calendar,
  projectNames,
  movingTaskId,
  busy,
  onScheduleRequirement,
  onMoveTask,
  onOpenTask,
}: {
  date: string
  packed: ScheduleWeek['days'][number] | undefined
  calendar: CalendarDay | undefined
  projectNames: Map<string, string>
  movingTaskId: string | null
  busy: boolean
  onScheduleRequirement?: (requirementId: string, plannedStartOn: string) => void
  onMoveTask: (taskId: string, plannedStartOn: string | null) => void
  onOpenTask: (taskId: string) => void
}) {
  const { t, locale } = useI18n()
  const isPast = date < todayIso()
  const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay()
  const weekend = dayOfWeek === 0 || dayOfWeek === 6
  const unavailable = calendar ? calendar.capacity_minutes === 0 : false
  const fullDayLeave = Boolean(
    calendar?.leave && calendar.base_capacity_minutes > 0 && calendar.capacity_minutes === 0,
  )

  return (
    <DropZone
      className={cn(
        'min-h-[88px] px-2.5 py-2',
        (weekend || unavailable || isPast) && 'bg-muted/25',
      )}
      disabled={busy}
      onDropRequirement={onScheduleRequirement && ((id) => onScheduleRequirement(id, date))}
      onDropTask={(id) => onMoveTask(id, date)}
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-[0.72rem]">
        <span className="font-semibold text-heading">{weekdayLabel(date, locale)}</span>
        <span className="text-muted-foreground">{formatIsoDay(date, locale)}</span>
        <div className="ml-auto flex items-center gap-1">
          {calendar?.kind ? (
            <span
              className={cn(
                'rounded px-1 py-0.5 text-[0.65rem] font-semibold',
                calendar.kind === 'workday'
                  ? 'bg-success-soft text-success'
                  : 'bg-warning-soft text-warning',
              )}
              title={calendar.name ?? undefined}
            >
              {t(`planning.calendar.${calendar.kind}`)}
            </span>
          ) : null}
          {calendar?.leave ? (
            <span
              className="rounded bg-info-soft px-1 py-0.5 text-[0.65rem] font-semibold text-info"
              title={calendar.leave.name ?? undefined}
            >
              {fullDayLeave
                ? t('planning.leaveFullDay')
                : t('planning.leaveMinutesBadge', { minutes: calendar.leave.minutes })}
            </span>
          ) : null}
          {packed || calendar?.leave ? (
            <span className="font-mono tabular-nums text-muted-foreground">
              {packed?.allocated ?? 0}/{packed?.capacity ?? calendar?.capacity_minutes ?? 0}m
            </span>
          ) : null}
        </div>
      </div>

      {packed && packed.tasks.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {packed.tasks.map((allocation) => (
            <li key={`${date}:${allocation.task.id}`}>
              <PlanningTaskCard
                task={allocation.task}
                minutes={allocation.minutes}
                compact
                projectName={projectNames.get(allocation.task.project_id)}
                moving={movingTaskId === allocation.task.id}
                onOpen={() => onOpenTask(allocation.task.id)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-center text-[0.7rem] text-muted-foreground">
          {unavailable
            ? fullDayLeave
              ? calendar?.leave?.name ?? t('planning.leaveFullDay')
              : calendar?.name ?? t('planning.calendar.holiday')
            : isPast
              ? t('planning.dayPast')
              : t('planning.dayEmpty')}
        </p>
      )}
    </DropZone>
  )
}

function FactSection({
  icon: Icon,
  title,
  description,
  tone,
  tasks,
  projectNames,
  movingTaskId,
  onOpenTask,
}: {
  icon: typeof Clock3
  title: string
  description: string
  tone: 'warning' | 'danger' | 'success'
  tasks: Task[]
  projectNames: Map<string, string>
  movingTaskId: string | null
  onOpenTask: (taskId: string) => void
}) {
  return (
    <section
      className={cn(
        'border-t px-2.5 py-2.5',
        tone === 'danger'
          ? 'border-destructive/25 bg-destructive-soft/35'
          : tone === 'success'
            ? 'border-success/25 bg-success-soft/30'
            : 'border-warning/25 bg-warning-soft/30',
      )}
    >
      <div className="mb-2 flex items-start gap-2">
        <Icon
          className={cn(
            'mt-0.5 size-3.5 shrink-0',
            tone === 'danger' ? 'text-destructive' : tone === 'success' ? 'text-success' : 'text-warning',
          )}
          aria-hidden
        />
        <div>
          <h3 className="text-[0.75rem] font-semibold text-heading">{title}</h3>
          <p className="text-[0.68rem] leading-snug text-muted-foreground">{description}</p>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5">
        {tasks.map((task) => (
          <li key={task.id}>
            <PlanningTaskCard
              task={task}
              compact
              projectName={projectNames.get(task.project_id)}
              moving={movingTaskId === task.id}
              onOpen={() => onOpenTask(task.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function RequirementGroup({
  group, busy, movingRequirementId, movingTaskId, projectNames, onOpenTask,
}: {
  group: PlanningRequirementGroup
  busy: boolean
  movingRequirementId: string | null
  movingTaskId: string | null
  projectNames: Map<string, string>
  onOpenTask: (taskId: string) => void
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const childrenId = useId()
  const moving = movingRequirementId === group.requirement.id
  return (
    <section className="mb-2 min-w-0 rounded-md border border-border" data-requirement-id={group.requirement.id}>
      <div
        draggable={!busy}
        aria-busy={moving}
        onDragStart={(event) => {
          event.stopPropagation()
          if (busy) {
            event.preventDefault()
            return
          }
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData(REQUIREMENT_DRAG_MIME, group.requirement.id)
        }}
        title={t('planning.requirementDragHint')}
        className={cn('rounded-t-md bg-primary-soft/35 p-2 text-[0.72rem]', busy ? 'opacity-60' : 'cursor-grab active:cursor-grabbing')}
      >
        <div className="flex items-start gap-1">
          {moving ? (
            <LoaderCircle className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden />
          ) : (
            <GripVertical className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? childrenId : undefined}
            onClick={() => setExpanded((value) => !value)}
            className="flex min-w-0 flex-1 items-start gap-1 text-left font-semibold text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
          >
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{group.requirement.title}</span>
            {expanded ? <ChevronDown className="size-3.5 shrink-0" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
          </button>
        </div>
        <p className="mt-1 text-muted-foreground">{group.requirement.project.name} · {formatPriority(group.requirement.priority)} · {t(`requirements.status.${group.requirement.status}`)}</p>
        <p className="mt-1">{t('planning.requirementPending', { n: group.pendingCount })}</p>
        <p className="text-muted-foreground">{t('planning.requirementEstimate', { minutes: formatMinutes(group.estimatedMinutes) })}</p>
        {group.unestimatedCount > 0 ? <p className="text-warning">{t('planning.requirementUnestimated', { n: group.unestimatedCount })}</p> : null}
        <BacklogActions target={{ kind: 'requirement', id: group.requirement.id, title: group.requirement.title }} />
        {moving ? <p role="status" className="mt-1 text-primary">{t('planning.requirementAdding')}</p> : null}
      </div>
      {expanded ? (
        <div id={childrenId} className="border-t border-border p-1.5">
          {group.children.map((child) => (
            <RequirementGroup
              key={child.requirement.id}
              group={child}
              busy={busy}
              movingRequirementId={movingRequirementId}
              movingTaskId={movingTaskId}
              projectNames={projectNames}
              onOpenTask={onOpenTask}
            />
          ))}
          {group.tasks.map((task) => (
            <PlanningTaskCard
              key={task.id}
              task={task}
              projectName={projectNames.get(task.project_id)}
              moving={movingTaskId === task.id}
              onOpen={() => onOpenTask(task.id)}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

function BacklogActions({ target }: { target: DateTarget }) {
  const actions = useContext(PlanningActions)
  const { t } = useI18n()
  if (!actions) return null
  const manual = t(target.kind === 'requirement' ? 'planning.pickGroup' : 'planning.pickTask')
  return <div className="mt-1 flex flex-wrap items-center gap-1">
    <Button size="sm" disabled={actions.busy} aria-label={t('planning.autoTarget', { title: target.title })}
      onClick={() => actions.autoPlace(target)}>{t('planning.autoPlace')}</Button>
    <Button size="icon" variant="ghost" className="min-[641px]:hidden" disabled={actions.busy}
      aria-label={manual + ': ' + target.title} title={manual} onClick={() => actions.chooseDate(target)}>
      <CalendarDays aria-hidden />
    </Button>
  </div>
}

export function PlanningTaskCard({
  task,
  minutes,
  projectName,
  compact = false,
  moving,
  onOpen,
}: {
  task: Task
  minutes?: number
  projectName?: string
  compact?: boolean
  moving: boolean
  onOpen: () => void
}) {
  const { t, locale } = useI18n()
  const actions = useContext(PlanningActions)
  const estimated = task.estimate?.expected ?? null
  const completed = task.status === 'done'
  const draggable = !completed && task.status !== 'cancelled'

  return (
    <article
      draggable={!moving && draggable}
      onDragStart={(event) => {
        if (moving || !draggable) {
          event.preventDefault()
          return
        }
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(TASK_DRAG_MIME, task.id)
        event.dataTransfer.setData('text/plain', task.id)
      }}
      className={cn(
        'group rounded-md border border-border bg-card shadow-sm transition',
        compact ? 'px-2 py-1.5' : 'mb-2 px-2.5 py-2',
        draggable && 'cursor-grab active:cursor-grabbing',
        moving && 'pointer-events-none opacity-45',
      )}
    >
      <div className="flex items-start gap-1.5">
        {completed ? (
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
        ) : draggable ? (
          <GripVertical className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/55" aria-hidden />
        ) : null}
        <button
          type="button"
          className="min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
          onClick={onOpen}
        >
          <span className="block text-[0.78rem] leading-snug font-medium text-heading">
            {task.title}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.65rem] text-muted-foreground">
            <PriorityBadge
              priority={task.priority}
              className="px-1 py-0 text-[0.65rem]"
            />
            {projectName ? <span className="max-w-28 truncate">{projectName}</span> : null}
            {completed ? (
              <span className="ml-auto font-mono tabular-nums text-success">
                {task.actual_minutes !== null
                  ? t('planning.completedActual', { minutes: formatMinutes(task.actual_minutes) })
                  : t('task.actualNone')}
              </span>
            ) : minutes !== undefined ? (
              <span className="ml-auto font-mono tabular-nums text-primary">
                {formatMinutes(minutes)}
              </span>
            ) : estimated !== null ? (
              <span className="ml-auto font-mono tabular-nums">
                {formatMinutes(estimated)}
              </span>
            ) : (
              <span className="ml-auto text-warning">{t('board.estimateNone')}</span>
            )}
          </span>
          {completed && task.completed_at ? (
            <span className="mt-1 block text-[0.65rem] text-muted-foreground">
              {t('planning.completedOn', { date: formatIsoDay(task.completed_at.slice(0, 10), locale) })}
            </span>
          ) : null}
        </button>
        {draggable && actions && task.planned_start_on && (
          <RemoveFromScheduleButton title={task.title} disabled={actions.busy} onConfirm={() => actions.remove(task.id)} />
        )}
      </div>
      {draggable && !task.planned_start_on && <BacklogActions target={{ kind: 'task', id: task.id, title: task.title }} />}
    </article>
  )
}

export function DropList({
  children,
  empty,
  disabled,
  className,
  onDropTask,
}: {
  children: React.ReactNode
  empty: string
  disabled?: boolean
  className?: string
  onDropTask: (taskId: string) => void
}) {
  const count = Array.isArray(children) ? children.length : children ? 1 : 0
  return (
    <DropZone className={className} disabled={disabled} onDropTask={onDropTask}>
      {count > 0 ? children : (
        <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center text-[0.78rem] text-muted-foreground">
          <CalendarX2 className="size-5" aria-hidden />
          {empty}
        </div>
      )}
    </DropZone>
  )
}

function DropZone({
  children,
  className,
  disabled = false,
  onDropRequirement,
  onDropTask,
}: {
  children: React.ReactNode
  className?: string
  disabled?: boolean
  onDropRequirement?: (requirementId: string) => void
  onDropTask: (taskId: string) => void
}) {
  const [over, setOver] = useState(false)
  const accepts = (transfer: DataTransfer) => !disabled && (
    transfer.types.includes(REQUIREMENT_DRAG_MIME)
      ? Boolean(onDropRequirement)
      : transfer.types.includes(TASK_DRAG_MIME)
  )
  return (
    <div
      className={cn(
        'outline-none transition-colors',
        over && !disabled && 'bg-primary-soft/55 ring-2 ring-primary/45 ring-inset',
        className,
      )}
      onDragEnter={(event) => {
        if (!accepts(event.dataTransfer)) return
        event.preventDefault()
        setOver(true)
      }}
      onDragOver={(event) => {
        if (!accepts(event.dataTransfer)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        event.stopPropagation()
        if (!accepts(event.dataTransfer)) return
        const requirementId = event.dataTransfer.getData(REQUIREMENT_DRAG_MIME)
        if (requirementId) onDropRequirement?.(requirementId)
        else {
          const taskId = event.dataTransfer.getData(TASK_DRAG_MIME)
          if (taskId) onDropTask(taskId)
        }
      }}
    >
      {children}
    </div>
  )
}

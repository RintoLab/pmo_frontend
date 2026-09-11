import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleOff,
  Clock3,
  GripVertical,
  LockKeyhole,
} from 'lucide-react'
import { formatMinutes } from '@/components/board/format'
import { PriorityBadge } from '@/components/board/PriorityBadge'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/field'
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
import { completedHistoryByWeek } from '@/lib/planningHistory'
import type { CalendarDay, HistoryRecord, ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

export const TASK_DRAG_MIME = 'application/x-rinto-task-id'

export function ScheduleBoard({
  weeks,
  history,
  backlog,
  unestimated,
  calendarDays,
  projectNames,
  backlogProjectId,
  movingTaskId,
  onBacklogProjectChange,
  onMoveTask,
  onOpenTask,
}: {
  weeks: ScheduleWeek[]
  history: HistoryRecord[]
  backlog: Task[]
  unestimated: Task[]
  calendarDays: CalendarDay[]
  projectNames: Map<string, string>
  backlogProjectId: string
  movingTaskId: string | null
  onBacklogProjectChange: (projectId: string) => void
  onMoveTask: (taskId: string, plannedStartOn: string | null) => void
  onOpenTask: (taskId: string) => void
}) {
  const { t } = useI18n()
  const [backlogOpen, setBacklogOpen] = useState(true)
  const completedByWeek = useMemo(
    () => completedHistoryByWeek(history, weeks.map((week) => week.week)),
    [history, weeks],
  )
  const filteredBacklog = useMemo(
    () => backlogProjectId
      ? backlog.filter((task) => task.project_id === backlogProjectId)
      : backlog,
    [backlog, backlogProjectId],
  )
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
    <div className="grid min-h-0 gap-3 xl:grid-cols-[260px_minmax(0,1fr)]">
      <aside
        className={cn(
          'min-w-0 rounded-lg border border-border bg-card',
          backlogOpen ? 'xl:block' : 'xl:self-start',
        )}
      >
        <button
          type="button"
          className="flex w-full items-center gap-2 border-b border-border px-3.5 py-3 text-left"
          onClick={() => setBacklogOpen((value) => !value)}
        >
          {backlogOpen ? (
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
          ) : (
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          )}
          <span className="font-serif text-[1rem] text-heading">{t('planning.backlog')}</span>
          <Badge className="ml-auto" variant="muted">
            {backlogProjectId ? `${filteredBacklog.length}/${backlog.length}` : backlog.length}
          </Badge>
        </button>
        {backlogOpen ? (
          <>
            <div className="border-b border-border p-2.5">
              <Select
                aria-label={t('planning.backlogProjectFilter')}
                value={backlogProjectId}
                placeholder={t('planning.allProjects')}
                className="py-2 text-[0.78rem]"
                options={[
                  { value: '', label: t('planning.allProjects') },
                  ...[...projectNames].map(([value, label]) => ({ value, label })),
                ]}
                onValueChange={onBacklogProjectChange}
              />
            </div>
            <DropList
              className="max-h-[calc(100svh-270px)] min-h-32 overflow-y-auto p-2.5"
              empty={backlogProjectId
                ? t('planning.backlogProjectEmpty')
                : t('planning.backlogEmpty')}
              onDropTask={(id) => onMoveTask(id, null)}
            >
              {filteredBacklog.map((task) => (
                <PlanningTaskCard
                  key={task.id}
                  task={task}
                  projectName={projectNames.get(task.project_id)}
                  moving={movingTaskId === task.id}
                  onOpen={() => onOpenTask(task.id)}
                />
              ))}
            </DropList>
          </>
        ) : null}
      </aside>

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
              onMoveTask={onMoveTask}
              onOpenTask={onOpenTask}
            />
          ))}
        </div>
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
  onMoveTask,
  onOpenTask,
}: {
  week: ScheduleWeek
  completed: HistoryRecord[]
  unestimated: Task[]
  calendarByDay: Map<string, CalendarDay>
  projectNames: Map<string, string>
  movingTaskId: string | null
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
    <section className="w-[330px] shrink-0 overflow-hidden rounded-lg border border-border bg-card shadow-card">
      <DropZone
        className="border-b border-border px-3.5 py-3"
        onDropTask={(id) => onMoveTask(id, week.week)}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-serif text-[1rem] text-heading">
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
  onMoveTask,
  onOpenTask,
}: {
  date: string
  packed: ScheduleWeek['days'][number] | undefined
  calendar: CalendarDay | undefined
  projectNames: Map<string, string>
  movingTaskId: string | null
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

function PlanningTaskCard({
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
  const estimated = task.estimate?.expected ?? null
  const completed = task.status === 'done'
  const draggable = task.kind === 'work' && !completed && task.status !== 'cancelled'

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
      </div>
    </article>
  )
}

function DropList({
  children,
  empty,
  className,
  onDropTask,
}: {
  children: React.ReactNode
  empty: string
  className?: string
  onDropTask: (taskId: string) => void
}) {
  const count = Array.isArray(children) ? children.length : children ? 1 : 0
  return (
    <DropZone className={className} onDropTask={onDropTask}>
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
  onDropTask,
}: {
  children: React.ReactNode
  className?: string
  onDropTask: (taskId: string) => void
}) {
  const [over, setOver] = useState(false)
  return (
    <div
      className={cn(
        'outline-none transition-colors',
        over && 'bg-primary-soft/55 ring-2 ring-primary/45 ring-inset',
        className,
      )}
      onDragEnter={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        const id =
          event.dataTransfer.getData(TASK_DRAG_MIME) ||
          event.dataTransfer.getData('text/plain')
        if (id) onDropTask(id)
      }}
    >
      {children}
    </div>
  )
}

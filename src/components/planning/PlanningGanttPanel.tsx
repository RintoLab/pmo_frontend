import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { getHistory, getSchedule, listDependencyEdges } from '@/api/schedule'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { MiniGantt } from '@/components/gantt/MiniGantt'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { addDays, formatWeekRange, mondayOf, todayIso } from '@/lib/date'
import { scheduleAndHistoryToGantt } from '@/lib/ganttFromSchedule'

export function PlanningGanttPanel({
  projectId,
  weekNavigation = false,
  embedded = false,
  onOpenTask,
}: {
  projectId?: string
  weekNavigation?: boolean
  embedded?: boolean
  onOpenTask?: (taskId: string) => void
}) {
  const { t, locale } = useI18n()
  const today = todayIso()
  const currentWeek = mondayOf(today)
  const [selectedWeek, setSelectedWeek] = useState(currentWeek)
  const scheduleFrom = weekNavigation ? selectedWeek : currentWeek
  const scheduleTo = addDays(scheduleFrom, weekNavigation ? 6 : 27)
  const historyFrom = weekNavigation ? scheduleFrom : addDays(scheduleFrom, -84)
  const historyTo = weekNavigation ? scheduleTo : today
  const chartToday = weekNavigation
    ? today < scheduleFrom
      ? scheduleFrom
      : today > scheduleTo
        ? scheduleTo
        : today
    : today
  const query = useAsync(
    async (signal) => {
      const [history, schedule, dependencies] = await Promise.all([
        getHistory({ from: historyFrom, to: historyTo, project_id: projectId }, signal),
        getSchedule({ from: scheduleFrom, to: scheduleTo }, signal),
        listDependencyEdges(projectId, signal),
      ])
      return scheduleAndHistoryToGantt(history.data, schedule.data, dependencies.data, {
        projectId,
        today: chartToday,
        viewport: weekNavigation
          ? { startsOn: scheduleFrom, endsOn: scheduleTo }
          : undefined,
      })
    },
    [
      projectId,
      historyFrom,
      historyTo,
      scheduleFrom,
      scheduleTo,
      chartToday,
      weekNavigation,
    ],
  )

  if (query.status === 'loading' && !query.data) return <Spinner />
  if (query.error && !query.data) {
    return (
      <Alert variant="error" title={t('planning.ganttLoadFailed')}>
        {query.error.summary}
        <div className="mt-2">
          <Button size="sm" onClick={() => void query.reload()}>
            {t('common.retry')}
          </Button>
        </div>
      </Alert>
    )
  }

  const schedule = query.data
  if (!schedule) return null
  return (
    <div className="flex flex-col gap-3">
      {query.error ? (
        <Alert variant="warning">{query.error.summary}</Alert>
      ) : null}
      <MiniGantt
        schedule={schedule}
        className={embedded ? 'rounded-none border-0 bg-transparent' : undefined}
        showDateRange={!weekNavigation}
        onOpenTask={onOpenTask}
        headerActions={weekNavigation ? (
          <div
            role="group"
            className="flex items-center gap-0.5 rounded-[3px] border border-border bg-card p-0.5"
            aria-label={t('planning.weekSwitcher')}
          >
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              title={t('planning.previousWeek')}
              aria-label={t('planning.previousWeek')}
              onClick={() => setSelectedWeek((week) => addDays(week, -7))}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="min-w-24 px-2 py-1 font-mono text-xs tabular-nums"
              title={t('planning.thisWeek')}
              onClick={() => setSelectedWeek(currentWeek)}
            >
              {formatWeekRange(selectedWeek, locale)}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              title={t('planning.nextWeek')}
              aria-label={t('planning.nextWeek')}
              onClick={() => setSelectedWeek((week) => addDays(week, 7))}
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        ) : undefined}
      />
      {(schedule.externalEdges?.length ?? 0) > 0 ? (
        <section className="rounded-[3px] border border-border bg-card px-3 py-2.5">
          <h3 className="text-[0.8rem] font-semibold text-heading">
            {t('gantt.externalTitle')}
          </h3>
          <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
            {t('gantt.externalHint')}
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {schedule.externalEdges?.map((edge) => (
              <li
                key={`${edge.taskId}:${edge.dependsOnId}`}
                className="rounded bg-muted px-2 py-1 font-mono text-[0.7rem] text-muted-foreground"
              >
                {edge.taskId.slice(0, 8)} ← {edge.dependsOnId.slice(0, 8)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

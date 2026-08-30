import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  GanttChart,
  LayoutDashboard,
  RotateCcw,
} from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getTask, listTasks, patchTask } from '@/api/tasks'
import {
  deleteCalendarLeave,
  getCalibration,
  getSchedule,
  listCalendarDays,
  putCalendarLeave,
} from '@/api/schedule'
import { listProjects } from '@/api/projects'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { CalendarPanel } from '@/components/planning/CalendarPanel'
import { CalibrationPanel } from '@/components/planning/CalibrationPanel'
import { PlanningGanttPanel } from '@/components/planning/PlanningGanttPanel'
import { ScheduleBoard } from '@/components/planning/ScheduleBoard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { taskDetailCard } from '@/lib/boardFromTasks'
import {
  addDays,
  formatWeekRange,
  mondayOf,
  monthStart,
  shiftMonth,
  todayIso,
} from '@/lib/date'
import { schedulingErrorMessage } from '@/lib/scheduleErrors'
import type { ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

const TABS = ['schedule', 'gantt', 'calibration', 'calendar'] as const
type PlanningTab = (typeof TABS)[number]
const TASK_PARAM = 'task'

function planningTab(value: string | null): PlanningTab {
  return value && (TABS as readonly string[]).includes(value)
    ? (value as PlanningTab)
    : 'schedule'
}

export function PlanningPage() {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [params, setParams] = useSearchParams()
  const tab = planningTab(params.get('tab'))
  const projectFilter = params.get('project') ?? ''
  const [rangeStart, setRangeStart] = useState(() => mondayOf(todayIso()))
  const rangeEnd = addDays(rangeStart, 27)
  const [calendarMonth, setCalendarMonth] = useState(() => monthStart(todayIso()))
  const calendarFrom = mondayOf(calendarMonth)
  const calendarTo = addDays(mondayOf(addDays(shiftMonth(calendarMonth, 1), -1)), 6)
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null)
  const [moveError, setMoveError] = useState<string | null>(null)
  const [calendarBusyDay, setCalendarBusyDay] = useState<string | null>(null)

  const scheduleQuery = useAsync(
    async (signal) =>
      tab === 'schedule'
        ? (await getSchedule({ from: rangeStart, to: rangeEnd }, signal)).data
        : [],
    [tab, rangeStart, rangeEnd],
  )
  const taskPoolQuery = useAsync(
    async (signal) => {
      if (tab !== 'schedule') {
        return { backlog: [], allBacklogRows: [], scheduled: [], unestimated: [] }
      }
      const [backlog, scheduled] = await Promise.all([
        listTasks({ live: true, scheduled: false, sort: 'plan' }, signal),
        listTasks({ kind: 'work', live: true, scheduled: true, sort: 'plan' }, signal),
      ])
      return {
        backlog: backlog.data.filter((task) => task.kind === 'work'),
        allBacklogRows: backlog.data,
        scheduled: scheduled.data,
        unestimated: scheduled.data.filter((task) => task.estimate === null),
      }
    },
    [tab],
  )
  const calendarQuery = useAsync(
    async (signal) => {
      if (tab === 'schedule') {
        return listCalendarDays({ from: rangeStart, to: rangeEnd }, signal)
      }
      if (tab === 'calendar') {
        return listCalendarDays({ from: calendarFrom, to: calendarTo }, signal)
      }
      return { data: [], imports: [] }
    },
    [tab, rangeStart, rangeEnd, calendarFrom, calendarTo],
  )
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )

  const weeks = useMemo(() => scheduleQuery.data ?? [], [scheduleQuery.data])
  const allTasks = useMemo(
    () => collectTasks(
      weeks,
      taskPoolQuery.data?.allBacklogRows ?? [],
      taskPoolQuery.data?.scheduled ?? [],
    ),
    [weeks, taskPoolQuery.data],
  )
  const tasksById = useMemo(
    () => new Map(allTasks.map((task) => [task.id, task])),
    [allTasks],
  )
  const projectNames = useMemo(
    () => new Map((projectsQuery.data ?? []).map((project) => [project.id, project.name])),
    [projectsQuery.data],
  )
  const {
    value: selectedTaskId,
    open: openTask,
    close: closeTask,
  } = useSearchParamOverlay(TASK_PARAM)
  const selectedTaskQuery = useAsync(
    async (signal) => {
      if (!selectedTaskId || tasksById.has(selectedTaskId)) return null
      return {
        id: selectedTaskId,
        task: (await getTask(selectedTaskId, signal)).data,
      }
    },
    [selectedTaskId, tasksById],
  )
  const detailTasks = useMemo(() => {
    const fetched = selectedTaskQuery.data?.id === selectedTaskId
      ? selectedTaskQuery.data.task
      : null
    return fetched && !tasksById.has(fetched.id) ? [...allTasks, fetched] : allTasks
  }, [allTasks, selectedTaskId, selectedTaskQuery.data, tasksById])
  const cardsById = useMemo(
    () => new Map(detailTasks.map((task) => [task.id, taskDetailCard(task, detailTasks)])),
    [detailTasks],
  )
  const selectedCard = selectedTaskId ? cardsById.get(selectedTaskId) ?? null : null

  async function reloadPlanning() {
    await Promise.all([scheduleQuery.reload(), taskPoolQuery.reload()])
  }

  async function moveTask(taskId: string, plannedStartOn: string | null) {
    if (movingTaskId) return
    const task = tasksById.get(taskId)
    if (task?.kind === 'summary') return
    setMovingTaskId(taskId)
    setMoveError(null)
    try {
      await patchTask(taskId, { planned_start_on: plannedStartOn })
      await reloadPlanning()
    } catch (error) {
      const apiError = error instanceof ApiError
        ? error
        : new ApiError({ status: 0, code: 'unknown', message: t('common.unknownError') })
      const titleMap = new Map([...tasksById].map(([id, row]) => [id, row.title]))
      const missingIds = dependencyIds(apiError).filter((id) => !titleMap.has(id))
      await Promise.all(missingIds.map(async (id) => {
        try {
          const row = await getTask(id)
          titleMap.set(id, row.data.title)
        } catch {
          // 错误文案仍可退回短 id；不让补标题掩盖原始 422。
        }
      }))
      const message = schedulingErrorMessage(apiError, (id) => titleMap.get(id))
      setMoveError(message)
      flash.error(message)
      await reloadPlanning()
    } finally {
      setMovingTaskId(null)
    }
  }

  async function saveLeave(day: string, minutes: number, name: string | null) {
    setCalendarBusyDay(day)
    try {
      await putCalendarLeave(day, minutes, name)
      await Promise.all([calendarQuery.reload(), scheduleQuery.reload()])
    } catch (error) {
      const message = error instanceof ApiError ? error.summary : t('common.unknownError')
      flash.error(message)
      throw error
    } finally {
      setCalendarBusyDay(null)
    }
  }

  async function removeLeave(day: string) {
    setCalendarBusyDay(day)
    try {
      await deleteCalendarLeave(day)
      await Promise.all([calendarQuery.reload(), scheduleQuery.reload()])
    } catch (error) {
      flash.error(error instanceof ApiError ? error.summary : t('common.unknownError'))
    } finally {
      setCalendarBusyDay(null)
    }
  }

  const taskPoolHasRows = Boolean(
    taskPoolQuery.data &&
      (taskPoolQuery.data.allBacklogRows.length > 0 ||
        taskPoolQuery.data.scheduled.length > 0),
  )
  const loadingSchedule =
    (scheduleQuery.status === 'loading' && weeks.length === 0) ||
    (taskPoolQuery.status === 'loading' && !taskPoolHasRows)
  const scheduleFatal = scheduleQuery.error && weeks.length === 0
    ? scheduleQuery.error
    : taskPoolQuery.error && !taskPoolHasRows
      ? taskPoolQuery.error
      : null

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-primary">
            <LayoutDashboard className="size-4" aria-hidden />
            <span className="text-[0.72rem] font-bold tracking-[0.14em] uppercase">
              {t('planning.eyebrow')}
            </span>
          </div>
          <h1 className="mt-1 font-serif text-[1.8rem] leading-tight text-heading">
            {t('planning.title')}
          </h1>
          <p className="mt-1 max-w-3xl text-[0.9rem] text-muted-foreground">
            {t('planning.subtitle')}
          </p>
        </div>

        {tab === 'schedule' ? (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              title={t('planning.previousWeeks')}
              disabled={rangeStart <= mondayOf(todayIso())}
              onClick={() => setRangeStart((value) => addDays(value, -28))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setRangeStart(mondayOf(todayIso()))}
            >
              <RotateCcw className="size-3.5" />
              {t('planning.thisWeek')}
            </Button>
            <span className="min-w-36 text-center text-[0.78rem] text-muted-foreground tabular-nums">
              {formatWeekRange(rangeStart, locale)} → {formatWeekRange(addDays(rangeStart, 21), locale)}
            </span>
            <Button
              size="sm"
              variant="ghost"
              title={t('planning.nextWeeks')}
              onClick={() => setRangeStart((value) => addDays(value, 28))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        ) : null}
      </header>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setParams((previous) => {
            const next = new URLSearchParams(previous)
            if (value === 'schedule') next.delete('tab')
            else next.set('tab', value)
            if (value !== 'schedule') next.delete(TASK_PARAM)
            return next
          })
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList variant="line" aria-label={t('planning.tabsAria')}>
            <TabsTrigger value="schedule" variant="line">
              <LayoutDashboard />
              {t('planning.tab.schedule')}
            </TabsTrigger>
            <TabsTrigger value="gantt" variant="line">
              <GanttChart />
              {t('planning.tab.gantt')}
            </TabsTrigger>
            <TabsTrigger value="calibration" variant="line">
              <BarChart3 />
              {t('planning.tab.calibration')}
            </TabsTrigger>
            <TabsTrigger value="calendar" variant="line">
              <CalendarDays />
              {t('planning.tab.calendar')}
            </TabsTrigger>
          </TabsList>

          {(tab === 'gantt' || tab === 'calibration') ? (
            <div className="w-56">
              <Select
                aria-label={t('planning.projectFilter')}
                value={projectFilter}
                placeholder={t('planning.allProjects')}
                options={[
                  { value: '', label: t('planning.allProjects') },
                  ...(projectsQuery.data ?? []).map((project) => ({
                    value: project.id,
                    label: project.name,
                  })),
                ]}
                onValueChange={(value) => {
                  setParams((previous) => {
                    const next = new URLSearchParams(previous)
                    if (value) next.set('project', value)
                    else next.delete('project')
                    return next
                  })
                }}
              />
            </div>
          ) : null}
        </div>

        <TabsContent value="schedule" className="flex flex-col gap-3">
          {moveError ? (
            <Alert variant="error" onClose={() => setMoveError(null)}>
              {moveError}
            </Alert>
          ) : null}
          {scheduleQuery.error && scheduleQuery.data ? (
            <Alert variant="warning">{scheduleQuery.error.summary}</Alert>
          ) : null}
          {taskPoolQuery.error && taskPoolQuery.data ? (
            <Alert variant="warning">{taskPoolQuery.error.summary}</Alert>
          ) : null}
          {calendarQuery.error && !scheduleFatal ? (
            <Alert variant="warning">{calendarQuery.error.summary}</Alert>
          ) : null}
          {loadingSchedule ? (
            <Spinner />
          ) : scheduleFatal ? (
            <Alert variant="error" title={t('planning.scheduleLoadFailed')}>
              {scheduleFatal.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void reloadPlanning()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <ScheduleBoard
              weeks={weeks}
              backlog={taskPoolQuery.data?.backlog ?? []}
              unestimated={taskPoolQuery.data?.unestimated ?? []}
              calendarDays={calendarQuery.data?.data ?? []}
              projectNames={projectNames}
              backlogProjectId={projectFilter}
              movingTaskId={movingTaskId}
              onBacklogProjectChange={(projectId) => {
                setParams((previous) => {
                  const next = new URLSearchParams(previous)
                  if (projectId) next.set('project', projectId)
                  else next.delete('project')
                  next.delete(TASK_PARAM)
                  return next
                })
              }}
              onMoveTask={(id, day) => void moveTask(id, day)}
              onOpenTask={openTask}
            />
          )}
        </TabsContent>

        <TabsContent value="gantt">
          <PlanningGanttPanel
            projectId={projectFilter || undefined}
            onOpenTask={openTask}
          />
        </TabsContent>

        <TabsContent value="calibration">
          <CalibrationSection projectId={projectFilter || undefined} />
        </TabsContent>

        <TabsContent value="calendar">
          {calendarQuery.status === 'loading' &&
          (calendarQuery.data?.data.length ?? 0) === 0 &&
          (calendarQuery.data?.imports.length ?? 0) === 0 ? (
            <Spinner />
          ) : calendarQuery.error &&
            (calendarQuery.data?.data.length ?? 0) === 0 &&
            (calendarQuery.data?.imports.length ?? 0) === 0 ? (
            <Alert variant="error" title={t('planning.calendarLoadFailed')}>
              {calendarQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void calendarQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <CalendarPanel
              month={calendarMonth}
              from={calendarFrom}
              to={calendarTo}
              days={calendarQuery.data?.data ?? []}
              imports={calendarQuery.data?.imports ?? []}
              busyDay={calendarBusyDay}
              onPreviousMonth={() => setCalendarMonth((value) => shiftMonth(value, -1))}
              onCurrentMonth={() => setCalendarMonth(monthStart(todayIso()))}
              onNextMonth={() => setCalendarMonth((value) => shiftMonth(value, 1))}
              onPutLeave={saveLeave}
              onDeleteLeave={removeLeave}
            />
          )}
        </TabsContent>
      </Tabs>

      <TaskCardDetail
        card={selectedCard}
        cardsById={cardsById}
        live
        onClose={closeTask}
        onOpenCard={openTask}
        onMutated={reloadPlanning}
      />
    </div>
  )
}

function CalibrationSection({ projectId }: { projectId?: string }) {
  const { t } = useI18n()
  const query = useAsync(
    async (signal) => (await getCalibration({ project_id: projectId }, signal)).data,
    [projectId],
  )
  if (query.status === 'loading' && !query.data) return <Spinner />
  if (query.error && !query.data) {
    return (
      <Alert variant="error" title={t('planning.calibrationLoadFailed')}>
        {query.error.summary}
        <div className="mt-2">
          <Button size="sm" onClick={() => void query.reload()}>
            {t('common.retry')}
          </Button>
        </div>
      </Alert>
    )
  }
  return query.data ? <CalibrationPanel data={query.data} /> : null
}

function collectTasks(
  weeks: readonly ScheduleWeek[],
  backlog: readonly Task[],
  scheduled: readonly Task[],
): Task[] {
  const byId = new Map<string, Task>()
  for (const task of [...backlog, ...scheduled]) byId.set(task.id, task)
  for (const week of weeks) {
    for (const day of week.days) {
      for (const allocation of day.tasks) byId.set(allocation.task.id, allocation.task)
    }
    for (const task of [...week.overflow, ...week.blocked]) byId.set(task.id, task)
  }
  return [...byId.values()]
}

function dependencyIds(error: ApiError): string[] {
  if (error.code !== 'dependency_out_of_order') return []
  const details = error.details && typeof error.details === 'object' && !Array.isArray(error.details)
    ? (error.details as Record<string, unknown>)
    : null
  return [details?.task_id, details?.depends_on_id].filter(
    (value): value is string => typeof value === 'string',
  )
}

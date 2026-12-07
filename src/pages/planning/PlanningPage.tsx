import { useContext, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  LayoutDashboard,
  RotateCcw,
} from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getTask, listTasks, patchTask } from '@/api/tasks'
import {
  getCalibration,
  getHistory,
  getSchedule,
  listCalendarDays,
} from '@/api/schedule'
import { listRequirementOverview, scheduleRequirement } from '@/api/requirements'
import { listProjects } from '@/api/projects'
import { PageHeader } from '@/components/PageHeader'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { CalibrationPanel } from '@/components/planning/CalibrationPanel'
import { CalendarPage } from '@/pages/calendar/CalendarPage'
import { BacklogPanel } from '@/components/planning/BacklogPanel'
import { backlogFilters, loadBacklogFilters, saveBacklogFilters } from '@/components/planning/backlogFilters'
import { PlanningActions, removalScope, type DateTarget } from '@/components/planning/planningActions'
import { DateDialog, RemoveDialog } from '@/components/planning/PlanningDialogs'
import type { RequirementOverview } from '@/types/requirements'
import { ScheduleBoard } from '@/components/planning/ScheduleBoard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { taskDetailCard } from '@/lib/boardFromTasks'
import {
  addDays,
  formatWeekRange,
  mondayOf,
  todayIso,
} from '@/lib/date'
import { readFirstAvailableDay } from '@/api/planningAvailability'
import { removalErrorMessage, schedulingErrorMessage } from '@/lib/scheduleErrors'
import type { ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

const PLANNING_MENU = [
  { value: 'schedule', icon: LayoutDashboard },
  { value: 'calendar', icon: CalendarDays },
  { value: 'calibration', icon: BarChart3 },
] as const
const AUTO = Symbol('first available date')

const TASK_PARAM = 'task'
const emptyRequirements: RequirementOverview[] = []

export function PlanningPage() {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const [params, setParams] = useSearchParams()
  const tab = PLANNING_MENU.find(item => item.value === params.get('tab'))?.value ?? 'menu'
  const showWeeks = tab === 'schedule' || tab === 'menu'
  const [filterParams, setFilterParams] = useState(loadBacklogFilters)
  const { sort } = backlogFilters(filterParams)
  const [removeTask, setRemoveTask] = useState<Task | null>(null)
  const [dateTarget, setDateTarget] = useState<DateTarget | null>(null)
  const [rangeStart, setRangeStart] = useState(() => mondayOf(todayIso()))
  const rangeEnd = addDays(rangeStart, 27)
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null)
  const [movingRequirementId, setMovingRequirementId] = useState<string | null>(null)
  const moveInFlight = useRef(false)

  const scheduleQuery = useAsync(
    async (signal) => {
      if (!showWeeks) return { weeks: [], history: [] }
      const [schedule, history] = await Promise.all([
        getSchedule({ from: rangeStart, to: rangeEnd }, signal),
        getHistory({ from: rangeStart, to: rangeEnd }, signal),
      ])
      return { weeks: schedule.data, history: history.data }
    },
    [showWeeks, rangeStart, rangeEnd],
  )
  const taskPoolQuery = useAsync(
    async (signal) => {
      if (!showWeeks) {
        return { backlog: [], scheduled: [], unestimated: [] }
      }
      const [backlog, scheduled] = await Promise.all([
        listTasks({ live: true, scheduled: false, sort: 'plan' }, signal),
        listTasks({ live: true, scheduled: true, sort: 'plan' }, signal),
      ])
      return {
        backlog: backlog.data,
        scheduled: scheduled.data,
        unestimated: scheduled.data.filter((task) => task.estimate === null),
      }
    },
    [showWeeks],
  )
  const requirementsQuery = useAsync(
    async (signal) => showWeeks ? (await listRequirementOverview(signal, sort, 'all')).data : [],
    [showWeeks, sort],
  )
  const calendarQuery = useAsync(
    async (signal) =>
      showWeeks
        ? listCalendarDays({ from: rangeStart, to: rangeEnd }, signal)
        : { data: [], imports: [] },
    [showWeeks, rangeStart, rangeEnd],
  )
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )

  const weeks = useMemo(() => scheduleQuery.data?.weeks ?? [], [scheduleQuery.data])
  const history = useMemo(() => scheduleQuery.data?.history ?? [], [scheduleQuery.data])
  const allTasks = useMemo(
    () => collectTasks(
      weeks,
      taskPoolQuery.data?.backlog ?? [],
      taskPoolQuery.data?.scheduled ?? [],
      history.map((record) => record.task),
    ),
    [weeks, taskPoolQuery.data, history],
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
    () => new Map(detailTasks.map((task) => [task.id, taskDetailCard(task)])),
    [detailTasks],
  )
  const selectedCard = selectedTaskId ? cardsById.get(selectedTaskId) ?? null : null

  async function reloadPlanning() {
    await Promise.all([scheduleQuery.reload(), taskPoolQuery.reload(), requirementsQuery.reload()])
  }

  async function reportMoveError(error: unknown) {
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
        // Keep the original scheduling error when title lookup fails.
      }
    }))
    const message = schedulingErrorMessage(apiError, (id) => titleMap.get(id))
    flash.error(message)
    await reloadPlanning()
  }

  function revealAutoDate(day: string) {
    if (day < rangeStart || day > rangeEnd) setRangeStart(mondayOf(day))
    workbench?.dismissMobilePanel()
  }

  async function moveTask(taskId: string, plannedStartOn: string | null | typeof AUTO) {
    if (moveInFlight.current) return
    const task = tasksById.get(taskId)
    if (!task || task.status === 'done' || task.status === 'cancelled') return
    moveInFlight.current = true
    setMovingTaskId(taskId)
    try {
      const day = plannedStartOn === AUTO ? await readFirstAvailableDay() : plannedStartOn
      if (plannedStartOn === AUTO) {
        if (!day) { flash.info(t('planning.noSpace')); return }
        // A stale Backlog card is not permission to reschedule an already moved task.
        const current = (await getTask(taskId)).data
        if (current.planned_start_on || current.status === 'done' || current.status === 'cancelled') {
          flash.info(t('planning.noLongerPending'))
          await reloadPlanning()
          return
        }
      }
      await patchTask(taskId, { planned_start_on: day })
      if (plannedStartOn === AUTO && day) {
        revealAutoDate(day)
        flash.success(t('planning.autoAdded', { n: 1, date: day }))
      }
      await reloadPlanning()
    } catch (error) {
      if (plannedStartOn === null) {
        flash.error(`${t('planning.removeResult', { ok: 0, failed: 1 })} · ${removalFailure(task, error)}`)
        await reloadPlanning()
      } else await reportMoveError(error)
    } finally {
      moveInFlight.current = false
      setMovingTaskId(null)
    }
  }

  async function addRequirement(requirementId: string, plannedStartOn: string | typeof AUTO) {
    if (moveInFlight.current) return
    moveInFlight.current = true
    setMovingRequirementId(requirementId)
    try {
      const day = plannedStartOn === AUTO ? await readFirstAvailableDay() : plannedStartOn
      if (!day) { flash.info(t('planning.noSpace')); return }
      const { data } = await scheduleRequirement(requirementId, day)
      await reloadPlanning()
      if (data.tasks.length === 0) flash.info(t('planning.requirementNoTasks'))
      else if (plannedStartOn === AUTO) {
        revealAutoDate(day)
        flash.success(t('planning.autoAdded', { n: data.tasks.length, date: day }))
      } else flash.success(t('planning.requirementAdded', { n: data.tasks.length }))
    } catch (error) {
      await reportMoveError(error)
    } finally {
      moveInFlight.current = false
      setMovingRequirementId(null)
    }
  }

  const taskPoolHasRows = Boolean(
    taskPoolQuery.data &&
      (taskPoolQuery.data.backlog.length > 0 ||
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

  function navigate(value: typeof tab) {
    if (value === 'menu') workbench?.showPanel()
    else if (value !== 'schedule') workbench?.dismissMobilePanel()
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (value === 'menu') next.delete('tab')
      else next.set('tab', value)
      next.delete(TASK_PARAM)
      next.delete('project')
      return next
    })
  }

  function removalFailure(task: Task, err: unknown) {
    const reason = err instanceof ApiError
      ? removalErrorMessage(err, id => tasksById.get(id)?.title)
      : t('common.unknownError')
    return `${task.title}: ${reason}`
  }

  async function clearDates(rows: Task[]) {
    if (!removeTask || moveInFlight.current) return
    const candidates = removalScope(removeTask, taskPoolQuery.data?.scheduled ?? [])
    const selected = candidates.filter(task => rows.some(row => row.id === task.id))
    if (!selected.length) return
    moveInFlight.current = true
    setMovingTaskId(removeTask.id)
    setRemoveTask(null)
    try {
      const failures: string[] = []
      for (const task of selected) {
        try {
          await patchTask(task.id, { planned_start_on: null })
        } catch (err) {
          failures.push(removalFailure(task, err))
        }
      }
      const summary = t('planning.removeResult', { ok: selected.length - failures.length, failed: failures.length })
      if (failures.length) flash.error([summary, ...failures].join(' · '))
      else flash.success(summary)
      await reloadPlanning()
    } finally {
      moveInFlight.current = false
      setMovingTaskId(null)
    }
  }

  const busy = !!(movingTaskId || movingRequirementId)
  return (
    <PlanningActions value={{ busy, chooseDate: setDateTarget, remove: setRemoveTask, autoPlace: target => {
      if (target.kind === 'task') void moveTask(target.id, AUTO)
      else void addRequirement(target.id, AUTO)
    } }}>
    <div className="flex min-w-0 flex-col gap-3 pb-8">
      <WorkbenchLocation ancestors={[{ label: t('nav.planning'), onSelect: () => navigate('menu') }]} current={t(tab === 'menu' ? 'planning.menu' : `planning.tab.${tab}`)} />
      <WorkbenchPanel>{tab === 'schedule' ? <BacklogPanel params={filterParams} change={next => { setFilterParams(next); saveBacklogFilters(next) }}
        tasks={taskPoolQuery.data?.backlog ?? []} requirements={requirementsQuery.data ?? emptyRequirements} projectNames={projectNames}
        busy={busy} movingTaskId={movingTaskId} movingRequirementId={movingRequirementId}
        loading={(!taskPoolQuery.data && taskPoolQuery.status === 'loading') || (!requirementsQuery.data && requirementsQuery.status === 'loading')} error={taskPoolQuery.error?.summary ?? requirementsQuery.error?.summary}
        reload={() => void reloadPlanning()} onOpenTask={id => { workbench?.dismissMobilePanel(); openTask(id) }} onReturn={id => void moveTask(id, null)} />
        : <nav aria-label={t('planning.tabsAria')} className="grid gap-1 p-2">{PLANNING_MENU.map(({ value, icon: Icon }) =>
          <button type="button" key={value} aria-current={tab === value ? 'page' : undefined} className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted aria-[current=page]:bg-primary-soft" onClick={() => navigate(value)}>
            <Icon className="size-4" />{t(`planning.tab.${value}`)}{value === 'schedule' && <ChevronRight className="ml-auto size-4" />}
          </button>)}</nav>}</WorkbenchPanel>
      {tab !== 'calendar' && <PageHeader title={t(tab === 'schedule' ? 'planning.tab.schedule' : 'planning.title')} description={t(tab === 'schedule' ? 'planning.scheduleIntro' : 'planning.subtitle')} />}
      {showWeeks && <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2.5">
            <div role="group" aria-label={t('planning.weekSwitcher')} className="flex items-center gap-0.5">
              <Button
                size="icon"
                variant="ghost"
                title={t('planning.previousWeeks')}
                aria-label={t('planning.previousWeeks')}
                disabled={rangeStart <= mondayOf(todayIso())}
                onClick={() => setRangeStart((value) => addDays(value, -28))}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setRangeStart(mondayOf(todayIso()))}>
                <RotateCcw aria-hidden />
                {t('planning.thisWeek')}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title={t('planning.nextWeeks')}
                aria-label={t('planning.nextWeeks')}
                onClick={() => setRangeStart((value) => addDays(value, 28))}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
            <span className="min-w-0 font-mono text-xs text-muted-foreground tabular-nums" aria-live="polite">
              {formatWeekRange(rangeStart, locale)} → {formatWeekRange(addDays(rangeStart, 21), locale)}
            </span>
          </div>
          {scheduleQuery.error && scheduleQuery.data ? (
            <Alert variant="warning">{scheduleQuery.error.summary}</Alert>
          ) : null}
          {taskPoolQuery.error && taskPoolQuery.data ? (
            <Alert variant="warning">{taskPoolQuery.error.summary}</Alert>
          ) : null}
          {requirementsQuery.error ? (
            <Alert variant="warning">
              {t('planning.requirementsLoadFailed')} {requirementsQuery.error.summary}
              <Button size="sm" variant="ghost" onClick={() => void requirementsQuery.reload()}>
                {t('common.retry')}
              </Button>
            </Alert>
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
              history={history}
              unestimated={taskPoolQuery.data?.unestimated ?? []}
              calendarDays={calendarQuery.data?.data ?? []}
              projectNames={projectNames}
              movingTaskId={movingTaskId}
              movingRequirementId={movingRequirementId}
              onScheduleRequirement={(id, day) => void addRequirement(id, day)}
              onMoveTask={(id, day) => void moveTask(id, day)}
              onOpenTask={openTask}
            />
          )}
      </>}
      {tab === 'calendar' && <CalendarPage />}
      {tab === 'calibration' && <CalibrationSection />}
      {removeTask && <RemoveDialog clicked={removeTask} scheduled={taskPoolQuery.data?.scheduled ?? []} requirementTitle={requirementsQuery.data?.find(row => row.id === removeTask.requirement_id)?.title} onClose={() => setRemoveTask(null)} onConfirm={rows => void clearDates(rows)} />}
      {dateTarget && <DateDialog target={dateTarget} onClose={() => setDateTarget(null)} onChoose={date => {
        setDateTarget(null); workbench?.dismissMobilePanel()
        if (dateTarget.kind === 'task') void moveTask(dateTarget.id, date)
        else void addRequirement(dateTarget.id, date)
      }} />}
      <TaskCardDetail
        card={selectedCard}
        cardsById={cardsById}
        live
        onClose={closeTask}
        onOpenCard={openTask}
        onMutated={reloadPlanning}
      />
    </div>
    </PlanningActions>
  )
}

function CalibrationSection() {
  const { t } = useI18n()
  const query = useAsync(
    async (signal) => (await getCalibration({}, signal)).data,
    [],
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
  history: readonly Task[],
): Task[] {
  const byId = new Map<string, Task>()
  for (const task of [...history, ...backlog, ...scheduled]) byId.set(task.id, task)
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

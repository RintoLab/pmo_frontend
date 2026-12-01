import { useContext, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  GanttChart,
  LayoutDashboard,
  LayoutGrid,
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
import { TaskBoard } from '@/components/board/TaskBoard'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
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
import { taskDetailCard, tasksToBoard } from '@/lib/boardFromTasks'
import { cn } from '@/lib/utils'
import {
  addDays,
  formatWeekRange,
  mondayOf,
  todayIso,
} from '@/lib/date'
import { schedulingErrorMessage } from '@/lib/scheduleErrors'
import type { ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

const PLANNING_MENU = [
  { value: 'board', icon: LayoutGrid },
  { value: 'gantt', icon: GanttChart },
  { value: 'schedule', icon: LayoutDashboard },
  { value: 'calibration', icon: BarChart3 },
] as const
type PlanningTab = (typeof PLANNING_MENU)[number]['value']
const TASK_PARAM = 'task'

function planningTab(value: string | null): PlanningTab {
  return value && PLANNING_MENU.some((item) => item.value === value)
    ? (value as PlanningTab)
    : 'board'
}

export function PlanningPage() {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const [params, setParams] = useSearchParams()
  const tab = planningTab(params.get('tab'))
  const rawProjectFilter = params.get('project') ?? ''
  const { revision } = useRequirementCards()
  const [rangeStart, setRangeStart] = useState(() => mondayOf(todayIso()))
  const rangeEnd = addDays(rangeStart, 27)
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null)
  const [movingRequirementId, setMovingRequirementId] = useState<string | null>(null)
  const moveInFlight = useRef(false)
  const [moveError, setMoveError] = useState<string | null>(null)

  const scheduleQuery = useAsync(
    async (signal) => {
      if (tab !== 'schedule') return { weeks: [], history: [] }
      const [schedule, history] = await Promise.all([
        getSchedule({ from: rangeStart, to: rangeEnd }, signal),
        getHistory({ from: rangeStart, to: rangeEnd }, signal),
      ])
      return { weeks: schedule.data, history: history.data }
    },
    [tab, rangeStart, rangeEnd],
  )
  const taskPoolQuery = useAsync(
    async (signal) => {
      if (tab !== 'schedule') {
        return { backlog: [], allBacklogRows: [], scheduled: [], unestimated: [] }
      }
      const [backlog, scheduled] = await Promise.all([
        listTasks({ live: true, scheduled: false, sort: 'plan' }, signal),
        listTasks({ live: true, scheduled: true, sort: 'plan' }, signal),
      ])
      return {
        backlog: backlog.data,
        allBacklogRows: backlog.data,
        scheduled: scheduled.data,
        unestimated: scheduled.data.filter((task) => task.estimate === null),
      }
    },
    [tab],
  )
  const requirementsQuery = useAsync(
    async (signal) => tab === 'schedule'
      ? (await listRequirementOverview(signal, 'priority', 'all')).data
      : [],
    [tab],
  )
  const calendarQuery = useAsync(
    async (signal) =>
      tab === 'schedule'
        ? listCalendarDays({ from: rangeStart, to: rangeEnd }, signal)
        : { data: [], imports: [] },
    [tab, rangeStart, rangeEnd],
  )
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )

  const projects = projectsQuery.data ?? []
  const projectFilter = projects.find((project) =>
    project.id === rawProjectFilter || project.slug === rawProjectFilter,
  )?.id ?? rawProjectFilter
  const boardQuery = useAsync(
    async (signal) => tab === 'board' ? (await listTasks({}, signal)).data : [],
    [tab, revision],
  )
  const boardTasks = useMemo(() => boardQuery.data ?? [], [boardQuery.data])
  const board = useMemo(() => tasksToBoard(
    projectFilter ? boardTasks.filter((task) => task.project_id === projectFilter) : boardTasks,
  ), [boardTasks, projectFilter])

  const weeks = useMemo(() => scheduleQuery.data?.weeks ?? [], [scheduleQuery.data])
  const history = useMemo(() => scheduleQuery.data?.history ?? [], [scheduleQuery.data])
  const allTasks = useMemo(
    () => collectTasks(
      weeks,
      [...(taskPoolQuery.data?.allBacklogRows ?? []), ...boardTasks],
      taskPoolQuery.data?.scheduled ?? [],
      history.map((record) => record.task),
    ),
    [weeks, taskPoolQuery.data, history, boardTasks],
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
    await Promise.all([scheduleQuery.reload(), taskPoolQuery.reload(), requirementsQuery.reload(), boardQuery.reload()])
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
    setMoveError(message)
    flash.error(message)
    await reloadPlanning()
  }

  async function moveTask(taskId: string, plannedStartOn: string | null) {
    if (moveInFlight.current) return
    const task = tasksById.get(taskId)
    if (!task || task.status === 'done' || task.status === 'cancelled') return
    moveInFlight.current = true
    setMovingTaskId(taskId)
    setMoveError(null)
    try {
      await patchTask(taskId, { planned_start_on: plannedStartOn })
      await reloadPlanning()
    } catch (error) {
      await reportMoveError(error)
    } finally {
      moveInFlight.current = false
      setMovingTaskId(null)
    }
  }

  async function addRequirement(requirementId: string, plannedStartOn: string) {
    if (moveInFlight.current) return
    moveInFlight.current = true
    setMovingRequirementId(requirementId)
    setMoveError(null)
    try {
      const { data } = await scheduleRequirement(requirementId, plannedStartOn)
      await reloadPlanning()
      if (data.tasks.length === 0) flash.info(t('planning.requirementNoTasks'))
      else flash.success(t('planning.requirementAdded', { n: data.tasks.length }))
    } catch (error) {
      await reportMoveError(error)
    } finally {
      moveInFlight.current = false
      setMovingRequirementId(null)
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
    <div className={cn('flex flex-col gap-4', tab === 'board' ? 'min-h-0 flex-1' : 'shrink-0 pb-12')}>
      <WorkbenchLocation title={t('nav.planning')} ancestors={[{ label: t('nav.planning'), to: '/planning' }]} current={t(`planning.tab.${tab}`)} />
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3">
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
        orientation="vertical"
        activationMode="manual"
        className={tab === 'board' ? 'min-h-0 flex-1' : undefined}
        onValueChange={(value) => {
          workbench?.dismissMobilePanel()
          setParams((previous) => {
            const next = new URLSearchParams(previous)
            if (value === 'board') next.delete('tab')
            else next.set('tab', value)
            next.delete(TASK_PARAM)
            return next
          })
        }}
      >
        <WorkbenchPanel>
          <TabsList variant="menu" aria-label={t('planning.tabsAria')}>
            {PLANNING_MENU.map(({ value, icon: Icon }) => <TabsTrigger key={value} value={value} variant="menu">
              <Icon aria-hidden />{t(`planning.tab.${value}`)}
            </TabsTrigger>)}
          </TabsList>
        </WorkbenchPanel>
        {tab !== 'schedule' && (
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
                    next.delete(TASK_PARAM)
                    return next
                  })
                }}
              />
            </div>
        )}

        <TabsContent value="board" className="min-h-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col">
          {boardQuery.error ? (
            <Alert variant="error" title={t('planning.tasksLoadFailed')}>
              {boardQuery.error.summary}
              <Button size="sm" className="mt-2" onClick={() => void boardQuery.reload()}>
                {t('common.retry')}
              </Button>
            </Alert>
          ) : null}
          {boardQuery.status === 'loading' && !boardQuery.data ? <Spinner /> : (
            <TaskBoard
              board={board}
              embedded
              fillHeight
              className="flex-1"
              projectNames={projectFilter ? undefined : projectNames}
              onOpenCard={openTask}
            />
          )}
        </TabsContent>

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
              backlog={taskPoolQuery.data?.backlog ?? []}
              unestimated={taskPoolQuery.data?.unestimated ?? []}
              calendarDays={calendarQuery.data?.data ?? []}
              projectNames={projectNames}
              backlogProjectId={projectFilter}
              movingTaskId={movingTaskId}
              requirements={requirementsQuery.error ? [] : requirementsQuery.data ?? []}
              movingRequirementId={movingRequirementId}
              onScheduleRequirement={(id, day) => void addRequirement(id, day)}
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
            weekNavigation
            projectId={projectFilter || undefined}
            onOpenTask={openTask}
          />
        </TabsContent>

        <TabsContent value="calibration">
          <CalibrationSection projectId={projectFilter || undefined} />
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

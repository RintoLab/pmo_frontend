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
import { PageHeader } from '@/components/PageHeader'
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

  function changeProject(projectId: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      if (projectId) next.set('project', projectId)
      else next.delete('project')
      next.delete(TASK_PARAM)
      return next
    })
  }

  return (
    <div className={cn('flex min-w-0 flex-col', tab === 'board' ? 'min-h-0 flex-1' : 'shrink-0 pb-8')}>
      <WorkbenchLocation title={t('nav.planning')} ancestors={[{ label: t('nav.planning'), to: '/planning' }]} current={t(`planning.tab.${tab}`)} />
      <div className="shrink-0 border-b border-border pb-3">
        <PageHeader title={t('planning.title')} description={t('planning.subtitle')} />
      </div>

      <Tabs
        value={tab}
        orientation="vertical"
        activationMode="manual"
        className={cn('gap-2.5 pt-3', tab === 'board' && 'min-h-0 flex-1')}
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
          {tab !== 'schedule' && (
            <div className="space-y-1.5 border-t border-border p-2">
              <p className="text-[11px] font-semibold text-muted-foreground">{t('planning.projectFilter')}</p>
              <Select
                aria-label={t('planning.projectFilter')}
                value={projectFilter}
                placeholder={t('planning.allProjects')}
                options={[
                  { value: '', label: t('planning.allProjects') },
                  ...projects.map((project) => ({ value: project.id, label: project.name })),
                ]}
                onValueChange={(value) => {
                  workbench?.dismissMobilePanel()
                  changeProject(value)
                }}
              />
            </div>
          )}
        </WorkbenchPanel>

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

        <TabsContent value="schedule" className="data-[state=active]:flex data-[state=active]:flex-col gap-2.5">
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
              onBacklogProjectChange={changeProject}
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

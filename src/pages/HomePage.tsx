import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ClipboardList,
  GanttChart,
  LayoutGrid,
} from 'lucide-react'
import { listProjects } from '@/api/projects'
import { listTasks } from '@/api/tasks'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { BOARD_TASK_PARAM, TaskBoard } from '@/components/board/TaskBoard'
import { PlanningGanttPanel } from '@/components/planning/PlanningGanttPanel'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { tasksToBoard, tasksToDetailCards } from '@/lib/boardFromTasks'

import { RequirementListPage } from '@/pages/requirements/RequirementListPage'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'

const WORKSPACE_VIEWS = ['requirements', 'board', 'gantt'] as const
type WorkspaceView = (typeof WORKSPACE_VIEWS)[number]

function workspaceView(value: string | null): WorkspaceView {
  return value === 'gantt' || value === 'board' ? value : 'requirements'
}

export function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { t } = useI18n()
  const { revision } = useRequirementCards()
  const activeWorkspaceView = workspaceView(searchParams.get('view') ?? (searchParams.has(BOARD_TASK_PARAM) ? 'board' : null))
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const tasksQuery = useAsync(
    async (signal) => activeWorkspaceView === 'requirements' ? [] : (await listTasks({}, signal)).data,
    [activeWorkspaceView, revision],
  )

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const activeProjects = projects.filter((project) => project.status === 'active')
  const rawProjectFilter = searchParams.get('project') ?? ''
  const projectFilter = projects.find((project) => project.id === rawProjectFilter || project.slug === rawProjectFilter)?.id ?? rawProjectFilter
  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data])
  const filteredTasks = useMemo(
    () =>
      projectFilter
        ? tasks.filter((task) => task.project_id === projectFilter)
        : tasks,
    [projectFilter, tasks],
  )
  const taskBoard = useMemo(() => tasksToBoard(filteredTasks), [filteredTasks])
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  )
  const taskCardsById = useMemo(() => tasksToDetailCards(tasks), [tasks])
  const {
    value: selectedTaskId,
    open: openTask,
    close: closeTask,
  } = useSearchParamOverlay(BOARD_TASK_PARAM)
  const selectedTaskCandidate = selectedTaskId
    ? (taskCardsById.get(selectedTaskId) ?? null)
    : null
  const selectedTaskCard =
    activeWorkspaceView !== 'requirements' && selectedTaskCandidate &&
    (!projectFilter || selectedTaskCandidate.projectId === projectFilter)
      ? selectedTaskCandidate
      : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">{t('home.workspace.title')}</h1>
      {projectsQuery.error ? (
        <Alert variant="error" title={t('common.loadFailed')}>
          {projectsQuery.error.summary}
          <Button size="sm" className="mt-2" onClick={() => void projectsQuery.reload()}>
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      <Tabs
        className="min-h-0 flex-1 gap-0"
        value={activeWorkspaceView}
        onValueChange={(value) => {
          setSearchParams((previous) => {
            const next = new URLSearchParams(previous)
            if (value === 'requirements') next.delete('view')
            else next.set('view', value)
            if (value !== 'board') next.delete(BOARD_TASK_PARAM)
            return next
          })
        }}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-7">
          <TabsList aria-label={t('home.workspace.tabsAria')}>
            <TabsTrigger value="requirements">
              <ClipboardList />
              {t('requirements.title')}
            </TabsTrigger>
            <TabsTrigger value="gantt">
              <GanttChart />
              {t('home.workspace.tab.gantt')}
            </TabsTrigger>
            <TabsTrigger value="board">
              <LayoutGrid />
              {t('home.workspace.tab.board')}
            </TabsTrigger>
          </TabsList>

          {activeWorkspaceView !== 'requirements' ? <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-52 sm:flex-none">
              <Select
                aria-label={t('planning.projectFilter')}
                value={projectFilter}
                placeholder={t('planning.allProjects')}
                disabled={projectsQuery.status === 'loading' && !projectsQuery.data}
                className="py-2 text-[0.86rem]"
                options={[
                  { value: '', label: t('planning.allProjects') },
                  ...activeProjects.map((project) => ({
                    value: project.id,
                    label: project.name,
                  })),
                ]}
                onValueChange={(value) => {
                  setSearchParams((previous) => {
                    const next = new URLSearchParams(previous)
                    if (value) next.set('project', value)
                    else next.delete('project')
                    next.delete(BOARD_TASK_PARAM)
                    return next
                  })
                }}
              />
            </div>
          </div> : null}
        </div>

        <TabsContent value="requirements" className="min-h-0 flex-1 overflow-auto p-4 sm:px-7">
          <RequirementListPage embedded />
        </TabsContent>

        <TabsContent value="board" className="min-h-0 flex-1 overflow-auto p-4 sm:px-7">
          {tasksQuery.status === 'loading' && !tasksQuery.data ? (
            <Spinner />
          ) : tasksQuery.error && !tasksQuery.data ? (
            <Alert variant="error" title={t('home.workspace.tasksLoadFailed')}>
              {tasksQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void tasksQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <TaskBoard
              board={taskBoard}
              embedded
              fillHeight
              projectNames={projectFilter ? undefined : projectNames}
              onOpenCard={openTask}
            />
          )}
        </TabsContent>

        <TabsContent value="gantt" className="min-h-0 flex-1 overflow-auto">
          <PlanningGanttPanel
            projectId={projectFilter || undefined}
            weekNavigation
            embedded
            onOpenTask={openTask}
          />
        </TabsContent>
      </Tabs>

      <TaskCardDetail
        card={selectedTaskCard}
        cardsById={taskCardsById}
        live
        onClose={closeTask}
        onOpenCard={openTask}
        onMutated={() => void tasksQuery.reload()}
      />

    </div>
  )
}

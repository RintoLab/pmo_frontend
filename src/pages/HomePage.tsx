import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  FolderKanban,
  GanttChart,
  LayoutGrid,
  Plus,
} from 'lucide-react'
import { ApiError } from '@/api/errors'
import { createProject, listProjects } from '@/api/projects'
import { listTasks } from '@/api/tasks'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { BOARD_TASK_PARAM, TaskBoard } from '@/components/board/TaskBoard'
import { PlanningGanttPanel } from '@/components/planning/PlanningGanttPanel'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { tasksToBoard, tasksToDetailCards } from '@/lib/boardFromTasks'
import { slugify } from '@/lib/format'
import type { ProjectCreateInput, ProjectSummary } from '@/types/api'

const emptyProjectForm: ProjectCreateInput = {
  name: '',
  slug: '',
  description: '',
}

const WORKSPACE_VIEWS = ['board', 'gantt'] as const
type WorkspaceView = (typeof WORKSPACE_VIEWS)[number]

function workspaceView(value: string | null): WorkspaceView {
  return value === 'board' ? 'board' : 'gantt'
}

export function HomePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { t } = useI18n()
  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const tasksQuery = useAsync(
    async (signal) => (await listTasks({}, signal)).data,
    [],
  )

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const activeProjects = projects.filter((project) => project.status === 'active')
  const activeWorkspaceView = workspaceView(searchParams.get('view'))
  const projectFilter = searchParams.get('project') ?? ''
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
    selectedTaskCandidate &&
    (!projectFilter || selectedTaskCandidate.projectId === projectFilter)
      ? selectedTaskCandidate
      : null
  const [createOpen, setCreateOpen] = useState(false)
  const [projectForm, setProjectForm] = useState<ProjectCreateInput>(emptyProjectForm)
  const [slugTouched, setSlugTouched] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)

  function openCreateProject() {
    setProjectForm(emptyProjectForm)
    setSlugTouched(false)
    setCreateError(null)
    setCreateOpen(true)
  }

  function changeProjectName(name: string) {
    setProjectForm((previous) => ({
      ...previous,
      name,
      slug: slugTouched ? previous.slug : slugify(name),
    }))
  }

  async function submitProject(event: React.FormEvent) {
    event.preventDefault()
    setCreateBusy(true)
    setCreateError(null)
    try {
      const { data: project } = await createProject({
        name: projectForm.name.trim(),
        slug: projectForm.slug.trim(),
        description: projectForm.description.trim(),
      })
      setCreateOpen(false)
      await projectsQuery.reload()
      navigate(`/projects/${project.slug}`)
    } catch (error) {
      setCreateError(
        error instanceof ApiError
          ? error
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('projects.createFailed'),
            }),
      )
    } finally {
      setCreateBusy(false)
    }
  }

  const loading = projectsQuery.status === 'loading' && !projectsQuery.data

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-[min(1240px,calc(100%-40px))] flex-col gap-6 pt-8 pb-20">
        <h1 className="sr-only">Rinto PMO</h1>

        <div className="flex items-center gap-2 text-primary">
          <FolderKanban className="size-4" />
          <span className="text-[0.78rem] font-bold tracking-[0.16em] uppercase">
            Rinto PMO
          </span>
        </div>

        <section className="flex flex-col gap-4">
          <header>
            <h2 className="font-serif text-[2rem] leading-tight text-heading">
              {t('home.title')}
            </h2>
            <p className="mt-1 max-w-2xl text-[0.95rem] text-muted-foreground">
              {t('home.desc')}
            </p>
          </header>

          {projectsQuery.error ? (
            <Alert variant="error" title={t('common.loadFailed')}>
              {projectsQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void projectsQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : null}

          {loading ? <Spinner /> : null}

          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
            <button
              type="button"
              onClick={openCreateProject}
              className="flex min-h-48 cursor-pointer flex-col rounded-xl border border-border bg-card p-5 text-left text-inherit shadow-card transition hover:-translate-y-0.5 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <Plus className="size-[18px]" />
              </span>
              <h3 className="mt-4 font-serif text-[1.2rem] leading-snug text-heading">
                {t('projects.new')}
              </h3>
              <p className="mt-2 line-clamp-2 text-[0.86rem] leading-relaxed text-muted-foreground">
                {t('home.project.createHint')}
              </p>
            </button>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <div className="flex items-start gap-3 border-b border-border bg-muted/20 px-5 py-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <LayoutGrid className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-serif text-[1.15rem] text-heading">
                {t('home.workspace.title')}
              </h2>
              <p className="mt-0.5 text-[0.85rem] text-muted-foreground">
                {t('home.workspace.subtitle')}
              </p>
            </div>
          </div>

          <Tabs
            className="gap-3 p-5"
            value={activeWorkspaceView}
            onValueChange={(value) => {
              setSearchParams((previous) => {
                const next = new URLSearchParams(previous)
                if (value === 'gantt') next.delete('view')
                else next.set('view', value)
                if (value !== 'board') next.delete(BOARD_TASK_PARAM)
                return next
              })
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList aria-label={t('home.workspace.tabsAria')}>
                <TabsTrigger value="gantt">
                  <GanttChart />
                  {t('home.workspace.tab.gantt')}
                </TabsTrigger>
                <TabsTrigger value="board">
                  <LayoutGrid />
                  {t('home.workspace.tab.board')}
                </TabsTrigger>
              </TabsList>

              <div className="flex w-full items-center gap-2 sm:w-auto">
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
                <Button asChild size="sm" variant="secondary" className="shrink-0">
                  <Link to="/planning">{t('home.workspace.fullPlanning')}</Link>
                </Button>
              </div>
            </div>

            <TabsContent value="board">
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
                  projectNames={projectFilter ? undefined : projectNames}
                  onOpenCard={openTask}
                />
              )}
            </TabsContent>

            <TabsContent value="gantt">
              <PlanningGanttPanel
                projectId={projectFilter || undefined}
                weekNavigation
                onOpenTask={openTask}
              />
            </TabsContent>
          </Tabs>
        </section>

      </div>

      <TaskCardDetail
        card={selectedTaskCard}
        cardsById={taskCardsById}
        live
        onClose={closeTask}
        onOpenCard={openTask}
        onMutated={() => void tasksQuery.reload()}
      />

      <Modal
        open={createOpen}
        title={t('projects.new')}
        onClose={() => !createBusy && setCreateOpen(false)}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)} disabled={createBusy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={createBusy}
              onClick={() =>
                (document.getElementById('home-create-project-form') as HTMLFormElement | null)
                  ?.requestSubmit()
              }
            >
              {t('common.create')}
            </Button>
          </>
        }
      >
        <form
          id="home-create-project-form"
          className="flex flex-col gap-3.5"
          onSubmit={submitProject}
        >
          {createError ? <Alert variant="error">{createError.summary}</Alert> : null}
          <Field
            label={t('projects.form.name')}
            error={createError?.fieldErrors.name}
          >
            <TextInput
              value={projectForm.name}
              onChange={(event) => changeProjectName(event.target.value)}
              placeholder={t('projects.form.namePlaceholder')}
              required
              autoFocus
            />
          </Field>
          <Field
            label={t('projects.form.slug')}
            hint={t('projects.form.slugHint')}
            error={createError?.fieldErrors.slug}
          >
            <TextInput
              value={projectForm.slug.toUpperCase()}
              onChange={(event) => {
                setSlugTouched(true)
                setProjectForm((previous) => ({
                  ...previous,
                  slug: event.target.value.toLowerCase(),
                }))
              }}
              pattern="^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$"
              placeholder="pmo"
              required
            />
          </Field>
          <Field
            label={t('projects.form.description')}
            hint={t('projects.form.descriptionHint')}
            error={createError?.fieldErrors.description}
          >
            <TextArea
              value={projectForm.description}
              onChange={(event) =>
                setProjectForm((previous) => ({
                  ...previous,
                  description: event.target.value,
                }))
              }
              rows={4}
              placeholder={t('projects.form.descriptionPlaceholder')}
              required
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const { t } = useI18n()
  const active = project.status === 'active'

  return (
    <Link
      to={`/projects/${project.slug}`}
      className="flex min-h-48 flex-col rounded-xl border border-border bg-card p-5 text-inherit no-underline shadow-card transition hover:-translate-y-0.5 hover:border-primary hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <FolderKanban className="size-[18px]" />
        </span>
        <Badge variant={active ? 'success' : 'muted'}>
          {active ? t('status.active') : t('status.archived')}
        </Badge>
      </div>
      <h3 className="mt-4 font-serif text-[1.2rem] leading-snug text-heading">
        {project.name}
      </h3>
      <code className="mt-1 w-fit text-[0.75rem] text-muted-foreground uppercase">
        {project.slug}
      </code>
      <p className="mt-2 line-clamp-2 text-[0.86rem] leading-relaxed text-muted-foreground">
        {project.description || t('common.noDescription')}
      </p>
    </Link>
  )
}

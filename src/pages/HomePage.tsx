import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  FileText,
  FolderKanban,
  GanttChart,
  LayoutGrid,
  Plus,
  Upload,
} from 'lucide-react'
import { listDocuments } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { createProject, listProjects } from '@/api/projects'
import { listTasks } from '@/api/tasks'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { BOARD_TASK_PARAM, TaskBoard } from '@/components/board/TaskBoard'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { PlanningGanttPanel } from '@/components/planning/PlanningGanttPanel'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { tasksToBoard, tasksToDetailCards } from '@/lib/boardFromTasks'
import { formatDateTime, slugify } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ProjectCreateInput, ProjectSummary } from '@/types/api'
import type { Document } from '@/types/docs'
import { documentTitle } from '@/types/docs'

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
  const docsQuery = useAsync(
    async (signal) => (await listDocuments({ scope: 'all' }, signal)).data,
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
    activeWorkspaceView === 'board' &&
    selectedTaskCandidate &&
    (!projectFilter || selectedTaskCandidate.projectId === projectFilter)
      ? selectedTaskCandidate
      : null
  const documentsByProject = useMemo(() => {
    const grouped = new Map<string, Document[]>()
    for (const document of docsQuery.data ?? []) {
      if (!document.project_id) continue
      const documents = grouped.get(document.project_id) ?? []
      documents.push(document)
      grouped.set(document.project_id, documents)
    }
    return grouped
  }, [docsQuery.data])

  const [createOpen, setCreateOpen] = useState(false)
  const [projectForm, setProjectForm] = useState<ProjectCreateInput>(emptyProjectForm)
  const [slugTouched, setSlugTouched] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)
  const [importProject, setImportProject] = useState<ProjectSummary | null>(null)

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
              />
            </TabsContent>
          </Tabs>
        </section>

        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-serif text-[2rem] leading-tight text-heading">
              {t('home.title')}
            </h2>
            <p className="mt-1 max-w-2xl text-[0.95rem] text-muted-foreground">
              {t('home.desc')}
            </p>
          </div>
          <Button variant="primary" onClick={openCreateProject}>
            <Plus className="size-4" />
            {t('projects.new')}
          </Button>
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

        {docsQuery.error ? (
          <Alert variant="error" title={t('home.docs.loadFailed')}>
            {docsQuery.error.summary}
            <div className="mt-2">
              <Button size="sm" onClick={() => void docsQuery.reload()}>
                {t('common.retry')}
              </Button>
            </div>
          </Alert>
        ) : null}

        {loading ? <Spinner /> : null}

        {!loading && projects.length === 0 && !projectsQuery.error ? (
          <EmptyState
            title={t('projects.emptyTitle')}
            description={t('projects.emptyDesc')}
            action={
              <Button variant="primary" onClick={openCreateProject}>
                <Plus className="size-4" />
                {t('projects.new')}
              </Button>
            }
          />
        ) : null}

        {projects.length > 0 ? (
          <div className="flex flex-col gap-5">
            {projects.map((project) => (
              <ProjectGallery
                key={project.id}
                project={project}
                documents={documentsByProject.get(project.id) ?? []}
                documentsLoading={docsQuery.status === 'loading' && !docsQuery.data}
                onImport={() => setImportProject(project)}
              />
            ))}
          </div>
        ) : null}
      </div>

      <TaskCardDetail
        card={selectedTaskCard}
        cardsById={taskCardsById}
        live
        onClose={closeTask}
        onOpenCard={openTask}
        onMutated={() => void tasksQuery.reload()}
      />

      <DocumentImportModal
        open={importProject !== null}
        projects={importProject ? [importProject] : []}
        initialProjectId={importProject?.id ?? ''}
        projectLocked
        onClose={() => setImportProject(null)}
        onImported={(document) => {
          setImportProject(null)
          navigate(`/documents/${document.id}`)
        }}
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

function ProjectGallery({
  project,
  documents,
  documentsLoading,
  onImport,
}: {
  project: ProjectSummary
  documents: Document[]
  documentsLoading: boolean
  onImport: () => void
}) {
  const { t, locale } = useI18n()
  const active = project.status === 'active'

  return (
    <section className="grid overflow-hidden rounded-xl border border-border bg-card shadow-card md:grid-cols-[250px_minmax(0,1fr)]">
      <Link
        to={`/projects/${project.slug}`}
        className="group flex flex-col border-b border-border bg-muted/25 p-5 text-inherit no-underline transition-colors hover:bg-muted/45 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary md:border-r md:border-b-0"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <FolderKanban className="size-[18px]" />
          </span>
          <Badge variant={active ? 'success' : 'muted'}>
            {active ? t('status.active') : t('status.archived')}
          </Badge>
        </div>
        <h2 className="mt-4 font-serif text-[1.25rem] leading-snug text-heading">
          {project.name}
        </h2>
        <code className="mt-1 w-fit text-[0.75rem] text-muted-foreground uppercase">
          {project.slug}
        </code>
        <p className="mt-3 line-clamp-3 text-[0.88rem] leading-relaxed text-muted-foreground">
          {project.description || t('common.noDescription')}
        </p>
        <div className="mt-auto pt-5">
          <div className="mb-2 text-[0.78rem] text-muted-foreground">
            {t('home.project.docsCount', { n: documents.length })}
          </div>
          <span className="inline-flex items-center gap-1.5 text-[0.88rem] font-semibold text-primary group-hover:underline">
            {t('home.project.open')}
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </Link>

      <div className="min-w-0 p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-[1.05rem] text-heading">
              {t('home.project.gallery')}
            </h3>
            <p className="text-[0.8rem] text-muted-foreground">
              {t('home.project.galleryHint')}
            </p>
          </div>
          {active ? (
            <Button size="sm" variant="ghost" onClick={onImport}>
              <Upload className="size-3.5" />
              {t('docs.import')}
            </Button>
          ) : null}
        </div>

        {documentsLoading ? (
          <Spinner />
        ) : documents.length === 0 ? (
          <div className="flex min-h-32 items-center justify-center rounded-lg border border-dashed border-border bg-muted/15 px-5 text-center">
            <div>
              <p className="text-[0.9rem] text-muted-foreground">
                {t('home.project.empty')}
              </p>
              {active ? (
                <Button className="mt-3" size="sm" variant="secondary" onClick={onImport}>
                  <Upload className="size-3.5" />
                  {t('docs.import')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex snap-x gap-3 overflow-x-auto pt-1 pb-2">
            {documents.map((document, index) => (
              <Link
                key={document.id}
                to={`/documents/${document.id}`}
                className={cn(
                  'group flex min-h-36 w-[230px] shrink-0 snap-start flex-col justify-between rounded-lg border border-border bg-background p-4 text-inherit no-underline transition',
                  'hover:-translate-y-0.5 hover:border-primary hover:shadow-card hover:no-underline',
                  index === 0 && 'bg-primary-soft/25',
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <FileText className="size-4 text-muted-foreground transition-colors group-hover:text-primary" />
                    {document.status === 'draft' ? (
                      <Badge variant="warning">{t('docs.status.draft')}</Badge>
                    ) : null}
                    {document.status === 'formal' ? (
                      <Badge variant="accent">{t('docs.status.formal')}</Badge>
                    ) : null}
                  </div>
                  <h4 className="mt-3 line-clamp-3 font-serif text-[1rem] leading-snug text-heading">
                    {documentTitle(document)}
                  </h4>
                </div>
                {document.latest_revision.inserted_at ? (
                  <span className="mt-4 text-[0.75rem] text-muted-foreground">
                    {t('docs.updatedAt', {
                      time: formatDateTime(document.latest_revision.inserted_at, locale),
                    })}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

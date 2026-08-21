import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  archiveProject,
  getProject,
  updateProject,
} from '@/api/projects'
import {
  createProjectRepo,
  deleteProjectRepo,
  updateProjectRepo,
} from '@/api/repos'
import { listDocuments } from '@/api/documents'
import { listProjectTasks } from '@/api/tasks'
import { documentTitle } from '@/types/docs'
import { taskDetailCard, tasksToBoard } from '@/lib/boardFromTasks'
import { tasksToGantt } from '@/lib/ganttFromTasks'
import { tasksToWbsForest } from '@/lib/wbsFromTasks'
import { listRepoCredentials } from '@/api/credentials'
import { ApiError } from '@/api/errors'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { BOARD_TASK_PARAM, TaskBoard } from '@/components/board/TaskBoard'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { MiniGantt } from '@/components/gantt/MiniGantt'
import { WbsTree } from '@/components/wbs/WbsTree'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/buttonVariants'
import { useFlash } from '@/components/ui/flashContext'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Archive,
  Ellipsis,
  FileText,
  FolderGit2,
  GanttChart,
  Info,
  LayoutGrid,
  ListTree,
  Pencil,
  Upload,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type {
  ProjectRepo,
  ProjectRepoCreateInput,
  ProjectUpdateInput,
  RepoCredential,
} from '@/types/api'

type RepoForm = {
  name: string
  git_url: string
  branch: string
  credential_id: string
}

const emptyRepoForm: RepoForm = {
  name: '',
  git_url: '',
  branch: 'main',
  credential_id: '',
}

const PROJECT_TABS = ['board', 'wbs', 'gantt', 'docs'] as const
type ProjectTab = (typeof PROJECT_TABS)[number]

function parseProjectTab(value: string | null): ProjectTab {
  if (value && (PROJECT_TABS as readonly string[]).includes(value)) {
    return value as ProjectTab
  }
  return 'board'
}

export function ProjectDetailPage() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { t, locale } = useI18n()
  const flash = useFlash()
  const activeTab = parseProjectTab(searchParams.get('tab'))

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
  )

  const credentialsQuery = useAsync(
    async (signal) => (await listRepoCredentials(signal)).data,
    [],
  )

  const docsQuery = useAsync(
    async (signal) => {
      const project = projectQuery.data
      if (!project) return []
      return (await listDocuments({ scope: 'project', projectId: project.id }, signal)).data
    },
    [projectQuery.data?.id],
  )

  const tasksQuery = useAsync(
    async (signal) => (await listProjectTasks(slug, {}, signal)).data,
    [slug],
  )
  const tasks = tasksQuery.data
  const wbsForest = useMemo(() => tasksToWbsForest(tasks ?? []), [tasks])
  const taskBoard = useMemo(() => tasksToBoard(tasks ?? []), [tasks])
  const ganttSchedule = useMemo(() => tasksToGantt(tasks ?? []), [tasks])
  const {
    value: selectedTaskId,
    open: openTask,
    close: closeTask,
  } = useSearchParamOverlay(BOARD_TASK_PARAM)
  const taskCardsById = useMemo(() => {
    const list = tasks ?? []
    return new Map(list.map((task) => [task.id, taskDetailCard(task, list)] as const))
  }, [tasks])
  const selectedTaskCard = selectedTaskId
    ? (taskCardsById.get(selectedTaskId) ?? null)
    : null

  const [importOpen, setImportOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editForm, setEditForm] = useState<ProjectUpdateInput>({})
  const [editError, setEditError] = useState<ApiError | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)

  const [reposOpen, setReposOpen] = useState(false)
  const [repoOpen, setRepoOpen] = useState(false)
  const [editingRepo, setEditingRepo] = useState<ProjectRepo | null>(null)
  const [repoForm, setRepoForm] = useState<RepoForm>(emptyRepoForm)
  const [repoError, setRepoError] = useState<ApiError | null>(null)
  const [repoSubmitting, setRepoSubmitting] = useState(false)

  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [deletingRepo, setDeletingRepo] = useState<ProjectRepo | null>(null)
  const [repoDeleting, setRepoDeleting] = useState(false)

  const credentials = useMemo(
    () => credentialsQuery.data ?? [],
    [credentialsQuery.data],
  )

  function openEdit() {
    if (!projectQuery.data) return
    setEditForm({
      name: projectQuery.data.name,
      slug: projectQuery.data.slug,
      description: projectQuery.data.description,
    })
    setEditError(null)
    setEditOpen(true)
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!projectQuery.data) return
    setEditSubmitting(true)
    setEditError(null)
    try {
      const { data } = await updateProject(projectQuery.data.slug, {
        name: editForm.name?.trim(),
        slug: editForm.slug?.trim(),
        description: editForm.description?.trim(),
      })
      setEditOpen(false)
      if (data.slug !== slug) {
        navigate(`/projects/${data.slug}`, { replace: true })
      } else {
        await projectQuery.reload()
      }
      flash.success(t('project.updated'))
    } catch (err) {
      setEditError(asApiError(err, t('project.updateFailed')))
    } finally {
      setEditSubmitting(false)
    }
  }

  function onArchive() {
    if (!projectQuery.data) return
    setArchiveOpen(true)
  }

  async function confirmArchive() {
    if (!projectQuery.data) return
    setArchiving(true)
    try {
      await archiveProject(projectQuery.data.slug)
      flash.success(t('project.archived'))
      navigate('/')
    } catch (err) {
      setArchiveOpen(false)
      flash.error(asApiError(err, t('project.archiveFailed')).summary)
    } finally {
      setArchiving(false)
    }
  }

  function openCreateRepo() {
    setEditingRepo(null)
    setRepoForm(emptyRepoForm)
    setRepoError(null)
    setRepoOpen(true)
  }

  function openEditRepo(repo: ProjectRepo) {
    setEditingRepo(repo)
    setRepoForm({
      name: repo.name,
      git_url: repo.git_url,
      branch: repo.branch,
      credential_id: repo.credential_id ?? '',
    })
    setRepoError(null)
    setRepoOpen(true)
  }

  async function submitRepo(e: React.FormEvent) {
    e.preventDefault()
    if (!projectQuery.data) return
    setRepoSubmitting(true)
    setRepoError(null)

    const payload: ProjectRepoCreateInput = {
      name: repoForm.name.trim(),
      git_url: repoForm.git_url.trim(),
      branch: repoForm.branch.trim() || 'main',
      credential_id: repoForm.credential_id || null,
    }

    try {
      if (editingRepo) {
        await updateProjectRepo(projectQuery.data.slug, editingRepo.id, payload)
        flash.success(t('project.repoUpdated'))
      } else {
        await createProjectRepo(projectQuery.data.slug, payload)
        flash.success(t('project.repoAdded'))
      }
      setRepoOpen(false)
      await projectQuery.reload()
    } catch (err) {
      setRepoError(asApiError(err, t('project.repoSaveFailed')))
    } finally {
      setRepoSubmitting(false)
    }
  }

  function onDeleteRepo(repo: ProjectRepo) {
    if (!projectQuery.data) return
    setDeletingRepo(repo)
  }

  async function confirmDeleteRepo() {
    if (!projectQuery.data || !deletingRepo) return
    setRepoDeleting(true)
    try {
      await deleteProjectRepo(projectQuery.data.slug, deletingRepo.id)
      setDeletingRepo(null)
      flash.success(t('project.repoDeleted'))
      await projectQuery.reload()
    } catch (err) {
      setDeletingRepo(null)
      flash.error(asApiError(err, t('common.deleteFailed')).summary)
    } finally {
      setRepoDeleting(false)
    }
  }

  if (projectQuery.status === 'loading' && !projectQuery.data) {
    return (
      <div className="flex flex-col gap-5">
        <Spinner />
      </div>
    )
  }

  if (projectQuery.error && !projectQuery.data) {
    return (
      <div className="flex flex-col gap-5">
        <Alert variant="error" title={t('project.loadFailed')}>
          {projectQuery.error.summary}
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => void projectQuery.reload()}>
              {t('common.retry')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('/')}>
              {t('common.backToList')}
            </Button>
          </div>
        </Alert>
      </div>
    )
  }

  const project = projectQuery.data
  if (!project) return null

  const description = project.description?.trim() ?? ''

  return (
    <div className="flex flex-col gap-3">
      {/* 紧凑顶栏：一行标题元信息 + 可选单行描述，避免大标题重复占高 */}
      <header className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <div className="flex min-w-0 items-center gap-1.5 text-[0.88rem] text-muted-foreground [&_a]:text-muted-foreground [&_a:hover]:text-primary">
              <Link to="/" className="shrink-0">
                {t('projects.title')}
              </Link>
              <span className="shrink-0">/</span>
              <h1 className="truncate text-[1.15rem] leading-none">{project.name}</h1>
            </div>
            <code className="rounded bg-muted px-1.5 py-0.5 text-[0.75rem] uppercase text-muted-foreground">
              {project.slug}
            </code>
            <Badge variant={project.status === 'active' ? 'success' : 'muted'}>
              {project.status === 'active' ? t('status.active') : t('status.archived')}
            </Badge>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                buttonVariants({ variant: 'secondary', size: 'icon' }),
                'size-8 shrink-0 data-[state=open]:bg-muted-hover',
              )}
              aria-label={t('common.actions')}
            >
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={openEdit}>
                <Pencil />
                {t('common.edit')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setReposOpen(true)}>
                <FolderGit2 />
                {t('project.repos')}
              </DropdownMenuItem>
              {project.status === 'active' ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:bg-destructive-soft focus:text-destructive [&_svg]:text-destructive"
                    onSelect={onArchive}
                  >
                    <Archive />
                    {t('project.archive')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {description ? (
          <p
            className="line-clamp-1 max-w-[72ch] text-[0.86rem] leading-snug text-muted-foreground"
            title={description}
          >
            {description}
          </p>
        ) : null}
      </header>

      {/* 多视图：看板 / WBS / 甘特 / 文档。任务三视图接同一份 GET /projects/{slug}/tasks */}
      <Tabs
        className="gap-3"
        value={activeTab}
        onValueChange={(value) => {
          const tab = parseProjectTab(value)
          // push 历史，便于鼠标前进后退切视图；离开看板时清掉任务详情 param
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev)
            if (tab === 'board') next.delete('tab')
            else next.set('tab', tab)
            return next
          })
        }}
      >
        <TabsList aria-label={t('project.tabsAria')} variant="line">
          <TabsTrigger value="board" variant="line">
            <LayoutGrid />
            {t('project.tab.board')}
          </TabsTrigger>
          <TabsTrigger value="wbs" variant="line">
            <ListTree />
            {t('project.tab.wbs')}
          </TabsTrigger>
          <TabsTrigger value="gantt" variant="line">
            <GanttChart />
            {t('project.tab.gantt')}
          </TabsTrigger>
          <TabsTrigger value="docs" variant="line">
            <FileText />
            {t('project.tab.docs')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="board" className="flex flex-col gap-3">
          {tasksQuery.status === 'loading' && !tasksQuery.data ? (
            <Spinner />
          ) : tasksQuery.error && !tasksQuery.data ? (
            <Alert variant="error" title={t('wbs.loadFailed')}>
              {tasksQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void tasksQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <TaskBoard
              key={project.slug}
              board={taskBoard}
              onOpenCard={openTask}
            />
          )}
        </TabsContent>

        <TabsContent value="wbs" className="flex flex-col gap-3">
          <p className="text-[0.9rem] text-muted-foreground">
            {t('wbs.pageSubtitleLive')}
          </p>
          {tasksQuery.status === 'loading' && !tasksQuery.data ? (
            <Spinner />
          ) : tasksQuery.error && !tasksQuery.data ? (
            <Alert variant="error" title={t('wbs.loadFailed')}>
              {tasksQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void tasksQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <WbsTree
              key={project.slug}
              forest={wbsForest}
              onOpenNode={openTask}
            />
          )}
        </TabsContent>

        <TabsContent value="gantt" className="flex flex-col gap-3">
          <p className="text-[0.9rem] text-muted-foreground">
            {t('gantt.pageSubtitleLive')}
          </p>
          {tasksQuery.status === 'loading' && !tasksQuery.data ? (
            <Spinner />
          ) : tasksQuery.error && !tasksQuery.data ? (
            <Alert variant="error" title={t('wbs.loadFailed')}>
              {tasksQuery.error.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void tasksQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : (
            <MiniGantt key={project.slug} schedule={ganttSchedule} />
          )}
        </TabsContent>

        <TabsContent value="docs">
          <section className="rounded-lg border border-border bg-card px-5 py-[18px]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-serif text-[1.05rem] text-heading">{t('docs.title')}</h2>
              <div className="flex items-center gap-2">
                {project.status === 'active' ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setImportOpen(true)}
                  >
                    <Upload />
                    {t('docs.import')}
                  </Button>
                ) : null}
              </div>
            </div>
            {docsQuery.status === 'loading' && !docsQuery.data ? (
              <Spinner />
            ) : docsQuery.error ? (
              <Alert variant="error">{docsQuery.error.summary}</Alert>
            ) : (docsQuery.data ?? []).length === 0 ? (
              <EmptyState
                title={t('docs.emptyTitle')}
                description={t('project.docsEmptyDesc')}
                action={
                  project.status === 'active' ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setImportOpen(true)}
                    >
                      <Upload />
                      {t('docs.import')}
                    </Button>
                  ) : null
                }
              />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {(docsQuery.data ?? []).map((doc) => (
                  <li key={doc.id}>
                    <Link
                      to={`/documents/${doc.id}`}
                      className="flex items-center gap-3 py-2.5 text-inherit no-underline hover:no-underline"
                    >
                      <span className="font-medium text-heading">{documentTitle(doc)}</span>
                      {doc.status === 'draft' ? (
                        <Badge variant="warning">{t('docs.status.draft')}</Badge>
                      ) : null}
                      {doc.status === 'formal' ? (
                        <Badge variant="accent">{t('docs.status.formal')}</Badge>
                      ) : null}
                      <span className="ml-auto text-[0.85rem] text-muted-foreground">
                        {doc.latest_revision.inserted_at
                          ? formatDateTime(doc.latest_revision.inserted_at, locale)
                          : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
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

      <DocumentImportModal
        open={importOpen}
        projects={[project]}
        initialProjectId={project.id}
        projectLocked
        onClose={() => setImportOpen(false)}
        onImported={(document) => {
          setImportOpen(false)
          navigate(`/documents/${document.id}`)
        }}
      />

      <Modal
        open={reposOpen}
        title={
          <span className="flex items-center gap-1.5">
            {t('project.repos')}
            <Popover>
              <PopoverTrigger
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-card-foreground focus-visible:ring-3 focus-visible:ring-ring/25 [&_svg]:size-3.5"
                aria-label={t('project.reposHint')}
              >
                <Info />
              </PopoverTrigger>
              <PopoverContent>{t('project.reposHint')}</PopoverContent>
            </Popover>
          </span>
        }
        onClose={() => setReposOpen(false)}
        wide
      >
        <div className="flex flex-col gap-3">
          {project.status === 'active' ? (
            <div className="flex justify-end">
              <Button size="sm" variant="primary" onClick={openCreateRepo}>
                {t('project.addRepo')}
              </Button>
            </div>
          ) : null}

          {project.repos.length === 0 ? (
            <EmptyState
              title={t('project.reposEmptyTitle')}
              description={t('project.reposEmptyDesc')}
              action={
                project.status === 'active' ? (
                  <Button size="sm" variant="primary" onClick={openCreateRepo}>
                    {t('project.addRepo')}
                  </Button>
                ) : null
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('project.repoColName')}</TableHead>
                  <TableHead>{t('project.repoColUrl')}</TableHead>
                  <TableHead>{t('project.repoColBranch')}</TableHead>
                  <TableHead>{t('project.repoColCredential')}</TableHead>
                  <TableHead>{t('project.repoColSync')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {project.repos.map((repo) => (
                  <TableRow key={repo.id}>
                    <TableCell>
                      <strong className="text-heading">{repo.name}</strong>
                    </TableCell>
                    <TableCell
                      className="max-w-[280px] truncate font-mono text-[0.86em]"
                      title={repo.git_url}
                    >
                      {repo.git_url}
                    </TableCell>
                    <TableCell>
                      <code>{repo.branch}</code>
                    </TableCell>
                    <TableCell>{credentialLabel(repo.credential_id, credentials)}</TableCell>
                    <TableCell>
                      {repo.last_sync_error ? (
                        <span className="font-semibold text-destructive" title={repo.last_sync_error}>
                          {t('project.syncFailed')}
                        </span>
                      ) : (
                        formatDateTime(repo.last_synced_at, locale)
                      )}
                    </TableCell>
                    <TableCell className="flex justify-end gap-0.5 whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => openEditRepo(repo)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onDeleteRepo(repo)}
                      >
                        {t('common.delete')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </Modal>

      <Modal
        open={editOpen}
        title={t('project.edit')}
        onClose={() => !editSubmitting && setEditOpen(false)}
        footer={
          <>
            <Button onClick={() => setEditOpen(false)} disabled={editSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={editSubmitting}
              onClick={() =>
                (document.getElementById('edit-project-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="edit-project-form" className="flex flex-col gap-3.5" onSubmit={submitEdit}>
          {editError ? <Alert variant="error">{editError.summary}</Alert> : null}
          <Field label={t('projects.form.name')} error={editError?.fieldErrors.name}>
            <TextInput
              value={editForm.name ?? ''}
              onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </Field>
          <Field
            label={t('projects.form.slug')}
            hint={t('projects.form.slugChangeHint')}
            error={editError?.fieldErrors.slug}
          >
            <TextInput
              value={editForm.slug ?? ''}
              onChange={(e) => setEditForm((p) => ({ ...p, slug: e.target.value }))}
              pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
              required
            />
          </Field>
          <Field label={t('projects.form.description')} error={editError?.fieldErrors.description}>
            <TextArea
              value={editForm.description ?? ''}
              onChange={(e) =>
                setEditForm((p) => ({ ...p, description: e.target.value }))
              }
              rows={4}
              required
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={archiveOpen}
        title={t('project.archiveConfirmTitle')}
        confirmLabel={t('project.archive')}
        loading={archiving}
        onConfirm={() => void confirmArchive()}
        onCancel={() => setArchiveOpen(false)}
      >
        {t('project.archiveConfirm', { name: project.name })}
      </ConfirmDialog>

      <ConfirmDialog
        open={deletingRepo !== null}
        title={t('project.repoDeleteConfirmTitle')}
        confirmLabel={t('common.delete')}
        loading={repoDeleting}
        onConfirm={() => void confirmDeleteRepo()}
        onCancel={() => setDeletingRepo(null)}
      >
        {deletingRepo
          ? t('project.repoDeleteConfirm', { name: deletingRepo.name })
          : null}
      </ConfirmDialog>

      <Modal
        open={repoOpen}
        title={editingRepo ? t('project.editRepo') : t('project.addRepo')}
        onClose={() => !repoSubmitting && setRepoOpen(false)}
        footer={
          <>
            <Button onClick={() => setRepoOpen(false)} disabled={repoSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={repoSubmitting}
              onClick={() =>
                (document.getElementById('repo-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="repo-form" className="flex flex-col gap-3.5" onSubmit={submitRepo}>
          {repoError ? <Alert variant="error">{repoError.summary}</Alert> : null}
          <Field
            label={t('project.repoColName')}
            hint={t('project.repoNameHint')}
            error={repoError?.fieldErrors.name}
          >
            <TextInput
              value={repoForm.name}
              onChange={(e) => setRepoForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="backend"
              required
            />
          </Field>
          <Field
            label={t('project.repoColUrl')}
            hint={t('project.repoUrlHint')}
            error={repoError?.fieldErrors.git_url}
          >
            <TextInput
              value={repoForm.git_url}
              onChange={(e) => setRepoForm((p) => ({ ...p, git_url: e.target.value }))}
              placeholder="https://github.com/org/repo.git"
              required
            />
          </Field>
          <Field label={t('project.repoColBranch')} error={repoError?.fieldErrors.branch}>
            <TextInput
              value={repoForm.branch}
              onChange={(e) => setRepoForm((p) => ({ ...p, branch: e.target.value }))}
              placeholder="main"
              required
            />
          </Field>
          <Field
            label={t('project.repoColCredential')}
            hint={t('project.repoCredentialHint')}
            error={repoError?.fieldErrors.credential_id}
          >
            <Select
              value={repoForm.credential_id}
              onValueChange={(credential_id) =>
                setRepoForm((p) => ({ ...p, credential_id }))
              }
              options={[
                { value: '', label: t('project.noCredential') },
                ...credentials.map((c) => ({
                  value: c.id,
                  label: `${c.name} (${c.username})`,
                })),
              ]}
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}

function credentialLabel(
  credentialId: string | null,
  credentials: RepoCredential[],
): string {
  if (!credentialId) return '—'
  const found = credentials.find((c) => c.id === credentialId)
  return found ? found.name : credentialId.slice(0, 8) + '…'
}

function asApiError(err: unknown, fallback: string): ApiError {
  return err instanceof ApiError
    ? err
    : new ApiError({ status: 0, code: 'unknown', message: fallback })
}

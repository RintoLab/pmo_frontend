import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getProject } from '@/api/projects'
import { listDocuments } from '@/api/documents'
import { listProjectTasks } from '@/api/tasks'
import { documentTitle } from '@/types/docs'
import { taskDetailCard, tasksToBoard } from '@/lib/boardFromTasks'
import { tasksToGantt } from '@/lib/ganttFromTasks'
import { tasksToWbsForest } from '@/lib/wbsFromTasks'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { BOARD_TASK_PARAM, TaskBoard } from '@/components/board/TaskBoard'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { MiniGantt } from '@/components/gantt/MiniGantt'
import { WbsTree } from '@/components/wbs/WbsTree'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  FileText,
  GanttChart,
  LayoutGrid,
  ListTree,
  Settings,
  Upload,
} from 'lucide-react'
import { useAsync } from '@/hooks/useAsync'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { ProjectSettingsTab } from '@/pages/projects/ProjectSettingsTab'

const PROJECT_TABS = ['board', 'wbs', 'gantt', 'docs', 'settings'] as const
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
  const activeTab = parseProjectTab(searchParams.get('tab'))

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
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
        <div className="flex items-center gap-3">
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

      {/* 多视图：看板 / WBS / 甘特 / 文档 / 设置。任务三视图接同一份 GET /projects/{slug}/tasks */}
      <Tabs
        className="gap-3"
        value={activeTab}
        onValueChange={(value) => {
          const tab = parseProjectTab(value)
          // push 历史，便于鼠标前进后退切视图；离开任务视图时清掉任务详情
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev)
            if (tab === 'board') next.delete('tab')
            else next.set('tab', tab)
            if (tab !== 'board' && tab !== 'wbs') next.delete(BOARD_TASK_PARAM)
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
          <TabsTrigger value="settings" variant="line">
            <Settings />
            {t('project.tab.settings')}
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

        <TabsContent value="settings">
          <ProjectSettingsTab
            project={project}
            onProjectReload={projectQuery.reload}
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
    </div>
  )
}

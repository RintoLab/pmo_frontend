import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, FileText, FolderKanban, GanttChart, Highlighter } from 'lucide-react'
import { listDocuments } from '@/api/documents'
import { mockHomeGanttSchedule } from '@/api/mock/gantt'
import { listProjects } from '@/api/projects'
import { ChatPanel } from '@/components/chat'
import { MiniGantt } from '@/components/gantt/MiniGantt'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { documentTitle } from '@/types/docs'

/** 橱窗只摆几本，完整列表进各自入口再看 */
const SHOWCASE_LIMIT = 6

export function HomePage() {
  const { t, locale } = useI18n()

  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const docsQuery = useAsync(
    async (signal) => (await listDocuments({ scope: 'all' }, signal)).data,
    [],
  )

  const projects = (projectsQuery.data ?? []).slice(0, SHOWCASE_LIMIT)
  const docs = (docsQuery.data ?? []).slice(0, SHOWCASE_LIMIT)
  const projectById = new Map((projectsQuery.data ?? []).map((p) => [p.id, p]))

  const projectsTotal = projectsQuery.data?.length ?? 0
  const docsTotal = docsQuery.data?.length ?? 0

  return (
    <div className="flex min-h-0 w-full flex-1">
      {/* 左：橱窗内容 */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-[min(720px,calc(100%-40px))] flex-col gap-10 pt-7 pb-16">
      <header className="max-w-[52ch]">
        <p className="mb-2 text-[0.82rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Rinto PMO
        </p>
        <h1 className="font-serif text-[2rem] leading-tight text-heading sm:text-[2.35rem]">
          {t('home.title')}
        </h1>
        <p className="mt-3 text-[1.02rem] leading-relaxed text-muted-foreground">
          {t('home.desc')}
        </p>
      </header>

      {/* 临时：批注能力体验入口 */}
      <Link
        to="/demo/annotations"
        className="group flex items-start gap-4 rounded-lg border border-primary/25 bg-primary-soft/40 p-4 text-inherit no-underline shadow-card transition hover:-translate-y-0.5 hover:border-primary hover:no-underline"
      >
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Highlighter className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-[1.2rem] text-heading">
              {t('home.demo.ann.title')}
            </h2>
            <Badge variant="accent">{t('demo.ann.badge')}</Badge>
          </div>
          <p className="mt-1 text-[0.92rem] leading-relaxed text-muted-foreground">
            {t('home.demo.ann.desc')}
          </p>
          <span className="mt-2 inline-flex items-center gap-1.5 text-[0.9rem] font-semibold text-primary">
            {t('home.demo.ann.go')}
            <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
          </span>
        </div>
      </Link>

      {/* 甘特橱窗：schedule API 未就绪前用示例数据占位 */}
      <ShowcaseSection
        icon={GanttChart}
        title={t('home.gantt.title')}
        subtitle={t('home.gantt.subtitle')}
      >
        <MiniGantt schedule={mockHomeGanttSchedule()} />
      </ShowcaseSection>

      {/* 文档橱窗 */}
      <ShowcaseSection
        icon={FileText}
        title={t('home.docs.title')}
        subtitle={t('home.docs.subtitle')}
        moreTo="/documents"
        moreLabel={
          docsTotal > SHOWCASE_LIMIT
            ? t('home.seeAllCount', { n: docsTotal })
            : t('home.seeAll')
        }
      >
        {docsQuery.error ? (
          <Alert variant="error" title={t('common.loadFailed')}>
            {docsQuery.error.summary}
            <div className="mt-2">
              <Button size="sm" onClick={() => void docsQuery.reload()}>
                {t('common.retry')}
              </Button>
            </div>
          </Alert>
        ) : docsQuery.status === 'loading' && !docsQuery.data ? (
          <Spinner />
        ) : docs.length === 0 ? (
          <EmptyState
            title={t('docs.emptyTitle')}
            description={t('home.docs.empty')}
            action={
              <Link
                to="/documents"
                className={cn(buttonVariants({ variant: 'primary' }), 'no-underline')}
              >
                {t('home.docs.go')}
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {docs.map((doc, i) => {
              const project = doc.project_id
                ? projectById.get(doc.project_id)
                : null
              return (
                <Link
                  key={doc.id}
                  to={`/documents/${doc.id}`}
                  className={cn(
                    'group relative flex min-h-[148px] flex-col justify-between overflow-hidden rounded-lg border border-border bg-card p-4 text-inherit no-underline shadow-card transition',
                    'hover:-translate-y-0.5 hover:border-primary hover:no-underline',
                  )}
                  style={{
                    // 轻微错落，像架上的书脊深浅不一
                    backgroundImage:
                      i % 3 === 0
                        ? 'linear-gradient(160deg, color-mix(in oklab, var(--color-primary-soft) 55%, transparent), transparent 60%)'
                        : undefined,
                  }}
                >
                  <div className="flex flex-col gap-2">
                    <FileText className="size-4 text-muted-foreground transition group-hover:text-primary" />
                    <h3 className="line-clamp-3 font-serif text-[1.05rem] leading-snug text-heading">
                      {documentTitle(doc)}
                    </h3>
                  </div>
                  <div className="mt-4 flex flex-col gap-1.5">
                    {project ? (
                      <Badge variant="accent" className="w-fit">
                        {project.name}
                      </Badge>
                    ) : (
                      <Badge variant="muted" className="w-fit">
                        {t('docs.unassigned')}
                      </Badge>
                    )}
                    {doc.latest_revision.inserted_at ? (
                      <span className="text-[0.78rem] text-muted-foreground">
                        {formatDateTime(doc.latest_revision.inserted_at, locale)}
                      </span>
                    ) : null}
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </ShowcaseSection>

      {/* 项目橱窗 */}
      <ShowcaseSection
        icon={FolderKanban}
        title={t('home.projects.title')}
        subtitle={t('home.projects.subtitle')}
        moreTo="/projects"
        moreLabel={
          projectsTotal > SHOWCASE_LIMIT
            ? t('home.seeAllCount', { n: projectsTotal })
            : t('home.seeAll')
        }
      >
        {projectsQuery.error ? (
          <Alert variant="error" title={t('common.loadFailed')}>
            {projectsQuery.error.summary}
            <div className="mt-2">
              <Button size="sm" onClick={() => void projectsQuery.reload()}>
                {t('common.retry')}
              </Button>
            </div>
          </Alert>
        ) : projectsQuery.status === 'loading' && !projectsQuery.data ? (
          <Spinner />
        ) : projects.length === 0 ? (
          <EmptyState
            title={t('projects.emptyTitle')}
            description={t('home.projects.empty')}
            action={
              <Link
                to="/projects"
                className={cn(buttonVariants({ variant: 'primary' }), 'no-underline')}
              >
                {t('home.projects.go')}
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
            {projects.map((project) => (
              <Link
                key={project.id}
                to={`/projects/${project.slug}`}
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-[18px] text-inherit no-underline shadow-card transition hover:-translate-y-px hover:border-primary hover:no-underline"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-[1.15rem] text-heading">
                    {project.name}
                  </h3>
                  <Badge variant={project.status === 'active' ? 'success' : 'muted'}>
                    {project.status === 'active'
                      ? t('status.active')
                      : t('status.archived')}
                  </Badge>
                </div>
                <code className="w-fit rounded bg-muted px-1.5 py-0.5 text-[0.86em] text-muted-foreground uppercase">
                  {project.slug}
                </code>
                <p className="line-clamp-2 text-[0.92rem] text-muted-foreground">
                  {project.description || t('common.noDescription')}
                </p>
              </Link>
            ))}
          </div>
        )}
      </ShowcaseSection>
        </div>
      </div>

      {/* 右：主交互聊天（仅首页试验分栏） */}
      <aside className="flex w-1/2 min-w-[320px] max-w-[720px] shrink-0 flex-col border-l border-border bg-card">
        <ChatPanel />
      </aside>
    </div>
  )
}

function ShowcaseSection({
  icon: Icon,
  title,
  subtitle,
  moreTo,
  moreLabel,
  children,
}: {
  icon: typeof FileText
  title: string
  subtitle: string
  moreTo?: string
  moreLabel?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 items-center justify-center rounded-full bg-primary-soft text-primary">
            <Icon className="size-4" />
          </span>
          <div>
            <h2 className="font-serif text-[1.35rem] text-heading">{title}</h2>
            <p className="mt-0.5 text-[0.9rem] text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        {moreTo && moreLabel ? (
          <Link
            to={moreTo}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.9rem] font-semibold text-primary no-underline transition hover:bg-primary-soft hover:no-underline"
          >
            {moreLabel}
            <ArrowRight className="size-3.5" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  )
}

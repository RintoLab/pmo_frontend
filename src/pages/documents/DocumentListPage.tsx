import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { archiveDocument, listDocuments } from '@/api/documents'
import { listProjects } from '@/api/projects'
import { ApiError } from '@/api/errors'
import { DocumentChangesBadge } from '@/components/docs/DocumentChangesBadge'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { DocumentRefileModal } from '@/components/docs/DocumentRefileModal'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { filterAndSortDocuments } from '@/lib/documentList'
import { cn } from '@/lib/utils'
import type { Document, DocumentDetail, DocumentListFilter } from '@/types/docs'
import { documentTitle } from '@/types/docs'
import type { ProjectSummary } from '@/types/api'
import {
  Archive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'

type Scope = 'all' | 'unassigned' | string // string = project slug

type Stage = 'all' | 'draft' | 'formal'

const DOCUMENTS_PER_PAGE = 100

function scopeFromSearch(raw: string | null): Scope {
  if (!raw) return 'all'
  if (raw === 'none') return 'unassigned'
  return raw
}

function stageFromSearch(raw: string | null): Stage {
  // 兼容旧 ?fleeting=1/0
  if (raw === 'draft' || raw === '1' || raw === 'true') return 'draft'
  if (raw === 'formal' || raw === '0' || raw === 'false') return 'formal'
  return 'all'
}

function pageFromSearch(raw: string | null): number {
  const page = Number(raw)
  return Number.isInteger(page) && page > 0 ? page : 1
}

function filterFromScope(
  scope: Scope,
  projects: ProjectSummary[],
): DocumentListFilter | null {
  if (scope === 'all') return { scope: 'all' }
  if (scope === 'unassigned') return { scope: 'unassigned' }
  const project = projects.find((p) => p.slug === scope)
  if (!project) return null
  return { scope: 'project', projectId: project.id }
}

function matchesListFilter(document: Document, filter: DocumentListFilter): boolean {
  if (filter.status && document.status !== filter.status) return false
  if (filter.scope === 'project') return document.project_id === filter.projectId
  if (filter.scope === 'unassigned') return document.project_id === null
  return true
}

export function DocumentListPage() {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = scopeFromSearch(searchParams.get('project'))
  const stage = stageFromSearch(
    searchParams.get('status') ?? searchParams.get('fleeting'),
  )
  const titleQuery = searchParams.get('q') ?? ''
  const requestedPage = pageFromSearch(searchParams.get('page'))

  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data],
  )

  const listFilter = useMemo<DocumentListFilter | null>(() => {
    const base = filterFromScope(scope, projects)
    if (!base) return null
    if (stage === 'draft') return { ...base, status: 'draft' as const }
    if (stage === 'formal') return { ...base, status: 'formal' as const }
    return base
  }, [scope, projects, stage])

  // 等项目列表就绪后再按 slug 解析 project_id；全部/未归属可立刻拉
  const docsReady =
    scope === 'all' ||
    scope === 'unassigned' ||
    (projectsQuery.status === 'success' && listFilter !== null)

  const docsQuery = useAsync(
    async (signal) => {
      if (!docsReady || !listFilter) return [] as Document[]
      return (await listDocuments(listFilter, signal)).data
    },
    [docsReady, listFilter?.scope, listFilter && 'projectId' in listFilter ? listFilter.projectId : null, stage],
  )

  const projectById = useMemo(() => {
    const map = new Map<string, ProjectSummary>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const unknownProjectSlug =
    scope !== 'all' &&
    scope !== 'unassigned' &&
    projectsQuery.status === 'success' &&
    listFilter === null

  const [importOpen, setImportOpen] = useState(false)
  const [refilingDocument, setRefilingDocument] = useState<Document | null>(null)
  const [refiledDocuments, setRefiledDocuments] = useState(
    () => new Map<string, DocumentDetail>(),
  )

  const [archiving, setArchiving] = useState<Document | null>(null)
  const [archiveBusy, setArchiveBusy] = useState(false)

  function updateParams(nextScope: Scope, nextStage: Stage, nextTitleQuery = titleQuery) {
    const params: Record<string, string> = {}
    if (nextScope === 'unassigned') {
      params.project = 'none'
    } else if (nextScope !== 'all') {
      params.project = nextScope
    }
    if (nextStage === 'draft') {
      params.status = 'draft'
    } else if (nextStage === 'formal') {
      params.status = 'formal'
    }
    if (nextTitleQuery) {
      params.q = nextTitleQuery
    }
    setSearchParams(params, { replace: true })
  }

  function setScope(next: Scope) {
    updateParams(next, stage)
  }

  function setStage(next: Stage) {
    updateParams(scope, next)
  }

  function setTitleQuery(next: string) {
    updateParams(scope, stage, next)
  }

  function setPage(page: number) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      if (page <= 1) next.delete('page')
      else next.set('page', String(page))
      return next
    }, { replace: true })
  }

  function defaultProjectId() {
    if (scope === 'all' || scope === 'unassigned') return ''
    return projects.find((project) => project.slug === scope)?.id ?? ''
  }

  async function confirmArchive() {
    if (!archiving) return
    setArchiveBusy(true)
    try {
      await archiveDocument(archiving.id)
      flash.success(t('docs.archived', { title: documentTitle(archiving) }))
      setArchiving(null)
      await docsQuery.reload()
    } catch (err) {
      setArchiving(null)
      flash.error(
        err instanceof ApiError
          ? err.summary
          : t('docs.archiveFailed'),
      )
    } finally {
      setArchiveBusy(false)
    }
  }

  const listedDocuments = useMemo(() => {
    const documents = (docsQuery.data ?? []).map(
      (document) => refiledDocuments.get(document.id) ?? document,
    )
    return listFilter
      ? documents.filter((document) => matchesListFilter(document, listFilter))
      : documents
  }, [docsQuery.data, listFilter, refiledDocuments])
  const docs = useMemo(
    () => filterAndSortDocuments(listedDocuments, titleQuery),
    [listedDocuments, titleQuery],
  )
  const totalPages = Math.max(1, Math.ceil(docs.length / DOCUMENTS_PER_PAGE))
  const currentPage = Math.min(requestedPage, totalPages)
  const pageStart = (currentPage - 1) * DOCUMENTS_PER_PAGE
  const pageDocs = docs.slice(pageStart, pageStart + DOCUMENTS_PER_PAGE)
  const loading =
    projectsQuery.status === 'loading' ||
    (docsReady && docsQuery.status === 'loading' && !docsQuery.data)
  const hasActiveFilters =
    scope !== 'all' || stage !== 'all' || titleQuery.trim().length > 0

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('docs.title')}
        description={t('docs.desc')}
      />

      <div className="rounded-xl border border-border/80 bg-muted/35 p-2.5 shadow-sm">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="flex shrink-0 items-center gap-2 px-1.5 lg:pr-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <SlidersHorizontal aria-hidden className="size-3.5" />
            </span>
            <span className="text-[0.82rem] font-semibold text-heading">
              {t('docs.filter.label')}
            </span>
          </div>

          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(170px,0.7fr)_minmax(230px,1.2fr)_auto]">
            <label className="relative min-w-0">
              <span className="sr-only">{t('docs.filter.project')}</span>
              <FolderKanban
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Select
                value={scope === 'all' ? '' : scope === 'unassigned' ? 'none' : scope}
                aria-label={t('docs.filter.project')}
                className="h-10 border-transparent bg-card pl-9 shadow-sm hover:border-input"
                disabled={projectsQuery.status === 'loading' && !projectsQuery.data}
                options={[
                  { value: '', label: t('docs.filter.allProjects') },
                  { value: 'none', label: t('docs.filter.unassigned') },
                  ...projects.map((project) => ({
                    value: project.slug,
                    label: project.name,
                  })),
                ]}
                onValueChange={(value) =>
                  setScope(value === '' ? 'all' : value === 'none' ? 'unassigned' : value)
                }
              />
            </label>

            <label className="relative min-w-0">
              <span className="sr-only">{t('docs.filter.name')}</span>
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={titleQuery}
                onChange={(event) => setTitleQuery(event.target.value)}
                placeholder={t('docs.filter.namePlaceholder')}
                aria-label={t('docs.filter.name')}
                className="h-10 border-transparent bg-card pl-9 shadow-sm hover:border-input"
              />
            </label>

            <div className="flex min-w-0 items-center gap-2 sm:col-span-2 lg:col-span-1">
              <div
                className="grid h-10 min-w-0 flex-1 grid-cols-3 rounded-lg bg-card p-1 shadow-sm ring-1 ring-border/70"
                role="tablist"
                aria-label={t('docs.filter.stage.label')}
              >
                {(
                  [
                    { id: 'all' as const, label: t('docs.filter.stage.all') },
                    { id: 'draft' as const, label: t('docs.filter.stage.draft') },
                    { id: 'formal' as const, label: t('docs.filter.stage.formal') },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={stage === item.id}
                    onClick={() => setStage(item.id)}
                    className={cn(
                      'cursor-pointer rounded-md px-3 text-[0.84rem] transition-colors',
                      stage === item.id
                        ? 'bg-primary-soft font-semibold text-primary'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-heading',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {hasActiveFilters ? (
                <button
                  type="button"
                  className="flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent bg-card px-3 text-[0.82rem] font-medium text-muted-foreground shadow-sm transition-colors hover:border-border hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  title={t('docs.filter.clear')}
                  aria-label={t('docs.filter.clear')}
                  onClick={() => updateParams('all', 'all', '')}
                >
                  <X aria-hidden className="size-4" />
                  <span className="hidden xl:inline">{t('docs.filter.clear')}</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {unknownProjectSlug ? (
        <Alert variant="warning" title={t('docs.filter.unknownProject')}>
          {t('docs.filter.unknownProjectDesc', { slug: String(scope) })}
        </Alert>
      ) : null}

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
        <Alert variant="error" title={t('common.loadFailed')}>
          {docsQuery.error.summary}
          <div className="mt-2">
            <Button size="sm" onClick={() => void docsQuery.reload()}>
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {loading ? <Spinner /> : null}

      {!loading && !docsQuery.error && !unknownProjectSlug && docs.length === 0 ? (
        <EmptyState
          title={titleQuery.trim() ? t('docs.filter.noMatches') : t('docs.emptyTitle')}
          description={
            titleQuery.trim()
              ? t('docs.filter.noMatchesDesc')
              : stage === 'draft'
                ? t('docs.emptyFleeting')
                : stage === 'formal'
                  ? t('docs.emptySettled')
                  : scope === 'unassigned'
                    ? t('docs.emptyUnassigned')
                    : scope === 'all'
                      ? t('docs.emptyDesc')
                      : t('docs.emptyProject')
          }
        />
      ) : null}

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <li className="min-h-36">
          <button
            type="button"
            className="flex size-full min-h-36 cursor-pointer items-center justify-center rounded-xl border border-dashed border-border bg-card text-muted-foreground shadow-card transition hover:-translate-y-0.5 hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            aria-label={t('docs.import')}
            title={t('docs.import')}
            onClick={() => setImportOpen(true)}
          >
            <Plus aria-hidden className="size-8" />
          </button>
        </li>

        {!loading
          ? pageDocs.map((doc) => {
              const project = doc.project_id
                ? projectById.get(doc.project_id)
                : null
              return (
                <li
                  key={doc.id}
                  className="relative flex min-h-36 overflow-hidden rounded-xl border border-border bg-card shadow-card transition hover:-translate-y-0.5 hover:border-primary"
                >
                  <Link
                    to={`/documents/${doc.id}`}
                    aria-label={documentTitle(doc)}
                    className="absolute inset-0 z-0 rounded-xl text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary hover:no-underline"
                  />
                  <div className="pointer-events-none relative z-[1] flex min-w-0 flex-1 flex-col p-4 pr-12">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                        <FileText className="size-4" />
                      </span>
                      <h2 className="min-w-0 pt-0.5 line-clamp-2 font-serif text-[1rem] leading-snug text-heading">
                        {documentTitle(doc)}
                      </h2>
                    </div>
                    <span className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[0.8rem] text-muted-foreground">
                      {doc.status === 'draft' ? (
                        <Badge variant="warning">{t('docs.status.draft')}</Badge>
                      ) : null}
                      {doc.status === 'formal' ? (
                        <Badge variant="accent">{t('docs.status.formal')}</Badge>
                      ) : null}
                      {doc.status === 'applied' ? (
                        <Badge variant="muted">{t('docs.status.applied')}</Badge>
                      ) : null}
                      {doc.status === 'applied' ? (
                        <Badge variant={project ? 'accent' : 'muted'}>
                          {project?.name ?? t('docs.unassigned')}
                        </Badge>
                      ) : (
                        <button
                          type="button"
                          className="pointer-events-auto cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                          aria-label={t('docs.refile.projectBadgeLabel', {
                            title: documentTitle(doc),
                            project: project?.name ?? t('docs.unassigned'),
                          })}
                          title={t('docs.refile.projectBadgeTitle')}
                          onClick={() => setRefilingDocument(doc)}
                        >
                          <Badge
                            variant={project ? 'accent' : 'muted'}
                            className="cursor-pointer transition-colors hover:bg-primary-soft hover:text-primary"
                          >
                            {project?.name ?? t('docs.unassigned')}
                            <ChevronDown aria-hidden className="ml-0.5 size-3" />
                          </Badge>
                        </button>
                      )}
                      <DocumentChangesBadge
                        key={`${doc.id}:${doc.latest_revision.id}`}
                        documentId={doc.id}
                      />
                    </span>
                    {doc.latest_revision.change_summary ? (
                      <p className="mt-2 line-clamp-1 text-[0.82rem] leading-relaxed text-muted-foreground">
                        {doc.latest_revision.change_summary}
                      </p>
                    ) : null}
                    {doc.latest_revision.inserted_at ? (
                      <time
                        dateTime={doc.latest_revision.inserted_at}
                        className="mt-auto pt-3 text-[0.76rem] text-muted-foreground"
                      >
                        {t('docs.updatedAt', {
                          time: formatDateTime(doc.latest_revision.inserted_at, locale),
                        })}
                      </time>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="absolute top-3 right-3 z-10 text-muted-foreground hover:text-destructive"
                    title={t('docs.archive')}
                    aria-label={t('docs.archive')}
                    onClick={() => setArchiving(doc)}
                  >
                    <Archive className="size-4" />
                  </Button>
                </li>
              )
            })
          : null}
      </ul>

      {!loading && docs.length > 0 ? (
        <nav
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
          aria-label={t('docs.pagination.label')}
        >
          <span className="text-[0.84rem] text-muted-foreground">
            {t('docs.pagination.summary', {
              from: pageStart + 1,
              to: Math.min(pageStart + DOCUMENTS_PER_PAGE, docs.length),
              total: docs.length,
            })}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft className="size-4" />
              {t('docs.pagination.previous')}
            </Button>
            <span className="min-w-20 text-center text-[0.84rem] text-muted-foreground">
              {t('docs.pagination.page', { page: currentPage, total: totalPages })}
            </span>
            <Button
              size="sm"
              disabled={currentPage === totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              {t('docs.pagination.next')}
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </nav>
      ) : null}

      <DocumentImportModal
        open={importOpen}
        projects={projects}
        initialProjectId={defaultProjectId()}
        onClose={() => setImportOpen(false)}
        onImported={(document) => {
          setImportOpen(false)
          navigate(`/documents/${document.id}`)
        }}
      />

      <DocumentRefileModal
        open={refilingDocument !== null}
        sourceDocument={refilingDocument}
        projects={projects}
        onClose={() => setRefilingDocument(null)}
        onRefiled={(document, project) => {
          setRefiledDocuments((previous) => {
            const next = new Map(previous)
            next.set(document.id, document)
            return next
          })
          setRefilingDocument(null)
          flash.success(
            t('docs.refile.success', {
              title: documentTitle(document),
              project: project.name,
            }),
          )
        }}
      />

      <ConfirmDialog
        open={archiving !== null}
        title={t('docs.archiveConfirmTitle')}
        confirmLabel={t('docs.archive')}
        loading={archiveBusy}
        danger
        onConfirm={() => void confirmArchive()}
        onCancel={() => {
          if (!archiveBusy) setArchiving(null)
        }}
      >
        {archiving
          ? t('docs.archiveConfirm', { title: documentTitle(archiving) })
          : null}
      </ConfirmDialog>
    </div>
  )
}

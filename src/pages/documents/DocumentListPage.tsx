import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { archiveDocument, createDocument, listDocuments } from '@/api/documents'
import { listProjects } from '@/api/projects'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Document, DocumentListFilter } from '@/types/docs'
import { documentTitle } from '@/types/docs'
import type { ProjectSummary } from '@/types/api'
import { Archive, FileText } from 'lucide-react'

type Scope = 'all' | 'unassigned' | string // string = project slug

function scopeFromSearch(raw: string | null): Scope {
  if (!raw) return 'all'
  if (raw === 'none') return 'unassigned'
  return raw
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

export function DocumentListPage() {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = scopeFromSearch(searchParams.get('project'))

  const projectsQuery = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )
  const projects = projectsQuery.data ?? []

  const listFilter = useMemo(
    () => filterFromScope(scope, projects),
    [scope, projects],
  )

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
    [docsReady, listFilter?.scope, listFilter && 'projectId' in listFilter ? listFilter.projectId : null],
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

  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [createProjectId, setCreateProjectId] = useState<string>('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<ApiError | null>(null)

  const [archiving, setArchiving] = useState<Document | null>(null)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [banner, setBanner] = useState<string | null>(null)
  const [actionError, setActionError] = useState<ApiError | null>(null)

  function setScope(next: Scope) {
    if (next === 'all') {
      setSearchParams({}, { replace: true })
    } else if (next === 'unassigned') {
      setSearchParams({ project: 'none' }, { replace: true })
    } else {
      setSearchParams({ project: next }, { replace: true })
    }
  }

  function openCreate() {
    setTitle('')
    // 当前筛在某项目时，默认归属该项目
    if (scope !== 'all' && scope !== 'unassigned') {
      const p = projects.find((x) => x.slug === scope)
      setCreateProjectId(p?.id ?? '')
    } else if (scope === 'unassigned') {
      setCreateProjectId('')
    } else {
      setCreateProjectId('')
    }
    setFormError(null)
    setCreateOpen(true)
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    setFormError(null)
    try {
      const { data } = await createDocument({
        title: title.trim(),
        project_id: createProjectId || null,
      })
      setCreateOpen(false)
      navigate(`/documents/${data.id}`)
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('docs.createFailed'),
            }),
      )
    } finally {
      setCreating(false)
    }
  }

  async function confirmArchive() {
    if (!archiving) return
    setArchiveBusy(true)
    setActionError(null)
    try {
      await archiveDocument(archiving.id)
      setBanner(t('docs.archived', { title: documentTitle(archiving) }))
      setArchiving(null)
      await docsQuery.reload()
    } catch (err) {
      setArchiving(null)
      setActionError(
        err instanceof ApiError
          ? err
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('docs.archiveFailed'),
            }),
      )
    } finally {
      setArchiveBusy(false)
    }
  }

  const docs = docsQuery.data ?? []
  const loading =
    projectsQuery.status === 'loading' ||
    (docsReady && docsQuery.status === 'loading' && !docsQuery.data)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('docs.title')}
        description={t('docs.desc')}
        actions={
          <Button variant="primary" onClick={openCreate}>
            {t('docs.new')}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[0.86rem] font-semibold text-muted-foreground">
          {t('docs.filter.label')}
        </span>
        <div
          className="flex flex-wrap gap-1 rounded-full border border-border bg-card p-0.5"
          role="tablist"
          aria-label={t('docs.filter.label')}
        >
          {(
            [
              { id: 'all' as const, label: t('docs.filter.all') },
              { id: 'unassigned' as const, label: t('docs.filter.unassigned') },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={scope === item.id}
              onClick={() => setScope(item.id)}
              className={cn(
                'cursor-pointer rounded-full px-3 py-1.5 text-[0.88rem] transition-colors',
                scope === item.id
                  ? 'bg-primary-soft font-semibold text-primary'
                  : 'text-muted-foreground hover:text-heading',
              )}
            >
              {item.label}
            </button>
          ))}
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={scope === p.slug}
              onClick={() => setScope(p.slug)}
              className={cn(
                'cursor-pointer rounded-full px-3 py-1.5 text-[0.88rem] transition-colors',
                scope === p.slug
                  ? 'bg-primary-soft font-semibold text-primary'
                  : 'text-muted-foreground hover:text-heading',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {banner ? (
        <Alert variant="success" onClose={() => setBanner(null)}>
          {banner}
        </Alert>
      ) : null}
      {actionError ? (
        <Alert variant="error" onClose={() => setActionError(null)}>
          {actionError.summary}
        </Alert>
      ) : null}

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
          title={t('docs.emptyTitle')}
          description={
            scope === 'unassigned'
              ? t('docs.emptyUnassigned')
              : scope === 'all'
                ? t('docs.emptyDesc')
                : t('docs.emptyProject')
          }
          action={
            <Button variant="primary" onClick={openCreate}>
              {t('docs.new')}
            </Button>
          }
        />
      ) : null}

      {!loading && docs.length > 0 ? (
        <ul className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
          {docs.map((doc) => {
            const project = doc.project_id ? projectById.get(doc.project_id) : null
            return (
              <li
                key={doc.id}
                className="flex items-stretch gap-2 border-b border-border last:border-b-0"
              >
                <Link
                  to={`/documents/${doc.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-inherit no-underline hover:bg-muted/50 hover:no-underline"
                >
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate font-medium text-heading">
                      {documentTitle(doc)}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-[0.82rem] text-muted-foreground">
                      {project ? (
                        <Badge variant="accent">{project.name}</Badge>
                      ) : (
                        <Badge variant="muted">{t('docs.unassigned')}</Badge>
                      )}
                      {doc.latest_revision.inserted_at ? (
                        <span>
                          {t('docs.updatedAt', {
                            time: formatDateTime(doc.latest_revision.inserted_at, locale),
                          })}
                        </span>
                      ) : null}
                    </span>
                  </div>
                </Link>
                <div className="flex items-center pr-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    title={t('docs.archive')}
                    aria-label={t('docs.archive')}
                    onClick={() => {
                      setActionError(null)
                      setArchiving(doc)
                    }}
                  >
                    <Archive className="size-4" />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      <Modal
        open={createOpen}
        title={t('docs.new')}
        onClose={() => !creating && setCreateOpen(false)}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)} disabled={creating}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={creating}
              onClick={(e) => {
                e.preventDefault()
                const formEl = document.getElementById(
                  'create-document-form',
                ) as HTMLFormElement | null
                formEl?.requestSubmit()
              }}
            >
              {t('common.create')}
            </Button>
          </>
        }
      >
        <form id="create-document-form" className="flex flex-col gap-3.5" onSubmit={onCreate}>
          {formError ? <Alert variant="error">{formError.summary}</Alert> : null}
          <Field label={t('docs.form.title')} error={formError?.fieldErrors.title}>
            <TextInput
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('docs.form.titlePlaceholder')}
              required
              autoFocus
            />
          </Field>
          <Field
            label={t('docs.form.project')}
            hint={t('docs.form.projectHint')}
            error={formError?.fieldErrors.project_id}
          >
            <Select
              value={createProjectId}
              onChange={(e) => setCreateProjectId(e.target.value)}
            >
              <option value="">{t('docs.form.noProject')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>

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

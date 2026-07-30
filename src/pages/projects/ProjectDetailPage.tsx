import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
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
import { listRepoCredentials } from '@/api/credentials'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { Field, Select, TextArea, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { useAsync } from '@/hooks/useAsync'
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

export function ProjectDetailPage() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const { t, locale } = useI18n()

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
  )

  const credentialsQuery = useAsync(
    async (signal) => (await listRepoCredentials(signal)).data,
    [],
  )

  const [editOpen, setEditOpen] = useState(false)
  const [editForm, setEditForm] = useState<ProjectUpdateInput>({})
  const [editError, setEditError] = useState<ApiError | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)

  const [repoOpen, setRepoOpen] = useState(false)
  const [editingRepo, setEditingRepo] = useState<ProjectRepo | null>(null)
  const [repoForm, setRepoForm] = useState<RepoForm>(emptyRepoForm)
  const [repoError, setRepoError] = useState<ApiError | null>(null)
  const [repoSubmitting, setRepoSubmitting] = useState(false)

  const [banner, setBanner] = useState<string | null>(null)
  const [actionError, setActionError] = useState<ApiError | null>(null)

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
      setBanner(t('project.updated'))
    } catch (err) {
      setEditError(asApiError(err, t('project.updateFailed')))
    } finally {
      setEditSubmitting(false)
    }
  }

  function onArchive() {
    if (!projectQuery.data) return
    setActionError(null)
    setArchiveOpen(true)
  }

  async function confirmArchive() {
    if (!projectQuery.data) return
    setArchiving(true)
    setActionError(null)
    try {
      await archiveProject(projectQuery.data.slug)
      setBanner(t('project.archived'))
      navigate('/projects')
    } catch (err) {
      setArchiveOpen(false)
      setActionError(asApiError(err, t('project.archiveFailed')))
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
        setBanner(t('project.repoUpdated'))
      } else {
        await createProjectRepo(projectQuery.data.slug, payload)
        setBanner(t('project.repoAdded'))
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
    setActionError(null)
    setDeletingRepo(repo)
  }

  async function confirmDeleteRepo() {
    if (!projectQuery.data || !deletingRepo) return
    setRepoDeleting(true)
    setActionError(null)
    try {
      await deleteProjectRepo(projectQuery.data.slug, deletingRepo.id)
      setDeletingRepo(null)
      setBanner(t('project.repoDeleted'))
      await projectQuery.reload()
    } catch (err) {
      setDeletingRepo(null)
      setActionError(asApiError(err, t('common.deleteFailed')))
    } finally {
      setRepoDeleting(false)
    }
  }

  if (projectQuery.status === 'loading' && !projectQuery.data) {
    return (
      <div className="page">
        <Spinner />
      </div>
    )
  }

  if (projectQuery.error && !projectQuery.data) {
    return (
      <div className="page">
        <Alert variant="error" title={t('project.loadFailed')}>
          {projectQuery.error.summary}
          <div style={{ marginTop: 8 }}>
            <Button size="sm" onClick={() => void projectQuery.reload()}>
              {t('common.retry')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('/projects')}>
              {t('common.backToList')}
            </Button>
          </div>
        </Alert>
      </div>
    )
  }

  const project = projectQuery.data
  if (!project) return null

  return (
    <div className="page">
      <PageHeader
        crumbs={
          <>
            <Link to="/projects">{t('projects.title')}</Link>
            <span>/</span>
            <span>{project.name}</span>
          </>
        }
        title={project.name}
        description={
          <>
            <code className="slug">{project.slug}</code>
            <span className={`badge badge-${project.status}`} style={{ marginLeft: 8 }}>
              {project.status === 'active' ? t('status.active') : t('status.archived')}
            </span>
          </>
        }
        actions={
          <>
            <Button onClick={openEdit}>{t('common.edit')}</Button>
            {project.status === 'active' ? (
              <Button variant="danger" onClick={onArchive}>
                {t('project.archive')}
              </Button>
            ) : null}
          </>
        }
      />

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

      <section className="panel">
        <h2 className="panel-title">{t('project.overview')}</h2>
        <p className="prose">{project.description || t('common.noDescription')}</p>
        <dl className="meta-grid">
          <div>
            <dt>{t('project.createdAt')}</dt>
            <dd>{formatDateTime(project.inserted_at, locale)}</dd>
          </div>
          <div>
            <dt>{t('project.updatedAt')}</dt>
            <dd>{formatDateTime(project.updated_at, locale)}</dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">{t('project.repos')}</h2>
          {project.status === 'active' ? (
            <Button size="sm" variant="primary" onClick={openCreateRepo}>
              {t('project.addRepo')}
            </Button>
          ) : null}
        </div>
        <p className="panel-hint">{t('project.reposHint')}</p>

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
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('project.repoColName')}</th>
                  <th>{t('project.repoColUrl')}</th>
                  <th>{t('project.repoColBranch')}</th>
                  <th>{t('project.repoColCredential')}</th>
                  <th>{t('project.repoColSync')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {project.repos.map((repo) => (
                  <tr key={repo.id}>
                    <td>
                      <strong>{repo.name}</strong>
                    </td>
                    <td className="mono truncate" title={repo.git_url}>
                      {repo.git_url}
                    </td>
                    <td>
                      <code>{repo.branch}</code>
                    </td>
                    <td>{credentialLabel(repo.credential_id, credentials)}</td>
                    <td>
                      {repo.last_sync_error ? (
                        <span className="text-danger" title={repo.last_sync_error}>
                          {t('project.syncFailed')}
                        </span>
                      ) : (
                        formatDateTime(repo.last_synced_at, locale)
                      )}
                    </td>
                    <td className="row-actions">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel panel-muted">
        <h2 className="panel-title">{t('project.futureTitle')}</h2>
        <p className="panel-hint">{t('project.futureDesc')}</p>
      </section>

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
        <form id="edit-project-form" className="form-stack" onSubmit={submitEdit}>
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
        <form id="repo-form" className="form-stack" onSubmit={submitRepo}>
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
              onChange={(e) =>
                setRepoForm((p) => ({ ...p, credential_id: e.target.value }))
              }
            >
              <option value="">{t('project.noCredential')}</option>
              {credentials.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.username})
                </option>
              ))}
            </Select>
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

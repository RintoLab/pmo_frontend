import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, FolderGit2, Settings } from 'lucide-react'
import { listRepoCredentials } from '@/api/credentials'
import { ApiError } from '@/api/errors'
import { archiveProject, updateProject } from '@/api/projects'
import {
  createProjectRepo,
  deleteProjectRepo,
  updateProjectRepo,
} from '@/api/repos'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type {
  Project,
  ProjectRepo,
  ProjectRepoCreateInput,
  ProjectUpdateInput,
  RepoCredential,
} from '@/types/api'

type SettingsSection = 'general' | 'repositories'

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

export function ProjectSettingsTab({
  project,
  onProjectReload,
}: {
  project: Project
  onProjectReload: () => Promise<void>
}) {
  const navigate = useNavigate()
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [activeSection, setActiveSection] = useState<SettingsSection>('general')

  const credentialsQuery = useAsync(
    async (signal) => (await listRepoCredentials(signal)).data,
    [],
  )
  const credentials = useMemo(
    () => credentialsQuery.data ?? [],
    [credentialsQuery.data],
  )

  const [detailsForm, setDetailsForm] = useState<ProjectUpdateInput>({
    name: project.name,
    description: project.description,
  })
  const [detailsError, setDetailsError] = useState<ApiError | null>(null)
  const [detailsSubmitting, setDetailsSubmitting] = useState(false)

  const [repoOpen, setRepoOpen] = useState(false)
  const [editingRepo, setEditingRepo] = useState<ProjectRepo | null>(null)
  const [repoForm, setRepoForm] = useState<RepoForm>(emptyRepoForm)
  const [repoError, setRepoError] = useState<ApiError | null>(null)
  const [repoSubmitting, setRepoSubmitting] = useState(false)
  const [deletingRepo, setDeletingRepo] = useState<ProjectRepo | null>(null)
  const [repoDeleting, setRepoDeleting] = useState(false)

  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)

  useEffect(() => {
    setDetailsForm({
      name: project.name,
      description: project.description,
    })
    setDetailsError(null)
  }, [project.id, project.name, project.description])

  const detailsChanged =
    detailsForm.name !== project.name ||
    detailsForm.description !== project.description

  async function submitDetails(event: React.FormEvent) {
    event.preventDefault()
    setDetailsSubmitting(true)
    setDetailsError(null)

    try {
      await updateProject(project.slug, {
        name: detailsForm.name?.trim(),
        description: detailsForm.description?.trim(),
      })
      await onProjectReload()
      flash.success(t('project.updated'))
    } catch (error) {
      setDetailsError(asApiError(error, t('project.updateFailed')))
    } finally {
      setDetailsSubmitting(false)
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

  async function submitRepo(event: React.FormEvent) {
    event.preventDefault()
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
        await updateProjectRepo(project.slug, editingRepo.id, payload)
        flash.success(t('project.repoUpdated'))
      } else {
        await createProjectRepo(project.slug, payload)
        flash.success(t('project.repoAdded'))
      }
      setRepoOpen(false)
      await onProjectReload()
    } catch (error) {
      setRepoError(asApiError(error, t('project.repoSaveFailed')))
    } finally {
      setRepoSubmitting(false)
    }
  }

  async function confirmDeleteRepo() {
    if (!deletingRepo) return
    setRepoDeleting(true)
    try {
      await deleteProjectRepo(project.slug, deletingRepo.id)
      setDeletingRepo(null)
      flash.success(t('project.repoDeleted'))
      await onProjectReload()
    } catch (error) {
      setDeletingRepo(null)
      flash.error(asApiError(error, t('common.deleteFailed')).summary)
    } finally {
      setRepoDeleting(false)
    }
  }

  async function confirmArchive() {
    setArchiving(true)
    try {
      await archiveProject(project.slug)
      flash.success(t('project.archived'))
      navigate('/')
    } catch (error) {
      setArchiveOpen(false)
      flash.error(asApiError(error, t('project.archiveFailed')).summary)
    } finally {
      setArchiving(false)
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-5 py-1 md:grid-cols-[220px_minmax(0,1fr)] md:gap-9">
      <aside>
        <h2 className="px-2.5 pb-3 text-[1.1rem]">{t('project.settings.title')}</h2>
        <nav
          className="flex flex-row flex-wrap gap-1.5 md:flex-col md:gap-0.5"
          aria-label={t('project.settings.navAria')}
        >
          <SettingsNavItem
            active={activeSection === 'general'}
            icon={<Settings />}
            label={t('project.settings.general')}
            onClick={() => setActiveSection('general')}
          />
          <SettingsNavItem
            active={activeSection === 'repositories'}
            icon={<FolderGit2 />}
            label={t('project.repos')}
            onClick={() => setActiveSection('repositories')}
          />
        </nav>
      </aside>

      <div className="min-w-0">
        {activeSection === 'general' ? (
          <div className="flex flex-col gap-8">
            <section aria-labelledby="project-settings-general-heading">
              <div className="border-b border-border pb-3">
                <h2 id="project-settings-general-heading" className="text-[1.25rem]">
                  {t('project.settings.general')}
                </h2>
                <p className="mt-1 text-[0.9rem] text-muted-foreground">
                  {t('project.settings.generalDesc')}
                </p>
              </div>

              <form className="flex max-w-2xl flex-col gap-4 pt-5" onSubmit={submitDetails}>
                {detailsError ? <Alert variant="error">{detailsError.summary}</Alert> : null}
                <Field
                  label={t('projects.form.name')}
                  error={detailsError?.fieldErrors.name}
                >
                  <TextInput
                    value={detailsForm.name ?? ''}
                    onChange={(event) =>
                      setDetailsForm((previous) => ({
                        ...previous,
                        name: event.target.value,
                      }))
                    }
                    required
                  />
                </Field>
                <Field
                  label={t('projects.form.description')}
                  hint={t('projects.form.descriptionHint')}
                  error={detailsError?.fieldErrors.description}
                >
                  <TextArea
                    value={detailsForm.description ?? ''}
                    onChange={(event) =>
                      setDetailsForm((previous) => ({
                        ...previous,
                        description: event.target.value,
                      }))
                    }
                    rows={4}
                    required
                  />
                </Field>
                <div>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={detailsSubmitting}
                    disabled={!detailsForm.name?.trim() || !detailsChanged}
                  >
                    {t('project.settings.saveChanges')}
                  </Button>
                </div>
              </form>
            </section>

            {project.status === 'active' ? (
              <section aria-labelledby="project-settings-danger-heading">
                <h2
                  id="project-settings-danger-heading"
                  className="mb-3 text-[1.15rem] text-destructive"
                >
                  {t('project.settings.dangerZone')}
                </h2>
                <div className="rounded-lg border border-destructive/45 bg-card">
                  <div className="flex flex-col items-start justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="font-sans text-[0.95rem] font-semibold tracking-normal">
                        {t('project.settings.archiveTitle')}
                      </h3>
                      <p className="mt-1 max-w-2xl text-[0.86rem] text-muted-foreground">
                        {t('project.settings.archiveDesc')}
                      </p>
                    </div>
                    <Button
                      className="shrink-0"
                      variant="danger"
                      onClick={() => setArchiveOpen(true)}
                    >
                      <Archive />
                      {t('project.archive')}
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        ) : (
          <section aria-labelledby="project-settings-repositories-heading">
            <div className="flex flex-col items-start justify-between gap-3 border-b border-border pb-3 sm:flex-row sm:items-end">
              <div>
                <h2 id="project-settings-repositories-heading" className="text-[1.25rem]">
                  {t('project.repos')}
                </h2>
                <p className="mt-1 max-w-3xl text-[0.9rem] text-muted-foreground">
                  {t('project.reposHint')}
                </p>
              </div>
              {project.status === 'active' ? (
                <Button className="shrink-0" variant="primary" onClick={openCreateRepo}>
                  {t('project.addRepo')}
                </Button>
              ) : null}
            </div>

            {credentialsQuery.error ? (
              <Alert
                className="mt-4"
                variant="error"
                title={t('project.credentialsLoadFailed')}
              >
                {credentialsQuery.error.summary}
                <div className="mt-2">
                  <Button size="sm" onClick={() => void credentialsQuery.reload()}>
                    {t('common.retry')}
                  </Button>
                </div>
              </Alert>
            ) : null}

            <div className="mt-5 overflow-hidden rounded-lg border border-border bg-card shadow-card">
              {project.repos.length === 0 ? (
                <div className="p-5">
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
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/45">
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
                        <TableCell>
                          {credentialLabel(repo.credential_id, credentials)}
                        </TableCell>
                        <TableCell>
                          {repo.last_sync_error ? (
                            <span
                              className="font-semibold text-destructive"
                              title={repo.last_sync_error}
                            >
                              {t('project.syncFailed')}
                            </span>
                          ) : (
                            formatDateTime(repo.last_synced_at, locale)
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex justify-end gap-0.5">
                            <Button size="sm" variant="ghost" onClick={() => openEditRepo(repo)}>
                              {t('common.edit')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeletingRepo(repo)}
                            >
                              {t('common.delete')}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </section>
        )}
      </div>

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
                (document.getElementById('project-repo-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form
          id="project-repo-form"
          className="flex flex-col gap-3.5"
          onSubmit={submitRepo}
        >
          {repoError ? <Alert variant="error">{repoError.summary}</Alert> : null}
          <Field
            label={t('project.repoColName')}
            hint={t('project.repoNameHint')}
            error={repoError?.fieldErrors.name}
          >
            <TextInput
              value={repoForm.name}
              onChange={(event) =>
                setRepoForm((previous) => ({ ...previous, name: event.target.value }))
              }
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
              onChange={(event) =>
                setRepoForm((previous) => ({
                  ...previous,
                  git_url: event.target.value,
                }))
              }
              placeholder="https://github.com/org/repo.git"
              required
            />
          </Field>
          <Field
            label={t('project.repoColBranch')}
            error={repoError?.fieldErrors.branch}
          >
            <TextInput
              value={repoForm.branch}
              onChange={(event) =>
                setRepoForm((previous) => ({ ...previous, branch: event.target.value }))
              }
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
                setRepoForm((previous) => ({ ...previous, credential_id }))
              }
              options={[
                { value: '', label: t('project.noCredential') },
                ...credentials.map((credential) => ({
                  value: credential.id,
                  label: `${credential.name} (${credential.username})`,
                })),
              ]}
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}

function SettingsNavItem({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex cursor-pointer items-center gap-2.5 rounded-md py-[7px] pr-2.5 pl-3 text-left text-[0.92rem] text-foreground transition-colors hover:bg-accent max-md:w-auto md:w-full [&_svg]:size-4 [&_svg]:text-muted-foreground',
        active &&
          'bg-muted font-semibold text-heading [&_svg]:text-primary max-md:before:hidden before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-primary',
      )}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function credentialLabel(
  credentialId: string | null,
  credentials: RepoCredential[],
): string {
  if (!credentialId) return '—'
  const found = credentials.find((credential) => credential.id === credentialId)
  return found ? found.name : credentialId.slice(0, 8) + '…'
}

function asApiError(error: unknown, fallback: string): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError({ status: 0, code: 'unknown', message: fallback })
}

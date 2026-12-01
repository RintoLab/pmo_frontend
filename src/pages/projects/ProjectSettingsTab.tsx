import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Archive,
  FolderGit2,
  Pencil,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react'
import { listRepoCredentials } from '@/api/credentials'
import { ApiError } from '@/api/errors'
import { lookupJob } from '@/api/jobs'
import { archiveProject, updateProject } from '@/api/projects'
import {
  createProjectRepo,
  deleteProjectRepo,
  getProjectRepo,
  syncProjectRepo,
  updateProjectRepo,
} from '@/api/repos'
import { RepoSyncStatus } from '@/components/projects/RepoSyncStatus'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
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
import {
  REPO_SYNC_POLL_INTERVAL_MS,
  REPO_SYNC_TIMEOUT_MS,
  isValidRepoName,
  repoSyncSnapshotChanged,
  suggestedRepoNameFromGitUrl,
} from '@/lib/repoSync'
import type {
  Project,
  ProjectRepo,
  ProjectRepoCreateInput,
  ProjectUpdateInput,
  RepoCredential,
} from '@/types/api'
import type { Job } from '@/types/jobs'

type SettingsSection = 'general' | 'repositories'

type RepoForm = {
  name: string
  git_url: string
  credential_id: string
}

const emptyRepoForm: RepoForm = {
  name: '',
  git_url: '',
  credential_id: '',
}

function waitForRepoPoll(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()

  return new Promise((resolve) => {
    const timer = window.setTimeout(finish, ms)

    function finish() {
      signal.removeEventListener('abort', finish)
      window.clearTimeout(timer)
      resolve()
    }

    signal.addEventListener('abort', finish, { once: true })
  })
}

function repoConnectionChanged(
  before: ProjectRepo,
  after: ProjectRepoCreateInput,
): boolean {
  return (
    before.git_url !== after.git_url ||
    before.credential_id !== (after.credential_id ?? null)
  )
}

export function ProjectSettingsTab({
  project,
  onProjectReload,
}: {
  project: Project
  onProjectReload: () => Promise<void>
}) {
  const navigate = useNavigate()
  const { t } = useI18n()
  const flash = useFlash()
  const [activeSection, setActiveSection] = useState<SettingsSection>('general')
  const workbench = useContext(WorkbenchContext)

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
  const [repoNameTouched, setRepoNameTouched] = useState(false)
  const [repoError, setRepoError] = useState<ApiError | null>(null)
  const [repoSubmitting, setRepoSubmitting] = useState(false)
  const [repoOverrides, setRepoOverrides] = useState<Record<string, ProjectRepo>>({})
  const [syncingRepoIds, setSyncingRepoIds] = useState<Set<string>>(() => new Set())
  const [workspaceSyncConfigured, setWorkspaceSyncConfigured] = useState<boolean | null>(null)
  const repoSyncControllers = useRef(new Map<string, AbortController>()).current
  const repoSaveControllers = useRef(new Set<AbortController>()).current
  const activeProjectSlugRef = useRef(project.slug)
  activeProjectSlugRef.current = project.slug

  const [deletingRepo, setDeletingRepo] = useState<ProjectRepo | null>(null)
  const [repoDeleting, setRepoDeleting] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)

  const repos = useMemo(() => {
    const ids = new Set(project.repos.map((repo) => repo.id))
    const merged = project.repos.map((repo) => repoOverrides[repo.id] ?? repo)

    for (const repo of Object.values(repoOverrides)) {
      if (!ids.has(repo.id)) merged.push(repo)
    }
    return merged
  }, [project.repos, repoOverrides])

  useEffect(() => {
    setRepoOverrides({})
    setSyncingRepoIds(new Set())
    setWorkspaceSyncConfigured(null)
    setRepoSubmitting(false)
    setRepoOpen(false)

    return () => {
      for (const controller of repoSyncControllers.values()) controller.abort()
      for (const controller of repoSaveControllers) controller.abort()
      repoSyncControllers.clear()
      repoSaveControllers.clear()
    }
  }, [project.slug, repoSaveControllers, repoSyncControllers])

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

  function updateRepoView(repo: ProjectRepo) {
    setRepoOverrides((current) => ({ ...current, [repo.id]: repo }))
  }

  function removeRepoOverride(repoId: string) {
    setRepoOverrides((current) => {
      if (!(repoId in current)) return current
      const next = { ...current }
      delete next[repoId]
      return next
    })
  }

  function setRepoSyncing(repoId: string, syncing: boolean) {
    setSyncingRepoIds((current) => {
      const next = new Set(current)
      if (syncing) next.add(repoId)
      else next.delete(repoId)
      return next
    })
  }

  function beginRepoSync(repoId: string): AbortController {
    repoSyncControllers.get(repoId)?.abort()
    const controller = new AbortController()
    repoSyncControllers.set(repoId, controller)
    setRepoSyncing(repoId, true)
    return controller
  }

  function finishRepoSync(repoId: string, controller: AbortController) {
    if (repoSyncControllers.get(repoId) !== controller) return
    repoSyncControllers.delete(repoId)
    setRepoSyncing(repoId, false)
  }

  async function pollRepoSync(
    projectSlug: string,
    repo: ProjectRepo,
    job: Job,
    controller: AbortController,
  ): Promise<ProjectRepo | null> {
    const pollController = new AbortController()
    let timedOut = false
    const abortFromParent = () => pollController.abort()
    const timeout = window.setTimeout(() => {
      timedOut = true
      pollController.abort()
    }, REPO_SYNC_TIMEOUT_MS)
    controller.signal.addEventListener('abort', abortFromParent, { once: true })

    async function fetchFinalRepo(): Promise<ProjectRepo | null> {
      const response = await getProjectRepo(projectSlug, repo.id, pollController.signal)
      if (activeProjectSlugRef.current !== projectSlug) return null
      updateRepoView(response.data)
      return response.data
    }

    try {
      if (job.status !== 'running') return await fetchFinalRepo()

      while (!pollController.signal.aborted) {
        await waitForRepoPoll(REPO_SYNC_POLL_INTERVAL_MS, pollController.signal)
        if (pollController.signal.aborted) break

        const [repoResponse, jobResponse] = await Promise.all([
          getProjectRepo(projectSlug, repo.id, pollController.signal),
          lookupJob(job.id, pollController.signal),
        ])
        const latestRepo = repoResponse.data
        if (activeProjectSlugRef.current !== projectSlug) return null
        updateRepoView(latestRepo)

        if (repoSyncSnapshotChanged(repo, latestRepo)) return latestRepo
        if (jobResponse === null || jobResponse.status !== 'running') {
          return await fetchFinalRepo()
        }
      }

      if (timedOut) flash.warning(t('project.repoSync.timeout'))
      return null
    } catch (error) {
      if (timedOut) {
        flash.warning(t('project.repoSync.timeout'))
        return null
      }
      if (controller.signal.aborted) return null
      throw error
    } finally {
      window.clearTimeout(timeout)
      pollController.abort()
      controller.signal.removeEventListener('abort', abortFromParent)
    }
  }

  function announceRepoSyncResult(repo: ProjectRepo) {
    if (repo.last_sync_error) {
      if (repo.last_synced_at) flash.warning(t('project.repoSync.failedNotice'))
      else flash.error(t('project.repoSync.unavailableNotice'))
      return
    }
    if (repo.last_synced_at) {
      flash.success(t('project.repoSync.succeeded'))
      return
    }
    flash.info(t('project.repoSync.finishedUnknown'))
  }

  async function startRepoSync(repo: ProjectRepo, projectSlug = project.slug) {
    if (
      workspaceSyncConfigured === false ||
      activeProjectSlugRef.current !== projectSlug
    ) {
      return
    }

    const controller = beginRepoSync(repo.id)
    try {
      const { data: job } = await syncProjectRepo(
        projectSlug,
        repo.id,
        controller.signal,
      )
      if (
        controller.signal.aborted ||
        activeProjectSlugRef.current !== projectSlug
      ) {
        return
      }
      setWorkspaceSyncConfigured(true)

      const syncedRepo = await pollRepoSync(projectSlug, repo, job, controller)
      if (
        syncedRepo &&
        !controller.signal.aborted &&
        activeProjectSlugRef.current === projectSlug
      ) {
        announceRepoSyncResult(syncedRepo)
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        activeProjectSlugRef.current !== projectSlug
      ) {
        return
      }
      const apiError = asApiError(error, t('project.repoSync.startFailed'))
      if (apiError.status === 503 && apiError.code === 'workspace_not_configured') {
        setWorkspaceSyncConfigured(false)
        flash.info(t('project.repoSync.notConfiguredDesc'))
      } else {
        flash.error(apiError.summary)
      }
    } finally {
      finishRepoSync(repo.id, controller)
    }
  }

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
    setRepoNameTouched(false)
    setRepoError(null)
    setRepoOpen(true)
  }

  function openEditRepo(repo: ProjectRepo) {
    setEditingRepo(repo)
    setRepoForm({
      name: repo.name,
      git_url: repo.git_url,
      credential_id: repo.credential_id ?? '',
    })
    setRepoNameTouched(repo.name !== suggestedRepoNameFromGitUrl(repo.git_url))
    setRepoError(null)
    setRepoOpen(true)
  }

  function onRepoGitUrlChange(git_url: string) {
    setRepoForm((current) => ({
      ...current,
      git_url,
      name: repoNameTouched ? current.name : suggestedRepoNameFromGitUrl(git_url),
    }))
  }

  function onRepoNameChange(name: string) {
    setRepoNameTouched(name.trim() !== '')
    setRepoForm((current) => ({ ...current, name }))
  }

  async function submitRepo(event: React.FormEvent) {
    event.preventDefault()
    setRepoError(null)

    const git_url = repoForm.git_url.trim()
    const name = repoForm.name.trim() || suggestedRepoNameFromGitUrl(git_url)
    if (!isValidRepoName(name)) {
      setRepoError(
        new ApiError({
          status: 422,
          code: 'validation_error',
          message: t('project.repoSaveFailed'),
          fieldErrors: { name: [t('project.repoNameInvalid')] },
        }),
      )
      return
    }

    setRepoSubmitting(true)
    const projectSlug = project.slug
    const saveController = new AbortController()
    repoSaveControllers.add(saveController)
    const payload: ProjectRepoCreateInput = {
      name,
      git_url,
      credential_id: repoForm.credential_id || null,
    }

    try {
      if (editingRepo) {
        const shouldSync = repoConnectionChanged(editingRepo, payload)
        const { data: savedRepo } = await updateProjectRepo(
          projectSlug,
          editingRepo.id,
          payload,
          saveController.signal,
        )
        if (
          saveController.signal.aborted ||
          activeProjectSlugRef.current !== projectSlug
        ) {
          return
        }
        updateRepoView(savedRepo)
        setRepoOpen(false)
        flash.success(t('project.repoUpdated'))
        if (shouldSync) void startRepoSync(savedRepo, projectSlug)
      } else {
        const { data: createdRepo } = await createProjectRepo(
          projectSlug,
          payload,
          saveController.signal,
        )
        if (
          saveController.signal.aborted ||
          activeProjectSlugRef.current !== projectSlug
        ) {
          return
        }
        updateRepoView(createdRepo)
        setRepoOpen(false)
        flash.success(t('project.repoAdded'))
        void startRepoSync(createdRepo, projectSlug)
      }
    } catch (error) {
      if (
        saveController.signal.aborted ||
        activeProjectSlugRef.current !== projectSlug
      ) {
        return
      }
      setRepoError(asApiError(error, t('project.repoSaveFailed')))
    } finally {
      if (repoSaveControllers.delete(saveController)) {
        setRepoSubmitting(false)
      }
    }
  }

  async function confirmDeleteRepo() {
    if (!deletingRepo) return
    setRepoDeleting(true)
    try {
      await deleteProjectRepo(project.slug, deletingRepo.id)
      repoSyncControllers.get(deletingRepo.id)?.abort()
      removeRepoOverride(deletingRepo.id)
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

  function selectSection(section: SettingsSection) {
    setActiveSection(section)
    workbench?.dismissMobilePanel()
  }

  return (
    <div className="min-w-0 py-1">
      {workbench && <WorkbenchLocation title={t('project.settings.title')} depth={2} ancestors={[
        { label: t('nav.projects'), onSelect: workbench.openProjectPicker },
        { label: project.name, to: `/projects/${project.slug}` },
        { label: t('project.settings.title'), onSelect: () => selectSection('general') },
      ]} current={t(activeSection === 'general' ? 'project.settings.general' : 'project.repos')} />}
      <WorkbenchPanel>
        <nav className="flex flex-col gap-0.5 p-2" aria-label={t('project.settings.navAria')}>
          <SettingsNavItem
            active={activeSection === 'general'}
            icon={<Settings aria-hidden />}
            label={t('project.settings.general')}
            onClick={() => selectSection('general')}
          />
          <SettingsNavItem
            active={activeSection === 'repositories'}
            icon={<FolderGit2 aria-hidden />}
            label={t('project.repos')}
            onClick={() => selectSection('repositories')}
          />
        </nav>
      </WorkbenchPanel>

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

            {workspaceSyncConfigured === false ? (
              <Alert
                className="mt-4"
                variant="info"
                title={t('project.repoSync.notConfiguredTitle')}
              >
                {t('project.repoSync.notConfiguredDesc')}
              </Alert>
            ) : null}

            <div className="mt-5 overflow-hidden rounded-lg border border-border bg-card shadow-card">
              {repos.length === 0 ? (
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
                <Table className="min-w-[680px] table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/45">
                      <TableHead>{t('project.repoColName')}</TableHead>
                      {workspaceSyncConfigured !== false ? (
                        <TableHead className="w-[240px]">
                          {t('project.repoColSync')}
                        </TableHead>
                      ) : null}
                      <TableHead className="w-[300px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {repos.map((repo) => (
                      <TableRow key={repo.id}>
                        <TableCell className="min-w-0">
                          <RepoDetailsPopover
                            repo={repo}
                            credentials={credentials}
                          />
                        </TableCell>
                        {workspaceSyncConfigured !== false ? (
                          <TableCell>
                            <RepoSyncStatus
                              repo={repo}
                              syncing={syncingRepoIds.has(repo.id)}
                            />
                          </TableCell>
                        ) : null}
                        <TableCell className="whitespace-nowrap">
                          <div className="flex justify-end gap-2">
                            {project.status === 'active' &&
                            workspaceSyncConfigured !== false &&
                            !syncingRepoIds.has(repo.id) ? (
                              <Button
                                size="sm"
                                onClick={() => void startRepoSync(repo)}
                              >
                                <RefreshCw className="size-3.5" />
                                {t('project.repoSync.retry')}
                              </Button>
                            ) : null}
                            <Button size="sm" onClick={() => openEditRepo(repo)}>
                              <Pencil className="size-3.5" />
                              {t('common.edit')}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setDeletingRepo(repo)}
                            >
                              <Trash2 className="size-3.5" />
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
            label={t('project.repoColUrl')}
            hint={t('project.repoUrlHint')}
            error={repoError?.fieldErrors.git_url}
          >
            <TextInput
              value={repoForm.git_url}
              onChange={(event) => onRepoGitUrlChange(event.target.value)}
              placeholder="https://github.com/org/repo.git"
              required
            />
          </Field>
          <Field
            label={t('project.repoColName')}
            hint={t('project.repoNameHint')}
            error={
              repoError?.fieldErrors.name ??
              (repoForm.name && !isValidRepoName(repoForm.name.trim())
                ? t('project.repoNameInvalid')
                : undefined)
            }
          >
            <TextInput
              value={repoForm.name}
              onChange={(event) => onRepoNameChange(event.target.value)}
              placeholder={suggestedRepoNameFromGitUrl(repoForm.git_url) || 'backend'}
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
      className="workbench-filter"
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function RepoDetailsPopover({
  repo,
  credentials,
}: {
  repo: ProjectRepo
  credentials: RepoCredential[]
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  function showDetails() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setOpen(true)
  }

  function hideDetails() {
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false)
      closeTimerRef.current = null
    }, 100)
  }

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="block max-w-full cursor-help truncate rounded-sm text-left font-semibold text-heading underline decoration-border decoration-dotted underline-offset-4 outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40"
          onPointerEnter={showDetails}
          onPointerLeave={hideDetails}
          onFocus={showDetails}
          onBlur={hideDetails}
        >
          {repo.name}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(28rem,calc(100vw-2rem))] max-w-none"
        align="start"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={showDetails}
        onPointerLeave={hideDetails}
      >
        <dl className="space-y-3">
          <div>
            <dt className="mb-1 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
              {t('project.repoColUrl')}
            </dt>
            <dd className="break-all font-mono text-[0.8rem] text-foreground">
              {repo.git_url}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
              {t('project.repoColCredential')}
            </dt>
            <dd className="text-foreground">
              {credentialLabel(repo.credential_id, credentials)}
            </dd>
          </div>
        </dl>
      </PopoverContent>
    </Popover>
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

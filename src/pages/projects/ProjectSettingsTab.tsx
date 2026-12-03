import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { archiveProject, updateProject } from '@/api/projects'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import type { Project, ProjectUpdateInput } from '@/types/api'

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

  const [detailsForm, setDetailsForm] = useState<ProjectUpdateInput>({
    name: project.name,
    description: project.description,
  })
  const [detailsError, setDetailsError] = useState<ApiError | null>(null)
  const [detailsSubmitting, setDetailsSubmitting] = useState(false)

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
      const problem = asApiError(error, t('project.updateFailed'))
      if (problem.isValidation || Object.keys(problem.fieldErrors).length > 0) setDetailsError(problem)
      else flash.error(problem.summary)
    } finally {
      setDetailsSubmitting(false)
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
    <div className="min-w-0 py-1">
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

    </div>
  )
}

function asApiError(error: unknown, fallback: string): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError({ status: 0, code: 'unknown', message: fallback })
}

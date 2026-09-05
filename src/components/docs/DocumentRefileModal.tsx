import { useEffect, useMemo, useState } from 'react'
import { refileDocument } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import type { ProjectSummary } from '@/types/api'
import type { Document, DocumentDetail } from '@/types/docs'
import { documentTitle } from '@/types/docs'

export function DocumentRefileModal({
  open,
  sourceDocument,
  projects,
  onClose,
  onRefiled,
}: {
  open: boolean
  sourceDocument: Document | null
  projects: ProjectSummary[]
  onClose: () => void
  onRefiled: (document: DocumentDetail, project: ProjectSummary) => void
}) {
  const { t } = useI18n()
  const [projectId, setProjectId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  )
  const selectedDocument =
    sourceDocument?.status === 'applied' ? null : sourceDocument
  const targetProjects = selectedDocument
    ? projects.filter((project) => project.id !== selectedDocument.project_id)
    : []

  useEffect(() => {
    if (!open) return
    setProjectId('')
    setError(null)
  }, [open, sourceDocument?.id])

  function reset() {
    setProjectId('')
    setError(null)
  }

  function close() {
    if (submitting) return
    reset()
    onClose()
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedDocument || !projectId) return

    const targetProject = projects.find((project) => project.id === projectId)
    if (!targetProject) return

    setSubmitting(true)
    setError(null)
    try {
      const { data } = await refileDocument(selectedDocument.id, projectId)
      reset()
      onRefiled(data, targetProject)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('docs.refile.failed'),
            }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      title={t('docs.refile.title')}
      onClose={close}
      footer={
        <>
          <Button onClick={close} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!selectedDocument || !projectId}
            onClick={() => {
              const form = document.getElementById(
                'refile-document-form',
              ) as HTMLFormElement | null
              form?.requestSubmit()
            }}
          >
            {t('docs.refile.submit')}
          </Button>
        </>
      }
    >
      <form
        id="refile-document-form"
        className="flex flex-col gap-3.5"
        onSubmit={(event) => void submit(event)}
      >
        <Alert variant="warning" title={t('docs.refile.noticeTitle')}>
          {t('docs.refile.notice')}
        </Alert>

        {error ? <Alert variant="error">{error.summary}</Alert> : null}

        {!selectedDocument ? (
          <Alert variant="info">{t('docs.refile.noEligibleDocuments')}</Alert>
        ) : (
          <>
            <Field label={t('docs.refile.document')}>
              <div className="flex flex-col gap-0.5 rounded-md border border-input bg-muted/30 px-3 py-2.5">
                <strong className="text-[0.9rem] text-heading">
                  {documentTitle(selectedDocument)}
                </strong>
                <span className="text-[0.8rem] text-muted-foreground">
                  {t('docs.refile.currentProject', {
                    project: selectedDocument.project_id
                      ? projectById.get(selectedDocument.project_id)?.name ??
                        t('docs.refile.unknownProject')
                      : t('docs.unassigned'),
                  })}
                </span>
              </div>
            </Field>

            <Field
              label={t('docs.refile.targetProject')}
              hint={
                selectedDocument && targetProjects.length === 0
                  ? t('docs.refile.noTargetProjects')
                  : undefined
              }
              error={error?.fieldErrors.project_id}
            >
              <Select
                value={projectId}
                placeholder={t('docs.refile.targetPlaceholder')}
                aria-label={t('docs.refile.targetProject')}
                disabled={!selectedDocument || targetProjects.length === 0}
                options={targetProjects.map((project) => ({
                  value: project.id,
                  label: project.name,
                }))}
                onValueChange={(nextProjectId) => {
                  setProjectId(nextProjectId)
                  setError(null)
                }}
              />
            </Field>
          </>
        )}
      </form>
    </Modal>
  )
}

import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { getProject } from '@/api/projects'
import { archiveRequirement, getRequirement, updateRequirement } from '@/api/requirements'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { RequirementForm } from './RequirementForm'
import { RequirementStatusBadge } from './RequirementStatusBadge'

export function RequirementPage() {
  const { slug = '', requirementId = '' } = useParams()
  return <RequirementDetail key={`${slug}/${requirementId}`} slug={slug} id={requirementId} />
}

function RequirementDetail({ slug, id }: { slug: string; id: string }) {
  const { t } = useI18n()
  const query = useAsync(async (signal) => {
    const [project, requirement] = await Promise.all([getProject(slug, signal), getRequirement(slug, id, signal)])
    return { project: project.data, requirement: requirement.data }
  }, [slug, id])
  const [editing, setEditing] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const backPath = `/projects/${encodeURIComponent(slug)}?tab=requirements`

  async function archive() {
    setArchiving(true)
    setActionError(null)
    try {
      await archiveRequirement(slug, id)
      await query.reload()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('requirements.archiveFailed'))
    } finally {
      setArchiving(false)
      setConfirmArchive(false)
    }
  }

  const errorPanel = query.error ? <Alert variant="error" title={t('common.loadFailed')}>
    {query.error.summary}
    <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
  </Alert> : null

  if (!query.data) return <div className="flex flex-col gap-4">
    <Link to={backPath}>{t('requirements.back')}</Link>
    {errorPanel}
    {query.status === 'loading' ? <Spinner /> : null}
  </div>

  const { project, requirement } = query.data
  const editable = project.status === 'active' && requirement.status === 'draft' && !requirement.archived_at

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={requirement.title}
        crumbs={<><Link to={backPath}>{project.name}</Link><span>/</span><Link to={backPath}>{t('requirements.title')}</Link></>}
        actions={!editing ? <>
          {editable ? <Button onClick={() => setEditing(true)}>{t('common.edit')}</Button> : null}
          {!requirement.archived_at ? <Button onClick={() => setConfirmArchive(true)}>{t('requirements.archive')}</Button> : null}
        </> : undefined}
      />
      {errorPanel}
      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      <div className="flex items-center gap-2">
        <RequirementStatusBadge status={requirement.status} />
        {requirement.archived_at ? <Badge variant="muted">{t('status.archived')}</Badge> : null}
      </div>
      {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
      {editing && editable ? <RequirementForm
        initial={{ title: requirement.title, description: requirement.description }}
        onCancel={() => setEditing(false)}
        onSubmit={async (input) => {
          await updateRequirement(slug, id, input)
          setEditing(false)
          await query.reload()
        }}
      /> : <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">{t('requirements.form.description')}</h2>
        <p className="whitespace-pre-wrap break-words leading-relaxed">{requirement.description || t('common.noDescription')}</p>
      </section>}
      <ConfirmDialog
        open={confirmArchive}
        title={t('requirements.archive')}
        confirmLabel={t('requirements.archive')}
        loading={archiving}
        onConfirm={() => void archive()}
        onCancel={() => setConfirmArchive(false)}
      >{t('requirements.archiveConfirm')}</ConfirmDialog>
    </div>
  )
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createRequirement, listRequirements } from '@/api/requirements'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import type { Project } from '@/types/api'
import { RequirementForm } from './RequirementForm'
import { RequirementStatusBadge } from './RequirementStatusBadge'

export function RequirementsTab({ project }: { project: Project }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const query = useAsync(async (signal) => (await listRequirements(project.slug, signal)).data, [project.slug])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const canCreate = project.status === 'active'
  const createButton = canCreate ? <Button variant="primary" onClick={() => setCreating(true)}>{t('requirements.new')}</Button> : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t('requirements.subtitle')}</p>
        {createButton}
      </div>
      {query.error ? <Alert variant="error" title={t('common.loadFailed')}>
        {query.error.summary}
        <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
      </Alert> : null}
      {query.status === 'loading' && !query.data ? <Spinner /> : null}
      {query.data?.length === 0 ? <EmptyState title={t('requirements.emptyTitle')} description={t('requirements.emptyDescription')} /> : null}
      {query.data?.map((requirement) => (
        <Link
          key={requirement.id}
          to={`/projects/${encodeURIComponent(project.slug)}/requirements/${requirement.id}`}
          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-inherit no-underline transition hover:border-primary hover:no-underline"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="break-words text-base font-medium">{requirement.title}</h2>
            <RequirementStatusBadge status={requirement.status} />
          </div>
          <p className="line-clamp-2 whitespace-pre-wrap text-sm text-muted-foreground">{requirement.description || t('common.noDescription')}</p>
        </Link>
      ))}
      <Modal open={creating} title={t('requirements.new')} onClose={() => !busy && setCreating(false)}>
        {creating ? <RequirementForm
          creating
          initial={{ title: '', description: '' }}
          onBusyChange={setBusy}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const { data } = await createRequirement(project.slug, input)
            navigate(`/projects/${encodeURIComponent(project.slug)}/requirements/${data.id}`)
          }}
        /> : null}
      </Modal>
    </div>
  )
}

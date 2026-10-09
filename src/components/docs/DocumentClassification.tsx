import { useState } from 'react'
import { DOCUMENT_METADATA_PILL_CLASS_NAME } from './documentToolbarStyles'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChevronDown, GitBranch, Tags } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { updateDocumentMetadata } from '@/api/documents'
import { getRequirement, listRequirements } from '@/api/requirements'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import type { ProjectSummary } from '@/types/api'
import { DOCUMENT_KINDS, type Document, type DocumentKind } from '@/types/docs'

export function DocumentClassification({ document, project, readOnly = false, onUpdated }: {
  document: Document
  project: ProjectSummary | null
  readOnly?: boolean
  onUpdated: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [editing, setEditing] = useState(false)
  const requirement = useAsync(async (signal) => project && document.requirement_id
    ? (await getRequirement(project.slug, document.requirement_id, signal)).data
    : null, [project?.slug, document.requirement_id, cards.revision])
  const label = t(`docs.kind.${document.kind ?? 'general'}`)

  return <>
    <div className={DOCUMENT_METADATA_PILL_CLASS_NAME}>
      {readOnly || document.archived_at ? <span className="inline-flex shrink-0 items-center gap-1.5"><Tags aria-hidden className="size-3.5" />{label}</span> : <button
        type="button" aria-label={t('docs.classification.edit')} title={t('docs.classification.edit')} aria-haspopup="dialog"
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        onClick={() => setEditing(true)}
      ><Tags aria-hidden className="size-3.5" />{label}<ChevronDown aria-hidden className="size-3" /></button>}
      {project && document.requirement_id ? <button type="button" aria-haspopup="dialog"
        onClick={() => cards.open({ slug: project.slug, id: document.requirement_id!, title: requirement.data?.title })}
        title={requirement.data?.title}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 border-l border-border pl-3 transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      ><GitBranch aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{requirement.data?.title ?? t('docs.classification.requirement')}</span></button> : null}
    </div>
    {editing ? <ClassificationEditor document={document} project={project} onClose={() => setEditing(false)} onUpdated={onUpdated} /> : null}
  </>
}

function ClassificationEditor({ document, project, onClose, onUpdated }: {
  document: Document
  project: ProjectSummary | null
  onClose: () => void
  onUpdated: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const [kind, setKind] = useState<DocumentKind>(document.kind ?? 'general')
  const [requirementId, setRequirementId] = useState(document.requirement_id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const query = useAsync(async (signal) => {
    if (!project) return []
    const rows = (await listRequirements(project.slug, signal, 'all')).data
    // 保留已归档的当前归属，不能因选项缺失而悄悄解除关联。
    if (document.requirement_id && !rows.some((row) => row.id === document.requirement_id)) {
      rows.push((await getRequirement(project.slug, document.requirement_id, signal)).data)
    }
    return rows
  }, [project?.slug, document.requirement_id])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await updateDocumentMetadata(document.id, { kind, requirement_id: requirementId || null })
      await onUpdated()
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  return <Modal open title={t('docs.classification.edit')} onClose={() => !busy && onClose()}>
    <form onSubmit={save} className="flex flex-col gap-4">
      {error || query.error ? <Alert variant="error">{error ?? query.error?.summary}{query.error ? <Button size="sm" variant="ghost" onClick={() => void query.reload()}>{t('common.retry')}</Button> : null}</Alert> : null}
      <Field label={t('docs.kind.label')}>
        <Select disabled={busy} value={kind} onValueChange={(value) => setKind(value as DocumentKind)} options={DOCUMENT_KINDS.map((value) => ({ value, label: t(`docs.kind.${value}`) }))} />
      </Field>
      <Field label={t('docs.classification.requirement')} hint={t('docs.classification.scopeHint')}>
        <Select disabled={busy || !project || query.status !== 'success'} value={requirementId} onValueChange={setRequirementId} options={[
          { value: '', label: t('docs.classification.independent') },
          ...(query.data ?? []).map((row) => ({ value: row.id, label: `${row.title}${row.archived_at ? ` · ${t('status.archived')}` : ''}`, disabled: Boolean(row.archived_at) })),
        ]} />
      </Field>
      <p className="text-[0.8rem] text-muted-foreground">{t('docs.classification.historyHint')}</p>
      <div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={query.status !== 'success'}>{t('common.save')}</Button>
      </div>
    </form>
  </Modal>
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileText, Link2, Upload } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { listRequirementDocumentCandidates, transferDocument } from '@/api/documents'
import { scopePrecondition } from '@/lib/documentPolicy'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { documentTitle } from '@/types/docs'
import type { Requirement, RequirementDetail } from '@/types/requirements'

export function RequirementDocuments({ requirement, onChanged }: { requirement: RequirementDetail; onChanged: () => Promise<unknown> }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const cards = useRequirementCards()
  const [importing, setImporting] = useState(false)
  const [linking, setLinking] = useState(false)
  const editable = !requirement.archived_at

  return <section className="space-y-3 border-t border-border pt-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.documents.title')}</h2>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[0.7rem] tabular-nums text-muted-foreground">{requirement.documents.length}</span>
      </div>
      {editable ? <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => setLinking(true)}><Link2 aria-hidden className="size-3.5" />{t('requirements.documents.link')}</Button>
        <Button size="sm" variant="ghost" onClick={() => setImporting(true)}><Upload aria-hidden className="size-3.5" />{t('docs.import')}</Button>
      </div> : null}
    </div>
    {requirement.documents.length === 0 ? <p className="py-3 text-[0.82rem] leading-relaxed text-muted-foreground">{t('requirements.documents.empty')}</p> : null}
    <ul className="-mx-2 divide-y divide-border/70">
      {requirement.documents.map((doc) => <li key={doc.id}>
        <Link to={`/documents/${doc.id}`} onClick={cards.close} className="flex min-w-0 items-center gap-3 rounded-md px-2 py-3 text-inherit no-underline outline-none hover:bg-muted/60 hover:no-underline focus-visible:ring-2 focus-visible:ring-primary">
          <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1"><p className="truncate text-[0.9rem] font-medium text-heading">{documentTitle(doc)}</p><p className="mt-1 text-[0.75rem] text-muted-foreground">{t(`docs.status.${doc.status}`)}</p></div>
          <Badge variant="muted">{t(`docs.kind.${doc.kind}`)}</Badge>
        </Link>
      </li>)}
    </ul>
    <DocumentImportModal open={importing} requirement={{ id: requirement.id }} onClose={() => setImporting(false)} onImported={(doc) => { cards.changed(); cards.close(); navigate(`/documents/${doc.id}`) }} />
    {linking ? <LinkDocumentModal requirement={requirement} onClose={() => setLinking(false)} onLinked={onChanged} /> : null}
  </section>
}

function LinkDocumentModal({ requirement, onClose, onLinked }: {
  requirement: Requirement
  onClose: () => void
  onLinked: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const query = useAsync(async (signal) => (await listRequirementDocumentCandidates(requirement.id, signal)).data, [requirement.id])
  const selectedDoc = query.status === 'success' ? query.data?.find(doc => doc.id === selected) : null
  const origin = selectedDoc ? scopePrecondition(selectedDoc) : null
  const canLink = Boolean(selectedDoc?.scope === 'native' && origin?.scope === 'native' &&
    !selectedDoc.archived_at && selectedDoc.locked === false && selectedDoc.publish_mode === 'direct' &&
    selectedDoc.latest_revision.id)

  async function link(event: React.FormEvent) {
    event.preventDefault()
    if (!canLink || !selectedDoc || origin?.scope !== 'native' || busy) return
    setBusy(true)
    setError(null)
    try {
      await transferDocument(selectedDoc.id, {
        ...origin, expected_requirement_id: null, base_revision_id: selectedDoc.latest_revision.id,
        expected_mode: 'direct', requirement_id: requirement.id,
      })
      await onLinked()
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  return <Modal open title={t('requirements.documents.link')} onClose={() => !busy && onClose()}>
    <form onSubmit={link} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('requirements.documents.linkHint')}</p>
      {error || query.error ? <Alert variant="error">{error ?? query.error?.summary}{query.error ? <Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button> : null}</Alert> : null}
      <Field label={t('requirements.documents.select')}>
        <Select value={selected} onValueChange={setSelected} disabled={busy || query.status !== 'success'} options={[
          { value: '', label: t('requirements.documents.select') },
          ...(query.data ?? []).map((doc) => ({ value: doc.id, label: `${(doc.latest_revision.title || doc.id)}` })),
        ]} />
      </Field>
      {query.data?.length === 0 ? <p className="text-sm text-muted-foreground">{t('requirements.documents.noneAvailable')}</p> : null}
      <div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!canLink}>{t('common.confirm')}</Button>
      </div>
    </form>
  </Modal>
}

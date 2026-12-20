import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, GitBranch, Tags } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { requirementMetadataPrecondition } from '@/lib/documentPolicy'
import { contentFormat, projectionOf } from './documentProjection'
import { transferDocument, updateRequirementDocumentKind } from '@/api/documents'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { DOCUMENT_KINDS, type Document, type DocumentKind } from '@/types/docs'

export function DocumentClassification({ document, readOnly = false, onUpdated }: {
  document: Document
  readOnly?: boolean
  onUpdated: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const flash = useFlash()
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const projection = projectionOf(document)
  const head = projection && requirementMetadataPrecondition(projection)
  const kind = document.kind ?? 'general'
  const label = t(`docs.kind.${kind}`)

  async function save(value: string) {
    if (saving.current || !head || value === kind || readOnly || document.archived_at) return
    saving.current = true
    setBusy(true)
    try {
      await updateRequirementDocumentKind(document.id, { ...head, kind: value as DocumentKind })
      await onUpdated()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) await onUpdated()
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  async function unlink() {
    if (!head || !projection || saving.current || readOnly || projection.publish_mode === 'read_only' ||
        document.archived_at || document.status === 'applied' || contentFormat(document) !== 'blocks_v2') return
    if (!window.confirm(t('pub.unlinkConfirm', { title: document.latest_revision.title, version: head.base_revision_id }))) return
    saving.current = true
    setBusy(true)
    try {
      await transferDocument(document.id, { ...head, requirement_id: null })
      await onUpdated()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  if (readOnly || document.archived_at || !head) {
    return <span className="inline-flex items-center gap-2"><Tags aria-hidden className="size-3.5" />{label}</span>
  }
  return (
    <>
      <DropdownMenu key={JSON.stringify([head, kind])}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t('docs.classification.edit')} title={t('docs.classification.edit')} disabled={busy} aria-busy={busy}
            className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-2 font-medium text-muted-foreground hover:text-heading focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-50">
            {label}<ChevronDown aria-hidden className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup value={kind} onValueChange={(value) => void save(value)}>
            {DOCUMENT_KINDS.map((value) => <DropdownMenuRadioItem key={value} value={value} disabled={busy}>{t(`docs.kind.${value}`)}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {contentFormat(document) === 'blocks_v2' && document.status !== 'applied' &&
        <button type="button" className="min-h-8 text-xs underline" disabled={busy} onClick={() => void unlink()}>{t('pub.unlink')}</button>}
    </>
  )
}

export function DocumentRequirement({ document }: { document: Document }) {
  const { t } = useI18n()

  if (!document.requirement_id) return null
  return <Link to={`/requirements/${encodeURIComponent(document.requirement_id)}`}
    className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-[0.82rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary"
  ><GitBranch aria-hidden className="size-3.5 shrink-0" /><span>{t('docs.classification.requirement')}</span></Link>
}

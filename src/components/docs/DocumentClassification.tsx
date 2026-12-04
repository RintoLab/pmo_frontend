import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, GitBranch, Tags } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { updateDocumentMetadata } from '@/api/documents'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { requirementHomeLocation } from '@/lib/requirementLocation'
import type { ProjectSummary } from '@/types/api'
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
  const kind = document.kind ?? 'general'
  const label = t(`docs.kind.${kind}`)

  async function save(value: string) {
    if (saving.current || value === kind || readOnly || document.archived_at) return
    saving.current = true
    setBusy(true)
    try {
      await updateDocumentMetadata(document.id, { kind: value as DocumentKind })
      await onUpdated()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  if (readOnly || document.archived_at) {
    return <span className="inline-flex items-center gap-2"><Tags aria-hidden className="size-3.5" />{label}</span>
  }
  return (
    <DropdownMenu>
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
  )
}

export function DocumentRequirement({ document, project }: { document: Document; project: ProjectSummary | null }) {
  const { t } = useI18n()

  if (!project || !document.requirement_id) return null
  const params = new URLSearchParams({ project: project.slug, requirement: document.requirement_id })
  return <Link to={requirementHomeLocation(params.toString())}
    className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-[0.82rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary"
  ><GitBranch aria-hidden className="size-3.5 shrink-0" /><span>{t('docs.classification.requirement')}</span></Link>
}

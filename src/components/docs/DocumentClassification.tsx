import { useRef, useState } from 'react'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChevronDown, GitBranch, Tags } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { updateDocumentMetadata } from '@/api/documents'
import { getRequirement } from '@/api/requirements'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import type { ProjectSummary } from '@/types/api'
import { DOCUMENT_KINDS, type Document, type DocumentKind } from '@/types/docs'

export function DocumentClassification({ document, readOnly = false, onUpdated }: {
  document: Document
  readOnly?: boolean
  onUpdated: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const kind = document.kind ?? 'general'
  const label = t(`docs.kind.${kind}`)

  async function save(value: string) {
    if (saving.current || value === kind || readOnly || document.archived_at) return
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await updateDocumentMetadata(document.id, { kind: value as DocumentKind })
      await onUpdated()
    } catch (err) {
      setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <>
    {readOnly || document.archived_at ? <span className="inline-flex items-center gap-2"><Tags aria-hidden className="size-3.5" />{label}</span> : (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t('docs.classification.edit')} title={t('docs.classification.edit')} disabled={busy} aria-busy={busy}
            className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-50">
            <Tags aria-hidden className="size-3.5" />{label}<ChevronDown aria-hidden className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup value={kind} onValueChange={(value) => void save(value)}>
            {DOCUMENT_KINDS.map((value) => <DropdownMenuRadioItem key={value} value={value} disabled={busy}>{t(`docs.kind.${value}`)}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )}
    {error ? <span role="alert" className="max-w-64 whitespace-normal text-destructive">{error}</span> : null}
  </>
}

export function DocumentRequirement({ document, project }: { document: Document; project: ProjectSummary | null }) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const requirement = useAsync(async (signal) => project && document.requirement_id
    ? (await getRequirement(project.slug, document.requirement_id, signal)).data
    : null, [project?.slug, document.requirement_id, cards.revision])

  if (!project || !document.requirement_id) return null
  return <button type="button" aria-haspopup="dialog"
    onClick={() => cards.open({ slug: project.slug, id: document.requirement_id!, title: requirement.data?.title })}
    className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-[0.82rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary"
  ><GitBranch aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{requirement.data?.title ?? t('docs.classification.requirement')}</span></button>
}

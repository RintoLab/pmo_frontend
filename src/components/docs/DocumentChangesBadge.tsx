import { GitCommitHorizontal, LoaderCircle, RotateCw } from 'lucide-react'
import { listProposals } from '@/api/proposals'
import { Badge } from '@/components/ui/badge'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'

export function DocumentChangesBadge({ documentId }: { documentId: string }) {
  const { t } = useI18n()
  const changesQuery = useAsync(
    async (signal) =>
      (await listProposals(documentId, { status: 'live' }, signal)).data.length,
    [documentId],
  )

  if (changesQuery.status === 'error') {
    return (
      <button
        type="button"
        className="pointer-events-auto cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
        title={t('common.retry')}
        aria-label={`${t('docs.changes.unknown')} · ${t('common.retry')}`}
        onClick={() => void changesQuery.reload()}
      >
        <Badge variant="muted" className="gap-1">
          <RotateCw aria-hidden className="size-3" />
          {t('docs.changes.unknown')}
        </Badge>
      </button>
    )
  }

  if (changesQuery.data === null) {
    return (
      <Badge variant="muted" className="gap-1" aria-busy="true">
        <LoaderCircle aria-hidden className="size-3 animate-spin" />
        {t('docs.changes.loading')}
      </Badge>
    )
  }

  if (changesQuery.data === 0) return null

  return (
    <Badge variant="warning" className="gap-1">
      <GitCommitHorizontal aria-hidden className="size-3" />
      {t('proposal.bar.changes', { n: changesQuery.data })}
    </Badge>
  )
}

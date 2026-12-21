import { GitCommitHorizontal, LoaderCircle, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { invalidDocumentResponse } from '@/lib/documentPolicy'
import { proposalCounts } from './documentProjection'
import { listScopedProposals } from '@/api/proposals'
import { Badge } from '@/components/ui/badge'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'

export function DocumentChangesBadge({ documentId, state }: { documentId: string; state?: unknown }) {
  const { t } = useI18n()
  const changesQuery = useAsync(
    async (signal) => {
      const counts = proposalCounts((await listScopedProposals(documentId, undefined, signal)).meta)
      if (!counts) throw invalidDocumentResponse()
      return counts
    },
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

  if (!changesQuery.data.proposals && !changesQuery.data.pending) return null

  return (
    <Link to={`/documents/${encodeURIComponent(documentId)}/review`} state={state} className="rounded-full focus-visible:ring-2 focus-visible:ring-primary">
      <Badge variant="warning" className="gap-1">
        <GitCommitHorizontal aria-hidden className="size-3" />
        {t('proposal.bar.changes', { n: changesQuery.data.proposals })}
        {changesQuery.data.pending > 0 && <> · {t('pub.pending', { n: changesQuery.data.pending })}</>}
      </Badge>
    </Link>
  )
}

import { Link, useParams } from 'react-router-dom'
import { getDocument } from '@/api/documents'
import { getProposal, pinScopedProposal } from '@/api/proposals'
import { listActors } from '@/api/actors'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { ProposalDiff } from '@/components/docs/ProposalDiff'
import { DOCUMENT_READER_SURFACE_CLASS_NAME, getDocumentReaderStyle } from '@/components/docs/documentReaderStyles'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { projectionOf } from '@/components/docs/documentProjection'
import { scopePrecondition } from '@/lib/documentPolicy'
import { documentTitle } from '@/types/docs'

export function ProposalReferencePage() {
  const { docId = '', proposalId = '' } = useParams()
  const { t, locale } = useI18n()
  const { settings } = useDocReaderSettings()
  const path = `/documents/${encodeURIComponent(docId)}`
  const query = useAsync(async (signal) => (await getProposal(docId, proposalId, signal)).data, [docId, proposalId])
  const doc = useAsync(async (signal) => (await getDocument(docId, signal)).data, [docId])
  const actors = useAsync(async (signal) => (await listActors(signal)).data, [])
  const proposal = query.data?.id === proposalId && query.data.document_id === docId ? query.data : null
  const projection = doc.status === 'success' ? projectionOf(doc.data) : null
  const scope = projection && scopePrecondition(projection)
  if (!query.error && !proposal) return <div className="m-auto"><Spinner /></div>
  return <section className="min-h-0 flex-1 overflow-y-auto bg-background">
    <WorkbenchLocation ancestors={[
      { label: t('nav.documents'), to: '/documents' },
      { label: doc.data?.id === docId ? documentTitle(doc.data) : docId, to: path },
    ]} current={t('proposal.reference.title')} />
    <article className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'mx-auto max-w-3xl')} style={getDocumentReaderStyle(settings)}>
      {query.error ? <Alert variant="warning" title={t('common.loadFailed')}>
        <p>{query.error.code === 'proposal_expired' ? t('docReview.expiredLink') : query.error.summary}</p>
        <Link className="underline" to={`${path}/review`}>{t('docReview.refreshReview')}</Link>
      </Alert> : proposal && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-serif font-semibold">{t('proposal.reference.title')}</h1>
          {proposal.captured_at ? <ReferenceCopyMenu type="proposal" id={proposal.id} />
            : projection?.id === docId && scope && !projection.archived_at && projection.publish_mode === 'manual' &&
              projection.latest_revision.id === proposal.base_revision_id &&
              <ReferenceCopyMenu type="proposal" id={proposal.id}
                beforeCopy={() => pinScopedProposal(docId, proposal.id, { ...scope, base_revision_id: proposal.base_revision_id })} />}
        </div>
        <p className="text-sm text-muted-foreground">
          {actors.data?.find((actor) => actor.id === proposal.actor_id)?.name ?? proposal.actor_id.slice(0, 8)}
          {' · '}{t(proposal.published_revision_id ? 'docReview.published' : proposal.captured_at ? 'docReview.fixedDiscussion' : 'docReview.unpublished')}
          {' · '}{formatDateTime(proposal.captured_at ?? proposal.computed_at, locale)}
        </p>
        <Link className="text-sm text-primary underline" to={`${path}?revision=${encodeURIComponent(proposal.base_revision_id)}`}>
          {t('docReview.openBase')}
        </Link>
        <div className="mt-4 rounded-lg border-s-2 border-border bg-muted/55 px-3 py-2 [overflow-wrap:anywhere]">
          <ProposalDiff proposal={proposal} />
        </div>
        <Link className="mt-3 inline-block text-sm underline" to={`${path}?discussion=${encodeURIComponent(proposal.id)}`}>
          {t('docReview.discussChange')}
        </Link>
      </>}
    </article>
  </section>
}

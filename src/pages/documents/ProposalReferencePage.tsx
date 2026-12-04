import { ArrowLeft, FilePenLine } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { getDocument, getRevision } from '@/api/documents'
import { getProposal } from '@/api/proposals'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import { ProposalOperationBadge } from '@/components/docs/ProposalOperationBadge'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { proposalDiff } from '@/lib/documentProposal'
import { cn } from '@/lib/utils'
import type { ProposalStatus } from '@/types/docs'
import { documentTitle } from '@/types/docs'

function statusVariant(status: ProposalStatus) {
  switch (status) {
    case 'accepted':
      return 'success' as const
    case 'rejected':
      return 'danger' as const
    case 'superseded':
      return 'muted' as const
    case 'live':
      return 'accent' as const
  }
}

export function ProposalReferencePage() {
  const { docId = '', proposalId = '' } = useParams()
  const { t, locale } = useI18n()
  const { settings } = useDocReaderSettings()
  const readerStyle = getDocumentReaderStyle(settings)
  const query = useAsync(
    async (signal) => {
      const [documentResponse, proposalResponse] = await Promise.all([
        getDocument(docId, signal),
        getProposal(docId, proposalId, signal),
      ])
      const proposal = proposalResponse.data
      // 引用打开的是**这条提案当初写的那份东西**，所以对比的基准是它自己的
      // base revision，不是今天的正文。用今天的正文当基准，等于把一条三周前的
      // 消息重新问了一个不同的问题。
      const baseRevision =
        proposal.base_revision_id === documentResponse.data.latest_revision.id
          ? documentResponse.data.latest_revision
          : (await getRevision(docId, proposal.base_revision_id, signal)).data
      return {
        document: documentResponse.data,
        proposal,
        baseBlocks: baseRevision.blocks ?? [],
      }
    },
    [docId, proposalId],
  )

  if (query.status === 'loading' && !query.data) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (query.error || !query.data) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-5 pt-7">
        <Alert variant="error" title={t('common.loadFailed')}>
          <p>{query.error?.summary}</p>
          <Link
            to={`/documents/${encodeURIComponent(docId)}`}
            className="mt-2 inline-flex items-center gap-1 underline"
          >
            <ArrowLeft className="size-3.5" />
            {t('proposal.reference.back')}
          </Link>
        </Alert>
      </div>
    )
  }

  const { document, proposal } = query.data
  const title = documentTitle(document)
  const scopeLabel = t(`proposal.scope.${proposal.scope}.label`)
  const statusLabel = t(`proposal.reference.status.${proposal.status}`)
  const diff = proposal.scope === 'block' ? proposalDiff(query.data.baseBlocks, proposal) : null

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1100px] flex-1 flex-col px-5 py-5">
      <nav className="mb-3 shrink-0">
        <Link
          to={`/documents/${encodeURIComponent(docId)}`}
          className="inline-flex items-center gap-1.5 text-[0.88rem] text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="size-3.5" />
          {title}
        </Link>
      </nav>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <header className="shrink-0 border-b border-border px-5 py-4 sm:px-7">
          <div className="flex flex-wrap items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-primary-soft p-2 text-primary">
              <FilePenLine className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="font-serif text-[1.35rem] font-semibold text-heading">
                {t('proposal.reference.title')}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant="muted">{scopeLabel}</Badge>
                <ProposalOperationBadge operation={proposal.operation} />
                <Badge variant={statusVariant(proposal.status)}>{statusLabel}</Badge>
                <time className="text-[0.75rem] text-muted-foreground">
                  {formatDateTime(proposal.updated_at, locale)}
                </time>
              </div>
            </div>
            <ReferenceCopyMenu type="proposal" id={proposal.id} />
          </div>
          {proposal.change_summary ? (
            <MarkdownContent text={proposal.change_summary} className="mt-3 text-sm text-muted-foreground" />
          ) : null}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-5 sm:px-8 sm:py-7">
          <ReferenceResolutionProvider
            sources={[...query.data.baseBlocks, { content: proposal.content ?? '' }]}
          >
            <article
              className={cn(
                DOCUMENT_READER_SURFACE_CLASS_NAME,
                'mx-auto max-w-[860px] rounded-xl border border-border',
              )}
              style={readerStyle}
            >
              <p className="mb-4 text-[0.68rem] font-bold tracking-wide text-muted-foreground uppercase">
                {t('proposal.proposed')}
              </p>
              {proposal.scope === 'title' ? (
                <h2 className="font-serif text-2xl font-semibold text-heading">
                  {proposal.content}
                </h2>
              ) : diff ? (
                <DiffView diff={diff} />
              ) : (
                <BlockView block={{ content: proposal.content ?? '' }} />
              )}
            </article>
          </ReferenceResolutionProvider>
        </div>
      </section>
    </div>
  )
}

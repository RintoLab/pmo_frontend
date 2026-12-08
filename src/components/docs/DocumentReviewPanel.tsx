import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { ProposalDiff } from '@/components/docs/ProposalDiff'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { useT } from '@/i18n/context'
import { conflictsInSelection } from '@/lib/documentReview'
import type { Actor } from '@/types/api'
import type { DocBlock, ProposalCommitInput, ReviewProposal } from '@/types/docs'

export function DocumentReviewPanel({ docId, proposals, visibleRevision, base, loading, error, archived, actors, blocks,
  initialProposalId, onCommit, onRefresh, onDiscuss, onSelectionChange }: {
  docId: string
  proposals: ReviewProposal[]
  visibleRevision: string
  base: string
  loading: boolean
  error: string | null
  archived: boolean
  actors: ReadonlyMap<string, Actor>
  blocks: DocBlock[]
  initialProposalId: string | null
  onCommit: (input: ProposalCommitInput) => Promise<void>
  onRefresh: () => Promise<unknown>
  onDiscuss: (proposal: ReviewProposal) => void
  onSelectionChange: (ids: string[]) => void
}) {
  const t = useT()
  const [selection, setSelection] = useState<{ base: string; ids: string[] }>({ base, ids: [] })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'warning' | 'error'; message: string } | null>(null)
  const validBase = !!base && base === visibleRevision
  const lostChoices = selection.ids.length > 0 && (selection.base !== base ||
    selection.ids.some((id) => !proposals.some((p) => p.id === id)))
  const active = !lostChoices ? selection.ids : []
  const selected = new Set(active)
  const conflicts = new Set(conflictsInSelection(proposals, selected).map((p) => p.id))

  useEffect(() => {
    if (busy || loading || selection.ids.length === 0 || !lostChoices) return
    setSelection({ base, ids: [] })
    onSelectionChange([])
    setNotice({ type: 'warning', message: t('docReview.reselect') })
  }, [base, busy, loading, lostChoices, selection.ids.length, onSelectionChange, t])

  async function publish() {
    if (!validBase || !active.length || conflicts.size || busy || loading || error || archived) return
    setBusy(true)
    setNotice(null)
    try {
      await onCommit({ base_revision_id: base, proposal_ids: [...active] })
      setSelection({ base, ids: [] })
      onSelectionChange([])
    } catch (err) {
      if (err instanceof ApiError && ['proposal_expired', 'stale_document'].includes(err.code)) {
        setSelection({ base, ids: [] })
        onSelectionChange([])
        setNotice({ type: 'warning', message: t('docReview.reselect') })
        await onRefresh()
      } else {
        setNotice({ type: 'error', message: err instanceof ApiError ? err.summary : t('proposal.review.failed') })
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="isolate min-h-0 flex-1 overflow-y-auto bg-background" aria-label={t('proposal.review.title')}>
    <div className="mx-auto max-w-3xl px-4 py-5 sm:p-7">
      <h1 className="mb-2 font-serif text-2xl font-semibold">{t('proposal.review.title')}</h1>
      <p className="mb-4 text-sm text-muted-foreground">{t('docReview.publishHint')}</p>
      <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-center justify-between gap-2 border-y border-border bg-background py-2">
        <Button variant="secondary" size="sm" disabled={loading || busy} onClick={() => void onRefresh()}>{t('docReview.refresh')}</Button>
        <Button variant="primary" size="sm" loading={busy} disabled={!validBase || !active.length || !!conflicts.size || loading || !!error || archived}
          onClick={() => void publish()}>{t('docReview.publish', { n: active.length })}</Button>
      </div>
      {notice && <Alert variant={notice.type}>{notice.message}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
      {archived && <p className="text-sm text-muted-foreground">{t('docs.reader.archived')}</p>}
      {!validBase && !loading && !error && <Alert variant="warning">{t('docReview.refreshBase')}</Alert>}
      {conflicts.size > 0 && <Alert variant="warning">{t('docReview.conflicts')}</Alert>}
      {loading && proposals.length === 0 && <Spinner />}
      {!loading && !error && initialProposalId && !proposals.some((p) => p.id === initialProposalId) && (
        <p className="my-2 text-sm"><Link className="underline" to={`/documents/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(initialProposalId)}`}>
          {t('docReview.openSnapshot')}
        </Link></p>
      )}
      {!loading && !error && validBase && proposals.length === 0 && <EmptyState title={t('docReview.noChanges')} />}
      {validBase && <ul className="divide-y divide-border">
        {proposals.map((proposal) => {
          const name = actors.get(proposal.actor_id)?.name ?? proposal.actor_id.slice(0, 8)
          const label = proposal.operation === 'title' ? t('docReview.titleChange') : t(`proposal.operation.${proposal.operation}`)
          const blockNumber = blocks.findIndex((block) => block.id === proposal.block_id) + 1
          return <li key={proposal.id} className="py-3">
            <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={selected.has(proposal.id)}
                disabled={busy || loading || !!error || archived}
                onChange={(event) => {
                  const ids = event.target.checked ? [...active, proposal.id] : active.filter((id) => id !== proposal.id)
                  setSelection({ base, ids })
                  onSelectionChange(ids)
                }} />
              <span>{name} · {label}{blockNumber > 0 && ` · ${t('proposal.block', { n: blockNumber })}`}</span>
              {conflicts.has(proposal.id) && <span className="text-destructive">· {t('docReview.conflict')}</span>}
            </label>
            <details open={initialProposalId === proposal.id || undefined}>
              <summary className="w-fit cursor-pointer rounded text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">{t('docReview.viewDiff')}</summary>
              <div className="doc-reader min-w-0 rounded-lg bg-muted/40 px-3 py-1 [overflow-wrap:anywhere]">
                <ProposalDiff proposal={proposal} blocks={blocks} />
              </div>
            </details>
            <div className="mt-1 flex flex-wrap items-center gap-x-3">
              <button type="button" className="min-h-8 text-sm text-primary underline underline-offset-2" onClick={() => onDiscuss(proposal)}>
                {t('docReview.discussChange')}
              </button>
              <Link className="inline-flex min-h-8 items-center text-sm text-primary underline underline-offset-2"
                to={`/documents/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(proposal.id)}`}>{t('docReview.openSnapshot')}</Link>
            </div>
          </li>
        })}
      </ul>}
    </div>
  </section>
}

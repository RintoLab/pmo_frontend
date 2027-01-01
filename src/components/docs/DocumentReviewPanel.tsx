import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { previewPublication, publishPreview } from '@/api/proposals'
import { confirmPublication, documentWriteFailure, invalidDocumentResponse, publicationEntry } from '@/lib/documentPolicy'
import { previewPlan, publishedVersion, type Remaining } from './publicationReceipt'
import type { ResolutionAccess } from './useResolutionAccess'
import { ReviewToolbar } from './ReviewToolbar'
import { SavedWorkingCopies } from './SavedWorkingCopies'
import type { ContentContext, PublicationEntry, PublicationPreview, PublicationResult } from '@/types/documentPolicy'
import { ApiError } from '@/api/errors'
import { ProposalDiff } from '@/components/docs/ProposalDiff'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { useT } from '@/i18n/context'
import { conflictsInSelection } from '@/lib/documentReview'
import type { Actor } from '@/types/api'
import type { Annotation, DocBlock, ReviewProposal } from '@/types/docs'

export function DocumentReviewPanel({ docId, proposals, visibleRevision, base, loading, error, archived, actors, blocks,
  initialProposalId, context, counts, access, annotations, generation, onCommit, onRefresh, onDiscuss, onSelectionChange }: {
  access: ResolutionAccess | null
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
  context: ContentContext | null
  counts: { proposals: number; pending: number } | null
  annotations: Annotation[]
  generation: unknown
  onCommit: (result: PublicationResult) => Promise<void>
  onRefresh: () => Promise<unknown>
  onDiscuss: (proposal: ReviewProposal) => void
  onSelectionChange: (ids: string[]) => void
}) {
  const t = useT()
  const identity = JSON.stringify([docId, context?.scope, context?.scope_binding_id, context?.publish_mode, base])
  const [selection, setSelection] = useState({ identity, ids: [] as string[] })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'warning' | 'error'; message: string } | null>(null)
  const [threads, setThreads] = useState<string[]>([])
  const [preview, setPreview] = useState<{ entry: PublicationEntry; receipt: PublicationPreview; plan: NonNullable<ReturnType<typeof previewPlan>>; generation: unknown } | null>(null)
  const [receipt, setReceipt] = useState<ReturnType<typeof publishedVersion>>(null)
  const [uncertain, setUncertain] = useState(false)
  const validBase = !!context && !!counts && !!base && base === visibleRevision
  const readOnly = archived || context?.publish_mode !== 'manual' || uncertain
  const eligible = annotations.filter(a => a.document_id === docId && a.confirmed_at === null)
  const lostChoices = selection.ids.length > 0 && (selection.identity !== identity ||
    selection.ids.some((id) => !proposals.some((p) => p.id === id)))
  const active = !lostChoices ? selection.ids : []
  const selected = new Set(active)
  const conflicts = new Set(conflictsInSelection(proposals, selected).map((p) => p.id))

  useEffect(() => {
    if (busy || loading || selection.ids.length === 0 || !lostChoices) return
    setSelection({ identity, ids: [] })
    onSelectionChange([])
    setNotice({ type: 'warning', message: t('docReview.reselect') })
  }, [identity, busy, loading, lostChoices, selection.ids.length, onSelectionChange, t])

  const entry = validBase && !readOnly && threads.every(id => eligible.some(a => a.id === id))
    ? publicationEntry(context, active, threads) : null
  const confirmation = entry && preview && preview.generation === generation
    ? confirmPublication(preview.entry, entry, preview.receipt) : null

  // Do not keep a preview alive across a refresh, even if the same proposal IDs reappear.
  useEffect(() => {
    if (loading || error || readOnly || preview && preview.generation !== generation) {
      setPreview(null)
      setThreads([])
    }
  }, [loading, error, readOnly, preview, generation])

  async function publish() {
    if (!entry || conflicts.size || busy || loading || error || readOnly) return
    setBusy(true)
    setNotice(null)
    try {
      if (!confirmation) {
        const result = await previewPublication(docId, entry)
        const plan = previewPlan(docId, entry, result)
        if (!plan || !confirmPublication(entry, entry, result)) throw invalidDocumentResponse()
        setReceipt(null)
        setPreview({ entry, plan, receipt: result, generation })
        return
      }
      const result = await publishPreview(docId, confirmation)
      const published = publishedVersion(docId, entry, result)
      if (!published) throw invalidDocumentResponse()
      setPreview(null)
      setThreads([])
      setReceipt(published)
      await onCommit(result)
      setSelection({ identity, ids: [] })
      onSelectionChange([])
    } catch (err) {
      setPreview(null)
      if (confirmation && documentWriteFailure(err) === 'unknown') {
        setUncertain(true)
        setNotice({ type: 'warning', message: t('pub.unknown') })
      } else if (documentWriteFailure(err) === 'refresh') {
        setSelection({ identity, ids: [] })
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

  return <section className="isolate min-h-0 min-w-0 flex-1 overflow-y-auto bg-background" aria-label={t('proposal.review.title')}>
    <div className="mx-auto max-w-3xl px-4 py-5 sm:p-7">
      <h1 className="mb-2 font-serif text-2xl font-semibold">{t('proposal.review.title')}</h1>
      <p className="mb-4 text-sm text-muted-foreground">{t(readOnly ? 'pub.readOnly' : counts?.pending && !counts.proposals ? 'pub.untouched' : 'docReview.publishHint')}</p>
      <p className="text-sm [overflow-wrap:anywhere]">{base} · {counts ? <>{t('proposal.bar.changes', { n: counts.proposals })} · {t('pub.pending', { n: counts.pending })}</> : t('docs.changes.unknown')}</p>
      {validBase && <SavedWorkingCopies access={access} context={context} actors={actors} readOnly={readOnly} generation={generation} />}
      <ReviewToolbar className="sticky top-0 z-20 mb-3 border-y border-border py-2">
        <Button variant="secondary" size="sm" disabled={loading || busy} onClick={() => { setPreview(null); setUncertain(false); void onRefresh() }}>{t('docReview.refresh')}</Button>
        {!readOnly && <Button variant="primary" size="sm" loading={busy} disabled={!entry || !!conflicts.size || loading || !!error}
          onClick={() => void publish()}>{confirmation ? t('docReview.publish', { n: active.length }) : t('pub.preview')}</Button>}
      </ReviewToolbar>
      {confirmation && preview && <section className="my-3 space-y-3 rounded-lg border border-primary/40 p-3 text-sm [overflow-wrap:anywhere]" aria-live="polite">
        <h2 className="font-semibold">{t('pub.planned')} · {base}</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['before', 'after'] as const).map(side => <div key={side} className={side === 'before' ? 'rounded bg-muted p-3' : 'rounded bg-primary-soft p-3'}>
            <p className="mb-2 text-xs text-muted-foreground">{t(`docReview.${side}`)}</p>
            <strong>{preview.plan[side].title || t('pub.untitled')}</strong>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{preview.plan[side].markdown}</pre>
          </div>)}
        </div>
        {confirmation.expected_selection.map(item => <div key={item.proposal_id}>
          <p className="text-xs text-muted-foreground">{actors.get(item.actor_id)?.name ?? item.actor_id} · {item.working_copy_id} v{item.working_copy_version} · {item.diff.operation}</p>
          <pre className="whitespace-pre-wrap">{String(item.diff.before ?? '—')} → {String(item.diff.after ?? '—')}</pre>
        </div>)}
        <RemainingWork rows={preview.plan.remaining} actors={actors} />
      </section>}
      {receipt && <section role="status" className="my-3 rounded border p-3 text-sm [overflow-wrap:anywhere]">
        <strong>{t('docReview.published')}</strong> · {receipt.previous_revision_id} → {receipt.current_revision_id} · {actors.get(receipt.creator_id)?.name ?? receipt.creator_id}
        <p>{t('proposal.bar.changes', { n: receipt.accepted.length })} · {receipt.accepted.join(', ')}</p>
        <RemainingWork rows={receipt.remaining} actors={actors} />
      </section>}
      {notice && <Alert variant={notice.type}>{notice.message}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
      {!readOnly && eligible.length > 0 && <details className="my-3 text-sm">
        <summary className="cursor-pointer">{t('pub.confirmThreads')} ({threads.length})</summary>
        {eligible.map(a => <label key={a.id} className="flex gap-2 py-2 [overflow-wrap:anywhere]">
          <input type="checkbox" checked={threads.includes(a.id)} disabled={busy || loading} onChange={e => {
            setPreview(null)
            setThreads(e.target.checked ? [...threads, a.id] : threads.filter(id => id !== a.id))
          }} />{a.body}
        </label>)}
      </details>}
      {!validBase && !loading && !error && <Alert variant="warning">{t('docReview.refreshBase')}</Alert>}
      {conflicts.size > 0 && <Alert variant="warning">{t('docReview.conflicts')}</Alert>}
      {loading && proposals.length === 0 && <Spinner />}
      {!loading && !error && initialProposalId && !proposals.some((p) => p.id === initialProposalId) && (
        <p className="my-2 text-sm"><Link className="underline" to={`/documents/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(initialProposalId)}`}>
          {t('docReview.openSnapshot')}
        </Link></p>
      )}
      {!loading && !error && validBase && !counts.pending && counts.proposals === 0 && proposals.length === 0 && <EmptyState title={t('docReview.noChanges')} />}
      {validBase && <ul className="divide-y divide-border">
        {proposals.map((proposal) => {
          const name = actors.get(proposal.actor_id)?.name ?? proposal.actor_id.slice(0, 8)
          const label = proposal.operation === 'title' ? t('docReview.titleChange') : t(`proposal.operation.${proposal.operation}`)
          const blockNumber = blocks.findIndex((block) => block.id === proposal.block_id) + 1
          return <li key={proposal.id} className="py-3">
            <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={selected.has(proposal.id)}
                disabled={busy || loading || !!error || readOnly}
                onChange={(event) => {
                  setPreview(null)
                  const ids = event.target.checked ? [...active, proposal.id] : active.filter((id) => id !== proposal.id)
                  setSelection({ identity, ids })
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

function RemainingWork({ rows, actors }: { rows: Remaining[]; actors: ReadonlyMap<string, Actor> }) {
  const t = useT()
  return <div className="mt-2 border-t pt-2">
    <strong>{t(rows.length ? 'pub.remaining' : 'pub.noRemaining')}</strong>
    {rows.map(item => <p key={item.actor_id}>
      {actors.get(item.actor_id)?.name ?? item.actor_id} · {t('proposal.bar.changes', { n: item.proposal_count })} · {t('pub.pending', { n: item.pending_count })}
    </p>)}
  </div>
}

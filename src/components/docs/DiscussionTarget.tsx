import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getProposal } from '@/api/proposals'
import { ProposalDiff } from '@/components/docs/ProposalDiff'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { textareaSelection } from '@/lib/documentReview'
import type { Annotation, AnnotationSelection, AnnotationTarget, DocumentProposal } from '@/types/docs'

export function DiscussionSnapshot({ docId, annotation }: { docId: string; annotation: Annotation }) {
  const t = useT()
  const query = useAsync(
    async (signal) => annotation.proposal_id ? (await getProposal(docId, annotation.proposal_id, signal)).data : null,
    [docId, annotation.proposal_id],
  )
  if (!annotation.proposal_id) return null
  return <div className="min-w-0 rounded-lg border border-border bg-muted/40 p-2 text-sm [overflow-wrap:anywhere]">
    <strong>{t('docReview.fixedDiscussion')}</strong>
    {query.data?.id === annotation.proposal_id && <div className="doc-reader"><ProposalDiff proposal={query.data} /></div>}
    {query.error && <Alert variant="warning">{query.error.summary}</Alert>}
    <Link className="text-xs text-primary underline" to={`/documents/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(annotation.proposal_id)}`}>
      {t('docReview.openSnapshot')}
    </Link>
  </div>
}

export function ProposalDiscussionComposer({ proposal, onCreate, onClose }: {
  proposal: DocumentProposal
  onCreate: (body: string, target: AnnotationTarget) => Promise<unknown>
  onClose: () => void
}) {
  const t = useT()
  const [body, setBody] = useState('')
  const [side, setSide] = useState<'before' | 'after' | ''>('')
  const [selection, setSelection] = useState<AnnotationSelection>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return <form className="space-y-2 rounded-md border border-border bg-card p-2" onSubmit={async (event) => {
    event.preventDefault()
    if (!body.trim() || busy) return
    setBusy(true)
    setError(false)
    try {
      const selected = side && selection ? {
        ...selection,
        quote: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          new TextEncoder().encode(proposal[side] ?? '').subarray(selection.start, selection.end),
        ),
      } : undefined
      await onCreate(body.trim(), { proposal_id: proposal.id, ...(side ? { side, selection: selected } : {}) })
      onClose()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }}>
    <p className="text-xs font-semibold">{t('docReview.discussChange')}</p>
    <label className="flex flex-wrap items-center gap-2 text-xs">
      {t('docReview.discussionSide')}
      <select value={side} disabled={busy} className="min-h-8 rounded border border-border bg-background"
        onChange={(event) => { setSide(event.target.value as typeof side); setSelection(undefined) }}>
        <option value="">{t('docReview.wholeDiff')}</option>
        {proposal.before !== null && <option value="before">{t('docReview.before')}</option>}
        {proposal.after !== null && <option value="after">{t('docReview.after')}</option>}
      </select>
    </label>
    {side && <Textarea key={side} readOnly value={proposal[side] ?? ''} rows={2} aria-label={t('docReview.optionalRange')}
      onSelect={(event) => {
        const { selectionStart, selectionEnd } = event.currentTarget
        setSelection(selectionStart === selectionEnd ? undefined : textareaSelection(proposal[side] ?? '', selectionStart, selectionEnd))
      }} />}
    <Textarea value={body} required rows={3} aria-label={t('ann.compose.placeholder')}
      onChange={(event) => setBody(event.target.value)} />
    {error && <Alert variant="error">{t('common.saveFailed')}</Alert>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" type="submit" loading={busy} disabled={!body.trim()}>{t('ann.compose.submit')}</Button>
      <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
    </div>
  </form>
}

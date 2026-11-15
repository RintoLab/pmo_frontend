import { useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import { Archive, Check, Copy, FileText, Pencil, Plus, RotateCcw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { archiveReview, createReviewDocument, getReview, restoreReview, updateReview } from '@/api/reviewCollections'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { ReviewDocumentPanel } from './ReviewDocumentPanel'
import { ReviewForm } from './ReviewForm'

export function ReviewPage() {
  const { reviewId = '', documentId } = useParams()
  return <ReviewWorkspace key={reviewId} reviewId={reviewId} documentId={documentId} />
}

function ReviewWorkspace({ reviewId, documentId }: { reviewId: string; documentId?: string }) {
  const { t } = useI18n()
  const flash = useFlash()
  const navigate = useNavigate()
  const query = useAsync(async (signal) => (await getReview(reviewId, signal)).data, [reviewId])
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const review = query.data

  async function toggleStatus() {
    if (!review || busy || review.archived_at) return
    setBusy(true); setError('')
    try {
      await updateReview(reviewId, { status: review.status === 'completed' ? 'open' : 'completed' })
      await query.reload()
    } catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false) }
  }

  async function archive() {
    setBusy(true); setError('')
    try {
      if (review?.archived_at) await restoreReview(reviewId)
      else await archiveReview(reviewId)
      setArchiving(false)
      await query.reload()
    } catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false) }
  }

  if (!review) return query.error
    ? <Alert variant="error">{query.error.summary}<Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
    : <Spinner />

  return <div className="flex flex-col gap-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <div className="mb-2 text-sm text-muted-foreground"><Link to="/reviews">{t('reviews.title')}</Link></div>
        <div className="flex flex-wrap items-center gap-3"><h1 className="break-words text-2xl font-semibold">{review.title}</h1><Badge variant={review.status === 'completed' ? 'success' : 'accent'}>{t(`reviews.status.${review.status}`)}</Badge></div>
        <button type="button" title={t('reviews.copyLink')} aria-description={t('reviews.copyLink')}
          className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-xs text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(new URL(`/reviews/${encodeURIComponent(review.id)}`, window.location.origin).href)
              flash.success(t('reviews.linkCopied'))
            } catch {
              flash.error(t('reviews.copyLinkFailed'))
            }
          }}><code className="break-all text-left">{review.id}</code><Copy aria-hidden className="size-3 shrink-0" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {!review.archived_at ? <><Button variant={review.status === 'open' ? 'primary' : 'secondary'} disabled={busy} onClick={() => void toggleStatus()}>{review.status === 'completed' ? <RotateCcw className="size-4" /> : <Check className="size-4" />}{t(review.status === 'completed' ? 'reviews.reopen' : 'reviews.complete')}</Button><Button disabled={busy} onClick={() => setEditing(true)}><Pencil className="size-4" />{t('common.edit')}</Button></> : null}
        <Button disabled={busy} onClick={() => review.archived_at ? void archive() : setArchiving(true)}>{review.archived_at ? <RotateCcw className="size-4" /> : <Archive className="size-4" />}{t(review.archived_at ? 'reviews.restore' : 'reviews.archive')}</Button>
      </div>
    </header>
    {error || query.error ? <Alert variant="error">{error || query.error?.summary}</Alert> : null}
    {review.archived_at ? <Alert>{t('reviews.archivedHint')}</Alert> : null}
    <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t('reviews.documents')}</h2><Button size="sm" disabled={!!review.archived_at} onClick={() => { setTitle(''); setError(''); setCreating(true) }}><Plus className="size-4" />{t('common.create')}</Button></div>
        <NavLink end to={`/reviews/${reviewId}`} className={({ isActive }) => cn('rounded-lg px-3 py-2 text-sm no-underline', isActive ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:bg-muted')}>{t('reviews.overview')}</NavLink>
        <nav aria-label={t('reviews.documents')} className="flex max-h-[55vh] flex-col gap-1 overflow-y-auto">
          {review.documents.map((doc) => <NavLink key={doc.id} to={`/reviews/${reviewId}/documents/${doc.id}`} className={({ isActive }) => cn('flex gap-2 rounded-lg px-3 py-2 text-sm no-underline', isActive ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:bg-muted')}><FileText className="mt-0.5 size-4 shrink-0" /><span className="min-w-0 break-words">{doc.title}</span></NavLink>)}
        </nav>
        {review.documents.length === 0 ? <p className="px-3 py-2 text-sm text-muted-foreground">{t('reviews.noDocuments')}</p> : null}
      </aside>
      {documentId ? <ReviewDocumentPanel key={documentId} reviewId={reviewId} documentId={documentId} archived={!!review.archived_at} onSaved={query.reload} />
        : <section className="min-w-0 rounded-xl border border-border bg-card p-6"><h2 className="mb-4 text-lg font-semibold">{t('reviews.overview')}</h2>{review.description ? <MarkdownContent text={review.description} /> : <p className="text-muted-foreground">{t('reviews.noDescription')}</p>}<p className="mt-6 text-sm text-muted-foreground">{t('reviews.contentHint')}</p></section>}
    </div>
    <Modal open={editing} title={t('reviews.edit')} onClose={() => { if (!busy) setEditing(false) }}>
      {editing ? <ReviewForm initial={review} onBusyChange={setBusy} onCancel={() => setEditing(false)} onSubmit={async (input) => { await updateReview(reviewId, input); setEditing(false); await query.reload() }} /> : null}
    </Modal>
    <Modal open={creating} title={t('reviews.newDocument')} onClose={() => { if (!busy) setCreating(false) }}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault()
        if (busy || !title.trim()) return
        setBusy(true); setError('')
        try {
          const { data } = await createReviewDocument(reviewId, { title: title.trim(), markdown: '' })
          setCreating(false)
          await query.reload()
          navigate(`/reviews/${reviewId}/documents/${data.id}?edit=true`)
        } catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
        finally { setBusy(false) }
      }}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label={t('reviews.documentTitle')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} disabled={busy} required autoFocus /></Field>
        <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>{t('common.create')}</Button>
      </form>
    </Modal>
    <ConfirmDialog open={archiving} title={t('reviews.archive')} loading={busy} onCancel={() => setArchiving(false)} onConfirm={() => void archive()}>{t('reviews.archiveConfirm')}</ConfirmDialog>
  </div>
}

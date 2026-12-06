import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { getMyWorkingCopy, updateDocumentContent } from '@/api/documentContent'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { documentContentUpdate } from '@/lib/documentReview'
import type { ContentUpdateResult, WorkingCopy } from '@/types/docs'

export function DocumentContentEditor({ docId, formal, onClose, onSaved }: {
  docId: string
  formal: boolean
  onClose: () => void
  onSaved: (result: ContentUpdateResult) => Promise<unknown>
}) {
  const t = useT()
  const copy = useAsync((signal) => getMyWorkingCopy(docId, signal), [docId])
  return <section className="min-h-0 flex-1 overflow-y-auto bg-background">
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-7">
      <h1 className="font-serif text-2xl font-semibold">{t('docReview.edit')}</h1>
      <p className="text-sm text-muted-foreground">{t(formal ? 'docReview.formalHint' : 'docReview.draftHint')}</p>
      {copy.status === 'loading' ? <Spinner /> : copy.error ? (
        <Alert variant="error">{copy.error.summary} <Button size="sm" variant="secondary" onClick={() => void copy.reload()}>{t('common.retry')}</Button></Alert>
      ) : copy.data && (
        <EditForm key={`${copy.data.base_revision_id}:${copy.data.version}`} docId={docId} original={copy.data}
          formal={formal} onReload={copy.reload} onSaved={onSaved} onClose={onClose} />
      )}
      {(copy.status === 'loading' || copy.error) && <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>}
    </div>
  </section>
}

function EditForm({ docId, original, formal, onSaved, onReload, onClose }: {
  docId: string
  original: WorkingCopy
  formal: boolean
  onSaved: (result: ContentUpdateResult) => Promise<unknown>
  onReload: () => Promise<unknown>
  onClose: () => void
}) {
  const t = useT()
  const [title, setTitle] = useState(original.title)
  const [blocks, setBlocks] = useState(original.blocks)
  const [resolve, setResolve] = useState<string[]>([])
  const [issue, setIssue] = useState<{ message: string; stale: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reset, setReset] = useState(false)
  const input = documentContentUpdate(original, title.trim(), blocks, resolve)
  const changed = input.title !== undefined || input.block_ops !== undefined
  const empty = !title.trim() || blocks.some((block) => !block.content.trim())

  function move(index: number, offset: number) {
    const next = [...blocks]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    setBlocks(next)
  }

  async function save() {
    if (busy || !changed || empty || issue?.stale) return
    setBusy(true)
    setIssue(null)
    try {
      const result = await updateDocumentContent(docId, input)
      await onSaved(result)
      onClose()
    } catch (err) {
      const stale = err instanceof ApiError && ['working_copy_conflict', 'stale_document', 'document_read_only'].includes(err.code)
      setIssue({ message: err instanceof ApiError ? err.summary : t('common.saveFailed'), stale })
    } finally {
      setBusy(false)
    }
  }
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <label className="block space-y-1 text-sm font-semibold">
      <span>{t('docReview.editTitle')}</span>
      <input className="block min-h-10 w-full rounded-md border border-input bg-background px-3 font-normal focus-visible:outline-2 focus-visible:outline-ring"
        required value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
    </label>
    {blocks.map((block, index) => <div className="space-y-1" key={block.block_id}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label className="text-sm font-semibold" htmlFor={`edit-${block.block_id}`}>{t('proposal.block', { n: index + 1 })}</label>
        <div className="flex items-center">
          <Button type="button" variant="ghost" size="icon" disabled={index === 0 || busy} aria-label={t('docReview.moveUp', { n: index + 1 })} onClick={() => move(index, -1)}><ArrowUp aria-hidden /></Button>
          <Button type="button" variant="ghost" size="icon" disabled={index + 1 === blocks.length || busy} aria-label={t('docReview.moveDown', { n: index + 1 })} onClick={() => move(index, 1)}><ArrowDown aria-hidden /></Button>
          <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t('docReview.remove', { n: index + 1 })} onClick={() => setBlocks((all) => all.filter((b) => b.block_id !== block.block_id))}><Trash2 aria-hidden /></Button>
        </div>
      </div>
      <Textarea id={`edit-${block.block_id}`} value={block.content} disabled={busy} required rows={3} className="font-mono text-sm"
        onChange={(event) => setBlocks((all) => all.map((b) => b.block_id === block.block_id ? { ...b, content: event.target.value } : b))} />
    </div>)}
    <Button type="button" variant="secondary" disabled={busy} onClick={() => setBlocks([...blocks, {
      block_id: crypto.randomUUID(), content: '',
    }])}><Plus aria-hidden />{t('docReview.addBlock')}</Button>
    {original.pending.length > 0 && <fieldset className="space-y-2 rounded border border-border p-3">
      <legend className="px-1 text-sm font-semibold">{t('docReview.pending')}</legend>
      <p className="text-xs text-muted-foreground">{t('docReview.pendingHint')}</p>
      {original.pending.map((pending) => <label key={pending.id} className="block text-sm">
        <input type="checkbox" checked={resolve.includes(pending.id)} className="me-2 accent-primary"
          onChange={(event) => setResolve(event.target.checked ? [...resolve, pending.id] : resolve.filter((id) => id !== pending.id))} />
        {t('docReview.pendingDone')} · {pending.reason}
        <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2">{pending.change.before ?? '—'} → {pending.change.after ?? '—'}</pre>
      </label>)}
    </fieldset>}
    {issue && <Alert variant={issue.stale ? 'warning' : 'error'} title={issue.message}>
      {issue.stale && <div className="space-y-2">
        <p>{t('docReview.editConflict')}</p>
        <Button type="button" size="sm" variant="secondary" onClick={() => {
          if (reset) void onReload()
          else setReset(true)
        }}>{t(reset ? 'docReview.discardReload' : 'docReview.refresh')}</Button>
      </div>}
    </Alert>}
    <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-border bg-background py-2">
      <Button type="submit" loading={busy} disabled={empty || !changed || !!issue?.stale}>
        {t(formal ? 'docReview.saveCopy' : 'docReview.publishDraft')}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => {
        if (!changed || window.confirm(t('docReview.discardConfirm'))) onClose()
      }}>{t('common.cancel')}</Button>
    </div>
  </form>
}

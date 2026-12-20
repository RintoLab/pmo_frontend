import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { getCurrentActor } from '@/api/actors'
import { getMyEditingBaseline, writeDocumentContent } from '@/api/documentContent'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { scopedContentUpdate } from '@/lib/documentReview'
import { documentWriteFailure, invalidDocumentResponse } from '@/lib/documentPolicy'
import type { DocumentProjection, ScopedContentUpdateResult } from '@/types/documentPolicy'
import { editingSession, matchesDocument } from './documentProjection'

type EditorProps = {
  docId: string
  document: DocumentProjection | null
  refreshing?: boolean
  leaveGuard?: Ref<() => boolean>
  refreshDocument?: () => Promise<unknown>
  onClose: () => void
  onSaved: (result: ScopedContentUpdateResult) => Promise<unknown>
}

export function DocumentContentEditor(props: EditorProps) {
  const t = useT()
  const { docId, document, onClose } = props
  const session = useAsync(async signal => {
    if (!document) throw invalidDocumentResponse()
    const [{ data }, actor] = await Promise.all([getMyEditingBaseline(docId, signal), getCurrentActor(signal)])
    const value = actor.data.enabled && editingSession(document, data, actor.data.id)
    if (!value) throw invalidDocumentResponse()
    return value
  }, [docId])
  return <section className="min-h-0 flex-1 overflow-y-auto bg-background">
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-7">
      <h1 className="font-serif text-2xl font-semibold">{t('docReview.edit')}</h1>
      {session.status === 'success' ? (
        <EditForm {...props} session={session.data} onReload={async () => {
          await props.refreshDocument?.()
          await session.reload()
        }} />
      ) : <>
        {session.error ? <Alert variant="error">{session.error.code === 'invalid_response' ? t('pub.formatMissing') : session.error.summary} <Button size="sm" onClick={session.reload}>{t('common.retry')}</Button></Alert> : <Spinner />}
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </>}
    </div>
  </section>
}

function EditForm({ docId, document, refreshing, leaveGuard, session, onSaved, onReload, onClose }: EditorProps & {
  session: NonNullable<ReturnType<typeof editingSession>>
  onReload: () => Promise<unknown>
}) {
  const t = useT()
  const { read, format, copy: original } = session
  const formal = read.publish_mode === 'manual'
  const [title, setTitle] = useState(original.title)
  const [blocks, setBlocks] = useState(() => original.blocks.filter(b => b.role !== 'title'))
  const [resolve, setResolve] = useState<string[]>([])
  const [issue, setIssue] = useState<{ message: string; stale: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reset, setReset] = useState(false)
  const input = scopedContentUpdate(read, title, blocks, resolve, format)
  const changed = !!input
  const stale = issue?.stale || !document || document.archived_at != null || !matchesDocument(document, read)
  const empty = read.scope === 'requirement' ? !title.trim() || blocks.some(b => !b.content.trim())
    : !title.trim() && !blocks.some(b => b.content.trim())

  const canLeave = () => !busy && (!changed || window.confirm(t('docReview.discardConfirm')))
  useImperativeHandle(leaveGuard, () => canLeave)

  useEffect(() => {
    if (!changed) return
    const protect = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [changed])

  function move(index: number, offset: number) {
    const next = [...blocks]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    setBlocks(next)
  }

  async function save() {
    if (busy || !input || empty || stale || refreshing) return
    setBusy(true)
    setIssue(null)
    try {
      const result = await writeDocumentContent(docId, input)
      const valid = formal ? result?.outcome === 'working_copy_saved' &&
        (result.current_revision_id === read.current_revision_id || (format === 'legacy' && result.current_revision_id === undefined)) &&
        result.working_copy?.base_revision_id === read.current_revision_id &&
        (format !== 'legacy' || (result.working_copy.actor_id === original.actor_id && !!result.working_copy.id &&
          result.working_copy.version === (original.version ?? 0) + 1)) :
        (result?.outcome === 'published' && !!result.revision?.id && result.previous_revision_id === read.current_revision_id) ||
        (result?.outcome === 'unchanged' && result.current_revision_id === read.current_revision_id)
      if (!valid) throw invalidDocumentResponse()
      const inserted = input.block_ops?.flatMap(op => op.op === 'insert_after' && 'client_ref' in op ? [op.client_ref] : []) ?? []
      if (inserted.length) {
        if (result.outcome === 'unchanged') throw invalidDocumentResponse()
        const ids = inserted.map(ref => result.inserted_block_ids?.[ref])
        const committed = result.outcome === 'published' ? result.revision.blocks : result.working_copy.blocks
        if (new Set(ids).size !== ids.length || ids.some(id => !id || !committed.some(block => block.block_id === id))) {
          throw invalidDocumentResponse()
        }
      }
      await onSaved(result)
      onClose()
    } catch (err) {
      const failure = documentWriteFailure(err)
      setIssue({ message: failure === 'unknown' ? t('pub.unknown') : err instanceof ApiError ? err.summary : t('common.saveFailed'),
        stale: failure !== 'rejected' })
    } finally {
      setBusy(false)
    }
  }
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <p className="break-all text-xs text-muted-foreground">{read.current_revision_id} · {original.actor_id} {original.id && <> · {original.id} v{original.version}</>}</p>
    <p className="text-sm text-muted-foreground">{t(formal ? 'docReview.formalHint' : 'docReview.draftHint')}</p>
    <label className="block space-y-1 text-sm font-semibold">
      <span>{t('docReview.editTitle')}</span>
      <input className="block min-h-10 w-full rounded-md border border-input bg-background px-3 font-normal focus-visible:outline-2 focus-visible:outline-ring"
        required={read.scope === 'requirement'} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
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
      <Textarea id={`edit-${block.block_id}`} value={block.content} disabled={busy} required={read.scope === 'requirement'} rows={3} className="font-mono text-sm"
        onChange={(event) => setBlocks((all) => all.map((b) => b.block_id === block.block_id ? { ...b, content: event.target.value } : b))} />
    </div>)}
    <Button type="button" variant="secondary" disabled={busy} onClick={() => setBlocks([...blocks, {
      block_id: crypto.randomUUID(), content: '',
    }])}><Plus aria-hidden />{t('docReview.addBlock')}</Button>
    {original.pending.length > 0 && <fieldset className="space-y-2 rounded border border-border p-3">
      <legend className="px-1 text-sm font-semibold">{t('docReview.pending')}</legend>
      <p className="text-xs text-muted-foreground">{t('docReview.pendingHint')}</p>
      {original.pending.map((pending) => <label key={pending.id} className="block text-sm">
        <input type="checkbox" disabled={busy} checked={resolve.includes(pending.id)} className="me-2 accent-primary"
          onChange={(event) => setResolve(event.target.checked ? [...resolve, pending.id] : resolve.filter((id) => id !== pending.id))} />
        {t('docReview.pendingDone')} · {pending.reason}
        <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2">{pending.before ?? '—'} → {pending.after ?? '—'}</pre>
      </label>)}
    </fieldset>}
    {(issue || stale) && <Alert variant={stale ? 'warning' : 'error'} title={issue?.message ?? t('pub.editingLost')}>
      {stale && <div className="space-y-2">
        <p>{t('docReview.editConflict')}</p>
        <Button type="button" size="sm" variant="secondary" onClick={() => {
          if (reset) void onReload()
          else setReset(true)
        }}>{t(reset ? 'docReview.discardReload' : 'docReview.refresh')}</Button>
      </div>}
    </Alert>}
    <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-border bg-background py-2">
      <Button type="submit" loading={busy} disabled={empty || !changed || !!stale || refreshing}>
        {t(formal ? 'docReview.saveCopy' : 'docReview.publishDraft')}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => {
        if (canLeave()) onClose()
      }}>{t('common.cancel')}</Button>
    </div>
  </form>
}

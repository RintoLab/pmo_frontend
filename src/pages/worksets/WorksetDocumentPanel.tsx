import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefCallback, type RefObject } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { History, Pencil, RefreshCw, Save } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { draftBookRevisionPath, readDraftBookDiscussion, readDraftBookCurrent, readDraftBookExact } from '@/api/draftBookBusiness'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookWorkspace } from '@/hooks/draftBookWorkspace'
import { readChainProblem } from '@/lib/businessRevision'
import { DraftBookBusinessPanel } from './DraftBookBusinessPanel'
import { getWorksetDocument, getWorksetRevision, listWorksetRevisions, updateWorksetDocument } from '@/api/worksets'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { BusinessModal } from '@/components/docs/BusinessModal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { WorksetDocument, WorksetRevision } from '@/types/worksets'
import { SketchbookDocument } from './SketchbookDocument'
import { documentDraft, readWorksetDraft, storeWorksetDraft } from './worksetDraft'

type DocumentPanelProps = {
  worksetId: string
  archived: boolean
  headingRef?: RefCallback<HTMLHeadingElement>
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
  onSaved: () => Promise<void>
}

export function WorksetDocumentPanel(props: DocumentPanelProps & { documentId: string }) {
  const [params] = useSearchParams()
  const revisionId = params.get('revision')
  const rootId = params.get('annotation') ?? undefined
  return <ReadWorksetDocument {...props} key={JSON.stringify([props.worksetId, props.documentId, revisionId, rootId])} revisionId={revisionId} rootId={rootId} />
}

function ReadWorksetDocument(props: DocumentPanelProps & { documentId: string; revisionId: string | null; rootId?: string }) {
  const { t } = useI18n()
  const { worksetId, documentId, revisionId, rootId } = props
  const chat = useBusinessDraftChat()
  const workspace = useDraftBookWorkspace()
  const query = useAsync(async signal => {
    const target = { bookId: worksetId, itemId: documentId }
    if (revisionId === null) return readDraftBookCurrent(target, signal)
    const exact = await readDraftBookExact(target, revisionId, signal)
    if (rootId !== undefined) {
      if (exact.format !== 'dedicated') throw new ApiError({ status: 404, code: 'root_unavailable', message: t('draftBusiness.rootUnavailable') })
      try { await readDraftBookDiscussion(exact.revision, rootId, signal) }
      catch (error) {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          // A denied root cannot stand in for successful navigation to its revision.
          throw new ApiError({ status: 404, code: 'root_unavailable', message: t('draftBusiness.rootUnavailable') })
        }
        throw error
      }
    }
    return exact
  }, [worksetId, documentId, revisionId, rootId], { clearOnError: true, onError: error => {
    if (error.code !== 'root_unavailable' && readChainProblem(error) === 'access-lost') workspace?.loseAccess(error)
  } })
  useEffect(() => {
    if (!query.error || readChainProblem(query.error) !== 'access-lost' || (rootId !== undefined && query.error.status !== 401)) return
    const id = query.data?.revision?.revisionId ?? revisionId
    if (id && [worksetId, documentId, id].every(value => /^[A-Za-z0-9_-]+$/.test(value))) {
      chat?.clearDraftLink(draftBookRevisionPath({ bookId: worksetId, itemId: documentId, revisionId: id }))
    }
  }, [chat, worksetId, documentId, revisionId, rootId, query.data, query.error])
  if (query.error) return <Alert variant="error">{query.error.summary}<Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
  if (query.status !== 'success') return <Spinner />
  const snapshot = query.data
  if (snapshot.revision && (snapshot.format === 'dedicated' || revisionId !== null)) {
    return <DraftBookBusinessPanel {...props} key={snapshot.revision.revisionId} snapshot={snapshot} fixed={revisionId !== null} rootId={rootId} onReload={query.reload} />
  }
  return <DocumentEditor {...props} initial={{ ...snapshot.content, id: documentId, workset_id: worksetId,
    version: snapshot.revision?.version ?? ('version' in snapshot ? snapshot.version : 0), inserted_at: snapshot.insertedAt, updated_at: snapshot.insertedAt }} />
}

function DocumentEditor({ worksetId, initial, archived, headingRef, onSaved }: DocumentPanelProps & { initial: WorksetDocument }) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const workspace = useDraftBookWorkspace()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const [current, setCurrent] = useState(initial)
  const [recovered] = useState(() => readWorksetDraft(initial.id))
  const [draft, setDraft] = useState(() => recovered ?? documentDraft(initial))
  const [editing, setEditing] = useState(!!recovered || params.get('edit') === 'true')
  const [preview, setPreview] = useState(false)
  const [history, setHistory] = useState(false)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const setHeading = useCallback((node: HTMLHeadingElement | null) => {
    heading.current = node
    return headingRef?.(node)
  }, [headingRef])
  const [discarding, setDiscarding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [committedWithoutDetails, setCommittedWithoutDetails] = useState(false)
  const activity = useRef<AbortController | null>(null)
  const [conflict, setConflict] = useState(false)
  const [latest, setLatest] = useState<WorksetDocument | null>(null)
  const dirty = draft.title !== current.title || draft.markdown !== current.markdown

  useLayoutEffect(() => {
    const mounted = new AbortController()
    activity.current = mounted
    return () => mounted.abort()
  }, [])
  useEffect(() => { storeWorksetDraft(initial.id, dirty ? draft : null) }, [initial.id, dirty, draft])
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])

  async function save(baseVersion = draft.base_version) {
    if (busy || archived || !draft.title.trim()) return
    setBusy(true)
    const signal = activity.current?.signal
    try {
      const { data } = await updateWorksetDocument(worksetId, current.id, { ...draft, title: draft.title.trim(), base_version: baseVersion })
      if (signal?.aborted) return
      if ('result' in data && data.result === 'committed') {
        storeWorksetDraft(initial.id, null)
        setDraft(documentDraft(current)); setCommittedWithoutDetails(true)
        workspace?.reconcileCommitted()
        return
      }
      setCurrent(data); setDraft(documentDraft(data)); setEditing(false); setPreview(false); setConflict(false); setLatest(null)
      setParams((previous) => { const next = new URLSearchParams(previous); next.delete('edit'); return next }, { replace: true, state })
      await onSaved()
    } catch (err) {
      if (signal?.aborted) return
      if (err instanceof ApiError && err.status === 401) { workspace?.loseAccess(err); return }
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
      if (err instanceof ApiError && err.code === 'stale_review_document') { setConflict(true); setLatest(null) }
    } finally { if (!signal?.aborted) setBusy(false) }
  }

  async function refresh() {
    setBusy(true)
    try {
      const { data } = await getWorksetDocument(worksetId, current.id)
      if (conflict || dirty) setLatest(data)
      else { setCurrent(data); setDraft(documentDraft(data)); await onSaved() }
    } catch (err) {
      if (err instanceof ApiError && readChainProblem(err) === 'access-lost') workspace?.loseAccess(err)
      else flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    }
    finally { setBusy(false) }
  }

  function discard() {
    setDraft(documentDraft(current)); setEditing(false); setDiscarding(false); setConflict(false); setLatest(null)
  }

  if (committedWithoutDetails) return <Alert>{t('draftBusiness.committed')}</Alert>
  const editMode = editing && !archived
  return <section className="workset-editor flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-3 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
      <div className="min-w-0 flex-1 basis-40"><h1 ref={setHeading} tabIndex={-1} className="wrap-anywhere text-xl font-semibold">{current.title}</h1><p className="mt-1 text-xs text-muted-foreground">{t('worksets.version', { n: current.version })} · {new Date(current.updated_at).toLocaleString(locale)}</p><p className="text-xs text-muted-foreground">{t('draftBusiness.legacyNotice')}</p><code className="text-xs wrap-anywhere text-muted-foreground">{current.id}</code></div>
      <div className="flex flex-wrap gap-2">
        {!editMode ? <><Button ref={historyTrigger} size="sm" onClick={() => setHistory(true)}><History className="size-4" />{t('worksets.history')}</Button><Button size="sm" loading={busy} onClick={() => void refresh()}><RefreshCw className="size-4" />{t('worksets.refresh')}</Button>{!archived ? <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-4" />{t('common.edit')}</Button> : null}</> : null}
      </div>
    </div>
    {recovered && dirty ? <p role="status" className="text-sm text-muted-foreground">{t('worksets.recoveredDraft')}</p> : null}
    {editMode ? <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); if (!conflict) void save() }}>
      <Field label={t('worksets.documentTitle')}><TextInput value={draft.title} maxLength={255} required disabled={busy} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
      {conflict ? <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
        <p className="text-sm">{t('worksets.conflictHint')}</p>
        <Button className="self-start" loading={busy} onClick={() => void refresh()}>{t('worksets.loadLatest')}</Button>
        {latest ? <><p className="text-sm font-semibold wrap-anywhere">{t('worksets.latestVersion', { n: latest.version })} · {latest.title}</p><div className="max-h-72 overflow-auto rounded border border-border bg-card p-3"><MarkdownContent text={latest.markdown} /></div><p className="text-sm text-muted-foreground">{t('worksets.mergeHint')}</p></> : null}
      </div> : null}
      <div className="flex items-center justify-between"><span className="text-sm font-semibold">Markdown</span><Button size="sm" onClick={() => setPreview(!preview)}>{t(preview ? 'common.edit' : 'worksets.preview')}</Button></div>
      {preview ? <div className="min-h-80 rounded-lg border border-border p-4"><MarkdownContent text={draft.markdown} /></div>
        : <TextArea aria-label={t('worksets.markdown')} className="min-h-[48vh] resize-y font-mono text-sm leading-relaxed" value={draft.markdown} rows={20} disabled={busy} spellCheck={false} onChange={(e) => setDraft({ ...draft, markdown: e.target.value })} />}
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{t('worksets.saveHint')}</p><div className="flex min-w-0 flex-wrap gap-2"><Button disabled={busy} onClick={() => dirty ? setDiscarding(true) : discard()}>{t('common.cancel')}</Button>{conflict ? <Button variant="primary" loading={busy} disabled={!latest || !draft.title.trim()} onClick={() => { if (latest) void save(latest.version) }}>{t('worksets.saveMerged')}</Button> : <Button type="submit" variant="primary" loading={busy} disabled={!draft.title.trim()}><Save className="size-4" />{t('common.save')}</Button>}</div></div>
    </form> : current.markdown ? <SketchbookDocument key={`${current.id}:${current.version}`} markdown={current.markdown} /> : <p className="py-12 text-center text-muted-foreground">{t('worksets.emptyDocument')}</p>}
    {history ? <WorksetHistory trigger={historyTrigger} heading={heading} worksetId={worksetId} documentId={current.id} archived={archived} onClose={() => setHistory(false)} onRestore={(revision) => {
      setDraft({ title: revision.title, markdown: revision.markdown, base_version: current.version }); setEditing(true); setHistory(false); setPreview(false)
    }} /> : null}
    <ConfirmDialog open={discarding} title={t('worksets.discard')} onCancel={() => setDiscarding(false)} onConfirm={discard}>{t('worksets.discardConfirm')}</ConfirmDialog>
  </section>
}

function WorksetHistory({ trigger, heading, worksetId, documentId, archived, onClose, onRestore }: {
  trigger: RefObject<HTMLButtonElement | null>
  heading: RefObject<HTMLHeadingElement | null>
  worksetId: string; documentId: string; archived: boolean; onClose: () => void; onRestore: (revision: WorksetRevision) => void }) {
  const { t, locale } = useI18n()
  const workspace = useDraftBookWorkspace()
  const historyRead = { clearOnError: true, onError: (error: ApiError) => {
    if (error.status === 401) workspace?.loseAccess(error)
  } }
  const revisions = useAsync(async (signal) => (await listWorksetRevisions(worksetId, documentId, signal)).data, [worksetId, documentId], historyRead)
  const [selected, setSelected] = useState('')
  const revisionId = selected || revisions.data?.[0]?.id
  const revision = useAsync(async (signal) => revisionId ? (await getWorksetRevision(worksetId, documentId, revisionId, signal)).data : null, [worksetId, documentId, revisionId], historyRead)
  const shown = revisions.status === 'success' && revision.status === 'success' && revision.data?.id === revisionId ? revision.data : null
  return <BusinessModal trigger={trigger} heading={heading} open title={t('worksets.history')} onClose={onClose} zoomed footer={<><Button onClick={onClose}>{t('common.close')}</Button><Button variant="primary" disabled={archived || !shown} onClick={() => { if (shown) onRestore(shown) }}>{t('worksets.editRevision')}</Button></>}>
    {revisions.error ? <Alert variant="error">{revisions.error.summary}<Button onClick={() => void revisions.reload()}>{t('common.retry')}</Button></Alert> : null}
    {revision.error ? <Alert variant="error">{revision.error.summary}<Button onClick={() => void revision.reload()}>{t('common.retry')}</Button></Alert> : null}
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[210px_minmax(0,1fr)]">
      <nav className="flex max-h-[55vh] flex-col gap-1 overflow-auto" aria-label={t('worksets.history')}>
        {(revisions.data ?? []).map((item) => <button key={item.id} type="button" aria-current={item.id === revisionId ? 'true' : undefined} className={cn('rounded-lg p-3 text-left text-sm', item.id === revisionId ? 'bg-primary-soft text-primary' : 'hover:bg-muted')} onClick={() => { if (item.id !== revisionId) { revision.clear(); setSelected(item.id) } }}>{t('worksets.version', { n: item.version })}<span className="mt-1 block text-xs text-muted-foreground">{new Date(item.inserted_at).toLocaleString(locale)}</span></button>)}
      </nav>
      <div className="min-w-0 max-h-[55vh] overflow-auto">{revision.status === 'loading' || revisions.status === 'loading' ? <Spinner /> : shown ? <><h3 className="mb-3 font-semibold wrap-anywhere">{shown.title}</h3><MarkdownContent text={shown.markdown} /></> : null}</div>
    </div>
  </BusinessModal>
}

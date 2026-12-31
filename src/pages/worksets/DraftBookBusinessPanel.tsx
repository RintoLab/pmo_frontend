import { useCallback, useLayoutEffect, useRef, useState, type RefCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { History, Pencil, RefreshCw, Save } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { listActors } from '@/api/actors'
import { draftBookRevisionPath, readDraftBookCurrent, readDraftBookExact, saveDraftBookRevision, type DraftBookRevision } from '@/api/draftBookBusiness'
import { DocumentLabels } from '@/components/labels/ResourceLabels'
import { getWorkset, listWorksetRevisions } from '@/api/worksets'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { BusinessComparison } from '@/components/docs/BusinessComparison'
import { BusinessModal } from '@/components/docs/BusinessModal'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookUnsaved, useDraftBookWorkspace } from '@/hooks/draftBookWorkspace'
import { useDraftBookUploads } from '@/hooks/useDraftBookUploads'
import { useI18n } from '@/i18n/context'
import {
  applyMarkdownTextareaEdit, confirmDraftBase, draftSaveInput, editDraft, markDraftConflict, markDraftUnknown, showConflictVersion, startDraftEditor,
  type DraftEditor,
} from '@/lib/businessDraftEditor'
import { readChainProblem, sameRevision, writeProblem, type RevisionIdentity } from '@/lib/businessRevision'
import { readBusinessComparison } from '@/lib/businessRevisionView'
import type { WorksetRevisionSummary } from '@/types/worksets'
import { DraftBookAttachmentPicker } from './DraftBookAttachmentPicker'

export function DraftBookBusinessPanel({ snapshot, fixed, rootId, archived, onReload, onSaved, headingRef, outlineTarget, onOutlineJump }: {
  snapshot: DraftBookRevision
  fixed: boolean
  rootId?: string
  archived: boolean
  onReload: () => Promise<void>
  onSaved: () => Promise<void>
  headingRef?: RefCallback<HTMLHeadingElement>
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
}) {
  const { t } = useI18n()
  const revision = snapshot.revision
  const chat = useBusinessDraftChat()
  const workspace = useDraftBookWorkspace()
  const [params, setParams] = useSearchParams()
  const [editor, setEditor] = useState<DraftEditor | null>(() => !fixed && !archived && params.get('edit') === 'true' ? startDraftEditor(snapshot) : null)
  const [inHistory, setInHistory] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [pending, setPending] = useState(false)
  const [access, setAccess] = useState<'allowed' | 'lost' | 'committed'>('allowed')
  const [canEdit, setCanEdit] = useState(!archived)
  const [error, setError] = useState('')
  const mounted = useRef<AbortController | null>(null)
  const lock = useRef(false)
  const historyButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const setHeading = useCallback((node: HTMLHeadingElement | null) => {
    heading.current = node
    return headingRef?.(node)
  }, [headingRef])
  const back = draftBookRevisionPath(revision).split('?')[0]
  const uploads = useDraftBookUploads(revision.bookId, onHistoryReadError)
  useDraftBookUnsaved(Boolean(editor && (uploads.entries.length || pending || editor.stage !== 'editing' ||
    editor.input.title !== editor.base.content.title || editor.input.markdown !== editor.base.content.markdown)))

  useLayoutEffect(() => {
    const activity = new AbortController()
    mounted.current = activity
    return () => activity.abort()
  }, [])

  function clearEditParam() {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      next.delete('edit')
      return next
    }, { replace: true })
  }

  function removePrivateData(result: 'lost' | 'committed', error?: ApiError) {
    mounted.current?.abort()
    chat?.clearDraftLink(key => key.startsWith(`${back}?`))
    uploads.clear(); setEditor(null); setInHistory(false); setError(''); setAccess(result)
    if (result === 'committed') workspace?.reconcileCommitted()
    else if (error) workspace?.loseAccess(error)
  }

  function onHistoryReadError(error: ApiError) {
    const signal = mounted.current?.signal
    if (!signal || signal.aborted || readChainProblem(error) !== 'access-lost') return
    if (error.status === 401) { removePrivateData('lost', error); return }
    // A particular history view may be unavailable while the currently viewed version is still readable.
    void readDraftBookExact(revision, revision.revisionId, signal).catch(cause => {
      if (!signal.aborted && cause instanceof ApiError && readChainProblem(cause) === 'access-lost') removePrivateData('lost', cause)
    })
  }

  async function withRead(action: (activity: AbortController) => Promise<void>) {
    const activity = mounted.current
    if (!activity || activity.signal.aborted || lock.current) return
    lock.current = true; setPending(true); setError('')
    try { await action(activity) }
    catch (e) {
      if (activity.signal.aborted) return
      if (e instanceof ApiError && readChainProblem(e) === 'access-lost') removePrivateData('lost', e)
      else setError(e instanceof ApiError ? e.summary : t('common.saveFailed'))
    } finally { lock.current = false; if (!activity.signal.aborted) setPending(false) }
  }

  function copyFrom(older: DraftBookRevision = snapshot) {
    if (!canEdit || fixed || workspace?.mayReplaceDraft() === false) return
    void withRead(async ({ signal }) => {
      const current = await readDraftBookCurrent(revision, signal)
      if (signal.aborted) return
      let copy = current
      if (older !== snapshot) {
        try { copy = await readDraftBookExact(older.revision, older.revision.revisionId, signal) }
        catch (cause) {
          if (!signal.aborted && cause instanceof ApiError) { onHistoryReadError(cause); setError(cause.summary) }
          return
        }
      }
      if (signal.aborted) return
      setEditor(startDraftEditor(current, copy))
      setInHistory(false)
    })
  }

  function loadLatest(editor: DraftEditor) {
    void withRead(async ({ signal }) => {
      const current = await readDraftBookCurrent(revision, signal)
      if (signal.aborted) return
      setEditor(showConflictVersion(editor, current))
    })
  }

  async function save(current: DraftEditor) {
    const files = uploads.submission()
    if (!files || !canEdit || !current.input.title.trim()) return
    const input = draftSaveInput(editDraft(current, { ...current.input, markdown: files.withAttachments(current.input.markdown) }))
    if (!input) return
    await withRead(async ({ signal }) => {
      let result
      try { result = await saveDraftBookRevision(current.base.revision, input) }
      catch (error) {
        if (signal.aborted) return
        if (error instanceof ApiError && error.status === 401) { removePrivateData('lost', error); return }
        const problem = writeProblem(error)
        if (problem === 'conflict') setEditor(markDraftConflict(current))
        if (problem === 'unknown') setEditor(markDraftUnknown(current))
        if (problem === 'not-authorized') {
          setCanEdit(false)
          // Independently determine whether reading the draft's base is still allowed.
          await readDraftBookExact(current.base.revision, current.base.revision.revisionId, signal)
        }
        setError(problem === 'unknown' ? t('draftBusiness.unknown') : error instanceof ApiError ? error.summary : t('common.saveFailed'))
        return
      }
      if (signal.aborted) return
      if (result === 'committed') { removePrivateData('committed'); return }
      uploads.clear(); setEditor(null); clearEditParam()
      if (result === 'unchanged' && sameRevision(current.base.revision, snapshot.revision)) return
      // A directory refresh failure cannot turn an accepted write into a retryable error.
      await onReload()
      await onSaved().catch(() => undefined)
    })
  }

  function cancelEditor() { uploads.clear(); setEditor(null); setDiscard(false); setError(''); clearEditParam() }

  if (access !== 'allowed') return <Alert>{t(access === 'committed' ? 'draftBusiness.committed' : 'draftBusiness.accessLost')}</Alert>
  const diff = editor?.stage === 'conflict' && editor.latest ? {
    kind: 'ready' as const,
    before: { revision: editor.base.revision, title: editor.base.content.title, source: editor.base.content.markdown },
    after: { revision: editor.latest.revision, title: editor.latest.content.title, source: editor.latest.content.markdown },
  } : null
  const frozen = pending || !canEdit || editor?.stage === 'unknown'
  const manuscriptLabels = <DocumentLabels documentId={snapshot.contentRef.documentId} title={snapshot.content.title}
    editable={!archived} history={fixed} recheckHost={async signal => {
      const book = (await getWorkset(revision.bookId, signal)).data
      return book.id === revision.bookId && !book.archived_at && book.documents.some(
        row => row.id === revision.itemId && 'content_document_id' in row && row.content_document_id === snapshot.contentRef.documentId,
      )
    }} />
  return <>
    {editor ? <section className="workset-editor mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-5 sm:p-8">
      <h1 ref={setHeading} tabIndex={-1} className="wrap-anywhere text-xl font-semibold">{snapshot.content.title}</h1>
      <div className="text-sm text-muted-foreground">{t('draftBusiness.originAndBase', { n: editor.source.version, base: editor.base.revision.version })}</div>
      {error && <Alert variant="error">{error}</Alert>}
      <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); void save(editor) }}>
        <Field label={t('worksets.documentTitle')}><TextInput value={editor.input.title} maxLength={255} required disabled={frozen}
          onChange={event => setEditor(editDraft(editor, { ...editor.input, title: event.target.value }))} /></Field>
        <Field label={t('worksets.markdown')}><TextArea rows={18} disabled={frozen} value={editor.input.markdown} className="font-mono"
          onChange={event => setEditor(editDraft(editor, { ...editor.input, markdown: applyMarkdownTextareaEdit(editor.input.markdown, event.target.value) }))} /></Field>
        <DraftBookAttachmentPicker queue={uploads} disabled={frozen || editor.stage !== 'editing'}
          onSelect={files => uploads.add(files, { document_id: revision.itemId, base_version: editor.base.revision.version })} />
        {editor.stage === 'conflict' && <div className="flex flex-col items-start gap-2">
          <Button loading={pending} disabled={!canEdit} onClick={() => loadLatest(editor)}>{t('worksets.loadLatest')}</Button>
          {diff && editor.latest && <><BusinessComparison view={diff} />
            <Button disabled={frozen} onClick={() => { if (editor.latest) setEditor(confirmDraftBase(editor, editor.latest)) }}>{t('draftBusiness.confirmBase')}</Button></>}
        </div>}
        {editor.stage === 'unknown' && <Button loading={pending} onClick={() => void withRead(async ({ signal }) => {
          const head = await readDraftBookCurrent(revision, signal)
          if (!signal.aborted && head.revision) setError(t('draftBusiness.currentUnknown', { n: head.revision.version }))
        })}>{t('worksets.loadLatest')}</Button>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => setDiscard(true)}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={pending} disabled={frozen || uploads.blocked || editor.stage !== 'editing' || !editor.input.title.trim()}><Save aria-hidden />{t('common.save')}</Button>
        </div>
      </form>
    </section> : (
      <ConnectedRevisionReader
        key={`${snapshot.contentRef.documentId}:${snapshot.contentRef.revisionId}`}
        revisionRef={snapshot.contentRef}
        blocks={snapshot.blocks}
        title={snapshot.content.title}
        enableReferenceResolution={false}
        readOnly={archived}
        readOnlyReason={archived ? t('worksets.archivedHint') : null}
        initialAnnotationId={rootId}
        headingRef={setHeading}
        outlineTarget={outlineTarget}
        onOutlineJump={onOutlineJump}
        chatTargetKey={draftBookRevisionPath(revision)}
        reread={async (signal) => (await readDraftBookExact(revision, revision.revisionId, signal)).contentRef}
        onAccessLost={removePrivateData}
        statusLabel={t('worksets.version', { n: revision.version })}
        auxTarget={outlineTarget}
        auxContent={outlineTarget ? manuscriptLabels : undefined}
        bannerSlot={<>{error && <Alert variant="error" className="mb-3">{error}</Alert>}{!outlineTarget && manuscriptLabels}</>}
        actionsSlot={
          <>
            {fixed ? <Link className="text-primary underline" to={back}>{t('draftBusiness.current')}</Link> : <>
              <Button ref={historyButton} size="sm" onClick={() => setInHistory(true)}><History aria-hidden />{t('worksets.history')}</Button>
              <Button size="sm" loading={pending} onClick={() => { if (workspace?.mayReplaceDraft() !== false) void onReload() }}><RefreshCw aria-hidden />{t('worksets.refresh')}</Button>
              {canEdit && <Button size="sm" loading={pending} onClick={() => copyFrom()}><Pencil aria-hidden />{t('common.edit')}</Button>}
            </>}
          </>
        }
      />
    )}
    {inHistory && <DraftBookHistory current={revision} heading={heading} trigger={historyButton} busy={pending}
      onClose={() => { if (!pending) setInHistory(false) }} onReadError={onHistoryReadError} onCopy={canEdit ? copyFrom : undefined} />}
    {discard && <ConfirmDialog open title={t('worksets.discard')} onCancel={() => setDiscard(false)} onConfirm={cancelEditor}>{t('worksets.discardConfirm')}</ConfirmDialog>}
  </>
}

function DraftBookHistory({ current, heading, trigger, busy, onClose, onReadError, onCopy }: {
  current: RevisionIdentity
  heading: React.RefObject<HTMLHeadingElement | null>
  trigger: React.RefObject<HTMLButtonElement | null>
  busy: boolean
  onClose: () => void
  onReadError: (error: ApiError) => void
  onCopy?: (snapshot: DraftBookRevision) => void
}) {
  const { t } = useI18n()
  const [selected, select] = useState('')
  const [other, setOther] = useState('')
  const directory = useAsync(async signal => (await listWorksetRevisions(current.bookId, current.itemId, signal)).data.filter(row => row.document_id === current.itemId), [current.bookId, current.itemId], { clearOnError: true, onError: onReadError })
  const rows = directory.status === 'success' ? directory.data : []
  const choice = rows.find(row => row.id === selected) ?? rows[0]
  return <BusinessModal open zoomed trigger={trigger} heading={heading} title={t('worksets.history')} onClose={onClose}>
    {directory.error && <Alert variant="error">{directory.error.summary}</Alert>}
    {directory.status === 'loading' && <Spinner />}
    {choice && <div className="grid min-w-0 gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label={t('worksets.history')} className="flex max-h-[50vh] flex-col gap-1 overflow-auto">
        {rows.map(row => <Button key={row.id} aria-current={choice.id === row.id ? 'true' : undefined}
          variant={choice.id === row.id ? 'secondary' : 'ghost'} onClick={() => { if (!busy) { select(row.id); setOther('') } }}>{t('worksets.version', { n: row.version })}</Button>)}
      </nav>
      <div className="min-w-0">
        <label>{t('draftBusiness.compare')} <select disabled={busy} value={other} onChange={event => setOther(event.target.value)}>
          <option value="">{t('draftBusiness.noComparison')}</option>
          {rows.filter(row => row.id !== choice.id).map(row => <option key={row.id} value={row.id}>{t('worksets.version', { n: row.version })}</option>)}
        </select></label>
        <HistoryBody key={`${choice.id}:${other}`} target={current} choice={choice} other={rows.find(row => row.id === other)} busy={busy} onReadError={onReadError} onCopy={onCopy} />
      </div>
    </div>}
  </BusinessModal>
}

function HistoryBody({ choice, other, target, busy, onCopy, onReadError }: {
  target: RevisionIdentity; choice: WorksetRevisionSummary; other?: WorksetRevisionSummary; busy: boolean; onCopy?: (snapshot: DraftBookRevision) => void
  onReadError: (error: ApiError) => void
}) {
  const { t, locale } = useI18n()
  const read = useAsync(async signal => {
    const selected = { ...target, revisionId: choice.id, version: choice.version }
    const exact = async (rev: RevisionIdentity, request: AbortSignal) => {
      try {
        const data = await readDraftBookExact(rev, rev.revisionId, request)
        if (!sameRevision(data.revision, rev)) throw new Error('Wrong business revision')
        return data
      } catch (error) {
        if (!request.aborted && error instanceof ApiError) onReadError(error)
        throw error
      }
    }
    if (other) {
      const opposite = { ...target, revisionId: other.id, version: other.version }
      const [first, second] = selected.version < opposite.version ? [selected, opposite] : [opposite, selected]
      const documents = new Set<string>()
      const comparison = await readBusinessComparison(first, second, async (rev, request) => {
        const snapshot = await exact(rev, request)
        documents.add(snapshot.contentRef.documentId)
        return { revision: snapshot.revision, title: snapshot.content.title, source: snapshot.content.markdown }
      }, signal)
      return { comparison, documentId: documents.size === 1 && comparison.kind === 'ready' ? [...documents][0] : undefined }
    }
    return { document: await exact(selected, signal) }
  }, [choice.id, other?.id])
  const creatorId = read.status === 'success' ? read.data.document?.creatorId : undefined
  const actors = useAsync(async signal => creatorId ? (await listActors(signal)).data : [], [creatorId], {
    clearOnError: true, onError: error => { if (error.status === 401) onReadError(error) },
  })
  if (read.status !== 'success') return read.error ? <Alert variant="error">{read.error.summary}</Alert> : <Spinner />
  if (read.data.comparison) return <><BusinessComparison view={read.data.comparison} />
    {read.data.documentId && <DocumentLabels documentId={read.data.documentId} title={t('worksets.history')} editable={false} history />}
  </>
  const row = read.data.document
  return <div className="mt-2 space-y-3">
    <h3 className="wrap-anywhere font-semibold">{row.content.title}</h3>
    <div className="text-xs text-muted-foreground">
      <time dateTime={row.insertedAt}>{new Date(row.insertedAt).toLocaleString(locale)}</time>
      {creatorId && <span className="ml-2">{(actors.status === 'success' && actors.data.find(actor => actor.id === creatorId)?.name) || t('businessReader.unknown')}</span>}
    </div>
    <pre className="max-h-[48vh] overflow-auto whitespace-pre-wrap wrap-anywhere">{row.content.markdown}</pre>
    <DocumentLabels documentId={row.contentRef.documentId} title={row.content.title} editable={false} history />
    <div className="flex flex-wrap items-center gap-2">
      <Link to={draftBookRevisionPath(row.revision)} className="text-primary underline">{t('draftBusiness.openRevision')}</Link>
      {onCopy && <Button disabled={busy} onClick={() => onCopy(row)}>{t('worksets.editRevision')}</Button>}
    </div>
  </div>
}

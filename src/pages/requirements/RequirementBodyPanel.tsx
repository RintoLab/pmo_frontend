import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  createRequirementDiscussion, listRequirementBodyRevisions, normalizedRequirementDescription,
  readCurrentRequirementBody, readExactRequirementBody, readRequirementAttachment, readRequirementDiscussions,
  replyRequirementDiscussion, requirementPath, requirementRevisionPath, setRequirementDiscussionClosed, uploadRequirementAttachment, writeRequirementBody,
  type BodySummary, type CurrentRequirementBody, type ExactRequirementBody,
} from '@/api/requirementBody'
import { ApiError } from '@/api/errors'
import { BlockView } from '@/components/docs/BlockView'
import { BusinessComparison } from '@/components/docs/BusinessComparison'
import { BusinessReader } from '@/components/docs/BusinessReader'
import { BusinessRevisionReader } from '@/components/docs/BusinessRevisionReader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { TextArea } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useBusinessUploads } from '@/hooks/useDraftBookUploads'
import { DraftBookAttachmentPicker } from '@/pages/worksets/DraftBookAttachmentPicker'
import { useI18n, useT } from '@/i18n/context'
import { applyMarkdownTextareaEdit } from '@/lib/businessDraftEditor'
import { readChainProblem, writeProblem, type RequirementRevisionIdentity } from '@/lib/businessRevision'
import { bodyMergeFields, bodyPatch, bodyRebaseInput, startBodyDraft, type BodyDraft } from '@/lib/requirementBodyDraft'

export type EditField = 'title' | 'description'
export type BodyEditRequest = { field: EditField }
type Access = 'lost' | 'committed'
type Props = {
  id: string
  archived: boolean
  fixed?: { revisionId: string; rootId?: string }
  editRequest?: BodyEditRequest | null
  onCloseEditor?: () => void
  onSaved: () => void
  onAccessLost?: (result: Access, error?: ApiError) => void
  onDirtyChange?: (dirty: boolean) => void
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
}

function requirementRevision(requirementId: string, revisionId: string): RequirementRevisionIdentity {
  return { source: 'requirement_body', requirementId, revisionId }
}

function comparisonSide(body: Extract<CurrentRequirementBody, { format: 'dedicated' }> | ExactRequirementBody) {
  return { revision: body.revision, title: body.input.title, source: body.input.description }
}

const usableId = /^[A-Za-z0-9_-]+$/

/** The route identity owns the current read, editor, history and in-flight writes. */
export function RequirementBodyPanel(props: Props) {
  return <BodyPanel key={JSON.stringify([props.id, props.fixed?.revisionId, props.fixed?.rootId])} {...props} />
}

function BodyPanel({ id, fixed, archived, editRequest, onCloseEditor, onSaved, onAccessLost, onDirtyChange, outlineTarget, onOutlineJump }: Props) {
  const { t } = useI18n()
  const credential = useDraftBookCredentialLoss()
  const chat = useBusinessDraftChat()
  const [access, setAccess] = useState<Access>()
  const [history, setHistory] = useState(false)
  const [draft, setDraft] = useState<BodyDraft | null>(null)
  const [focus, setFocus] = useState<EditField>('title')
  const [busy, setBusy] = useState(false)
  const [denyWrite, setDenyWrite] = useState(false)
  const [message, setMessage] = useState('')
  const [normalized, setNormalized] = useState<{ display: string; description: string }>()
  const [readerDirty, setReaderDirty] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [matchedFields, setMatchedFields] = useState<readonly EditField[]>([])
  const [receipt, setReceipt] = useState<{ revisionId: string | null; unchanged: boolean }>()
  const active = useRef<AbortController | null>(null)
  const lock = useRef(false)
  const pendingEdit = useRef<BodyEditRequest | null>(null)
  const historyButton = useRef<HTMLButtonElement>(null)
  const stop = useRef<() => void>(() => {})
  const uploads = useBusinessUploads((error, signal) => {
    if (signal.aborted) return
    if (error.status === 401) forget('lost', error)
    else void readCurrentRequirementBody(id, signal).catch(cause => {
      if (!signal.aborted && cause instanceof ApiError && readChainProblem(cause) === 'access-lost') forget('lost', cause)
    })
  })
  const clearUploads = uploads.clear
  const dirty = busy || readerDirty || !!uploads.entries.length || Boolean(draft && (draft.stage !== 'editing' || bodyPatch(draft)))

  const current = useAsync(signal => fixed ? Promise.resolve(null) : readCurrentRequirementBody(id, signal), [id, fixed?.revisionId], {
    clearOnError: true, onError: error => {
      if (readChainProblem(error) === 'access-lost') forget('lost', error)
    },
  })
  stop.current = current.clear

  function forget(result: Access, error?: ApiError) {
    active.current?.abort()
    stop.current(); clearUploads()
    chat?.clearDraftLink(key => key.startsWith(`${requirementPath(id)}?`))
    setDraft(null); setHistory(false); setNormalized(undefined); setReceipt(undefined); setMatchedFields([]); setMessage(''); setAccess(result)
    onAccessLost?.(result, error)
    if (error?.status === 401) credential?.report(error)
  }

  useLayoutEffect(() => {
    const activity = new AbortController()
    active.current = activity
    return () => activity.abort()
  }, [])
  useLayoutEffect(() => credential?.subscribe(() => {
    active.current?.abort(); stop.current(); clearUploads(); setAccess('lost'); setDraft(null); setHistory(false); setNormalized(undefined); setMatchedFields([]); setReceipt(undefined)
    chat?.clearDraftLink(key => key.startsWith(`${requirementPath(id)}?`))
  }), [id, chat, credential, clearUploads])
  useLayoutEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])
  useEffect(() => {
    if (!editRequest || pendingEdit.current === editRequest) return
    // The card can mount with an edit request already present. Do not consume
    // it in an effect setup that Strict Mode tears down before the read completes.
    // Changing the read or priority does not reopen the editor.
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled || pendingEdit.current === editRequest) return
      pendingEdit.current = editRequest
      void edit(editRequest.field)
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest])

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const signal = active.current?.signal
    if (!signal || signal.aborted || lock.current) return
    lock.current = true; setBusy(true); setMessage('')
    try { await work(signal) }
    catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError && readChainProblem(error) === 'access-lost') forget('lost', error)
      else setMessage(error instanceof ApiError ? error.summary : t('common.loadFailed'))
    } finally { lock.current = false; if (!signal.aborted) setBusy(false) }
  }
  async function edit(field: EditField) {
    if (fixed || archived || denyWrite || access || draft || readerDirty) return
    await run(async signal => {
      const base = await readCurrentRequirementBody(id, signal)
      if (signal.aborted) return
      setFocus(field); setDraft(startBodyDraft(base)); setReceipt(undefined)
    })
  }
  function cancel() {
    clearUploads(); setDraft(null); setMatchedFields([]); setNormalized(undefined); setDiscard(false); setMessage(''); onCloseEditor?.()
  }
  function readNewBase(previous: BodyDraft) {
    void run(async signal => {
      const latest = await readCurrentRequirementBody(id, signal)
      if (signal.aborted) return
      if (latest.format !== previous.base.format) { setMessage(t('requirementBody.sourceChanged')); return }
      setDraft({ ...previous, stage: 'conflict', latest })
    })
  }
  function confirmBase(previous: BodyDraft, latest: CurrentRequirementBody) {
    setDraft({ stage: 'editing', base: latest, input: bodyRebaseInput(previous, latest) })
    setMatchedFields(bodyMergeFields(previous, latest)); setMessage('')
  }
  function save(previous: BodyDraft) {
    const files = uploads.submission()
    if (!files) return
    const patch = bodyPatch({ ...previous, input: { ...previous.input, description: files.withAttachments(previous.input.description) } })
    if (!patch || !previous.input.title.trim() || archived || denyWrite || matchedFields.length) return
    void run(async signal => {
      try {
        const result = await writeRequirementBody(id, patch)
        if (signal.aborted) return
        if (result.result === 'committed') { forget('committed'); return }
        setReceipt({ revisionId: result.bodyRevisionId, unchanged: result.result === 'unchanged' })
        cancel()
      } catch (error) {
        if (signal.aborted) return
        const preview = normalizedRequirementDescription(error)
        if (preview !== undefined) {
          const description = files.fromPreview(preview)
          if (description === undefined) setMessage(t('common.saveFailed'))
          else setNormalized({ display: preview, description })
          return
        }
        if (error instanceof ApiError && error.status === 401) { forget('lost', error); return }
        const problem = writeProblem(error)
        if (problem === 'conflict') {
          const conflict = { ...previous, stage: 'conflict' } as const
          setDraft(conflict)
          const latest = await readCurrentRequirementBody(id, signal)
          if (signal.aborted) return
          if (latest.format !== previous.base.format) { setMessage(t('requirementBody.sourceChanged')); return }
          setDraft({ ...conflict, latest })
          return
        }
        if (problem === 'unknown') setDraft({ ...previous, stage: 'unknown' })
        if (problem === 'not-authorized') {
          setDenyWrite(true)
          await readCurrentRequirementBody(id, signal) // Check read separately; a write denial alone is not a read denial.
        }
        if (!signal.aborted) setMessage(problem === 'unknown' ? t('draftBusiness.unknown') : error instanceof ApiError ? error.summary : t('common.saveFailed'))
        return
      }
      onSaved()
      await current.reload()
    })
  }
  function returnFromHistory() {
    setHistory(false); setMessage(''); void current.reload()
    requestAnimationFrame(() => historyButton.current?.focus())
  }

  const loseFromExact = (result: Access, error?: ApiError) => {
    if (!history && !fixed || result === 'committed' || error?.status === 401) forget(result, error)
    else {
      chat?.clearDraftLink(key => key.startsWith(`${requirementPath(id)}?`))
      setAccess('lost')
      setHistory(false); stop.current()
    }
  }
  if (access) return <Alert>{t(access === 'committed' ? 'draftBusiness.committed' : 'draftBusiness.accessLost')}</Alert>
  if (fixed) {
    if (!usableId.test(fixed.revisionId) || fixed.rootId !== undefined && !usableId.test(fixed.rootId)) return <Alert>{t('requirementBody.unavailable')}</Alert>
    return <HistoryVersion id={id} rid={fixed.revisionId} root={fixed.rootId} archived={archived} fixed onAccessLost={loseFromExact} onDirtyChange={onDirtyChange} />
  }
  if (draft) {
    const latest = draft.stage === 'conflict' ? draft.latest : undefined
    const locked = busy || archived || denyWrite || draft.stage !== 'editing'
    return <BusinessReader title={t('requirementBody.edit')} metadata={draft.base.format === 'dedicated' ? draft.base.revision.revisionId : t('requirementBody.legacy')}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!locked) save(draft) }}>
        <label className="block">{t('requirements.form.title')}
          <Input autoFocus={focus === 'title'} required maxLength={255} value={draft.input.title} disabled={locked}
            onChange={event => setDraft({ ...draft, input: { ...draft.input, title: event.target.value } })} /></label>
        <label className="block">{t('requirements.form.description')}
          <TextArea autoFocus={focus === 'description'} rows={12} value={draft.input.description} disabled={locked}
            onChange={event => setDraft({ ...draft, input: { ...draft.input, description: applyMarkdownTextareaEdit(draft.input.description, event.target.value) } })} /></label>
        {draft.base.format === 'dedicated' && <DraftBookAttachmentPicker queue={uploads} disabled={locked} onSelect={files => {
          if (draft.base.format !== 'dedicated') return
          const base = draft.base.revision.revisionId
          uploads.add(files, (file, signal) => uploadRequirementAttachment(id, { base_body_revision_id: base }, file, signal))
        }} />}
        {message && <Alert>{message}</Alert>}
        {draft.stage === 'unknown' && <Button disabled={busy || denyWrite} onClick={() => readNewBase(draft)}>{t('requirementBody.inspectCurrent')}</Button>}
        {draft.stage === 'conflict' && <section className="space-y-2">
          <Alert>{t('requirementBody.conflict')}</Alert>
          {!latest && <Button disabled={busy} onClick={() => readNewBase(draft)}>{t('requirementBody.inspectCurrent')}</Button>}
          {latest && <>
            {draft.base.format === 'dedicated' && latest.format === 'dedicated'
              ? <BusinessComparison view={{ kind: 'ready', before: comparisonSide(draft.base), after: comparisonSide(latest) }} />
              : <div className="grid gap-2 md:grid-cols-2">{([draft.base, latest] as const).map((side, index) => <section key={index} className="min-w-0 rounded border p-2">
              <h2 className="font-semibold">{t(index === 0 ? 'requirementBody.before' : 'requirementBody.latest')} · {side.input.title}</h2>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap wrap-anywhere">{side.input.description}</pre>
            </section>)}</div>}
            <Button disabled={busy || archived || denyWrite} onClick={() => confirmBase(draft, latest)}>{t('requirementBody.confirmBase')}</Button>
          </>}
        </section>}
        {matchedFields.length > 0 && <section aria-label={t('requirementBody.reviewMerge')} className="space-y-2">
          <Alert>{t('requirementBody.reviewMerge')}</Alert>
          {matchedFields.map(field => <div key={field} className="flex flex-wrap items-center gap-2">
            <span>{t(field === 'title' ? 'requirements.form.title' : 'requirements.form.description')}</span>
            <Button size="sm" onClick={() => setMatchedFields(fields => fields.filter(item => item !== field))}>{t('requirementBody.keepDraft')}</Button>
            <Button size="sm" onClick={() => {
              setDraft({ ...draft, input: { ...draft.input, [field]: draft.base.input[field] } })
              setMatchedFields(fields => fields.filter(item => item !== field))
            }}>{t('requirementBody.useLatest')}</Button>
          </div>)}
        </section>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => { if (dirty) setDiscard(true); else cancel() }}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={locked || uploads.blocked || (!bodyPatch(draft) && !uploads.entries.length) || !draft.input.title.trim() || !!matchedFields.length}>{t('common.save')}</Button>
        </div>
      </form>
      {discard && <ConfirmDialog open title={t('requirementBody.discard')} onCancel={() => setDiscard(false)} onConfirm={cancel}>{t('draftBusiness.discardBeforeSwitch')}</ConfirmDialog>}
      {normalized !== undefined && <ConfirmDialog open danger={false} title={t('draftBusiness.normalization')} confirmLabel={t('draftBusiness.useNormalized')}
        onCancel={() => setNormalized(undefined)} onConfirm={() => { setDraft({ ...draft, input: { ...draft.input, description: normalized.description } }); setNormalized(undefined) }}>
        <pre className="max-h-60 overflow-auto whitespace-pre-wrap">{normalized.display}</pre>
      </ConfirmDialog>}
    </BusinessReader>
  }
  if (history) return <BodyHistory id={id} archived={archived} dirty={readerDirty} onExit={returnFromHistory}
    onAccessLost={loseFromExact} onDirtyChange={setReaderDirty} />
  const body = current.status === 'success' ? current.data : null
  if (!body) return current.error ? <Alert variant="error">{current.error.summary} <Button size="sm" onClick={() => void current.reload()}>{t('common.retry')}</Button></Alert> : <Spinner />
  const actions = <>
    {!archived && !denyWrite && <Button disabled={busy || readerDirty} onClick={() => void edit('title')}>{t('docReview.edit')}</Button>}
    {body.format === 'dedicated' && <Button ref={historyButton} disabled={busy || readerDirty} onClick={() => setHistory(true)}>{t('requirementBody.history')}</Button>}
  </>
  return <>
    {receipt && <p role="status" className="mb-2 text-sm">{t(receipt.unchanged ? 'requirementBody.unchanged' : 'requirementBody.saved')}{receipt.revisionId && <> · <Link className="underline" to={requirementRevisionPath(requirementRevision(id, receipt.revisionId))}>{receipt.revisionId}</Link></>}</p>}
    {message && <Alert>{message}</Alert>}
    {body.format === 'legacy' ? <BusinessReader title={body.input.title} metadata={t('requirementBody.legacy')} actions={actions}>
      {body.input.description ? <BlockView block={{ content: body.input.description }} renderLinks={false} /> : <p>{t('common.noDescription')}</p>}
    </BusinessReader> : <BodySnapshot key={body.revision.revisionId} body={body} label={t('requirementBody.current')} archived={archived}
      actions={actions} onAccessLost={loseFromExact} onDirtyChange={setReaderDirty} outlineTarget={outlineTarget} onOutlineJump={onOutlineJump} />}
  </>
}

type SnapshotProps = Pick<Props, 'archived' | 'onDirtyChange'> & { onAccessLost: NonNullable<Props['onAccessLost']> }
function BodySnapshot({ body, label, root, actions, archived, onAccessLost, onDirtyChange, outlineTarget, onOutlineJump }: SnapshotProps & {
  body: Extract<CurrentRequirementBody, { format: 'dedicated' }> | ExactRequirementBody
  label: string; root?: string; actions?: React.ReactNode
  outlineTarget?: HTMLElement | null; onOutlineJump?: () => void
}) {
  const t = useT()
  const rev = body.revision
  return <BusinessRevisionReader document={{ ...body, content: { title: body.input.title, markdown: body.input.description } }}
    archived={archived} initialRoot={root} actions={actions} onAccessLost={onAccessLost} onDirtyChange={onDirtyChange}
    documentPresentation outlineTarget={outlineTarget} onOutlineJump={onOutlineJump}
    versionLabel={`${t('requirementBody.title')} · ${label} · ${rev.revisionId}`} targetKey={requirementRevisionPath(rev)}
    emptyBody={<p>{t('common.noDescription')}</p>} operations={{
      reread: async signal => (await readExactRequirementBody(rev, signal)).revision,
      list: signal => readRequirementDiscussions(rev, signal),
      create: (anchor, content) => createRequirementDiscussion(rev, anchor, content),
      reply: (rootId, content) => replyRequirementDiscussion(rev, rootId, content),
      setClosed: (rootId, closed) => setRequirementDiscussionClosed(rev, rootId, closed),
      download: (id, signal, location) => readRequirementAttachment(rev, id, signal, location),
      upload: annotationId => (file, signal) => uploadRequirementAttachment(rev.requirementId, {
        body_revision_id: rev.revisionId, ...(annotationId ? { annotation_id: annotationId } : {}),
      }, file, signal),
    }} />
}

function BodyHistory({ id, archived, dirty, onExit, onAccessLost, onDirtyChange }: SnapshotProps & { id: string; dirty: boolean; onExit: () => void }) {
  const t = useT()
  const [choice, setChoice] = useState<string>()
  const directory = useAsync(signal => listRequirementBodyRevisions(id, signal), [id], { clearOnError: true,
    onError: error => { if (error.status === 401) onAccessLost('lost', error) },
  })
  const rows = directory.status === 'success' ? directory.data : []
  const current = choice === undefined ? rows.find(row => row.current) ?? rows[0] : rows.find(row => row.revision.revisionId === choice)
  const dirtyChange = useCallback((value: boolean) => onDirtyChange?.(value), [onDirtyChange])
  return <section className="flex h-full min-w-0 flex-1 flex-col gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={dirty} onClick={onExit}>{t('requirementBody.returnCurrent')}</Button>
      <label>{t('requirementBody.history')} <select value={current?.revision.revisionId ?? ''} disabled={dirty || !current}
        onChange={event => setChoice(event.target.value)}>
        {rows.map(row => <HistoryOption key={row.revision.revisionId} row={row} />)}
      </select></label>
    </div>
    {directory.status === 'loading' && <Spinner />}
    {directory.error && <Alert variant="error">{directory.error.summary} <Button size="sm" onClick={() => void directory.reload()}>{t('common.retry')}</Button></Alert>}
    {directory.status === 'success' && !current && <Alert>{t('requirementBody.unavailable')}</Alert>}
    {current && <HistoryVersion key={current.revision.revisionId} id={id} rid={current.revision.revisionId} archived={archived}
      onAccessLost={onAccessLost} onDirtyChange={dirtyChange} dirty={dirty} />}
  </section>
}

function HistoryOption({ row }: { row: BodySummary }) {
  const { t, locale } = useI18n()
  return <option value={row.revision.revisionId}>{row.revision.revisionId} · {new Date(row.insertedAt).toLocaleString(locale)}{row.current ? ` · ${t('requirementBody.current')}` : ''}</option>
}

function HistoryVersion({ id, rid, root, fixed, archived, onAccessLost, onDirtyChange, dirty }: SnapshotProps & {
  id: string; rid: string; root?: string; fixed?: boolean; dirty?: boolean
}) {
  const t = useT()
  const [showCompare, setShowCompare] = useState(false)
  const [childUnavailable, setChildUnavailable] = useState(false)
  const read = useAsync(signal => readExactRequirementBody(requirementRevision(id, rid), signal), [id, rid], { clearOnError: true,
    onError: error => { if (error.status === 401) onAccessLost('lost', error) },
  })
  const pair = useAsync(async signal => {
    if (!showCompare) return null
    const before = await readExactRequirementBody(requirementRevision(id, rid), signal)
    if (!before.parentId) return { child: before, parent: null }
    try {
      const parent = await readExactRequirementBody(requirementRevision(id, before.parentId), signal)
      return { child: before, parent }
    } catch (error) {
      if (signal.aborted || !(error instanceof ApiError) || error.status === 401) throw error
      if (readChainProblem(error) !== 'access-lost') throw error
      return { child: before, parent: null }
    }
  }, [id, rid, showCompare], { clearOnError: true, onError: error => {
    if (error.status === 401) onAccessLost('lost', error)
    if (readChainProblem(error) === 'access-lost') { read.clear(); setChildUnavailable(true) }
  } })
  const [localDirty, setLocalDirty] = useState(false)
  const trackDirty = useCallback((value: boolean) => { setLocalDirty(value); onDirtyChange?.(value) }, [onDirtyChange])
  const child = read.status === 'success' ? read.data : null
  if (childUnavailable || read.error && readChainProblem(read.error) === 'access-lost') return <Alert>{t('requirementBody.unavailable')}</Alert>
  if (read.error) return <Alert variant="error">{read.error.summary} <Button size="sm" onClick={() => void read.reload()}>{t('common.retry')}</Button></Alert>
  if (!child) return <Spinner />
  if (showCompare) {
    const matched = pair.status === 'success' ? pair.data : null
    return <section className="min-w-0 space-y-2">
      <Button onClick={() => { setShowCompare(false); pair.clear(); void read.reload() }}>{t('docs.history.backToSnapshot')}</Button>
      {matched?.parent ? <BusinessComparison view={{ kind: 'ready', before: comparisonSide(matched.parent), after: comparisonSide(matched.child) }} /> :
        matched ? <><Alert>{t('requirementBody.noParent')}</Alert>
          <BodySnapshot body={matched.child} label={t('requirementBody.history')} archived={archived} onAccessLost={onAccessLost} onDirtyChange={trackDirty} /></> :
          pair.error ? <Alert>{pair.error.summary}</Alert> : <Spinner />}
    </section>
  }
  return <BodySnapshot key={rid} body={child} label={child.current ? t('requirementBody.fixedCurrent') : t('requirementBody.history')}
    root={root} archived={archived} onAccessLost={onAccessLost} onDirtyChange={trackDirty} actions={<>
      {fixed && !localDirty && <Link to={requirementPath(id)} className="text-primary underline">{t('requirementBody.returnCurrent')}</Link>}
      {child.parentId && <Button disabled={dirty || localDirty} onClick={() => setShowCompare(true)}>{t('docs.history.comparePrevious')}</Button>}
      {!fixed && !localDirty && <Link className="text-primary underline" to={requirementRevisionPath(child.revision)}>{t('requirementBody.fixedLink')}</Link>}
    </>} />
}

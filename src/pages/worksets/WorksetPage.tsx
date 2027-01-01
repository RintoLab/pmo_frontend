import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Link, NavLink, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AppWindow, Archive, Check, FileText, LayoutPanelTop, Pencil, Plus, RotateCcw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { archiveWorkset, getWorkset, restoreWorkset, updateWorkset } from '@/api/worksets'
import { createDraftBookItem } from '@/api/draftBookBusiness'
import { readChainProblem, writeProblem } from '@/lib/businessRevision'
import { DraftBookWorkspaceContext, useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { clearWorksetDrafts, storeWorksetDraft } from './worksetDraft'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { worksetUri } from '@/lib/worksetLinks'
import { MarkdownReader } from '@/components/docs/MarkdownReader'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { workbenchListReturn } from '@/components/layout/workbenchListReturn'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useDraftBookUploads } from '@/hooks/useDraftBookUploads'
import { useI18n } from '@/i18n/context'
import { listPrototypes, type PrototypeSummary } from '@/api/worksetPrototypes'
import { PreviewRefresh, PrototypeActions } from './PrototypeActions'
import { usePrototypePreview } from './usePrototypePreview'
import { PrototypePanel } from './PrototypePanel'
import { PrototypeUpload } from './PrototypeUpload'
import { WorksetDocumentPanel } from './WorksetDocumentPanel'
import { DraftBookAttachmentPicker } from './DraftBookAttachmentPicker'
import { WorksetForm } from './WorksetForm'

export function WorksetPage() {
  const { worksetId = '' } = useParams()
  return <WorksetWorkspace key={worksetId} worksetId={worksetId} />
}

type CreateFocus = { fromKey: string; pathname: string }

function WorksetWorkspace({ worksetId }: { worksetId: string }) {
  const { documentId, prototypeId } = useParams()
  const [readLoss, setReadLoss] = useState<ApiError | null>(null)
  const accessLost = useRef(false)
  const handleReadLoss = useRef<(error: ApiError) => void>(() => undefined)
  const prototypes = useAsync(signal => listPrototypes(worksetId, signal), [worksetId], {
    clearOnError: true, onError: error => { if (error.status === 401) handleReadLoss.current(error) },
  })
  const [upload, setUpload] = useState<{
    path: string; trigger: HTMLButtonElement; target?: PrototypeSummary; inline: boolean
  } | null>(null)
  const { t } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const chat = useBusinessDraftChat()
  const credentialLoss = useDraftBookCredentialLoss()
  const navigate = useNavigate()
  const { key: locationKey, pathname, search, state: listState } = useLocation()
  const [committed, setCommitted] = useState(false)
  const [readEpoch, setReadEpoch] = useState(0)
  const returnToReader = useCallback(() => {
    const params = new URLSearchParams(search)
    if (!params.has('edit')) return
    params.delete('edit')
    void navigate({ pathname, search: params.toString() }, { replace: true, state: listState })
  }, [listState, navigate, pathname, search])
  const listBack = workbenchListReturn('/worksets', listState)
  const query = useAsync(async signal => {
    const { archived_at, ...book } = (await getWorkset(worksetId, signal)).data
    return { ...book, archived: !!archived_at }
  }, [worksetId], { onError: error => {
    if (readChainProblem(error) === 'access-lost') handleReadLoss.current(error)
  } })
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createUnknown, setCreateUnknown] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
  const createUploads = useDraftBookUploads(worksetId, (error, signal) => {
    if (error.status === 401) handleReadLoss.current(error)
    else void getWorkset(worksetId, signal).catch(cause => {
      if (!signal.aborted && cause instanceof ApiError && readChainProblem(cause) === 'access-lost') handleReadLoss.current(cause)
    })
  })
  const { clear: clearCreateUploads } = createUploads
  const closeCreate = useCallback(() => { clearCreateUploads(); setCreating(false) }, [clearCreateUploads])
  const createDocumentButton = useRef<HTMLButtonElement>(null)
  const prototypeTrigger = useRef<HTMLButtonElement>(null)
  const currentRow = useRef<HTMLDivElement>(null)
  const activePath = useRef<string | null>(null)
  const routeGeneration = useRef(0)
  const successfulCreate = useRef<CreateFocus | null>(null)
  const [createFocus, setCreateFocus] = useState<CreateFocus | null>(null)
  const readOnlyHint = useId()
  const bookDocumentIds = useRef<readonly string[]>([])
  if (query.data) bookDocumentIds.current = query.data.documents.map(item => item.id)
  const { clear: clearDirectory, reload: requestDirectory } = query
  const reloadDirectory = useCallback(async () => {
    if (!accessLost.current) await requestDirectory()
  }, [requestDirectory])
  const { clear: clearPrototypes, reload: requestPrototypes } = prototypes
  const dirty = useRef(new Set<object>())
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!dirty.current.size) return false
    const identity = (location: typeof currentLocation) => {
      const params = new URLSearchParams(location.search)
      return JSON.stringify([location.pathname, params.get('revision'), params.get('annotation')])
    }
    return identity(currentLocation) !== identity(nextLocation)
  })
  const clearBookPrefill = useCallback(() => {
    const prefix = `/worksets/${encodeURIComponent(worksetId)}/documents/`
    chat?.clearDraftLink(key => key.startsWith(prefix))
  }, [chat, worksetId])
  const isolateWorkspace = useCallback(() => {
    clearDirectory(); clearPrototypes()
    closeCreate(); setUpload(null); setEditing(false); setArchiving(false); setTitle(''); setError('')
  }, [clearDirectory, clearPrototypes, closeCreate])
  const applyReadLoss = useCallback((error: ApiError) => {
    accessLost.current = true
    if (error.status === 401) {
      // The shell handles all prefills/drafts on shared credential loss; retain
      // the same guarantee when this workspace is hosted on its own.
      if (!credentialLoss) { clearWorksetDrafts(); chat?.clearDraftLink(() => true) }
    } else {
      for (const id of bookDocumentIds.current) storeWorksetDraft(id, null)
      clearBookPrefill()
    }
    bookDocumentIds.current = []
    isolateWorkspace(); setReadLoss(error)
  }, [chat, credentialLoss, clearBookPrefill, isolateWorkspace])
  useLayoutEffect(() => credentialLoss?.subscribe(applyReadLoss), [credentialLoss, applyReadLoss])
  const workspace = useMemo(() => ({
    registerDirty(token: object) { dirty.current.add(token); return () => { dirty.current.delete(token) } },
    mayReplaceDraft: () => !dirty.current.size || window.confirm(t('draftBusiness.discardBeforeSwitch')),
    loseAccess(error: ApiError) {
      if (error.status === 401 && credentialLoss) credentialLoss.report(error)
      else applyReadLoss(error)
    },
    reconcileCommitted() {
      setCommitted(true)
      if (accessLost.current) return
      // A redacted receipt proves the write, not what this credential can read.
      // Drop cached views before any reply; only independent GETs may remount them.
      clearBookPrefill(); isolateWorkspace(); setReadEpoch(epoch => epoch + 1)
      returnToReader()
      void reloadDirectory()
      void requestPrototypes()
    },
  }), [applyReadLoss, credentialLoss, clearBookPrefill, isolateWorkspace, returnToReader, reloadDirectory, requestPrototypes, t])
  const creatingWithFiles = creating && createUploads.entries.length > 0
  useLayoutEffect(() => creatingWithFiles ? workspace.registerDirty({}) : undefined, [creatingWithFiles, workspace])
  useLayoutEffect(() => { closeCreate() }, [locationKey, closeCreate])
  handleReadLoss.current = workspace.loseAccess
  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent) => {
      if (dirty.current.size) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [])
  const workset = readLoss ? null : query.data
  const selected = workset && prototypes.status === 'success' ? prototypes.data.find(item => item.id === prototypeId) : undefined
  const preview = usePrototypePreview(worksetId, selected)

  useLayoutEffect(() => {
    activePath.current = pathname
    routeGeneration.current++
    return () => { activePath.current = null }
  }, [pathname, locationKey])

  useEffect(() => {
    if (upload && upload.path !== pathname) setUpload(null)
  }, [upload, pathname])

  useLayoutEffect(() => {
    const row = currentRow.current
    if (!workbench?.panelOpen || !row) return
    row.scrollIntoView({ block: 'nearest' })
    // When a wrapped title exceeds the directory height, reveal its refresh control.
    row.querySelector('button')?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id, workbench?.panel, workbench?.panelOpen])

  useEffect(() => {
    if (createFocus && pathname !== createFocus.pathname && locationKey !== createFocus.fromKey) setCreateFocus(null)
  }, [createFocus, locationKey, pathname])

  const focusCreatedHeading = useCallback((heading: HTMLHeadingElement | null) => {
    if (!heading) return
    heading.focus()
    setCreateFocus(null)
  }, [])
  const headingRef = createFocus?.pathname === pathname ? focusCreatedHeading : undefined

  function openCreatedContent(target: string, close: () => void, search?: string) {
    successfulCreate.current = { fromKey: locationKey, pathname: target }
    close()
    navigate({ pathname: target, search }, { state: listState })
  }

  function onCreateCloseAutoFocus(event: Event, trigger: HTMLButtonElement | null, uploadPath?: string) {
    // Radix releases focus after unmount. Do not refocus an old route when
    // the user has already navigated away from an upload.
    const target = successfulCreate.current
    successfulCreate.current = null
    if (uploadPath) {
      event.preventDefault()
      if (activePath.current !== uploadPath && activePath.current !== target?.pathname) return
    }
    if (target) {
      // The new or repaired heading may mount before or after dialog teardown.
      event.preventDefault()
      setCreateFocus(target)
      return
    }
    // A pending list read can replace the plus button with a menu trigger,
    // or a breakpoint change can hide the entire directory.
    for (const button of uploadPath ? [trigger, prototypeTrigger.current] : [trigger]) {
      if (button?.isConnected && !button.disabled && button.getClientRects().length) {
        event.preventDefault()
        // The selected row may have scrolled the trigger out of the panel
        // while the dialog was open. Reveal only the returning control.
        if (uploadPath) button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        button.focus({ preventScroll: true })
        return
      }
    }
    if (uploadPath) workbench?.focusPanelToggle()
  }

  async function toggleStatus() {
    if (!workset || busy || workset.archived) return
    setBusy(true)
    try {
      await updateWorkset(worksetId, { status: workset.status === 'completed' ? 'open' : 'completed' })
      await reloadDirectory()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) workspace.loseAccess(err)
      else flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    }
    finally { setBusy(false) }
  }

  async function archive() {
    if (!workset || busy) return
    setBusy(true)
    try {
      const nextArchived = !workset.archived
      if (nextArchived) await archiveWorkset(worksetId)
      else await restoreWorkset(worksetId)
      if (accessLost.current) return
      // DELETE returns 204. Cache the confirmed access state before reload,
      // which retains the previous book while pending or on failure.
      query.updateData(book => ({ ...book, archived: nextArchived }))
      setArchiving(false)
      await reloadDirectory()
    } catch (err) {
      setArchiving(false)
      if (err instanceof ApiError && err.status === 401) workspace.loseAccess(err)
      else flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally { setBusy(false) }
  }

  const receipt = committed && <Alert>{t('draftBusiness.committed')}</Alert>
  if (!workset) return <>
    <WorkbenchLocation ancestors={[{ label: t('worksets.title'), to: listBack }]} current={worksetId} />
    {receipt}
    {readLoss ? <Alert variant="error">{t('draftBusiness.accessLost')}</Alert> : query.error
      ? <Alert variant="error">{query.error.summary}<Button onClick={() => void reloadDirectory()}>{t('common.retry')}</Button></Alert>
      : <Spinner />}
  </>

  const overviewPath = `/draft-books/${encodeURIComponent(worksetId)}`
  const worksetPath = `/worksets/${encodeURIComponent(worksetId)}`
  const currentDocument = workset.documents.find((document) => document.id === documentId)
  const { archived } = workset
  const onOverview = !documentId && !prototypeId
  const directoryLink = 'workbench-filter border-s-2 font-medium aria-[current=page]:border-s-primary'
  const onDirectorySelect = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (event.currentTarget.getAttribute('aria-current') === 'page' && prototypeId) event.preventDefault()
    workbench?.dismissMobilePanel()
  }
  function openUpload(trigger: HTMLButtonElement, target?: PrototypeSummary, inline = false) {
    if (!archived) setUpload({ path: pathname, trigger, target, inline })
  }

  return <DraftBookWorkspaceContext value={workspace}><div className={prototypeId || documentId ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'flex min-w-0 flex-col gap-5'}>
    {blocker.state === 'blocked' && <ConfirmDialog open title={t('worksets.discard')}
      onCancel={blocker.reset} onConfirm={blocker.proceed}>{t('draftBusiness.discardBeforeSwitch')}</ConfirmDialog>}
    <WorkbenchLocation ancestors={[
      { label: t('worksets.title'), to: listBack },
      { label: workset.title, to: overviewPath, state: listState },
    ]} current={prototypeId ? selected?.title ?? t('prototypes.title') : documentId ? currentDocument?.title ?? t('worksets.documentTitle') : t('worksets.overview')} />
    {onOverview && <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        {!workbench && <div className="mb-2 text-sm text-muted-foreground"><Link to={listBack}>{t('worksets.title')}</Link></div>}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold">{workset.title}</h1>
          <Badge variant={workset.status === 'completed' ? 'success' : 'accent'}>{t(`worksets.status.${workset.status}`)}</Badge>
          <ReferenceCopyMenu type="draft_book" id={workset.id} />
        </div>
        <code className="break-all text-xs text-muted-foreground">{workset.id}</code>
      </div>
      <div className="flex flex-wrap gap-2">
        {!archived ? <><Button variant={workset.status === 'open' ? 'primary' : 'secondary'} disabled={busy} onClick={() => void toggleStatus()}>{workset.status === 'completed' ? <RotateCcw className="size-4" /> : <Check className="size-4" />}{t(workset.status === 'completed' ? 'worksets.reopen' : 'worksets.complete')}</Button><Button disabled={busy} onClick={() => setEditing(true)}><Pencil className="size-4" />{t('common.edit')}</Button></> : null}
        <Button disabled={busy} onClick={() => archived ? void archive() : setArchiving(true)}>{archived ? <RotateCcw className="size-4" /> : <Archive className="size-4" />}{t(archived ? 'worksets.restore' : 'worksets.archive')}</Button>
      </div>
    </header>}
    {receipt}
    {query.error && <Alert variant="error">{query.error.summary} <Button className="focus-visible:outline-solid [@media(width<=640px)]:min-h-11" onClick={() => void reloadDirectory()}>{t('common.retry')}</Button></Alert>}
    {archived ? <Alert>{t('worksets.archivedHint')}</Alert> : null}
    <WorkbenchPanel>
      <nav aria-label={t('worksets.directory')} className="workset-context px-3 py-3">
        <p className="px-2 pb-1 text-base font-semibold wrap-anywhere text-heading">{workset.title}</p>
        <NavLink end to={overviewPath} state={listState} className={directoryLink} onClick={onDirectorySelect}>
          <LayoutPanelTop aria-hidden />{t('worksets.overview')}
        </NavLink>
        <div className="mt-1 flex items-center justify-between gap-1 border-t border-border px-2">
          <h2 className="font-sans text-xs text-muted-foreground">{t('worksets.documents')}</h2>
          <Button ref={createDocumentButton} size="icon" variant="ghost" className="size-7 text-primary max-[640px]:size-11"
            aria-label={t('worksets.newDocument')} title={t(archived ? 'worksets.creationDisabled' : 'worksets.newDocument')}
            aria-describedby={archived ? readOnlyHint : undefined} disabled={archived}
            onClick={() => { setTitle(''); setError(''); setCreateUnknown(false); setCreating(true) }}><Plus aria-hidden className="size-4" /></Button>
        </div>
        {workset.documents.map((doc) => <NavLink end key={doc.id} to={`${worksetPath}/documents/${doc.id}`} state={listState} className={directoryLink} onClick={onDirectorySelect}>
          <FileText aria-hidden /><span className="min-w-0 wrap-anywhere">{doc.title}</span>
        </NavLink>)}
        {workset.documents.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t('worksets.noDocuments')}</p>}
        <div className="mt-1 flex items-center justify-between gap-1 border-t border-border px-2">
          <h2 className="font-sans text-xs text-muted-foreground">{t('prototypes.title')}</h2>
          <PrototypeActions trigger={prototypeTrigger} selected={selected} readOnlyHint={archived ? readOnlyHint : undefined} onUpload={openUpload} />
        </div>
        {prototypes.status === 'success' && prototypes.data.map(item => <div key={item.id} ref={item === selected ? currentRow : undefined}
          className="flex items-center rounded-[3px] has-[a[aria-current=page]]:bg-primary-soft">
          <NavLink end to={`${worksetPath}/prototypes/${item.id}`} state={listState} className={`${directoryLink} min-w-0 flex-1 aria-[current=page]:bg-transparent`} onClick={onDirectorySelect}>
            <AppWindow aria-hidden /><span className="min-w-0 wrap-anywhere">{item.title}</span>
          </NavLink>
          {selected === item && item.ready && <PreviewRefresh title={item.title} busy={preview.busy}
            onRefresh={() => {
              preview.refresh()
              workbench?.dismissMobilePanel()
            }} />}
        </div>)}
        {prototypes.error && <Alert variant="error">{prototypes.error.summary}<Button className="[@media(width<=640px)]:min-h-11" onClick={() => void prototypes.reload()}>{t('common.retry')}</Button></Alert>}
        {prototypes.status === 'loading' && !prototypes.data && <div className="p-2"><Spinner /></div>}
        {prototypes.status === 'success' && !prototypes.data.length && <p className="px-2 py-1 text-xs text-muted-foreground">{t('prototypes.empty')}</p>}
        {archived && <p id={readOnlyHint} className="mt-2 px-2 text-xs text-muted-foreground">{t('worksets.creationDisabled')}</p>}
      </nav>
      <div ref={setOutlineTarget} className="border-t border-border empty:hidden" />
    </WorkbenchPanel>
    {prototypeId ? selected ? <PrototypePanel key={selected.id} prototype={selected} preview={preview}
      headingRef={headingRef} onAppend={archived ? undefined : trigger => openUpload(trigger, selected, true)} />
      : prototypes.status === 'loading' ? <Spinner /> : prototypes.error
        ? <Alert variant="error">{prototypes.error.summary} <Button className="[@media(width<=640px)]:min-h-11" onClick={() => void prototypes.reload()}>{t('common.retry')}</Button></Alert>
        : <Alert>{t(prototypes.data?.length ? 'prototypes.missing' : 'prototypes.empty')}</Alert>
      : documentId ? <WorksetDocumentPanel key={`${documentId}:${readEpoch}`} worksetId={worksetId} documentId={documentId} archived={archived} headingRef={headingRef} outlineTarget={outlineTarget} onOutlineJump={workbench?.dismissMobilePanel} onSaved={reloadDirectory} />
      : <section className="min-w-0 rounded-xl border border-border bg-card p-6"><h2 className="mb-4 text-lg font-semibold">{t('worksets.overview')}</h2>{workset.description ? <MarkdownReader text={workset.description} sourceUri={worksetUri(workset.id)} /> : <p className="text-muted-foreground">{t('worksets.noDescription')}</p>}<p className="mt-6 text-sm text-muted-foreground">{t('worksets.contentHint')}</p></section>}
    {!archived && upload?.path === pathname && (!upload.target || upload.target.id === selected?.id) && <PrototypeUpload
      book={worksetId} saved={upload.target} onClose={() => setUpload(null)}
      onCloseAutoFocus={event => onCreateCloseAutoFocus(event, upload.trigger, upload.path)} onSaved={item => {
        if (upload.target) {
          if (upload.inline && item.ready) {
            // The inline repair button disappears. Continue at this preview's
            // heading without navigating or requesting another grant.
            successfulCreate.current = { fromKey: locationKey, pathname }
          }
          prototypes.updateData(items => items.map(previous => previous.id === item.id ? item : previous))
          setUpload(null)
          workbench?.dismissMobilePanel()
        } else {
          void prototypes.reload()
          openCreatedContent(`${worksetPath}/prototypes/${item.id}`, () => setUpload(null))
        }
      }} />}
    <Modal open={editing} title={t('worksets.edit')} onClose={() => { if (!busy) setEditing(false) }}>
      {editing ? <WorksetForm initial={workset} onBusyChange={setBusy} onCancel={() => setEditing(false)} onSubmit={async (input) => { await updateWorkset(worksetId, input); setEditing(false); await reloadDirectory() }} /> : null}
    </Modal>
    <Modal open={creating} title={t('worksets.newDocument')} onClose={() => { if (!busy) closeCreate() }}
      onCloseAutoFocus={(event) => onCreateCloseAutoFocus(event, createDocumentButton.current)}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault()
        const files = createUploads.submission()
        if (!files || accessLost.current || busy || createUnknown || !title.trim()) return
        const route = routeGeneration.current
        const stillHere = () => activePath.current === pathname && routeGeneration.current === route
        setBusy(true); setError('')
        try {
          const result = await createDraftBookItem(worksetId, { title: title.trim(), markdown: files.withAttachments('') })
          if (!stillHere() || accessLost.current) return
          if (result.kind === 'committed') { workspace.reconcileCommitted(); return }
          clearCreateUploads()
          await reloadDirectory()
          if (!stillHere() || accessLost.current) return
          openCreatedContent(`${worksetPath}/documents/${result.id}`, closeCreate, '?edit=true')
        } catch (err) {
          if (!stillHere() || accessLost.current) return
          if (err instanceof ApiError && err.status === 401) { workspace.loseAccess(err); return }
          const unknown = writeProblem(err) === 'unknown'
          setCreateUnknown(unknown)
          setError(unknown ? t('draftBusiness.unknown') : err instanceof ApiError ? err.summary : t('common.saveFailed'))
        } finally { setBusy(false) }
      }}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label={t('worksets.documentTitle')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} disabled={busy || createUnknown} required autoFocus /></Field>
        <DraftBookAttachmentPicker queue={createUploads} disabled={busy || createUnknown || archived} onSelect={files => createUploads.add(files, {})} />
        <Button type="submit" variant="primary" loading={busy} disabled={createUploads.blocked || !title.trim() || createUnknown || archived}>{t('common.create')}</Button>
      </form>
    </Modal>
    <ConfirmDialog open={archiving} title={t('worksets.archive')} loading={busy} onCancel={() => setArchiving(false)} onConfirm={() => void archive()}>{t('worksets.archiveConfirm')}</ConfirmDialog>
  </div></DraftBookWorkspaceContext>
}

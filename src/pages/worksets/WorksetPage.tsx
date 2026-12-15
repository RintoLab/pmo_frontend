import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AppWindow, Archive, Check, ChevronDown, FileText, LayoutPanelTop, Pencil, Plus, RotateCcw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { archiveWorkset, createWorksetDocument, getWorkset, restoreWorkset, updateWorkset } from '@/api/worksets'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { WorksetDocument, WorksetDocumentSummary } from '@/types/worksets'
import { mergeDirectory, matchesDocument, validTitle } from './documentSession'
import { uncertainWrite, useWorksetDocument } from './useWorksetDocument'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel, WorkbenchStatusEnd } from '@/components/layout/WorkbenchNavigation'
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
import { useI18n } from '@/i18n/context'
import { listPrototypes, type PrototypeSummary } from '@/api/worksetPrototypes'
import { PreviewRefresh, PrototypeActions } from './PrototypeActions'
import { usePrototypePreview } from './usePrototypePreview'
import { PrototypePanel } from './PrototypePanel'
import { PrototypeUpload } from './PrototypeUpload'
import { DocumentActions, ReadingSurface, WorksetDocumentPanel } from './WorksetDocumentPanel'
import { WorksetForm } from './WorksetForm'

export function WorksetPage() {
  const { worksetId = '' } = useParams()
  return <WorksetWorkspace key={worksetId} worksetId={worksetId} />
}

type CreateFocus = { fromKey: string; pathname: string }

function WorksetWorkspace({ worksetId }: { worksetId: string }) {
  const { documentId, prototypeId } = useParams()
  const prototypes = useAsync(signal => listPrototypes(worksetId, signal), [worksetId])
  const [upload, setUpload] = useState<{
    path: string; trigger: HTMLButtonElement; target?: PrototypeSummary; inline: boolean
  } | null>(null)
  const { t } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const navigate = useNavigate()
  const { key: locationKey, pathname, state: listState } = useLocation()
  const listBack = workbenchListReturn('/worksets', listState)
  const query = useAsync(async signal => {
    const { archived_at, ...book } = (await getWorkset(worksetId, signal)).data
    if (book.id !== worksetId || !Array.isArray(book.documents)) throw new Error(t('worksets.invalidDocument'))
    return { ...book, archived: !!archived_at }
  }, [worksetId])
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const bookActions = useRef<HTMLButtonElement>(null)
  const createDocumentButton = useRef<HTMLButtonElement>(null)
  const prototypeTrigger = useRef<HTMLButtonElement>(null)
  const currentRow = useRef<HTMLDivElement>(null)
  const createRequest = useRef<symbol | null>(null)
  const activePath = useRef<string | null>(null)
  const successfulCreate = useRef<CreateFocus | null>(null)
  const [createFocus, setCreateFocus] = useState<CreateFocus | null>(null)
  const readOnlyHint = useId()
  const { settings, updateSettings } = useDocReaderSettings()
  const [confirmed, setConfirmed] = useState<WorksetDocumentSummary[]>([])
  const [actionsOpen, setActionsOpen] = useState(false)
  const [restoreDenied, setRestoreDenied] = useState(false)
  const [unknownCreate, setUnknownCreate] = useState(false)
  const contentRef = useRef<HTMLElement>(null)
  const [focus, setFocus] = useState<{ path: string; target: 'read' | 'title' | 'input' | 'preview' } | null>(null)
  const workset = query.data && { ...query.data, documents: mergeDirectory(query.data.documents, confirmed) }
  const currentDocument = workset?.documents.find(d => d.id === documentId)
  function acceptDocument(data: WorksetDocument, saved: boolean) {
    const { id, title, version, updated_at, inserted_at, workset_id } = data
    setConfirmed(rows => mergeDirectory(rows, [{ id, title, version, updated_at, inserted_at, workset_id }]))
    if (saved) void query.reload()
  }

  function lockBook() {
    query.updateData(book => ({ ...book, archived: true }))
    setCreating(false)
    setEditing(false)
    setArchiving(false)
    setUpload(null)
    setActionsOpen(false)
    flash.error(t('error.code.review_archived'))
    void query.reload()
  }

  const doc = useWorksetDocument({
    book: worksetId, id: workset ? documentId : undefined, archived: !!workset?.archived,
    directoryVersion: currentDocument?.version ?? 0, onDocument: acceptDocument, onArchived: lockBook,
    onFocus(target) {
      workbench?.dismissMobilePanel()
      setFocus({ path: pathname, target })
    },
  })

  function archivedError(err: unknown) {
    if (!(err instanceof ApiError) || err.code !== 'review_archived') return false
    lockBook()
    if (doc.hasUnsynced()) flash.warning(t('worksets.archivedUnsynced'))
    return true
  }

  useLayoutEffect(() => {
    if (!focus || workbench?.mobilePanelOpen) return
    if (focus.path === pathname && contentRef.current) {
      const container = contentRef.current
      const target = focus.target === 'read' ? container : container.querySelector<HTMLElement>(
        focus.target === 'title' ? 'input' : focus.target === 'input' ? 'textarea' : '[data-preview]')
      if (target && !target.closest('[inert]')) {
        if (focus.target === 'read') container.scrollTop = 0
        target.focus({ preventScroll: true })
        if (target !== container) target.scrollIntoView({ block: 'nearest' })
      }
    }
    setFocus(null)
  }, [focus, pathname, workbench?.mobilePanelOpen])

  useLayoutEffect(() => {
    setActionsOpen(false)
    setEditing(false)
    setCreating(false)
    setArchiving(false)
  }, [pathname])
  const selected = workset && prototypes.status === 'success' ? prototypes.data.find(item => item.id === prototypeId) : undefined
  const preview = usePrototypePreview(worksetId, selected)

  useLayoutEffect(() => {
    activePath.current = pathname
    return () => {
      activePath.current = null
      // Invalidate only the navigation intent, not the server write.
      createRequest.current = null
    }
  }, [pathname])

  useEffect(() => {
    if (upload && upload.path !== pathname) setUpload(null)
  }, [upload, pathname])

  const editingDocument = !!doc.editor
  const panelOpen = workbench?.panelOpen
  useLayoutEffect(() => {
    if (!panelOpen) setActionsOpen(false)
  }, [panelOpen])
  useLayoutEffect(() => {
    const row = currentRow.current
    if (!panelOpen) return
    if (!row) {
      bookActions.current?.scrollIntoView({ block: 'nearest' })
      return
    }
    row.scrollIntoView({ block: 'nearest' })
    // A long title can fill the entire drawer. Keep the actions reachable first.
    row.querySelector('[data-document-actions], button')?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id, documentId, doc.session.status, editingDocument, doc.conflict, doc.old, doc.writeError, workbench?.panel, panelOpen])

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
    doc.allowCreatedPath(target)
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
        button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        button.focus({ preventScroll: true })
        return
      }
    }
    event.preventDefault()
    workbench?.focusPanelToggle()
  }

  async function toggleStatus() {
    if (!workset || busy || workset.archived) return
    setBusy(true)
    try {
      await updateWorkset(worksetId, { status: workset.status === 'completed' ? 'open' : 'completed' })
      await query.reload()
    } catch (err) { if (!archivedError(err)) flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false) }
  }

  async function archive() {
    if (!workset || busy) return
    setBusy(true)
    try {
      const nextArchived = !workset.archived
      if (nextArchived) await archiveWorkset(worksetId)
      else {
        const { data } = await restoreWorkset(worksetId)
        if (data.id !== worksetId || data.archived_at !== null) throw new Error()
      }
      // DELETE returns 204. Cache the confirmed access state before reload,
      // which retains the previous book while pending or on failure.
      query.updateData(book => ({ ...book, archived: nextArchived }))
      setArchiving(false)
      await query.reload()
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) setRestoreDenied(true)
      setArchiving(false)
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally { setBusy(false) }
  }

  if (!workset) return <>
    <WorkbenchLocation ancestors={[{ label: t('worksets.title'), to: listBack }]} current={worksetId} />
    {query.error
      ? <Alert variant="error">{query.error.summary}<Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
      : <Spinner />}
  </>

  const overviewPath = `/draft-books/${encodeURIComponent(worksetId)}`
  const worksetPath = `/worksets/${worksetId}`
  const { archived } = workset
  const onOverview = !documentId && !prototypeId
  const directoryLink = 'workbench-filter border-s-2 font-medium aria-[current=page]:border-s-primary'
  const onDirectorySelect = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (event.currentTarget.getAttribute('aria-current') === 'page') event.preventDefault()
    workbench?.dismissMobilePanel()
  }
  function openUpload(trigger: HTMLButtonElement, target?: PrototypeSummary, inline = false) {
    if (!archived) doc.prepareCreate(() => setUpload({ path: pathname, trigger, target, inline }))
  }

  const pathTitle = prototypeId ? selected?.title ?? t('prototypes.title') : documentId ? currentDocument?.title ?? t('worksets.documentTitle') : t('worksets.overview')
  const pathStatus = [
    doc.old && doc.shown && t('worksets.oldVersion', { n: doc.shown.version }),
    archived && t('worksets.readOnlyTag'),
    !panelOpen && editingDocument && (doc.conflict || doc.dirty) && t(doc.conflict ? 'worksets.conflict' : 'worksets.dirty'),
  ].filter(Boolean).join(' · ')
  function returnToActions(event: Event) {
    event.preventDefault()
    if (activePath.current !== pathname) return
    if (bookActions.current?.getClientRects().length) bookActions.current.focus()
    else workbench?.focusPanelToggle()
  }
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <WorkbenchLocation ancestors={[
      { label: t('worksets.title'), to: listBack },
      { label: workset.title, to: overviewPath, state: listState },
    ]} current={pathTitle} status={pathStatus} />
    {(onOverview || (doc.current && !doc.editor)) && <WorkbenchStatusEnd>
      <ReaderSettings value={settings} onChange={updateSettings}
        draftBook={{ hint: t('worksets.sharedReading'), onOpen: () => workbench?.dismissMobilePanel() }} />
    </WorkbenchStatusEnd>}
    {!workbench && <Link to={listBack}>{t('worksets.title')}</Link>}
    {query.error && <Alert variant="error">{query.error.summary} <Button className="focus-visible:outline-solid [@media(width<=640px)]:min-h-11" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>}
    <WorkbenchPanel foldedLabel={t(editingDocument ? 'worksets.editActions' : 'worksets.contents')}>
      <nav aria-label={t('worksets.directory')} className="workset-context px-2 py-3">
        <div className="mb-3 flex flex-wrap items-center gap-1.5 px-2">
          <p className="text-base font-semibold wrap-anywhere text-heading">{workset.title}</p>
          <Badge variant={workset.status === 'completed' ? 'success' : 'accent'}>{t(`worksets.status.${workset.status}`)}</Badge>
        </div>
        {archived && <p role="status" className="px-2 py-1">{t('worksets.readOnly')}</p>}
        <NavLink end to={overviewPath} state={listState} className={directoryLink} onClick={onDirectorySelect}>
          <LayoutPanelTop aria-hidden />{t('worksets.overview')}
        </NavLink>
        {onOverview && <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
          <PopoverTrigger asChild>
            <Button ref={bookActions} size="sm" className="my-1 w-full justify-between [@media(width<=640px)]:min-h-11">
              {t('worksets.actions')}<ChevronDown aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label={t('worksets.actions')} collisionPadding={8}
            className="flex max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-16px)] flex-col gap-2 overflow-auto overscroll-contain wrap-anywhere [&_button]:shrink-0 [@media(width<=640px)]:[&_button]:min-h-11 [@media(width<=640px)]:[&_button]:min-w-11"
            onInteractOutside={event => { if (event.target instanceof Element && event.target.closest('[data-slot="dropdown-menu-content"]')) event.preventDefault() }}>
            <div className="flex items-start justify-between gap-2 font-semibold text-heading">
              {workset.title}<ReferenceCopyMenu type="draft_book" id={workset.id} />
            </div>
            <code className="mb-1 border-b border-border pb-3 text-xs text-muted-foreground select-text">{workset.id}</code>
            {!archived && <>
              <Button disabled={busy} onClick={() => { setActionsOpen(false); void toggleStatus() }}>{workset.status === 'completed' ? <RotateCcw /> : <Check />}{t(workset.status === 'completed' ? 'worksets.reopen' : 'worksets.complete')}</Button>
              <Button disabled={busy} onClick={() => { setActionsOpen(false); setEditing(true) }}><Pencil />{t('worksets.edit')}</Button>
            </>}
            {(!archived || !restoreDenied) && <Button disabled={busy} onClick={() => {
              setActionsOpen(false)
              if (archived) void archive()
              else setArchiving(true)
            }}>{archived ? <RotateCcw /> : <Archive />}{t(archived ? 'worksets.restore' : 'worksets.archive')}</Button>}
          </PopoverContent>
        </Popover>}
        <div className="mt-1 flex items-center justify-between gap-1 border-t border-border px-2">
          <h2 className="font-sans text-xs text-muted-foreground">{t('worksets.documents')}</h2>
          <Button ref={createDocumentButton} size="icon" variant="ghost" className="size-7 text-primary focus-visible:outline-solid [@media(width<=640px)]:size-11"
            aria-label={t('worksets.newDocument')} title={t(archived ? 'worksets.creationDisabled' : 'worksets.newDocument')}
            aria-describedby={archived ? readOnlyHint : undefined} disabled={archived}
            onClick={() => doc.prepareCreate(() => { setTitle(''); setError(''); setUnknownCreate(false); setCreating(true) })}><Plus aria-hidden className="size-4" /></Button>
        </div>
        {workset.documents.map(item => <div key={item.id} ref={item.id === documentId ? currentRow : undefined}
          className="rounded has-[a[aria-current=page]]:bg-primary-soft">
          <NavLink end to={`${worksetPath}/documents/${item.id}`} state={listState} className={directoryLink} onClick={onDirectorySelect}>
            <FileText aria-hidden /><span className="min-w-0 wrap-anywhere">{item.title}</span>
          </NavLink>
          {item.id === documentId && <DocumentActions doc={doc} archived={archived} />}
        </div>)}
        {documentId && !currentDocument && doc.session.status === 'error' && !doc.session.missing &&
          <div>{t('worksets.documentTitle')} <Button className="[@media(width<=640px)]:min-h-11" onClick={doc.retry}>{t('common.retry')}</Button></div>}
        {workset.documents.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t('worksets.noDocuments')}</p>}
        <div className="mt-1 flex items-center justify-between gap-1 border-t border-border px-2">
          <h2 className="font-sans text-xs text-muted-foreground">{t('prototypes.title')}</h2>
          <PrototypeActions trigger={prototypeTrigger} selected={selected} readOnlyHint={archived ? readOnlyHint : undefined} onUpload={openUpload} />
        </div>
        {prototypes.data?.map(item => <div key={item.id} ref={item === selected ? currentRow : undefined}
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
    </WorkbenchPanel>
    {prototypeId ? selected ? <PrototypePanel key={selected.id} prototype={selected} preview={preview}
      headingRef={headingRef} onAppend={archived ? undefined : trigger => openUpload(trigger, selected, true)} />
      : prototypes.status === 'loading' ? <Spinner /> : prototypes.error
        ? <Alert variant="error">{prototypes.error.summary} <Button className="[@media(width<=640px)]:min-h-11" onClick={() => void prototypes.reload()}>{t('common.retry')}</Button></Alert>
        : <Alert>{t(prototypes.data?.length ? 'prototypes.missing' : 'prototypes.empty')}</Alert>
      : documentId ? <WorksetDocumentPanel key={documentId} doc={doc} headingRef={headingRef} contentRef={contentRef} />
      : <section tabIndex={-1} aria-label={workset.title} className="min-h-0 min-w-0 flex-1 overflow-auto has-[h1:focus]:outline-2 has-[h1:focus]:-outline-offset-2 has-[h1:focus]:outline-ring">
        <h1 tabIndex={-1} className="sr-only">{workset.title}</h1>
        <ReadingSurface text={workset.description} empty={t('worksets.noDescription')} />
      </section>}
    <ConfirmDialog open={doc.confirmLeave} title={t('worksets.leave')} onCancel={doc.stay} onConfirm={doc.leave}>{t('worksets.leaveHint')}</ConfirmDialog>
    {!archived && upload?.path === pathname && (!upload.target || upload.target.id === selected?.id) && <PrototypeUpload
      book={worksetId} onArchived={lockBook} saved={upload.target} onClose={() => setUpload(null)}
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
    <Modal open={editing} onCloseAutoFocus={returnToActions} title={t('worksets.edit')} onClose={() => { if (!busy) setEditing(false) }}>
      {editing ? <WorksetForm initial={workset} onBusyChange={setBusy} onCancel={() => setEditing(false)} onSubmit={async (input) => {
        if (archived) return
        try { await updateWorkset(worksetId, input); setEditing(false); await query.reload() }
        catch (err) { if (!archivedError(err)) throw err; setBusy(false) }
      }} /> : null}
    </Modal>
    <Modal open={creating} title={t('worksets.newDocument')} onClose={() => { if (!busy) setCreating(false) }}
      onCloseAutoFocus={(event) => onCreateCloseAutoFocus(event, createDocumentButton.current)}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault()
        if (busy || archived || unknownCreate || createRequest.current || !validTitle(title)) return
        const intent = Symbol()
        createRequest.current = intent
        setBusy(true); setError('')
        try {
          const { data } = await createWorksetDocument(worksetId, { title: title.trim(), markdown: '' })
          if (createRequest.current !== intent) return
          if (!matchesDocument(data, worksetId, data.id)) throw new Error()
          acceptDocument(data, true)
          openCreatedContent(`${worksetPath}/documents/${data.id}`, () => setCreating(false), '?edit=true')
        } catch (err) {
          if (createRequest.current !== intent || archivedError(err)) return
          if (uncertainWrite(err)) {
            setUnknownCreate(true)
            setError(t('worksets.unknownWrite'))
            void query.reload()
          } else setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
        }
        finally {
          if (createRequest.current === intent) createRequest.current = null
          setBusy(false)
        }
      }}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label={t('worksets.documentTitle')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} disabled={busy} required autoFocus /></Field>
        <Button type="submit" variant="primary" loading={busy} disabled={unknownCreate || !validTitle(title)}>{t('common.create')}</Button>
      </form>
    </Modal>
    <ConfirmDialog open={archiving} onCloseAutoFocus={returnToActions} title={t('worksets.archive')} loading={busy} onCancel={() => setArchiving(false)} onConfirm={() => void archive()}>{t('worksets.archiveConfirm')}</ConfirmDialog>
  </div>
}

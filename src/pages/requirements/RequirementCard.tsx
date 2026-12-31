import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Archive, ArrowLeft, CalendarPlus, Clock, Ellipsis, GitBranch, Loader2, Pencil, Sparkles } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { listPromptShortcuts } from '@/api/promptShortcuts'
import { archiveRequirement, getRequirementById, listRequirements } from '@/api/requirements'
import { requirementRevisionDraftMatch, writeRequirementBody } from '@/api/requirementBody'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { readChainProblem, writeProblem } from '@/lib/businessRevision'
import { useRequirementCards, type RequirementCardTarget } from '@/hooks/RequirementCardsContext'
import { useConversationLauncher, useConversationOpen } from '@/hooks/ConversationLauncherContext'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Modal } from '@/components/ui/modal'
import { Alert } from '@/components/ui/alert'
import { useFlash } from '@/components/ui/flashContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { isOpenRequirement } from '@/types/requirementLifecycle'
import type { TaskPriority } from '@/types/tasks'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { RequirementBodyPanel, type BodyEditRequest, type EditField } from './RequirementBodyPanel'
import { MarkdownReader } from '@/components/docs/MarkdownReader'
import { RequirementWorkflow } from './RequirementWorkflow'
import { RequirementDocuments } from './RequirementDocuments'
import { RequirementMulticaIssues } from './RequirementMulticaIssues'
import { RequirementTransitionControl } from './RequirementTransitionControl'
import { RequirementLifecyclePanel } from './RequirementLifecyclePanel'
import { RequirementTasks } from './RequirementTasks'
import { RequirementPriorityTag } from './RequirementPriorityTag'
import { RequirementsTab } from './RequirementsTab'
import type { OpenRequirement } from './requirementWorkspaceLocation'
import { RequirementWorkspaceDetail } from './RequirementWorkspaceDetail'

export function RequirementCard({ target: { id, title }, page }: { target: RequirementCardTarget; page?: { initialSection: 'default' | 'gaps' | 'children'; fixed?: { revisionId: string; rootId?: string }; onBack: () => void; onOpen: OpenRequirement } }) {
  const cards = useRequirementCards()
  const flash = useFlash()
  const openConversation = useConversationLauncher()
  const [openingChat, setOpeningChat] = useState(false)
  const [alongsideChat, setAlongsideChat] = useState(false)
  const chatOpen = useConversationOpen()
  const chatWasOpen = useRef(chatOpen)
  const chatFocusKey = useRef('ask-ai')
  const restoringChatFocus = useRef(false)
  useEffect(() => {
    if (chatWasOpen.current && !chatOpen && alongsideChat) {
      restoringChatFocus.current = true
      setAlongsideChat(false)
    }
    chatWasOpen.current = chatOpen
  }, [chatOpen, alongsideChat])
  const { t, locale } = useI18n()
  const shortcutsQuery = useAsync(async (signal) => (await listPromptShortcuts(signal)).data, [])
  const [restricted, setRestricted] = useState<'lost' | 'committed'>()
  // A refresh after a priority write must not unmount a still-authorized body editor.
  // Only a definitive denial of this requirement clears its last successful snapshot.
  const query = useAsync(async signal => restricted ? null : { requirement: (await getRequirementById(id, signal)).data },
    [id, cards.revision], { onError: error => {
      if (readChainProblem(error) === 'access-lost') forgetRequirement('lost', error)
    } })
  const parentId = !page ? query.data?.requirement.parent_id : null
  const parentQuery = useAsync(async signal => parentId ? (await getRequirementById(parentId, signal)).data : null,
    [parentId, cards.revision], { clearOnError: true, onError: error => {
      // A scoped denial of the parent does not revoke the child's read access.
      if (error.status === 401) forgetRequirement('lost', error)
    } })
  const [prioritizing, setPrioritizing] = useState(false)
  const [editRequest, setEditRequest] = useState<BodyEditRequest | null>(null)
  const credential = useDraftBookCredentialLoss()
  const chat = useBusinessDraftChat()
  const bodyDirty = useRef(false)
  const priorityActive = useRef(false)
  const activity = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    const owner = new AbortController()
    activity.current = owner
    return () => owner.abort()
  }, [id])
  const onDirtyChange = useCallback((dirty: boolean) => { bodyDirty.current = dirty }, [])
  const clearQuery = query.clear
  const clearParent = parentQuery.clear
  useLayoutEffect(() => credential?.subscribe(() => {
    activity.current?.abort()
    clearQuery(); clearParent(); setEditRequest(null); setRestricted(old => old ?? 'lost')
  }), [clearQuery, clearParent, credential])
  function openEditor(field: EditField) { if (!bodyDirty.current) setEditRequest({ field }) }
  function closeEditor() { setEditRequest(null) }
  function onBodyAccessLost(result: 'lost' | 'committed', error?: ApiError) {
    if (page?.fixed && error?.status !== 401 && result !== 'committed') return
    forgetRequirement(result, error)
  }
  function forgetRequirement(result: 'lost' | 'committed', error?: ApiError) {
    activity.current?.abort()
    chat?.clearDraftLink(requirementRevisionDraftMatch(id))
    clearQuery(); clearParent(); closeEditor(); setRestricted(result)
    if (error?.status === 401) credential?.report(error)
  }
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const showArchiveBlockers = actionsOpen && !!query.data && !query.data.requirement.archived_at &&
    !isOpenRequirement(query.data.requirement.status) && query.data.requirement.child_count > 0
  const archiveBlockers = useAsync(async signal => showArchiveBlockers ? (await listRequirements(signal, id)).data : null,
    [id, showArchiveBlockers, cards.revision])
  const [archiving, setArchiving] = useState(false)
  const busy = prioritizing || archiving || openingChat
  const refresh = async () => { cards.changed() }
  const close = () => { if (!busy && !bodyDirty.current) cards.close() }

  async function launchConversation(prompt?: string, focusKey = 'ask-ai') {
    if (!openConversation || !query.data || busy) return
    chatFocusKey.current = focusKey
    setOpeningChat(true)
    try {
      const { requirement } = query.data
      const opened = await openConversation({
        key: `requirement:${id}`, type: 'requirement', id, title: requirement.title,
        href: `/requirements/${encodeURIComponent(id)}`,
        ref: { type: 'requirement', id },
      }, prompt ? `Requirement ID: ${id}\n\n${prompt}` : undefined)
      if (opened) setAlongsideChat(true)
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.unknownError'))
    } finally { setOpeningChat(false) }
  }

  async function setPriority(priority: TaskPriority) {
    const signal = activity.current?.signal
    if (!query.data || !signal || signal.aborted || priorityActive.current) return
    priorityActive.current = true
    setPrioritizing(true)
    try {
      const result = await writeRequirementBody(id, { priority })
      if (signal.aborted) return
      if (result.result === 'committed') { onBodyAccessLost('committed'); return }
      refresh()
    } catch (err) {
      if (signal.aborted) return
      if (err instanceof ApiError && err.status === 401) { onBodyAccessLost('lost', err); return }
      const unknown = writeProblem(err) === 'unknown'
      flash.error(unknown ? t('draftBusiness.unknown') : err instanceof ApiError ? err.summary : t('common.saveFailed'))
      if (unknown) await query.reload()
    } finally {
      priorityActive.current = false
      if (!signal.aborted) setPrioritizing(false)
    }
  }

  async function archive() {
    if (!query.data) return
    setArchiving(true)
    try {
      await archiveRequirement(id)
      await refresh()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('requirements.archiveFailed'))
    } finally {
      setArchiving(false)
      setConfirmArchive(false)
    }
  }

  const errorPanel = query.error ? <Alert variant="error" title={t('common.loadFailed')}>
    {query.error.summary}
    <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
  </Alert> : null

  if (restricted) {
    const result = <Alert>{t(restricted === 'committed' ? 'draftBusiness.committed' : 'draftBusiness.accessLost')}</Alert>
    return page ? <div className="space-y-3 p-5">
      <WorkbenchLocation current={t('requirements.title')} />
      {result}
      <Button onClick={page.onBack}>{t('common.backToList')}</Button>
    </div>
      : <Modal open title={t('requirements.title')} onClose={cards.close} onCloseAutoFocus={cards.restoreFocus}>{result}</Modal>
  }

  if (!query.data && page) return <div className="space-y-3 p-5">
    <WorkbenchLocation current={title || t('requirements.title')} ancestors={[{ label: t('requirements.title'), onSelect: page.onBack }]} />
    {errorPanel ?? <Spinner />}
  </div>

  if (!query.data) return <Modal open title={title || t('requirements.title')} onClose={cards.close} onCloseAutoFocus={cards.restoreFocus} wide>
    {errorPanel}
    {query.status === 'loading' ? <Spinner /> : null}
  </Modal>

  const { requirement } = query.data
  const parent = parentQuery.status === 'success' && parentId && parentQuery.data?.id === parentId ? parentQuery.data : null
  const writable = !requirement.archived_at
  const editable = writable
  const canUseActiveActions = writable && isOpenRequirement(requirement.status)
  const priorityControl = <RequirementPriorityTag priority={requirement.priority} readOnly={!editable}
    disabled={busy || query.status !== 'success'} saving={prioritizing} onChange={(priority) => void setPriority(priority)} />

  const titleContent = <span className={page ? 'flex flex-wrap items-center gap-1.5 leading-snug [overflow-wrap:anywhere]' : 'flex flex-wrap items-center gap-x-3 gap-y-2 text-xl leading-snug [overflow-wrap:anywhere] md:text-2xl'}>
        <span className={page ? 'inline-flex min-w-0 max-w-full basis-full items-center gap-1.5 text-base font-semibold text-heading' : 'inline-flex min-w-0 max-w-full items-center gap-1.5'}>
          <span className="min-w-0">{requirement.title}</span>
          {editable && !page?.fixed ? <Button size="icon" variant="ghost" className="size-6" title={t('requirements.editTitle')} aria-label={t('requirements.editTitle')}
            disabled={busy || !!editRequest} onClick={() => openEditor('title')}><Pencil aria-hidden className="size-3.5" /></Button> : null}
        </span>
        <RequirementTransitionControl key={requirement.id} requirement={requirement} writable={writable}
          disabled={busy || !!editRequest || query.status !== 'success'} onChanged={refresh}
          detailStatus={query.status} />
        {!page && priorityControl}
        {requirement.archived_at ? <Badge variant="muted">{t('status.archived')}</Badge> : null}
      </span>
  const headerActions = <>
        <ReferenceCopyMenu type="requirement" id={requirement.id} />
        {openConversation ? <Button variant="ghost" size="icon" title={t('requirements.askAi')} aria-label={t('requirements.askAi')}
          data-chat-launch="ask-ai"
          className="text-primary hover:bg-primary/10 hover:text-primary" disabled={busy || !!editRequest}
          onClick={() => void launchConversation()}>
          {openingChat ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Sparkles aria-hidden className="size-4" />}
        </Button> : null}
        {writable ? <DropdownMenu onOpenChange={setActionsOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" title={t('common.actions')} aria-label={t('common.actions')} disabled={busy || !!editRequest}><Ellipsis aria-hidden className="size-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-72">
            <DropdownMenuItem disabled={isOpenRequirement(requirement.status) || requirement.child_count > 0} onSelect={() => setConfirmArchive(true)}>
              <Archive aria-hidden />{t('requirements.archive')}
            </DropdownMenuItem>
            {isOpenRequirement(requirement.status) || requirement.child_count > 0 ? <p className="px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">{t(isOpenRequirement(requirement.status) ? 'requirements.lifecycle.archiveTerminal' : 'requirements.children.archiveBlocked')}</p> : null}
            {showArchiveBlockers && archiveBlockers.status === 'loading' ? <Spinner /> : null}
            {showArchiveBlockers && archiveBlockers.error ? <p role="alert">{archiveBlockers.error.summary}</p> : null}
            {showArchiveBlockers && archiveBlockers.status === 'success' && archiveBlockers.data?.length ? <ul className="list-disc px-6 text-xs">
              {archiveBlockers.data.filter(child => !child.archived_at).map(child => <li key={child.id}>{child.title}</li>)}
            </ul> : null}
          </DropdownMenuContent>
        </DropdownMenu> : null}
      </>
  const description = <section aria-labelledby="requirement-description" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="requirement-description" className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.form.description')}</h2>
              {editable ? <Button variant="ghost" size="icon" className="size-6"
                aria-label={t('requirements.editDescription')} title={t('requirements.editDescription')}
                disabled={busy || !!editRequest} onClick={() => openEditor('description')}><Pencil aria-hidden className="size-3.5" /></Button> : null}
            </div>
            <MarkdownReader text={requirement.description?.trim() ? requirement.description : t('common.noDescription')} />
          </section>
  const workflow = <RequirementWorkflow requirement={requirement} onOpenDocument={cards.close}
            shortcuts={shortcutsQuery.status === 'success' ? shortcutsQuery.data : []}
            actionsError={!!shortcutsQuery.error} onRetry={() => void shortcutsQuery.reload()}
            disabled={busy || !!editRequest}
            onLaunch={canUseActiveActions && openConversation ? (prompt, focusKey) => void launchConversation(prompt, focusKey) : undefined} />
  const confirmation = <ConfirmDialog
        open={confirmArchive}
        workbenchFlash
        title={t('requirements.archive')}
        confirmLabel={t('requirements.archive')}
        loading={archiving}
        onConfirm={() => void archive()}
        onCancel={() => setConfirmArchive(false)}
      >{t('requirements.archiveConfirm')}</ConfirmDialog>

  if (page) return <RequirementWorkspaceDetail requirement={requirement} title={titleContent} actions={headerActions} priorityControl={priorityControl}
    description={description} workflow={workflow} errorPanel={errorPanel}
    initialSection={page.initialSection} fixed={page.fixed} onBack={page.onBack} onOpen={page.onOpen}
    editRequest={editRequest} onCloseEditor={closeEditor} onBodySaved={refresh} onBodyAccessLost={onBodyAccessLost} onDirtyChange={onDirtyChange}
    related={<RequirementTasks requirement={requirement} disabled={busy || !!editRequest} />}
    documents={<RequirementDocuments requirement={requirement} onChanged={refresh} />}
    confirmation={confirmation} />

  return <>
    <Modal
      open
      workbenchFlash
      alongsideChat={alongsideChat}
      onOpenAutoFocus={(event) => {
        // Switching Radix's modal mode remounts its content. Resolve the new
        // button by its stable key, not a ref to the now-detached launcher.
        if (!restoringChatFocus.current || alongsideChat) return
        restoringChatFocus.current = false
        const content = event.target
        if (!(content instanceof HTMLElement)) return
        event.preventDefault()
        const launcher = Array.from(content.querySelectorAll<HTMLButtonElement>('button[data-chat-launch]'))
          .find((button) => button.dataset.chatLaunch === chatFocusKey.current && !button.disabled)
        const target = launcher ?? content
        target.focus({ preventScroll: true })
      }}
      onClose={close}
      onCloseAutoFocus={cards.restoreFocus}
      onEscapeKeyDown={(event) => {
        if (alongsideChat && event.target instanceof Element && !event.target.closest('[data-slot="dialog-content"]')) {
          event.preventDefault()
          return
        }
        if (bodyDirty.current) event.preventDefault()
      }}
      className="overflow-hidden max-h-[84dvh] sm:max-w-[1040px]"
      headerClassName="shrink-0 border-b border-border px-5 pt-5 pb-4 md:px-7"
      bodyClassName="min-h-0 p-0 md:flex md:flex-col md:overflow-hidden"
      title={titleContent}
      headerExtra={cards.canGoBack ? <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">
        <Button size="sm" variant="ghost" disabled={busy || !!editRequest} onClick={cards.back}><ArrowLeft aria-hidden className="size-3.5" />{t('requirements.card.back')}</Button>
      </div> : undefined}
      headerActions={headerActions}
    >
      {errorPanel || requirement.archived_at ? <div className="shrink-0 space-y-2 px-5 pt-4 md:px-7">
        {errorPanel}
        {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
      </div> : null}
      {editRequest ? <div className="h-[min(60dvh,42rem)] min-h-0 p-3">
        <RequirementBodyPanel id={id} archived={!writable} editRequest={editRequest} onCloseEditor={closeEditor}
          onSaved={() => { refresh(); flash.success(t('requirementBody.saved')) }} onAccessLost={onBodyAccessLost} onDirtyChange={onDirtyChange} />
      </div> : <div className="grid md:min-h-0 md:grid-cols-[minmax(0,1fr)_250px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-7 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:p-7">
          {description}
          <RequirementLifecyclePanel key={requirement.id} requirement={requirement} />
          <RequirementMulticaIssues issues={requirement.multica_issues ?? []} />
          <RequirementTasks requirement={requirement} disabled={busy || !!editRequest} />
          <section className="border-t border-border pt-5">
            <RequirementsTab parent={requirement} />
          </section>
          <RequirementDocuments requirement={requirement} onChanged={refresh} />
        </div>
        <aside aria-label={t('requirements.meta.title')} className="flex min-w-0 flex-col gap-6 border-t border-border bg-muted/25 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:border-t-0 md:border-l">
          {workflow}
          <section className="mt-auto space-y-4 border-t border-border pt-5">
            <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.meta.title')}</h2>
            <dl className="space-y-4 text-[0.82rem]">
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><GitBranch aria-hidden className="size-3.5" />{t('requirements.meta.parent')}</dt>
                <dd className="pl-5.5">
                  {requirement.parent_id === null ? <span className="text-muted-foreground">{t('requirements.meta.root')}</span>
                    : parent ? <button type="button" disabled={busy || !!editRequest} onClick={() => cards.open({ id: parent.id, title: parent.title })}
                      className="cursor-pointer break-words text-left text-foreground hover:text-primary disabled:cursor-default">{parent.title}</button>
                      : <span className="text-muted-foreground">{t(parentQuery.status === 'error' || parentQuery.status === 'success'
                        ? 'requirements.meta.parentUnavailable' : 'common.loading')}</span>}
                  {parentId && parentQuery.error && readChainProblem(parentQuery.error) !== 'access-lost' &&
                    <Button size="sm" variant="ghost" onClick={() => void parentQuery.reload()}>{t('common.retry')}</Button>}
                </dd>
              </div>
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><CalendarPlus aria-hidden className="size-3.5" />{t('requirements.meta.created')}</dt>
                <dd className="pl-5.5"><time dateTime={requirement.inserted_at}>{formatDateTime(requirement.inserted_at, locale)}</time></dd>
              </div>
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><Clock aria-hidden className="size-3.5" />{t('requirements.meta.updated')}</dt>
                <dd className="pl-5.5"><time dateTime={requirement.updated_at}>{formatDateTime(requirement.updated_at, locale)}</time></dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>}
    </Modal>
    {confirmation}
  </>
}

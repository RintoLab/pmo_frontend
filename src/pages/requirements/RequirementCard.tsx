import { useEffect, useRef, useState } from 'react'
import { Archive, ArrowLeft, CalendarPlus, Check, Clock, Ellipsis, Folder, GitBranch, Loader2, Pencil, Sparkles, X } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getProject } from '@/api/projects'
import { listPromptShortcuts } from '@/api/promptShortcuts'
import { archiveRequirement, getRequirement, getRequirementById, updateRequirement } from '@/api/requirements'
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
import { Input } from '@/components/ui/input'
import { TextArea } from '@/components/ui/field'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { RequirementWorkflow } from './RequirementWorkflow'
import { RequirementDocuments } from './RequirementDocuments'
import { RequirementMulticaIssues } from './RequirementMulticaIssues'
import { RequirementTransitionControl } from './RequirementTransitionControl'
import { RequirementLifecyclePanel } from './RequirementLifecyclePanel'
import { RequirementTasks } from './RequirementTasks'
import { RequirementPriorityTag } from './RequirementPriorityTag'
import { RequirementsTab } from './RequirementsTab'
import { RequirementWorkspaceDetail } from './RequirementWorkspaceDetail'

export function RequirementCard({ target: { slug, id, title }, page }: { target: RequirementCardTarget; page?: { initialSection: 'description' | 'gaps'; onBack: () => void; onOpen: (id: string) => void } }) {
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
  const query = useAsync(async (signal) => {
    if (page) {
      const { data } = await getRequirementById(id, signal)
      if (!data.project?.slug) {
        throw new Error(t('common.loadFailed'))
      }
      const requirement = { ...data, project: data.project }
      const { data: project } = await getProject(requirement.project.slug, signal)
      return { project, requirement, parent: null }
    }
    const [project, requirement] = await Promise.all([getProject(slug, signal), getRequirement(slug, id, signal)])
    const parent = requirement.data.parent_id
      ? (await getRequirement(slug, requirement.data.parent_id, signal)).data
      : null
    return { project: project.data, requirement: requirement.data, parent }
  }, [slug, id, cards.revision, !!page])
  const [prioritizing, setPrioritizing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null)
  const descriptionEditButton = useRef<HTMLButtonElement>(null)
  const editingDescription = descriptionDraft !== null
  const titleInput = useRef<HTMLInputElement>(null)
  const titleEditButton = useRef<HTMLButtonElement>(null)
  const wasEditingTitle = useRef(false)

  useEffect(() => {
    if (editing) {
      titleInput.current?.focus()
      titleInput.current?.select()
    } else if (wasEditingTitle.current) {
      titleEditButton.current?.focus({ preventScroll: true })
    }
    wasEditingTitle.current = editing
  }, [editing])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [saving, setSaving] = useState(false)
  const busy = saving || prioritizing || archiving || openingChat
  const refresh = async () => { cards.changed() }
  const close = () => { if (!busy) cards.close() }

  async function launchConversation(prompt?: string, focusKey = 'ask-ai') {
    if (!openConversation || !query.data || busy) return
    chatFocusKey.current = focusKey
    setOpeningChat(true)
    try {
      const { requirement, project } = query.data
      const opened = await openConversation({
        key: `requirement:${id}`, type: 'requirement', id, title: requirement.title,
        subtitle: project.name,
        href: `/requirements/${encodeURIComponent(id)}`,
        ref: { type: 'requirement', id },
      }, prompt ? `Requirement ID: ${id}\n\n${prompt}` : undefined)
      if (opened) setAlongsideChat(true)
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.unknownError'))
    } finally { setOpeningChat(false) }
  }

  async function saveTitle() {
    const nextTitle = titleDraft.trim()
    if (busy || !nextTitle || !query.data) return
    if (nextTitle === query.data.requirement.title) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await updateRequirement(query.data.project.slug ?? slug, id, { title: nextTitle })
      setEditing(false)
      await refresh()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  function closeDescriptionEditor() {
    setDescriptionDraft(null)
    descriptionEditButton.current?.focus()
  }

  async function saveDescription(event: React.FormEvent) {
    event.preventDefault()
    if (busy || descriptionDraft === null || !query.data) return
    if (descriptionDraft === query.data.requirement.description) {
      closeDescriptionEditor()
      return
    }
    setSaving(true)
    try {
      await updateRequirement(query.data.project.slug ?? slug, id, { description: descriptionDraft })
      closeDescriptionEditor()
      await refresh()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  async function setPriority(priority: TaskPriority) {
    if (!query.data) return
    setPrioritizing(true)
    try {
      await updateRequirement(query.data.project.slug ?? slug, id, { priority })
      await refresh()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setPrioritizing(false)
    }
  }

  async function archive() {
    if (!query.data) return
    setArchiving(true)
    try {
      await archiveRequirement(query.data.project.slug ?? slug, id)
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

  if (!query.data && page) return <div className="space-y-3 p-5">
    <WorkbenchLocation current={title || t('requirements.title')} onWorkspaceSelect={page.onBack} />
    <Button variant="ghost" onClick={page.onBack}><ArrowLeft aria-hidden className="size-4" />{t('requirements.back')}</Button>
    {errorPanel ?? <Spinner />}
  </div>

  if (!query.data) return <Modal open title={title || t('requirements.title')} onClose={cards.close} onCloseAutoFocus={cards.restoreFocus} wide>
    {errorPanel}
    {query.status === 'loading' ? <Spinner /> : null}
  </Modal>

  const { project, requirement, parent } = query.data
  const writable = project.status === 'active' && !requirement.archived_at
  const canUseActiveActions = writable && isOpenRequirement(requirement.status)
  const editable = canUseActiveActions

  const titleContent = <span className={page ? 'flex flex-wrap items-center gap-1.5 leading-snug [overflow-wrap:anywhere]' : 'flex flex-wrap items-center gap-x-3 gap-y-2 text-xl leading-snug [overflow-wrap:anywhere] md:text-2xl'}>
        {editing ? <span className="flex min-w-0 flex-1 items-center gap-1">
          <Input ref={titleInput} aria-label={t('requirements.form.title')} value={titleDraft}
            className="h-9 min-w-0 flex-1 px-2 py-1 text-lg md:text-xl" maxLength={255} disabled={saving}
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') { event.preventDefault(); void saveTitle() }
              if (page && event.key === 'Escape' && !saving) { event.preventDefault(); setEditing(false) }
            }} />
          <Button variant="ghost" size="icon" title={t('common.save')} aria-label={t('common.save')}
            disabled={busy || !titleDraft.trim()} onClick={() => void saveTitle()}>
            {saving ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}
          </Button>
          <Button variant="ghost" size="icon" title={t('common.cancel')} aria-label={t('common.cancel')}
            disabled={saving} onClick={() => setEditing(false)}><X aria-hidden className="size-4" /></Button>
        </span> : <span className={page ? 'inline-flex min-w-0 max-w-full basis-full items-center gap-1.5 text-base font-semibold text-heading' : 'inline-flex min-w-0 max-w-full items-center gap-1.5'}>
          <span className="min-w-0">{requirement.title}</span>
          {editable ? <button ref={titleEditButton} type="button" title={t('requirements.editTitle')} aria-label={t('requirements.editTitle')}
            disabled={busy || editingDescription} onClick={() => { setTitleDraft(requirement.title); setEditing(true) }}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-heading focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50">
            <Pencil aria-hidden className="size-3.5" />
          </button> : null}
        </span>}
        <RequirementTransitionControl key={requirement.id} requirement={requirement} writable={writable}
          disabled={busy || editing || editingDescription || query.status !== 'success'} onChanged={refresh} />
        <RequirementPriorityTag priority={requirement.priority} readOnly={!canUseActiveActions}
          disabled={busy || editing} saving={prioritizing} onChange={(priority) => void setPriority(priority)} />
        {requirement.archived_at ? <Badge variant="muted">{t('status.archived')}</Badge> : null}
      </span>
  const headerActions = <>
        <ReferenceCopyMenu type="requirement" id={requirement.id} />
        {openConversation ? <Button variant="ghost" size="icon" title={t('requirements.askAi')} aria-label={t('requirements.askAi')}
          data-chat-launch="ask-ai"
          className="text-primary hover:bg-primary/10 hover:text-primary" disabled={busy || editing}
          onClick={() => void launchConversation()}>
          {openingChat ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Sparkles aria-hidden className="size-4" />}
        </Button> : null}
        {writable ? <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" title={t('common.actions')} aria-label={t('common.actions')} disabled={busy || editing}><Ellipsis aria-hidden className="size-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-72">
            <DropdownMenuItem disabled={isOpenRequirement(requirement.status) || requirement.child_count > 0} onSelect={() => setConfirmArchive(true)}>
              <Archive aria-hidden />{t('requirements.archive')}
            </DropdownMenuItem>
            {isOpenRequirement(requirement.status) || requirement.child_count > 0 ? <p className="px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">{t(isOpenRequirement(requirement.status) ? 'requirements.lifecycle.archiveTerminal' : 'requirements.children.archiveBlocked')}</p> : null}
          </DropdownMenuContent>
        </DropdownMenu> : null}
      </>
  const description = <section aria-labelledby="requirement-description" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="requirement-description" className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.form.description')}</h2>
              {editable ? <Button ref={descriptionEditButton} variant="ghost" size="icon" className="size-6"
                aria-label={t('requirements.editDescription')} title={t('requirements.editDescription')}
                disabled={editing || (!editingDescription && busy)} aria-expanded={editingDescription}
                onClick={() => {
                  if (busy) return
                  if (editingDescription) closeDescriptionEditor()
                  else setDescriptionDraft(requirement.description)
                }}><Pencil aria-hidden className="size-3.5" /></Button> : null}
            </div>
            {descriptionDraft !== null ? <form className="space-y-2" onSubmit={(event) => void saveDescription(event)}>
              <TextArea aria-labelledby="requirement-description" rows={5} autoFocus value={descriptionDraft}
                disabled={busy || !editable} onChange={(event) => setDescriptionDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (page && !saving && !event.nativeEvent.isComposing && event.key === 'Escape') {
                    event.preventDefault()
                    closeDescriptionEditor()
                  }
                }} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" disabled={busy} onClick={closeDescriptionEditor}>{t('common.cancel')}</Button>
                <Button size="sm" variant="primary" type="submit" loading={saving} disabled={!editable}>{t('common.save')}</Button>
              </div>
            </form> : <MarkdownContent text={requirement.description?.trim() ? requirement.description : t('common.noDescription')} />}
          </section>
  const workflow = <RequirementWorkflow requirement={requirement} onOpenDocument={cards.close}
            shortcuts={shortcutsQuery.status === 'success' ? shortcutsQuery.data : []}
            actionsError={!!shortcutsQuery.error} onRetry={() => void shortcutsQuery.reload()}
            disabled={busy || editing}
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

  if (page) return <RequirementWorkspaceDetail requirement={requirement} title={titleContent} actions={headerActions}
    description={description} workflow={workflow} errorPanel={errorPanel}
    readOnlyProject={project.status !== 'active'} initialSection={page.initialSection} onBack={page.onBack} onOpen={page.onOpen}
    directChildren={<RequirementsTab project={project} parent={requirement} onOpen={page.onOpen} />}
    related={<>
      <RequirementMulticaIssues issues={requirement.multica_issues ?? []} />
      <RequirementTasks project={project} requirement={requirement} disabled={busy || editing} />
    </>}
    documents={<RequirementDocuments project={project} requirement={requirement} onChanged={refresh} />}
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
        if (editing) {
          event.preventDefault()
          if (!saving && !event.isComposing) setEditing(false)
        } else if (editingDescription) {
          event.preventDefault()
          if (!saving && !event.isComposing) closeDescriptionEditor()
        }
      }}
      className="overflow-hidden max-h-[84dvh] sm:max-w-[1040px]"
      headerClassName="shrink-0 border-b border-border px-5 pt-5 pb-4 md:px-7"
      bodyClassName="min-h-0 p-0 md:flex md:flex-col md:overflow-hidden"
      title={titleContent}
      headerExtra={cards.canGoBack || project.status !== 'active' ? <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">
        {cards.canGoBack ? <Button size="sm" variant="ghost" disabled={busy || editing} onClick={cards.back}><ArrowLeft aria-hidden className="size-3.5" />{t('requirements.card.back')}</Button> : null}
        {project.status !== 'active' ? <Badge variant="muted">{t('requirements.card.readOnlyProject')}</Badge> : null}
      </div> : undefined}
      headerActions={headerActions}
    >
      {errorPanel || requirement.archived_at ? <div className="shrink-0 space-y-2 px-5 pt-4 md:px-7">
        {errorPanel}
        {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
      </div> : null}
      <div className="grid md:min-h-0 md:grid-cols-[minmax(0,1fr)_250px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-7 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:p-7">
          {description}
          <RequirementLifecyclePanel key={requirement.id} requirement={requirement} />
          <RequirementMulticaIssues issues={requirement.multica_issues ?? []} />
          <RequirementTasks project={project} requirement={requirement} disabled={busy || editing} />
          <section className="border-t border-border pt-5">
            <RequirementsTab project={project} parent={requirement} />
          </section>
          <RequirementDocuments project={project} requirement={requirement} onChanged={refresh} />
        </div>
        <aside aria-label={t('requirements.meta.title')} className="flex min-w-0 flex-col gap-6 border-t border-border bg-muted/25 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:border-t-0 md:border-l">
          {workflow}
          <section className="mt-auto space-y-4 border-t border-border pt-5">
            <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.meta.title')}</h2>
            <dl className="space-y-4 text-[0.82rem]">
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><Folder aria-hidden className="size-3.5" />{t('requirements.meta.project')}</dt>
                <dd className="break-words pl-5.5">{project.name}</dd>
              </div>
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><GitBranch aria-hidden className="size-3.5" />{t('requirements.meta.parent')}</dt>
                <dd className="pl-5.5">{parent ? <button type="button" disabled={busy || editing} onClick={() => cards.open({ slug, id: parent.id, title: parent.title })} className="cursor-pointer break-words text-left text-foreground hover:text-primary disabled:cursor-default">{parent.title}</button> : <span className="text-muted-foreground">{t('requirements.meta.root')}</span>}</dd>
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
      </div>
    </Modal>
    {confirmation}
  </>
}

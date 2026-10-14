import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, ArrowLeft, CalendarPlus, Check, Clock, Ellipsis, Folder, GitBranch, Loader2, Pencil, Sparkles, X } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getProject } from '@/api/projects'
import { listPromptShortcuts } from '@/api/promptShortcuts'
import { archiveRequirement, getRequirement, updateRequirement } from '@/api/requirements'
import { useRequirementCards, type RequirementCardTarget } from '@/hooks/RequirementCardsContext'
import { useConversationLauncher, useConversationOpen } from '@/hooks/ConversationLauncherContext'
import { Modal } from '@/components/ui/modal'
import { Alert } from '@/components/ui/alert'
import { useFlash } from '@/components/ui/flashContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { RequirementUpdateInput } from '@/types/requirements'
import type { TaskPriority } from '@/types/tasks'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { Input } from '@/components/ui/input'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { RequirementWorkflow } from './RequirementWorkflow'
import { RequirementDocuments } from './RequirementDocuments'
import { RequirementStatusBadge } from './RequirementStatusBadge'
import { RequirementEstimation } from './RequirementEstimation'
import { RequirementWorkload } from './RequirementWorkload'
import { RequirementTasks } from './RequirementTasks'
import { RequirementPriorityTag } from './RequirementPriorityTag'
import { RequirementsTab } from './RequirementsTab'

export function RequirementCard({ target: { slug, id, title } }: { target: RequirementCardTarget }) {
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
    const [project, requirement] = await Promise.all([getProject(slug, signal), getRequirement(slug, id, signal)])
    const parent = requirement.data.parent_id
      ? (await getRequirement(slug, requirement.data.parent_id, signal)).data
      : null
    return { project: project.data, requirement: requirement.data, parent }
  }, [slug, id, cards.revision])
  const [prioritizing, setPrioritizing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)
  const titleEditButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (editing) {
      titleInput.current?.focus()
      titleInput.current?.select()
    } else {
      titleEditButton.current?.focus()
    }
  }, [editing])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const priorityError = cards.prioritization.entries.find((entry) => entry.requirementId === id)?.error
  const busy = saving || prioritizing || archiving || openingChat
  const refresh = async () => { cards.changed() }
  const close = () => { if (!busy) cards.close() }

  async function launchConversation(prompt?: string, focusKey = 'ask-ai') {
    if (!openConversation || !query.data || busy) return
    chatFocusKey.current = focusKey
    setOpeningChat(true)
    setActionError(null)
    try {
      const { requirement, project } = query.data
      const opened = await openConversation({
        key: `requirement:${id}`, type: 'requirement', id, title: requirement.title,
        subtitle: project.name,
        href: `/projects/${encodeURIComponent(slug)}/requirements/${encodeURIComponent(id)}`,
        ref: { type: 'requirement', id },
      }, prompt ? `Requirement ID: ${id}\n\n${prompt}` : undefined)
      if (opened) setAlongsideChat(true)
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('common.unknownError'))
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
    setActionError(null)
    try {
      await updateRequirement(slug, id, { title: nextTitle })
      setEditing(false)
      await refresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  async function setPriority(priority: TaskPriority) {
    setPrioritizing(true)
    setActionError(null)
    try {
      await updateRequirement(slug, id, { priority })
      await refresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setPrioritizing(false)
    }
  }

  async function setStatus(status: NonNullable<RequirementUpdateInput['status']>) {
    setSaving(true)
    setActionError(null)
    try {
      await updateRequirement(slug, id, { status })
      await refresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  async function archive() {
    setArchiving(true)
    setActionError(null)
    try {
      await archiveRequirement(slug, id)
      await refresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.summary : t('requirements.archiveFailed'))
    } finally {
      setArchiving(false)
      setConfirmArchive(false)
    }
  }

  const errorPanel = query.error ? <Alert variant="error" title={t('common.loadFailed')}>
    {query.error.summary}
    <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
  </Alert> : null

  if (!query.data) return <Modal open title={title || t('requirements.title')} onClose={cards.close} onCloseAutoFocus={cards.restoreFocus} wide>
    {errorPanel}
    {query.status === 'loading' ? <Spinner /> : null}
  </Modal>

  const { project, requirement, parent } = query.data
  const writable = project.status === 'active' && !requirement.archived_at
  const editable = writable && requirement.status === 'draft'
  const canEstimate = writable && ['draft', 'analyzed', 'active'].includes(requirement.status)
  const estimateHeading = <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.workload.title')}</h2>

  return <>
    <Modal
      open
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
          if (!saving && !event.isComposing) { setEditing(false); setActionError(null) }
        }
      }}
      className="overflow-hidden max-h-[84dvh] sm:max-w-[1040px]"
      headerClassName="shrink-0 border-b border-border px-5 pt-5 pb-4 md:px-7"
      bodyClassName="min-h-0 p-0 md:flex md:flex-col md:overflow-hidden"
      title={<span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xl leading-snug [overflow-wrap:anywhere] md:text-2xl">
        {editing ? <span className="flex min-w-0 flex-1 items-center gap-1">
          <Input ref={titleInput} aria-label={t('requirements.form.title')} value={titleDraft}
            className="h-9 min-w-0 flex-1 px-2 py-1 text-lg md:text-xl" maxLength={255} disabled={saving}
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') { event.preventDefault(); void saveTitle() }
            }} />
          <Button variant="ghost" size="icon" title={t('common.save')} aria-label={t('common.save')}
            disabled={busy || !titleDraft.trim()} onClick={() => void saveTitle()}>
            {saving ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}
          </Button>
          <Button variant="ghost" size="icon" title={t('common.cancel')} aria-label={t('common.cancel')}
            disabled={saving} onClick={() => { setEditing(false); setActionError(null) }}><X aria-hidden className="size-4" /></Button>
        </span> : <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
          <button type="button" title={t('requirements.copyLink')} aria-description={t('requirements.copyLink')}
            className="min-w-0 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`rinto://requirement/${encodeURIComponent(requirement.id)}`)
                flash.success(t('requirements.linkCopied'))
              } catch {
                flash.error(t('requirements.copyLinkFailed'))
              }
            }}>{requirement.title}</button>
          {editable ? <button ref={titleEditButton} type="button" title={t('requirements.editTitle')} aria-label={t('requirements.editTitle')}
            disabled={busy} onClick={() => { setTitleDraft(requirement.title); setActionError(null); setEditing(true) }}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-heading focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50">
            <Pencil aria-hidden className="size-3.5" />
          </button> : null}
        </span>}
        <RequirementStatusBadge status={requirement.status} disabled={busy || editing} saving={saving}
          onChange={writable ? (status) => void setStatus(status) : undefined} />
        <RequirementPriorityTag id={id} priority={requirement.priority} readOnly={!canEstimate}
          disabled={busy || editing} saving={prioritizing} onChange={(priority) => void setPriority(priority)} />
        {requirement.archived_at ? <Badge variant="muted">{t('status.archived')}</Badge> : null}
      </span>}
      headerExtra={cards.canGoBack || project.status !== 'active' ? <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">
        {cards.canGoBack ? <Button size="sm" variant="ghost" disabled={busy || editing} onClick={cards.back}><ArrowLeft aria-hidden className="size-3.5" />{t('requirements.card.back')}</Button> : null}
        {project.status !== 'active' ? <Badge variant="muted">{t('requirements.card.readOnlyProject')}</Badge> : null}
      </div> : undefined}
      headerActions={writable || openConversation ? <>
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
            <DropdownMenuItem disabled={requirement.child_count > 0} onSelect={() => setConfirmArchive(true)}>
              <Archive aria-hidden />{t('requirements.archive')}
            </DropdownMenuItem>
            {requirement.child_count > 0 ? <p className="px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">{t('requirements.children.archiveBlocked')}</p> : null}
          </DropdownMenuContent>
        </DropdownMenu> : null}
      </> : undefined}
    >
      {errorPanel || actionError || priorityError || requirement.archived_at ? <div className="shrink-0 space-y-2 px-5 pt-4 md:px-7">
        {errorPanel}
        {actionError || priorityError ? <Alert variant="error">{actionError || priorityError}</Alert> : null}
        {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
      </div> : null}
      <div className="grid md:min-h-0 md:grid-cols-[minmax(0,1fr)_250px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-7 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:p-7">
          <section aria-labelledby="requirement-description" className="space-y-3">
            <h2 id="requirement-description" className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.form.description')}</h2>
            <MarkdownContent text={requirement.description?.trim() ? requirement.description : t('common.noDescription')} />
          </section>
          <RequirementTasks project={project} requirement={requirement} disabled={busy || editing} />
          <section className="border-t border-border pt-5">
            <RequirementsTab project={project} parent={requirement} />
          </section>
          <RequirementDocuments project={project} requirement={requirement} onChanged={refresh} />
        </div>
        <aside aria-label={t('requirements.meta.title')} className="flex min-w-0 flex-col gap-6 border-t border-border bg-muted/25 p-5 md:min-h-0 md:overflow-y-auto md:overscroll-contain md:border-t-0 md:border-l">
          <RequirementWorkflow requirement={requirement} onOpenDocument={cards.close}
            shortcuts={shortcutsQuery.status === 'success' ? shortcutsQuery.data : []}
            actionsError={!!shortcutsQuery.error} onRetry={() => void shortcutsQuery.reload()}
            disabled={busy || editing}
            onLaunch={canEstimate && openConversation ? (prompt, focusKey) => void launchConversation(prompt, focusKey) : undefined} />
          <section className="space-y-3 border-t border-border pt-5">
            {canEstimate ? <RequirementEstimation ids={[requirement.id]} heading={estimateHeading}
              disabled={busy || editing || !requirement.workload?.task_count} /> : estimateHeading}
            <RequirementWorkload workload={requirement.workload} detailed />
          </section>
          <section className="mt-auto space-y-4 border-t border-border pt-5">
            <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.meta.title')}</h2>
            <dl className="space-y-4 text-[0.82rem]">
              <div className="space-y-1.5">
                <dt className="flex items-center gap-2 text-muted-foreground"><Folder aria-hidden className="size-3.5" />{t('requirements.meta.project')}</dt>
                <dd className="pl-5.5"><Link to={`/projects/${encodeURIComponent(slug)}`} onClick={close} className="break-words text-foreground hover:text-primary">{project.name}</Link></dd>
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
    <ConfirmDialog
        open={confirmArchive}
        title={t('requirements.archive')}
        confirmLabel={t('requirements.archive')}
        loading={archiving}
        onConfirm={() => void archive()}
        onCancel={() => setConfirmArchive(false)}
      >{t('requirements.archiveConfirm')}</ConfirmDialog>
  </>
}

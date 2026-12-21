import { useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { MessagesSquare, RefreshCw, Trash2 } from 'lucide-react'
import { findHumanProfile, listActors } from '@/api/actors'
import { archiveChatSession, listChatAgents, listChatSessions } from '@/api/chat'
import {
  ConversationDetail,
  ConversationList,
  ConversationPanelExpandButton,
  type ComposerTextHandle,
} from '@/components/docs/ConversationPanel'
import { WorkbenchConversationList } from '@/components/chat/WorkbenchConversationList'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Spinner } from '@/components/ui/spinner'
import type { ComposerResourceRef, ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'
import { useAsync } from '@/hooks/useAsync'
import { useMulticaChat } from '@/hooks/useMulticaChat'
import { useT } from '@/i18n/context'
import { chatRunText } from '@/lib/chatThread'
import { chatProblem, type ChatProblem } from '@/lib/chatWindow'
import { conversationTitle, messageRefsFromInputs } from '@/lib/conversations'
import { chatTextLinks } from '@/lib/chatTextReferences'
import { sameComposer, type DraftLinkMatch, type ConfirmedBusinessLink, type ExistingComposer } from '@/lib/openWithDraft'
import { cn } from '@/lib/utils'
import type { ChatSession } from '@/types/chat'
import type { ConversationListItem, ConversationTurn } from '@/types/conversations'

type DraftOptions = { fresh?: boolean; shortcutLabel?: string }

export type ConversationChatPanelHandle = {
  startConversation: (resource?: ComposerResourceRef | readonly ComposerResourceRef[], prompt?: string, options?: DraftOptions) => Promise<boolean>
  showList: () => boolean
  hideDock: () => boolean
  refreshList: () => void
  draftSnapshot: () => ExistingComposer | null
  appendDraftLink: (expected: ExistingComposer, link: ConfirmedBusinessLink) => boolean
  clearDraftLink: (targetKey: DraftLinkMatch) => void
}

const EMPTY_RESOURCES: readonly ComposerResourceRef[] = []
const EMPTY_AGENTS = [] as const

function problemLabel(problem: ChatProblem, t: ReturnType<typeof useT>) {
  switch (problem.code) {
    case 'chat_session_not_found': return t('chat.problem.missing')
    case 'chat_archived': return t('chat.agent.readOnly')
    case 'chat_not_configured': return t('chat.problem.notConfigured')
    case 'chat_unauthorized': return t('chat.problem.upstreamAuth')
    case 'unauthorized': return t('chat.problem.pmoAuth')
    case 'chat_forbidden': return t('chat.problem.forbidden')
    case 'chat_image_not_ready': return t('chat.imageUnavailable')
    case 'chat_image_invalid': return t('chat.imageInvalid')
    case 'chat_timeout': return t('chat.problem.timeout')
    case 'network_error':
    case 'chat_unavailable': return t('chat.problem.unavailable')
    case 'chat_conflict': return t('chat.problem.conflict')
    case 'chat_invalid_request':
    case 'chat_rejected': return t('chat.problem.rejected')
    default: return t('chat.problem.general')
  }
}

function listItem(session: ChatSession, title: string, streaming = false): ConversationListItem {
  return {
    id: session.id, title: session.title || title, status: streaming ? 'running' : 'idle',
    inserted_at: session.created_at ?? '', updated_at: session.updated_at ?? session.created_at ?? '',
  }
}

export function ConversationChatPanel({
  ref,
  className,
  showFooterNewAction = true,
  mentionContext = { kind: 'global' },
  pageResources = EMPTY_RESOURCES,
  expanded = false,
  onToggleExpanded,
  onClosePanel,
  onOpenAnnotation,
  layout = 'dock',
}: {
  ref?: Ref<ConversationChatPanelHandle>
  className?: string
  showFooterNewAction?: boolean
  mentionContext?: ResourceMentionContext
  pageResources?: readonly ComposerResourceRef[]
  expanded?: boolean
  onToggleExpanded?: () => void
  onClosePanel?: () => void
  onOpenAnnotation?: (annotationId: string) => void
  layout?: 'dock' | 'workbench'
}) {
  const t = useT()
  const workbenchLayout = layout === 'workbench'
  const workbench = useContext(WorkbenchContext)
  const { controller, state } = useMulticaChat()
  const { view, sending } = state
  const sessions = useAsync(listChatSessions, [state.listRevision])
  const directory = useAsync(listChatAgents, [])
  const actors = useAsync(async (signal) => (await listActors(signal)).data, [])
  const human = findHumanProfile(actors.data ?? [])
  const [composerIdentity, setComposerIdentity] = useState(0)
  const composerTextRef = useRef<ComposerTextHandle>(null)
  const [draftResources, setDraftResources] = useState<readonly ComposerResourceRef[]>([])
  const [requestedPrompt, setRequestedPrompt] = useState<{ text: string } | null>(null)
  const [requestedShortcutLabel, setRequestedShortcutLabel] = useState<string | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<ConversationListItem | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [archiveProblem, setArchiveProblem] = useState<ChatProblem | null>(null)
  const [actionProblem, setActionProblem] = useState<ChatProblem | null>(null)

  useEffect(() => { if (workbenchLayout) controller.startDraft() }, [controller, workbenchLayout])

  function startConversation(resource?: ComposerResourceRef | readonly ComposerResourceRef[], prompt?: string, options?: DraftOptions) {
    const current = controller.getState()
    if (current.sending) return false
    const extra = !resource ? EMPTY_RESOURCES : 'key' in resource ? [resource] : resource
    if (current.view.kind !== 'draft' || current.view.uncertainCreate || options?.fresh) {
      if (!controller.startDraft()) return false
      setComposerIdentity((key) => key + 1)
      setDraftResources(extra)
    } else {
      setDraftResources((previous) => {
        const byKey = new Map(previous.map((item) => [item.key, item]))
        for (const item of extra) byKey.set(item.key, item)
        return [...byKey.values()]
      })
    }
    setRequestedPrompt(prompt ? { text: prompt } : null)
    setRequestedShortcutLabel(options?.shortcutLabel ?? null)
    setActionProblem(null)
    if (directory.status === 'error') void directory.reload()
    return true
  }

  function showList() {
    if (!controller.showList()) return false
    setDraftResources([])
    setRequestedPrompt(null)
    setRequestedShortcutLabel(null)
    setActionProblem(null)
    void sessions.reload()
    return true
  }

  function returnToTopics() {
    if (showList() && workbenchLayout) workbench?.showMobilePanel()
  }

  function openSession(session: ChatSession) {
    if (!controller.openSession(session)) return false
    setComposerIdentity((key) => key + 1)
    setDraftResources([])
    setRequestedPrompt(null)
    setRequestedShortcutLabel(null)
    setActionProblem(null)
    if (directory.status === 'error') void directory.reload()
    return true
  }

  function draftSnapshot(): ExistingComposer | null {
    const live = controller.getState()
    if (live.sending || live.view.kind !== 'session' || live.view.access !== 'active' || live.view.session.id !== activeId) return null
    const input = composerTextRef.current?.snapshot()
    if (!input) return null
    return { sessionId: live.view.session.id, generation: composerIdentity, inputGeneration: input.generation, text: input.text }
  }

  useImperativeHandle(ref, () => ({
    startConversation: async (resource, prompt, options) => startConversation(resource, prompt, options),
    showList,
    hideDock() {
      const live = controller.getState()
      if (live.sending) return false
      // Hiding a mounted draft is not navigation back to the topic list.
      // A real session still detaches on close, as before.
      return live.view.kind === 'draft' || showList()
    },
    refreshList: () => { void sessions.reload() },
    draftSnapshot,
    appendDraftLink(expected, link) {
      return sameComposer(expected, draftSnapshot()) && composerTextRef.current?.append(expected.inputGeneration, link) === true
    },
    clearDraftLink: targetKey => composerTextRef.current?.clearBusinessLink(targetKey),
  }))

  const agentCatalog = directory.data ?? EMPTY_AGENTS
  const activeId = view.kind === 'session' ? view.session.id : null
  const streaming = view.kind === 'session' && view.thread.runs.size > 0
  const shownSessions = (sessions.data ?? []).filter((session) => !(view.kind === 'session' && view.access === 'missing' && session.id === activeId))
  const entries = shownSessions.map((session) => listItem(session, t('conv.untitled'), session.id === activeId && streaming))
  const activeItem = view.kind === 'session' ? listItem(view.session, t('conv.untitled'), streaming) : null
  const thread = view.kind === 'session' ? view.thread : null
  const turns = useMemo((): ConversationTurn[] => {
    if (!thread) return []
    const persisted = thread.messages.flatMap((message): ConversationTurn[] => {
      if (message.role !== 'user' && message.role !== 'assistant') return []
      const attachmentRefs = chatTextLinks(message.content).flatMap(({ uri }) => {
        const id = /^rinto:\/\/attachment\/([^/?#]+)$/i.exec(uri)?.[1]
        return id ? [{ type: 'attachment', id }] : []
      })
      return [{
        id: message.id,
        refs: attachmentRefs.length ? messageRefsFromInputs(attachmentRefs) : undefined,
        role: message.role === 'user' ? 'user' : 'ai',
        body: message.content,
        inserted_at: message.created_at ?? '',
        incomplete: Boolean(message.failure_reason),
        errorMessage: message.failure_reason ?? undefined,
      }]
    })
    return [...persisted, ...Array.from(thread.runs.values(), (run): ConversationTurn => ({
      id: `pending:${run.taskId}`, role: 'ai', body: chatRunText(run),
      inserted_at: run.createdAt ?? '', streaming: true,
    }))]
  }, [thread])
  const combinedResources = [...new Map([...pageResources, ...draftResources].map((item) => [item.key, item])).values()]

  function selectTopic(id: string) {
    const selected = shownSessions.find((entry) => entry.id === id)
    if (!selected || controller.getState().sending) return
    if (workbenchLayout && id === activeId) {
      workbench?.dismissMobilePanel()
      return
    }
    if (openSession(selected) && workbenchLayout) workbench?.dismissMobilePanel()
  }

  function renderRowAction(item: ConversationListItem) {
    return <button type="button" className="workbench-icon min-w-10 shrink-0" disabled={sending}
      aria-label={t('chat.delete')} aria-description={conversationTitle(item, t('conv.untitled'))} title={t('chat.delete')}
      onClick={() => { setArchiveProblem(null); setArchiveTarget(item) }}>
      <Trash2 aria-hidden className="size-4" />
    </button>
  }

  async function confirmArchive() {
    if (!archiveTarget || archiving || controller.getState().sending) return
    setArchiving(true)
    setArchiveProblem(null)
    try {
      const { id } = await archiveChatSession(archiveTarget.id)
      sessions.updateData(items => items.filter(item => item.id !== id))
      const current = controller.getState().view
      if (current.kind === 'session' && current.session.id === id) controller.showList()
      setArchiveTarget(null)
    } catch (error) {
      setArchiveProblem(chatProblem(error))
    } finally {
      setArchiving(false)
    }
  }

  const confirmation = archiveTarget && (
    <ConfirmDialog open title={t('chat.delete')} confirmLabel={t('chat.delete')} loading={archiving}
      onConfirm={() => void confirmArchive()} onCancel={() => setArchiveTarget(null)}>
      <strong className="block break-words">{conversationTitle(archiveTarget, t('conv.untitled'))}</strong>
      <span className="block break-all text-xs text-muted-foreground">{archiveTarget.id}</span>
      {t('chat.archiveNotice')}
      {archiveProblem && <span role="alert" className="mt-2 block text-destructive">
        {problemLabel(archiveProblem, t)} {t('chat.archiveRetry')}
      </span>}
    </ConfirmDialog>
  )

  const listLoading = sessions.status === 'loading' && !sessions.data
  const listError = sessions.error ? (
    <div className="p-2"><Alert variant="error">{problemLabel(chatProblem(sessions.error), t)}</Alert></div>
  ) : null

  const initialProblem = view.kind === 'draft' ? view.problem : null
  const session = view.kind === 'session' ? view : null
  const chatError = session?.access === 'missing' ? t('chat.problem.missing')
    : [actionProblem, session?.sendFailure?.problem, initialProblem, session?.historyProblem, session?.metadataProblem]
        .find(Boolean)
  const notice = view.kind === 'draft' && view.uncertainCreate ? (
    <Alert variant="warning">
      <p>{t('chat.createUncertain')}</p>
      {view.uncertainCreate.readProblem ? <p className="mt-1">{problemLabel(view.uncertainCreate.readProblem, t)}</p> : null}
      <ul className="mt-2 space-y-1">
        {(view.uncertainCreate.candidates ?? []).map((candidate) => (
          <li key={candidate.id}><Button size="sm" variant="secondary" disabled={sending} onClick={() => openSession(candidate)}>
            {candidate.title || t('conv.untitled')} · {candidate.id.slice(0, 8)}
          </Button></li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" disabled={sending} onClick={returnToTopics}>{t('chat.abandonDraft')}</Button>
    </Alert>
  ) : session && session.access !== 'missing' ? (
    <div className="space-y-2">
      {session.realtime === 'disconnected' || session.realtimeProblem || session.historyProblem || session.metadataProblem ? (
        <Alert variant="warning">
          <p>{session.realtimeProblem ? problemLabel(session.realtimeProblem, t) : t('chat.refreshHint')}</p>
          <Button size="sm" variant="ghost" className="mt-1" disabled={sending} onClick={() => void controller.refresh()}>{t('chat.refreshHistory')}</Button>
        </Alert>
      ) : null}
      {session.thread.olderCursor ? <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" disabled={session.loadingOlder || sending} onClick={() => void controller.loadOlder()}>
          {t(session.loadingOlder ? 'common.loading' : 'chat.loadOlder')}
        </Button>
        {session.olderProblem ? <p role="alert" className="text-xs text-destructive">{problemLabel(session.olderProblem, t)}</p> : null}
      </div> : null}
      {session.sendFailure?.uncertain ? <p role="status" className="text-xs text-muted-foreground">{t('chat.sendUncertain')}</p> : null}
    </div>
  ) : null

  const detailPanel = view.kind === 'list' ? null : (
    <ConversationDetail key={composerIdentity} composerTextRef={composerTextRef}
      conversation={activeItem ?? listItem({ id: 'draft', agent_id: '', status: 'active' }, t('conv.new'))}
      composerIdentity={String(composerIdentity)}
      turns={turns}
      connecting={Boolean(session?.loadingHistory && turns.length === 0)}
      interactionBusy={sending}
      streaming={streaming}
      channelError={typeof chatError === 'string' ? chatError : chatError ? problemLabel(chatError, t) : null}
      noticeSlot={notice}
      isNewConversation={view.kind === 'draft'}
      agentControl={view.kind === 'draft' ? {
        kind: 'draft', agents: agentCatalog, selectedId: view.agentId,
        loading: directory.status === 'loading' && !directory.data,
        error: directory.error ? problemLabel(chatProblem(directory.error), t) : null,
        onRetry: () => { void directory.reload() },
        locked: Boolean(view.uncertainCreate),
        onSelect: (id) => {
          const agent = agentCatalog.find((item) => item.id === id)
          if (agent && controller.selectAgent(agent)) setActionProblem(null)
        },
      } : {
        kind: 'session', agent: agentCatalog.find((agent) => agent.id === view.session.agent_id) ?? null,
        readOnly: view.access !== 'active',
      }}
      topicResources={combinedResources}
      requestedPrompt={view.kind === 'draft' ? requestedPrompt : null}
      requestedShortcutLabel={view.kind === 'draft' ? requestedShortcutLabel : null}
      onShortcutApplied={() => setRequestedShortcutLabel(null)}
      onPromptApplied={() => setRequestedPrompt(null)}
      humanAvatarUrl={human?.avatar_url}
      mentionContext={mentionContext}
      onOpenAnnotation={onOpenAnnotation}
      onBack={showList}
      showBackAction={!workbenchLayout}
      expanded={expanded}
      onToggleExpanded={onToggleExpanded}
      onClosePanel={onClosePanel}
      onRetrySend={session?.access === 'active' && session.sendFailure ? async () => {
        setActionProblem(null)
        try {
          await controller.retrySend()
          setDraftResources([])
          if (workbenchLayout) void sessions.reload()
        } catch (error) { setActionProblem(chatProblem(error)); throw error }
      } : undefined}
      onSend={async (body, refs) => {
        setActionProblem(null)
        try {
          await controller.send(body, refs, combinedResources.map((resource) => resource.ref))
          setDraftResources([])
          if (workbenchLayout) void sessions.reload()
        } catch (error) {
          setActionProblem(chatProblem(error))
          throw error
        }
      }}
    />
  )

  if (workbenchLayout) {
    const topicLabel = t('conv.tab')
    const currentTopic = activeItem ? conversationTitle(activeItem, t('conv.untitled'))
      : view.kind === 'draft' ? t('conv.new') : null
    return (
      <section className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background', className)} aria-label={topicLabel}>
        <WorkbenchLocation current={currentTopic ?? topicLabel}
          ancestors={currentTopic === null ? [] : [{ label: topicLabel, onSelect: returnToTopics, disabled: sending }]} />
        <WorkbenchPanel>
          <WorkbenchConversationList renderRowAction={renderRowAction} items={entries} activeId={activeId} draftActive={view.kind === 'draft'} busy={sending}
            feedback={listError ?? (listLoading ? <div className="p-3 text-center"><Spinner /></div> : null)}
            onNew={() => { if (startConversation()) workbench?.dismissMobilePanel() }}
            onOpen={selectTopic} onRefresh={() => void sessions.reload()} />
        </WorkbenchPanel>
        {confirmation}
        {detailPanel ?? <p className="m-auto px-4 text-center text-muted-foreground">{t('conv.list.prompt')}</p>}
      </section>
    )
  }

  return (
    <aside className={cn('flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card', className)} aria-label={t('conv.tab')}>
      {confirmation}
      {detailPanel ?? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border bg-background px-3.5">
            <MessagesSquare aria-hidden className="size-4 text-primary" />
            <h2 className="mr-auto font-sans text-[13px] font-semibold text-heading">{t('conv.tab')}</h2>
            <Button type="button" size="icon" variant="ghost" className="size-7"
              aria-label={t('chat.refresh')} title={t('chat.refresh')} onClick={() => void sessions.reload()}>
              <RefreshCw aria-hidden className="size-3.5" />
            </Button>
            {onToggleExpanded && <ConversationPanelExpandButton expanded={expanded} onToggle={onToggleExpanded} onClose={onClosePanel} />}
          </header>
          {listError}
          {listLoading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center"><Spinner /></div>
          ) : (
            <ConversationList renderRowAction={renderRowAction} items={entries} onOpen={selectTopic} onNew={() => startConversation()} disabled={sending}
              showFooterNewAction={showFooterNewAction} activeId={activeId} />
          )}
        </div>
      )}
    </aside>
  )
}

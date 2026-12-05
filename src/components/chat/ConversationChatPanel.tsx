import { useEffect, useImperativeHandle, useMemo, useState, type Ref } from 'react'
import { ChevronLeft, ChevronRight, MessagesSquare, RefreshCw } from 'lucide-react'
import { findHumanProfile, listActors } from '@/api/actors'
import { listChatAgents, listChatSessions } from '@/api/chat'
import {
  ConversationDetail,
  ConversationList,
  ConversationPanelExpandButton,
} from '@/components/docs/ConversationPanel'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { ComposerResourceRef, ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'
import { useAsync } from '@/hooks/useAsync'
import { useMulticaChat } from '@/hooks/useMulticaChat'
import { useT } from '@/i18n/context'
import { chatRunText } from '@/lib/chatThread'
import { chatProblem, type ChatProblem } from '@/lib/chatWindow'
import { messageRefsFromInputs } from '@/lib/conversations'
import { chatTextLinks } from '@/lib/chatTextReferences'
import { cn } from '@/lib/utils'
import type { ChatSession } from '@/types/chat'
import type { ConversationListItem, ConversationTurn } from '@/types/conversations'

type DraftOptions = { fresh?: boolean; shortcutLabel?: string }

export type ConversationChatPanelHandle = {
  startConversation: (resource?: ComposerResourceRef | readonly ComposerResourceRef[], prompt?: string, options?: DraftOptions) => Promise<boolean>
  showList: () => boolean
  refreshList: () => void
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
  splitLayout = false,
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
  splitLayout?: boolean
}) {
  const t = useT()
  const { controller, state } = useMulticaChat()
  const { view, sending } = state
  const sessions = useAsync(listChatSessions, [state.listRevision])
  const directory = useAsync(listChatAgents, [])
  const actors = useAsync(async (signal) => (await listActors(signal)).data, [])
  const human = findHumanProfile(actors.data ?? [])
  const [composerIdentity, setComposerIdentity] = useState(0)
  const [draftResources, setDraftResources] = useState<readonly ComposerResourceRef[]>([])
  const [requestedPrompt, setRequestedPrompt] = useState<{ text: string } | null>(null)
  const [requestedShortcutLabel, setRequestedShortcutLabel] = useState<string | null>(null)
  const [listCollapsed, setListCollapsed] = useState(false)
  const [actionProblem, setActionProblem] = useState<ChatProblem | null>(null)

  useEffect(() => { if (splitLayout) controller.startDraft() }, [controller, splitLayout])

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

  function openSession(session: ChatSession) {
    if (!controller.openSession(session)) return
    setComposerIdentity((key) => key + 1)
    setDraftResources([])
    setRequestedPrompt(null)
    setRequestedShortcutLabel(null)
    setActionProblem(null)
    if (directory.status === 'error') void directory.reload()
  }

  useImperativeHandle(ref, () => ({
    startConversation: async (resource, prompt, options) => startConversation(resource, prompt, options),
    showList,
    refreshList: () => { void sessions.reload() },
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

  const listPanel = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className={cn('flex h-12 shrink-0 items-center border-b border-border bg-background', listCollapsed ? 'justify-center px-1' : 'gap-1.5 px-3.5')}>
        {!listCollapsed ? <>
          <MessagesSquare aria-hidden className="size-4 text-primary" />
          <h2 className="mr-auto font-sans text-[13px] font-semibold text-heading">{t('conv.tab')}</h2>
          <Button type="button" size="icon" variant="ghost" className="size-7"
            aria-label={t('chat.refresh')} title={t('chat.refresh')} onClick={() => void sessions.reload()}>
            <RefreshCw aria-hidden className="size-3.5" />
          </Button>
        </> : null}
        {splitLayout ? (
          <Button type="button" size="icon" variant="ghost" className="size-8"
            aria-label={t(listCollapsed ? 'conv.list.expand' : 'conv.list.collapse')}
            aria-expanded={!listCollapsed}
            onClick={() => setListCollapsed((current) => !current)}>
            {listCollapsed ? <ChevronRight /> : <ChevronLeft />}
          </Button>
        ) : onToggleExpanded ? (
          <ConversationPanelExpandButton expanded={expanded} onToggle={onToggleExpanded} onClose={onClosePanel} />
        ) : null}
      </header>
      {!listCollapsed ? <>
        {sessions.error ? <div className="p-2"><Alert variant="error">{problemLabel(chatProblem(sessions.error), t)}</Alert></div> : null}
        {sessions.status === 'loading' && !sessions.data ? (
          <div className="flex min-h-0 flex-1 items-center justify-center"><Spinner /></div>
        ) : (
          <ConversationList items={entries} onOpen={(id) => {
              const session = shownSessions.find((entry) => entry.id === id)
              if (session) openSession(session)
            }} onNew={() => startConversation()} disabled={sending}
            showFooterNewAction={!splitLayout && showFooterNewAction}
            activeId={activeId} showDraftItem={splitLayout} draftActive={view.kind === 'draft'} />
        )}
      </> : null}
    </div>
  )

  const initialProblem = view.kind === 'draft' ? view.problem : null
  const session = view.kind === 'session' ? view : null
  const chatError = session?.access === 'missing' ? t('chat.problem.missing')
    : [actionProblem, session?.imageProblem, session?.sendFailure?.problem, initialProblem, session?.historyProblem, session?.metadataProblem]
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
      <Button size="sm" variant="ghost" disabled={sending} onClick={showList}>{t('chat.abandonDraft')}</Button>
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
      {session.pendingImages.length > 0 ? <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{t('chat.imagePending')}</span>
        <Button size="sm" variant="ghost" disabled={sending} onClick={() => void controller.refresh()}>{t('chat.checkSubmission')}</Button>
      </div> : null}
      {session.sendFailure?.uncertain ? <p role="status" className="text-xs text-muted-foreground">{t('chat.sendUncertain')}</p> : null}
    </div>
  ) : null

  const detailPanel = view.kind === 'list' ? null : (
    <ConversationDetail key={composerIdentity}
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
      showBackAction
      expanded={expanded}
      onToggleExpanded={onToggleExpanded}
      onClosePanel={onClosePanel}
      onRetrySend={session?.access === 'active' && session.sendFailure ? async () => {
        setActionProblem(null)
        try { await controller.retrySend(); setDraftResources([]) }
        catch (error) { setActionProblem(chatProblem(error)); throw error }
      } : undefined}
      onSend={async (body, refs) => {
        setActionProblem(null)
        try {
          await controller.send(body, refs, combinedResources.map((resource) => resource.ref))
          setDraftResources([])
        } catch (error) {
          setActionProblem(chatProblem(error))
          throw error
        }
      }}
    />
  )

  if (splitLayout) return (
    <section className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background', className)} aria-label={t('conv.tab')}>
      <aside className={cn('min-w-0 shrink-0 overflow-hidden border-r border-border bg-muted/20 transition-[width] duration-200',
        listCollapsed ? 'flex w-12' : detailPanel ? 'hidden w-72 sm:flex lg:w-80' : 'flex w-full sm:w-72 lg:w-80')}>
        {listPanel}
      </aside>
      {detailPanel ? <div className="flex min-w-0 flex-1 bg-background">{detailPanel}</div> : null}
    </section>
  )
  return (
    <aside className={cn('flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card', className)} aria-label={t('conv.tab')}>
      {detailPanel ?? listPanel}
    </aside>
  )
}

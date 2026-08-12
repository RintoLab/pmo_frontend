import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { MessagesSquare } from 'lucide-react'
import { listActors } from '@/api/actors'
import { getAttachment } from '@/api/attachments'
import { getAnnotation } from '@/api/annotations'
import { ConversationChannelClient } from '@/api/conversationChannel'
import {
  createConversation,
  getConversation,
  listConversations,
  listMessages,
  updateConversation,
} from '@/api/conversations'
import { getDocument } from '@/api/documents'
import { getProject } from '@/api/projects'
import {
  ConversationDetail,
  ConversationList,
  ConversationPanelExpandButton,
} from '@/components/docs/ConversationPanel'
import type { TopicResourceRef } from '@/components/docs/conversationPanelTypes'
import type { ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'
import { Spinner } from '@/components/ui/spinner'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  finalizeStreamingTurns,
  mergeTurnsPreservingThinking,
  messageRefsFromInputs,
  messagesToTurns,
  resolveActors,
  resourceRefsFromTurns,
  saveActorPrefs,
  toListItem,
} from '@/lib/conversations'
import { cn } from '@/lib/utils'
import type { Actor } from '@/types/api'
import type {
  Conversation,
  ConversationListItem,
  ConversationResourceRef,
  ConversationTurn,
  MessageRefInput,
} from '@/types/conversations'
import { documentTitle } from '@/types/docs'
import type {
  PiAgentMessage,
  PiAnswerPayload,
  PiEventFrame,
  PiUiRequest,
} from '@/types/piSession'
import {
  applyAssistantMessageEvent,
  extractTextContent,
  extractThinkingContent,
  getAssistantMessageEvent,
  preferNonEmpty,
} from '@/types/piSession'

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/**
 * 全局对话面板。
 * 数据和生命周期都来自持久化 Conversation；pi session 只是后端的冷热实现细节。
 */
export type ConversationChatPanelHandle = {
  startConversation: () => Promise<boolean>
  showList: () => void
}

export const ConversationChatPanel = forwardRef<
  ConversationChatPanelHandle,
  {
    className?: string
    showFooterNewAction?: boolean
    mentionContext?: ResourceMentionContext
    expanded?: boolean
    onToggleExpanded?: () => void
    onClosePanel?: () => void
    /** 先展示空白对话，直到用户发送第一条消息时才创建 Conversation。 */
    deferCreationUntilFirstMessage?: boolean
    /** 左侧话题列表 + 右侧大聊天窗口。 */
    splitLayout?: boolean
  }
>(function ConversationChatPanel(
  {
    className,
    showFooterNewAction = true,
    mentionContext = { kind: 'global' },
    expanded = false,
    onToggleExpanded,
    onClosePanel,
    deferCreationUntilFirstMessage = false,
    splitLayout = false,
  },
  ref,
) {
  const t = useT()
  const flash = useFlash()
  const conversationsQuery = useAsync(
    async (signal) => (await listConversations(undefined, signal)).data,
    [],
  )
  const reloadConversations = conversationsQuery.reload
  const actorsQuery = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )

  const [view, setView] = useState<'list' | 'draft' | 'detail'>(() =>
    deferCreationUntilFirstMessage && splitLayout ? 'draft' : 'list',
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeMeta, setActiveMeta] = useState<Conversation | null>(null)
  const [draftAssistantId, setDraftAssistantId] = useState<string | null>(null)
  const [turns, setTurns] = useState<ConversationTurn[]>([])
  const [pendingUi, setPendingUi] = useState<PiUiRequest[]>([])
  const [connecting, setConnecting] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [channelError, setChannelError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [topicResources, setTopicResources] = useState<TopicResourceRef[]>([])

  const channelRef = useRef<ConversationChannelClient | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const draftCreatedRef = useRef<Conversation | null>(null)
  const draftStartedAtRef = useRef(new Date().toISOString())
  const streamingTurnIdRef = useRef<string | null>(null)
  const lastThinkingRef = useRef('')
  activeIdRef.current = activeId

  const actors = useMemo(
    () => (actorsQuery.data ?? []).filter((actor) => actor.enabled),
    [actorsQuery.data],
  )
  const defaults = useMemo(() => resolveActors(actors), [actors])
  const aiActors = useMemo(
    () => actors.filter((actor) => actor.kind === 'ai'),
    [actors],
  )
  const assistantOptions = useMemo(
    () =>
      aiActors.map((actor) => ({
        id: actor.id,
        name: actor.name,
        detail:
          actor.provider || actor.model
            ? [actor.provider, actor.model].filter(Boolean).join(' · ')
            : null,
      })),
    [aiActors],
  )

  const conversations = useMemo((): ConversationListItem[] => {
    return (conversationsQuery.data ?? []).map((conversation) =>
      conversation.id === activeId
        ? toListItem(activeMeta ?? conversation, {
            pendingUi: pendingUi.length > 0,
            streaming,
          })
        : toListItem(conversation),
    )
  }, [conversationsQuery.data, activeId, activeMeta, pendingUi.length, streaming])

  const activeConversation = useMemo(() => {
    if (!activeId) return null
    const fromList = conversations.find((conversation) => conversation.id === activeId)
    if (fromList) return fromList
    return activeMeta
      ? toListItem(activeMeta, {
          pendingUi: pendingUi.length > 0,
          streaming,
        })
      : null
  }, [activeId, activeMeta, conversations, pendingUi.length, streaming])

  const draftConversation = useMemo<ConversationListItem>(() => ({
    id: '__new_conversation__',
    title: t('conv.new'),
    actor_id: null,
    assistant_actor_id: null,
    pi_session_id: null,
    hot: false,
    inserted_at: draftStartedAtRef.current,
    updated_at: draftStartedAtRef.current,
    status: 'idle',
    annotation_ids: [],
  }), [t])

  const resourceKey = JSON.stringify(resourceRefsFromTurns(turns))

  useEffect(() => {
    let cancelled = false
    const resourceRefs = JSON.parse(resourceKey) as ConversationResourceRef[]
    const placeholders: TopicResourceRef[] = resourceRefs.map((resource) => ({
      type: resource.type,
      id: resource.id,
      title: resource.id,
      href:
        resource.type === 'document'
          ? `/documents/${encodeURIComponent(resource.id)}`
          : resource.type === 'annotation' && resource.document_id
            ? `/documents/${encodeURIComponent(resource.document_id)}`
            : resource.type === 'project'
              ? `/projects/${encodeURIComponent(resource.id)}`
              : undefined,
    }))
    setTopicResources(placeholders)
    if (resourceRefs.length === 0) return () => { cancelled = true }

    const documents = new Map<string, ReturnType<typeof getDocument>>()
    const loadDocument = (id: string) => {
      let request = documents.get(id)
      if (!request) {
        request = getDocument(id)
        documents.set(id, request)
      }
      return request
    }

    void Promise.all(
      resourceRefs.map(async (resource): Promise<TopicResourceRef> => {
        const fallback = placeholders.find(
          (item) => item.type === resource.type && item.id === resource.id,
        )!
        try {
          if (resource.type === 'document') {
            const result = await loadDocument(resource.id)
            return { ...fallback, title: documentTitle(result.data) }
          }
          if (resource.type === 'annotation' && resource.document_id) {
            const annotation = await getAnnotation(resource.document_id, resource.id)
            let subtitle: string | undefined
            try {
              const document = await loadDocument(resource.document_id)
              subtitle = documentTitle(document.data)
            } catch {
              /* 批注本身可用时，不因文档标题加载失败而丢掉摘要。 */
            }
            const body = (annotation.data.body || annotation.data.content).trim()
            return {
              ...fallback,
              title: body || resource.id,
              subtitle,
              status: annotation.data.status,
            }
          }
          if (resource.type === 'project') {
            const project = await getProject(resource.id)
            return { ...fallback, title: project.data.name }
          }
          if (resource.type === 'attachment') {
            const attachment = await getAttachment(resource.id)
            return {
              ...fallback,
              title: attachment.data.filename || t('conv.ref.attachment'),
            }
          }
          return fallback
        } catch {
          return fallback
        }
      }),
    ).then((resources) => {
      if (!cancelled) setTopicResources(resources)
    })

    return () => { cancelled = true }
  }, [resourceKey, t])

  const detachChannel = useCallback(() => {
    channelRef.current?.detach()
    channelRef.current = null
    streamingTurnIdRef.current = null
    lastThinkingRef.current = ''
    setConnecting(false)
    setStreaming(false)
    setPendingUi([])
  }, [])

  useEffect(() => () => detachChannel(), [detachChannel])

  const rememberThinking = useCallback((thinking: string) => {
    if (thinking.trim()) lastThinkingRef.current = thinking
  }, [])

  const applyAgentMessage = useCallback(
    (message: PiAgentMessage, phase: 'start' | 'update' | 'end') => {
      if (message.role !== 'assistant') return

      const bodyFromMessage = extractTextContent(message.content)
      const thinkingFromMessage = extractThinkingContent(message.content)
      if (thinkingFromMessage) rememberThinking(thinkingFromMessage)
      const rawTimestamp = message.timestamp ?? Date.now()
      const timestamp = rawTimestamp < 1_000_000_000_000 ? rawTimestamp * 1000 : rawTimestamp
      const insertedAt = new Date(timestamp).toISOString()

      if (phase === 'start') {
        const id = `ws-ai-${rawTimestamp}`
        streamingTurnIdRef.current = id
        setStreaming(true)
        setTurns((previous) => [
          ...previous,
          {
            id,
            role: 'ai',
            body: bodyFromMessage,
            thinking: thinkingFromMessage || undefined,
            inserted_at: insertedAt,
            streaming: true,
          },
        ])
        return
      }

      const streamingId = streamingTurnIdRef.current
      setTurns((previous) => {
        if (streamingId) {
          return previous.map((turn) => {
            if (turn.id !== streamingId) return turn
            const thinking = preferNonEmpty(
              thinkingFromMessage,
              turn.thinking ?? lastThinkingRef.current,
            )
            if (thinking) rememberThinking(thinking)
            return {
              ...turn,
              body: preferNonEmpty(bodyFromMessage, turn.body),
              thinking: thinking || undefined,
              streaming: phase !== 'end',
              incomplete: Boolean(message.errorMessage),
            }
          })
        }

        const id = `ws-ai-${rawTimestamp}`
        if (phase !== 'end') streamingTurnIdRef.current = id
        const thinking = preferNonEmpty(thinkingFromMessage, lastThinkingRef.current)
        return [
          ...previous,
          {
            id,
            role: 'ai',
            body: bodyFromMessage,
            thinking: thinking || undefined,
            inserted_at: insertedAt,
            streaming: phase !== 'end',
            incomplete: Boolean(message.errorMessage),
          },
        ]
      })

      if (phase === 'end') {
        streamingTurnIdRef.current = null
        setStreaming(false)
      }
    },
    [rememberThinking],
  )

  const applyAssistantDelta = useCallback(
    (frame: PiEventFrame) => {
      const event = getAssistantMessageEvent(frame)
      if (!event) return

      let streamingId = streamingTurnIdRef.current
      if (!streamingId) {
        streamingId = `ws-ai-${Date.now()}`
        streamingTurnIdRef.current = streamingId
        const parts = applyAssistantMessageEvent({ text: '', thinking: '' }, event)
        if (parts.thinking) rememberThinking(parts.thinking)
        setTurns((previous) => [
          ...previous,
          {
            id: streamingId!,
            role: 'ai',
            body: parts.text,
            thinking: parts.thinking || undefined,
            inserted_at: new Date().toISOString(),
            streaming: true,
          },
        ])
        setStreaming(true)
        return
      }

      setTurns((previous) =>
        previous.map((turn) => {
          if (turn.id !== streamingId) return turn
          const parts = applyAssistantMessageEvent(
            {
              text: turn.body,
              thinking: turn.thinking || lastThinkingRef.current,
            },
            event,
          )
          if (parts.thinking) rememberThinking(parts.thinking)
          return {
            ...turn,
            body: parts.text,
            thinking: parts.thinking || undefined,
            streaming: true,
          }
        }),
      )
      setStreaming(true)
    },
    [rememberThinking],
  )

  const refreshActive = useCallback(async (id: string) => {
    const [messagesResult, conversationResult] = await Promise.all([
      listMessages(id),
      getConversation(id),
    ])
    if (activeIdRef.current !== id) return
    const thinkingSnapshot = lastThinkingRef.current
    setTurns((previous) =>
      mergeTurnsPreservingThinking(
        finalizeStreamingTurns(previous),
        messagesToTurns(messagesResult.data),
        thinkingSnapshot,
      ),
    )
    setActiveMeta(conversationResult.data)
    await reloadConversations()
  }, [reloadConversations])

  const handleChannelEvent = useCallback(
    (frame: PiEventFrame) => {
      switch (frame.type) {
        case 'message_start':
          if (frame.message) applyAgentMessage(frame.message, 'start')
          break
        case 'message_update':
          if (frame.message) applyAgentMessage(frame.message, 'update')
          else applyAssistantDelta(frame)
          break
        case 'message_end':
          if (frame.message) applyAgentMessage(frame.message, 'end')
          break
        case 'turn_start':
          lastThinkingRef.current = ''
          setStreaming(true)
          break
        case 'turn_end': {
          if (frame.message && streamingTurnIdRef.current) {
            applyAgentMessage(frame.message, 'end')
          } else {
            streamingTurnIdRef.current = null
            setStreaming(false)
            setTurns((previous) => finalizeStreamingTurns(previous))
          }
          const id = activeIdRef.current
          if (id) void refreshActive(id).catch(() => undefined)
          break
        }
        default:
          break
      }
    },
    [applyAgentMessage, applyAssistantDelta, refreshActive],
  )

  const connectConversation = useCallback(
    async (id: string): Promise<boolean> => {
      detachChannel()
      setConnecting(true)
      setChannelError(null)

      const client = new ConversationChannelClient(id, {
        onPendingUi: (requests) => {
          if (activeIdRef.current === id) setPendingUi(requests)
        },
        onUiRequest: (request) => {
          if (activeIdRef.current !== id) return
          setPendingUi((previous) =>
            previous.some((item) => item.id === request.id)
              ? previous
              : [...previous, request],
          )
        },
        onUiResolved: (uiId) => {
          if (activeIdRef.current === id) {
            setPendingUi((previous) => previous.filter((item) => item.id !== uiId))
          }
        },
        onEvent: (frame) => {
          if (activeIdRef.current === id) handleChannelEvent(frame)
        },
        onConversationUpdated: (conversation) => {
          if (activeIdRef.current !== conversation.id) return
          setActiveMeta((previous) =>
            previous ? { ...previous, ...conversation } : conversation,
          )
          void reloadConversations()
        },
        onExit: () => {
          if (activeIdRef.current !== id) return
          streamingTurnIdRef.current = null
          setStreaming(false)
          void refreshActive(id).catch(() => undefined)
        },
        onError: (reason) => {
          if (activeIdRef.current === id) {
            setChannelError(t('conv.channelError', { reason }))
          }
        },
      })
      channelRef.current = client

      const result = await client.join()
      if (activeIdRef.current !== id) {
        client.detach()
        return false
      }
      setConnecting(false)
      if (!result.ok) {
        setChannelError(t('conv.channelError', { reason: result.reason }))
        return false
      }
      const requests = await client.fetchPendingUi()
      if (activeIdRef.current === id) setPendingUi(requests)
      return true
    },
    [detachChannel, handleChannelEvent, refreshActive, reloadConversations, t],
  )

  async function openConversation(id: string, seed?: Conversation) {
    activeIdRef.current = id
    setActiveId(id)
    setActiveMeta(seed ?? null)
    setTurns([])
    setPendingUi([])
    setChannelError(null)
    setView('detail')

    try {
      const [meta, messages] = await Promise.all([
        seed ? Promise.resolve(seed) : getConversation(id).then((result) => result.data),
        listMessages(id).then((result) => result.data),
      ])
      if (activeIdRef.current !== id) return
      setActiveMeta(meta)
      setTurns(messagesToTurns(messages))
      await connectConversation(id)
    } catch (error) {
      setConnecting(false)
      const message = errorText(error, t('common.loadFailed'))
      setChannelError(message)
      flash.error(message)
    }
  }

  function requireActors(assistantId?: string | null): { human: Actor; assistant: Actor } | null {
    const human = defaults.human
    const requestedAssistant = assistantId
      ? aiActors.find((actor) => actor.id === assistantId) ?? null
      : null
    const assistant = requestedAssistant ?? defaults.assistant ?? aiActors[0] ?? null
    if (!human || !assistant) {
      flash.error(t('conv.needActors'))
      return null
    }
    return { human, assistant }
  }

  async function startConversation(): Promise<boolean> {
    if (creating) return false
    if (deferCreationUntilFirstMessage) {
      // 重复点击「新话题」时保留当前草稿，避免发送失败后再次创建空话题。
      if (view === 'draft') return true
      detachChannel()
      activeIdRef.current = null
      draftCreatedRef.current = null
      setActiveId(null)
      setActiveMeta(null)
      setTurns([])
      setPendingUi([])
      setChannelError(null)
      setView('draft')
      return true
    }

    const selected = requireActors()
    if (!selected) return false
    setCreating(true)
    try {
      const result = await createConversation({
        actor_id: selected.human.id,
        assistant_actor_id: selected.assistant.id,
      })
      void reloadConversations()
      void openConversation(result.data.id, result.data)
      return true
    } catch (error) {
      flash.error(errorText(error, t('common.saveFailed')))
      return false
    } finally {
      setCreating(false)
    }
  }

  async function sendMessage(body: string, refs: MessageRefInput[] = []) {
    const id = activeIdRef.current
    const client = channelRef.current
    const selected = requireActors()
    if (!id || !client?.isJoined || !selected) {
      const message = t('conv.notConnected')
      setChannelError(message)
      throw new Error(message)
    }

    const localId = `local-${Date.now()}`
    setTurns((previous) => [
      ...previous,
      {
        id: localId,
        role: 'user',
        body,
        refs: refs.length > 0 ? messageRefsFromInputs(refs) : undefined,
        inserted_at: new Date().toISOString(),
      },
    ])
    setStreaming(true)
    setChannelError(null)

    const result = await client.prompt({
      message: body,
      actor_id: selected.human.id,
      refs: refs.length > 0 ? refs : undefined,
    })
    if (!result.ok) {
      setTurns((previous) => previous.filter((turn) => turn.id !== localId))
      setStreaming(false)
      const message = t('conv.channelError', { reason: result.reason })
      setChannelError(message)
      throw new Error(message)
    }
    void refreshActive(id).catch(() => undefined)
  }

  async function sendDraftMessage(body: string, refs: MessageRefInput[] = []) {
    if (creating) return
    const selected = requireActors(draftAssistantId)
    if (!selected) throw new Error(t('conv.needActors'))

    setCreating(true)
    setChannelError(null)
    try {
      let conversation = draftCreatedRef.current
      if (!conversation) {
        const result = await createConversation({
          actor_id: selected.human.id,
          assistant_actor_id: selected.assistant.id,
        })
        conversation = result.data
        draftCreatedRef.current = conversation
      }

      activeIdRef.current = conversation.id
      setActiveId(conversation.id)
      setActiveMeta(conversation)
      const connected = await connectConversation(conversation.id)
      if (!connected) throw new Error(t('conv.notConnected'))

      await sendMessage(body, refs)
      draftCreatedRef.current = null
      void reloadConversations()

      // 先让 ConversationDetail 完成发送后的输入框/附件清理，再切换真实 id。
      // 否则其 conversation.id 变更清理会把刚发送的附件当成草稿删除。
      const conversationId = conversation.id
      window.setTimeout(() => {
        if (activeIdRef.current !== conversationId) return
        setActiveId(conversationId)
        setView('detail')
      }, 0)
    } catch (error) {
      const message = errorText(error, t('common.saveFailed'))
      if (!channelRef.current?.isJoined) setChannelError(message)
      flash.error(message)
      throw error
    } finally {
      setCreating(false)
    }
  }

  async function answerUi(payload: PiAnswerPayload) {
    const client = channelRef.current
    if (!client?.isJoined) {
      setChannelError(t('conv.notConnected'))
      return
    }
    const result = await client.answer(payload)
    if (!result.ok) {
      setChannelError(t('conv.channelError', { reason: result.reason }))
    }
  }

  async function changeAssistant(assistantId: string) {
    saveActorPrefs({ assistantId })
    if (view === 'draft') {
      setDraftAssistantId(assistantId)
      const draft = draftCreatedRef.current
      if (draft) {
        const result = await updateConversation(draft.id, {
          assistant_actor_id: assistantId,
        })
        draftCreatedRef.current = result.data
        if (activeIdRef.current === draft.id) setActiveMeta(result.data)
      }
      return
    }

    const id = activeIdRef.current
    if (!id) return
    const result = await updateConversation(id, {
      assistant_actor_id: assistantId,
    })
    if (activeIdRef.current === id) setActiveMeta(result.data)
    await reloadConversations()
  }

  async function renameConversation(title: string) {
    const id = activeIdRef.current
    if (!id) return
    try {
      const result = await updateConversation(id, { title })
      if (activeIdRef.current === id) setActiveMeta(result.data)
      await reloadConversations()
      flash.success(t('conv.titleUpdated'))
    } catch (error) {
      flash.error(errorText(error, t('common.saveFailed')))
      throw error
    }
  }

  function showList() {
    detachChannel()
    activeIdRef.current = null
    draftCreatedRef.current = null
    setActiveId(null)
    setActiveMeta(null)
    setTurns([])
    setChannelError(null)
    setView('list')
    void reloadConversations()
  }

  useImperativeHandle(ref, () => ({ startConversation, showList }))

  const displayedConversation = view === 'draft' ? draftConversation : activeConversation
  const isDraft = view === 'draft'

  const listPanel = (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3.5 py-2.5">
        <MessagesSquare className="size-4 text-primary" />
        <h2 className="text-[0.95rem] font-semibold text-heading">
          {t('conv.tab')}
        </h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
          {conversations.length}
        </span>
        {onToggleExpanded ? (
          <span className="ml-auto">
            <ConversationPanelExpandButton
              expanded={expanded}
              onToggle={onToggleExpanded}
              onClose={onClosePanel}
            />
          </span>
        ) : null}
      </header>
      {conversationsQuery.status === 'loading' && !conversationsQuery.data ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <ConversationList
          items={conversations}
          onOpen={(id) => void openConversation(id)}
          onNew={() => void startConversation()}
          hasOpenAnnotations={false}
          onGoAnnotations={() => undefined}
          showFooterNewAction={splitLayout ? false : showFooterNewAction}
          activeId={isDraft ? null : activeId}
          showDraftItem={splitLayout}
          draftActive={isDraft}
        />
      )}
    </div>
  )

  const detailPanel = view !== 'list' && displayedConversation ? (
    <ConversationDetail
      conversation={displayedConversation}
      turns={turns}
      pendingUi={pendingUi}
      connecting={connecting || (isDraft && creating)}
      streaming={streaming}
      channelError={channelError}
      topicResources={isDraft ? [] : topicResources}
      showTopicRefs={!isDraft}
      showBackAction={!splitLayout}
      onBack={showList}
      onSend={isDraft ? sendDraftMessage : sendMessage}
      onAnswerUi={(payload) => void answerUi(payload)}
      mentionContext={mentionContext}
      assistantOptions={assistantOptions}
      assistantId={
        isDraft
          ? draftAssistantId ?? defaults.assistant?.id ?? null
          : activeMeta?.assistant_actor_id ?? defaults.assistant?.id ?? null
      }
      attachmentActorId={defaults.human?.id ?? null}
      onAssistantChange={changeAssistant}
      onRename={isDraft ? undefined : renameConversation}
      expanded={expanded}
      onToggleExpanded={onToggleExpanded}
      onClosePanel={onClosePanel}
    />
  ) : null

  if (splitLayout) {
    return (
      <section
        className={cn(
          'flex min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-card',
          className,
        )}
        aria-label={t('conv.tab')}
      >
        <aside className="flex w-72 shrink-0 border-r border-border bg-muted/20 lg:w-80">
          {listPanel}
        </aside>
        <div className="flex min-w-0 flex-1 bg-card">
          {detailPanel}
        </div>
      </section>
    )
  }

  return (
    <aside
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card',
        className,
      )}
      aria-label={t('conv.tab')}
    >
      {detailPanel ?? listPanel}
    </aside>
  )
})

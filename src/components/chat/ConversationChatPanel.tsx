import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, MessagesSquare } from 'lucide-react'
import { listActors } from '@/api/actors'
import { listAiModels } from '@/api/aiModels'
import { getAttachment } from '@/api/attachments'
import { getAnnotation } from '@/api/annotations'
import { ConversationChannelClient } from '@/api/conversationChannel'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listCompletedTurnMessages,
  listConversations,
  listMessages,
  updateConversation,
} from '@/api/conversations'
import { getDocument } from '@/api/documents'
import { getProject } from '@/api/projects'
import { getTask } from '@/api/tasks'
import { getRequirementById } from '@/api/requirements'
import { getConversationWorkingSet } from '@/api/proposals'
import {
  ConversationDetail,
  ConversationList,
  ConversationPanelExpandButton,
} from '@/components/docs/ConversationPanel'
import type { TopicResourceRef } from '@/components/docs/conversationPanelTypes'
import { WorkingSetReviewButton } from '@/components/docs/WorkingSetReviewDialog'
import type { ComposerResourceRef, ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'
import { Spinner } from '@/components/ui/spinner'
import { useFlash } from '@/components/ui/flashContext'
import { useAiModelSelection } from '@/hooks/useAiModelSelection'
import { useAsync } from '@/hooks/useAsync'
import { useConversationActivities } from '@/hooks/useConversationActivities'
import { useT } from '@/i18n/context'
import {
  finalizeStreamingTurns,
  latestMessagePosition,
  mergeRuntimeErrorTurns,
  mergeTurnsFromHistoryDelta,
  messagesToTurns,
  patchTrailingAiTurn,
  resolveActors,
  resourceRefsFromTurns,
  toListItem,
  conversationTitle,
} from '@/lib/conversations'
import { withPendingConversationRefs } from '@/lib/conversationDraft'
import { optimisticConversationSend } from '@/lib/optimisticConversationSend'
import { cn } from '@/lib/utils'
import {
  chatConversationInput,
  conversationAiModelSelection,
  type AiModelSelection,
} from '@/lib/aiModelSelection'
import { parseMessagesPayload } from '@/lib/piChatMessages'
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
  mergeThinkingSegments,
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
  startConversation: (resource?: ComposerResourceRef, prompt?: string) => Promise<boolean>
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
  const navigate = useNavigate()
  const conversationsQuery = useAsync(
    async (signal) => (await listConversations(undefined, signal)).data,
    [],
  )
  const reloadConversations = conversationsQuery.reload
  const activities = useConversationActivities(conversationsQuery.data, reloadConversations)
  const actorsQuery = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const aiModelsQuery = useAsync(
    async (signal) => (await listAiModels(signal)).data,
    [],
  )
  const aiModelCatalog = useMemo(() => aiModelsQuery.data ?? [], [aiModelsQuery.data])
  const { selection: aiSelection, setSelection: setAiSelection } =
    useAiModelSelection(aiModelCatalog)

  const [view, setView] = useState<'list' | 'draft' | 'detail'>(() =>
    deferCreationUntilFirstMessage && splitLayout ? 'draft' : 'list',
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeMeta, setActiveMeta] = useState<Conversation | null>(null)
  const [turns, setTurns] = useState<ConversationTurn[]>([])
  const [pendingUi, setPendingUi] = useState<PiUiRequest[]>([])
  const [connecting, setConnecting] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [channelError, setChannelError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [topicResources, setTopicResources] = useState<TopicResourceRef[]>([])
  const [requestedPrompt, setRequestedPrompt] = useState<{ text: string } | null>(null)
  const [draftResources, setDraftResources] = useState<ComposerResourceRef[]>([])
  const [listCollapsed, setListCollapsed] = useState(false)
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set())

  const channelRef = useRef<ConversationChannelClient | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const draftCreatedRef = useRef<Conversation | null>(null)
  const draftStartedAtRef = useRef(new Date().toISOString())
  const streamingTurnIdRef = useRef<string | null>(null)
  const lastThinkingRef = useRef('')
  const committedThinkingRef = useRef('')
  const thinkingSegmentSepRef = useRef(false)
  const lastMessagePositionRef = useRef(-1)
  activeIdRef.current = activeId

  const actors = useMemo(
    () => (actorsQuery.data ?? []).filter((actor) => actor.enabled),
    [actorsQuery.data],
  )
  const defaults = useMemo(() => resolveActors(actors), [actors])
  const conversations = useMemo((): ConversationListItem[] => {
    return (conversationsQuery.data ?? [])
      .filter((conversation) => !deletedIds.has(conversation.id))
      .map((conversation) =>
        conversation.id === activeId
          ? toListItem(activeMeta ?? conversation, {
              pendingUi: pendingUi.length > 0 || activities[conversation.id]?.pendingUi,
              streaming: streaming || activities[conversation.id]?.streaming,
            })
          : toListItem(conversation, activities[conversation.id]),
      )
  }, [conversationsQuery.data, deletedIds, activeId, activeMeta, pendingUi.length, streaming, activities])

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
    mode: 'chat',
    assistant_actor_id: null,
    provider: aiSelection?.provider ?? null,
    model: aiSelection?.model ?? null,
    thinking_level: aiSelection?.thinking_level ?? null,
    pi_session_id: null,
    hot: false,
    inserted_at: draftStartedAtRef.current,
    updated_at: draftStartedAtRef.current,
    status: 'idle',
    annotation_ids: [],
  }), [aiSelection, t])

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
              : resource.type === 'task'
                ? `/planning?task=${encodeURIComponent(resource.id)}`
              : undefined,
    }))
    setTopicResources(placeholders)
    if (resourceRefs.length === 0 && !activeId) return () => { cancelled = true }

    const documents = new Map<string, ReturnType<typeof getDocument>>()
    const loadDocument = (id: string) => {
      let request = documents.get(id)
      if (!request) {
        request = getDocument(id)
        documents.set(id, request)
      }
      return request
    }

    const resolvedMessageResources = Promise.all(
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
              confirmed: annotation.data.confirmed_at !== null,
            }
          }
          if (resource.type === 'project') {
            const project = await getProject(resource.id)
            return { ...fallback, title: project.data.name }
          }
          if (resource.type === 'requirement') {
            const { data: requirement } = await getRequirementById(resource.id)
            return {
              ...fallback, title: requirement.title, subtitle: requirement.project.name,
              href: `/projects/${encodeURIComponent(requirement.project.slug)}/requirements/${encodeURIComponent(requirement.id)}`,
            }
          }
          if (resource.type === 'task') {
            const task = await getTask(resource.id)
            return { ...fallback, title: task.data.title }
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
    )

    const workingSetResources = activeId
      ? getConversationWorkingSet(activeId)
          .then(({ data }) => {
            const documents: TopicResourceRef[] = data.documents.map(({ document }) => ({
              type: 'document',
              id: document.id,
              title: documentTitle(document),
              href: `/documents/${encodeURIComponent(document.id)}`,
            }))
            const proposals: TopicResourceRef[] = data.documents.flatMap(
              ({ document, proposals: documentProposals }) =>
                documentProposals.map((proposal) => {
                  // delete / move 没有内容 —— 它们要说的事在摘要和操作里。
                  const firstContentLine = (proposal.content ?? '')
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .find(Boolean)
                    ?.replace(/^#{1,6}\s+/, '')
                  return {
                    type: 'proposal',
                    id: proposal.id,
                    title:
                      proposal.change_summary?.trim() ||
                      firstContentLine ||
                      t('conv.ref.proposal'),
                    subtitle: documentTitle(document),
                    href: `/documents/${encodeURIComponent(document.id)}/review`,
                    status:
                      proposal.status === 'live'
                        ? proposal.contended
                          ? 'decision_pending' as const
                          : 'ready' as const
                        : proposal.status,
                  }
                }),
            )
            return { documents, proposals }
          })
          .catch(() => ({ documents: [], proposals: [] }))
      : Promise.resolve({ documents: [], proposals: [] })

    void Promise.all([resolvedMessageResources, workingSetResources]).then(
      ([messageResources, workingSet]) => {
        if (cancelled) return
        const resources: TopicResourceRef[] = []
        const seen = new Set<string>()
        const push = (resource: TopicResourceRef) => {
          const key = `${resource.type}:${resource.id}`
          if (seen.has(key)) return
          seen.add(key)
          resources.push(resource)
        }
        workingSet.documents.forEach(push)
        messageResources.forEach(push)
        workingSet.proposals.forEach(push)
        setTopicResources(resources)
      },
    )

    return () => { cancelled = true }
  }, [activeId, resourceKey, t])

  const detachChannel = useCallback(() => {
    channelRef.current?.detach()
    channelRef.current = null
    streamingTurnIdRef.current = null
    lastThinkingRef.current = ''
    committedThinkingRef.current = ''
    thinkingSegmentSepRef.current = false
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
      const rawTimestamp = message.timestamp ?? Date.now()
      const timestamp = rawTimestamp < 1_000_000_000_000 ? rawTimestamp * 1000 : rawTimestamp
      const insertedAt = new Date(timestamp).toISOString()
      const preferredId = streamingTurnIdRef.current

      if (phase === 'start') {
        setStreaming(true)
        setTurns((previous) => {
          if (preferredId) {
            const existing = previous.find((turn) => turn.id === preferredId && turn.role === 'ai')
            if (existing) {
              const committed = existing.thinking || lastThinkingRef.current || ''
              committedThinkingRef.current = committed
              thinkingSegmentSepRef.current = Boolean(committed.trim())
            }
          } else {
            let trailingAi: ConversationTurn | undefined
            for (let i = previous.length - 1; i >= 0; i -= 1) {
              const turn = previous[i]!
              if (turn.role === 'user') break
              if (turn.role === 'ai') {
                trailingAi = turn
                break
              }
            }
            if (trailingAi) {
              const committed = trailingAi.thinking || lastThinkingRef.current || ''
              committedThinkingRef.current = committed
              thinkingSegmentSepRef.current = Boolean(committed.trim())
            } else {
              committedThinkingRef.current = ''
              thinkingSegmentSepRef.current = false
            }
          }

          const result = patchTrailingAiTurn(
            previous,
            preferredId,
            (turn) => {
              const thinking = mergeThinkingSegments(
                mergeThinkingSegments(
                  committedThinkingRef.current,
                  turn.thinking || lastThinkingRef.current,
                ),
                thinkingFromMessage,
              )
              if (thinking) rememberThinking(thinking)
              return {
                ...turn,
                body: preferNonEmpty(bodyFromMessage, turn.body),
                thinking: thinking || undefined,
                streaming: true,
              }
            },
            () => {
              if (thinkingFromMessage) rememberThinking(thinkingFromMessage)
              return {
                id: `ws-ai-${rawTimestamp}`,
                role: 'ai' as const,
                body: bodyFromMessage,
                thinking: thinkingFromMessage || undefined,
                inserted_at: insertedAt,
                streaming: true,
              }
            },
          )
          streamingTurnIdRef.current = result.id
          return result.turns
        })
        return
      }

      setTurns((previous) => {
        const result = patchTrailingAiTurn(
          previous,
          preferredId,
          (turn) => {
            const thinking = mergeThinkingSegments(
              mergeThinkingSegments(
                committedThinkingRef.current,
                turn.thinking || lastThinkingRef.current,
              ),
              thinkingFromMessage,
            )
            if (thinking) rememberThinking(thinking)
            return {
              ...turn,
              body: preferNonEmpty(bodyFromMessage, turn.body),
              thinking: thinking || undefined,
              streaming: true,
              incomplete: Boolean(message.errorMessage),
              errorMessage: message.errorMessage,
            }
          },
          () => {
            const thinking = preferNonEmpty(thinkingFromMessage, lastThinkingRef.current)
            if (thinking) rememberThinking(thinking)
            return {
              id: `ws-ai-${rawTimestamp}`,
              role: 'ai' as const,
              body: bodyFromMessage,
              thinking: thinking || undefined,
              inserted_at: insertedAt,
              streaming: phase !== 'end',
              incomplete: Boolean(message.errorMessage),
              errorMessage: message.errorMessage,
            }
          },
        )
        if (phase !== 'end' || !streamingTurnIdRef.current) {
          streamingTurnIdRef.current = result.id
        }
        return result.turns
      })

      if (phase === 'end') {
        if (lastThinkingRef.current) {
          committedThinkingRef.current = lastThinkingRef.current
        }
        thinkingSegmentSepRef.current = Boolean(committedThinkingRef.current.trim())
      }
    },
    [rememberThinking],
  )

  const applyAssistantDelta = useCallback(
    (frame: PiEventFrame) => {
      const event = getAssistantMessageEvent(frame)
      if (!event) return

      setStreaming(true)
      setTurns((previous) => {
        const preferredId = streamingTurnIdRef.current
        const result = patchTrailingAiTurn(
          previous,
          preferredId,
          (turn) => {
            let baseThinking = turn.thinking || lastThinkingRef.current || ''
            if (
              thinkingSegmentSepRef.current &&
              event.type === 'thinking_delta' &&
              baseThinking.trim()
            ) {
              baseThinking = baseThinking + '\n\n'
              thinkingSegmentSepRef.current = false
            } else if (event.type === 'thinking_delta') {
              thinkingSegmentSepRef.current = false
            }
            const parts = applyAssistantMessageEvent(
              {
                text: turn.body,
                thinking: baseThinking,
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
          },
          () => {
            committedThinkingRef.current = ''
            thinkingSegmentSepRef.current = false
            const parts = applyAssistantMessageEvent({ text: '', thinking: '' }, event)
            if (parts.thinking) rememberThinking(parts.thinking)
            return {
              id: `ws-ai-${Date.now()}`,
              role: 'ai' as const,
              body: parts.text,
              thinking: parts.thinking || undefined,
              inserted_at: new Date().toISOString(),
              streaming: true,
            }
          },
        )
        streamingTurnIdRef.current = result.id
        return result.turns
      })
    },
    [rememberThinking],
  )

  const refreshActiveMeta = useCallback(async (id: string) => {
    const conversationResult = await getConversation(id)
    if (activeIdRef.current !== id) return
    setActiveMeta(conversationResult.data)
    await reloadConversations()
  }, [reloadConversations])

  const syncCompletedTurn = useCallback(async (id: string) => {
    const afterPosition = lastMessagePositionRef.current
    const thinkingSnapshot = lastThinkingRef.current
    const result = await listCompletedTurnMessages(id, afterPosition)
    if (activeIdRef.current !== id || !result.complete) return

    setTurns((previous) =>
      mergeTurnsFromHistoryDelta(
        previous,
        messagesToTurns(result.data),
        afterPosition,
        thinkingSnapshot,
      ),
    )
    lastMessagePositionRef.current = latestMessagePosition(
      result.data,
      afterPosition,
    )
  }, [])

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
          committedThinkingRef.current = ''
          thinkingSegmentSepRef.current = false
          streamingTurnIdRef.current = null
          setStreaming(true)
          break
        case 'turn_end': {
          if (frame.message && streamingTurnIdRef.current) {
            applyAgentMessage(frame.message, 'end')
          }
          streamingTurnIdRef.current = null
          thinkingSegmentSepRef.current = false
          setStreaming(false)
          setTurns((previous) => finalizeStreamingTurns(previous))
          const id = activeIdRef.current
          if (id) {
            void syncCompletedTurn(id).catch(() => undefined)
            void refreshActiveMeta(id).catch(() => undefined)
          }
          break
        }
        default:
          break
      }
    },
    [applyAgentMessage, applyAssistantDelta, refreshActiveMeta, syncCompletedTurn],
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
          void refreshActiveMeta(id).catch(() => undefined)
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
      const [requests, runtimeMessages] = await Promise.all([
        client.fetchPendingUi(),
        client.getMessages(),
      ])
      if (activeIdRef.current === id) {
        setPendingUi(requests)
        if (runtimeMessages.ok) {
          setTurns((previous) =>
            mergeRuntimeErrorTurns(
              previous,
              parseMessagesPayload(runtimeMessages.response),
            ),
          )
        }
      }
      return true
    },
    [detachChannel, handleChannelEvent, refreshActiveMeta, reloadConversations, t],
  )

  async function openConversation(id: string, seed?: Conversation) {
    detachChannel()
    setConnecting(true)
    activeIdRef.current = id
    setActiveId(id)
    setActiveMeta(seed ?? null)
    lastMessagePositionRef.current = -1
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
      lastMessagePositionRef.current = latestMessagePosition(messages)
      setTurns(messagesToTurns(messages))
      await connectConversation(id)
    } catch (error) {
      if (activeIdRef.current !== id) return
      setConnecting(false)
      const message = errorText(error, t('common.loadFailed'))
      setChannelError(message)
      flash.error(message)
    }
  }

  async function startConversation(resource?: ComposerResourceRef, prompt?: string): Promise<boolean> {
    if (creating) return false
    if (deferCreationUntilFirstMessage) {
      setRequestedPrompt(prompt ? { text: prompt } : null)
      setDraftResources((previous) => {
        const resources = view === 'draft' ? previous : []
        if (!resource || resources.some((item) => item.key === resource.key)) return resources
        return [...resources, resource]
      })
      // 重复点击「新话题」时保留当前草稿，避免发送失败后再次创建空话题。
      if (view === 'draft') return true
      detachChannel()
      activeIdRef.current = null
      draftCreatedRef.current = null
      setActiveId(null)
      setActiveMeta(null)
      lastMessagePositionRef.current = -1
      setTurns([])
      setPendingUi([])
      setChannelError(null)
      setView('draft')
      return true
    }

    setCreating(true)
    try {
      if (!aiSelection) {
        flash.error(t('actors.modelsLoadFailed'))
        return false
      }
      const result = await createConversation(chatConversationInput(aiSelection))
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

  async function promptMessage(
    body: string,
    refs: MessageRefInput[] = [],
    _selection: AiModelSelection | null,
    meta = activeMeta,
  ) {
    const id = activeIdRef.current
    const client = channelRef.current
    if (!id || !client?.isJoined || client.conversationId !== id) {
      const message = t('conv.notConnected')
      setChannelError(message)
      throw new Error(message)
    }

    if ((meta?.mode ?? 'actor') !== 'chat' && !meta?.assistant_actor_id) {
      if (!_selection) throw new Error(t('actors.modelsLoadFailed'))
      const updated = await updateConversation(id, {
        mode: 'chat',
        ..._selection,
      })
      if (activeIdRef.current !== id) throw new Error(t('conv.notConnected'))
      setActiveMeta(updated.data)
      void reloadConversations()
    }

    setStreaming(true)
    setChannelError(null)

    const result = await client.prompt({
      message: body,
      record: true,
      refs: refs.length > 0 ? refs : undefined,
    })
    if (!result.ok) {
      setStreaming(false)
      const message = t('conv.channelError', { reason: result.reason })
      setChannelError(message)
      throw new Error(message)
    }
    void refreshActiveMeta(id).catch(() => undefined)
  }

  async function sendMessage(
    body: string,
    refs: MessageRefInput[] = [],
    selection: AiModelSelection | null,
  ) {
    const id = activeIdRef.current
    setChannelError(null)
    try {
      await optimisticConversationSend({ body, refs }, setTurns, async () => {
        await promptMessage(body, refs, selection)
      })
    } catch (error) {
      if (activeIdRef.current === id) {
        setStreaming(false)
        setChannelError(errorText(error, t('common.saveFailed')))
      }
      throw error
    }
  }

  async function sendDraftMessage(
    body: string,
    refs: MessageRefInput[] = [],
    selection: AiModelSelection | null,
  ) {
    if (!selection) throw new Error(t('actors.modelsLoadFailed'))
    if (creating) return

    setCreating(true)
    setChannelError(null)
    const message = withPendingConversationRefs(
      body,
      refs,
      draftResources.map((item) => item.ref),
    )
    try {
      await optimisticConversationSend(message, setTurns, async () => {
        let conversation = draftCreatedRef.current
        if (!conversation) {
          const result = await createConversation(chatConversationInput(selection))
          conversation = result.data
          draftCreatedRef.current = conversation
        }

        activeIdRef.current = conversation.id
        setActiveId(conversation.id)
        setActiveMeta(conversation)
        const connected = await connectConversation(conversation.id)
        if (!connected) throw new Error(t('conv.notConnected'))

        await promptMessage(message.body, message.refs, selection, conversation)
      })
      draftCreatedRef.current = null
      void reloadConversations()

      // 先让 ConversationDetail 完成发送后的输入框/附件清理，再切换真实 id。
      // 否则其 conversation.id 变更清理会把刚发送的附件当成草稿删除。
      const conversationId = activeIdRef.current
      window.setTimeout(() => {
        if (activeIdRef.current !== conversationId) return
        setActiveId(conversationId)
        setDraftResources([])
        setView('detail')
      }, 0)
    } catch (error) {
      const message = errorText(error, t('common.saveFailed'))
      setStreaming(false)
      setChannelError(message)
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

  async function changeAiSelection(selection: AiModelSelection) {
    setAiSelection(selection)
    const id = activeIdRef.current
    if (!id || view === 'draft' || activeMeta?.mode !== 'chat') return
    try {
      const result = await updateConversation(id, selection)
      if (activeIdRef.current !== id) return
      setActiveMeta(result.data)
      setStreaming(false)
      streamingTurnIdRef.current = null
      await reloadConversations()
    } catch (error) {
      flash.error(errorText(error, t('common.saveFailed')))
    }
  }

  function showList() {
    detachChannel()
    activeIdRef.current = null
    draftCreatedRef.current = null
    setActiveId(null)
    setActiveMeta(null)
    lastMessagePositionRef.current = -1
    setTurns([])
    setChannelError(null)
    setView('list')
    void reloadConversations()
  }

  async function removeConversation(id: string) {
    try {
      await deleteConversation(id)
      setDeletedIds((previous) => new Set(previous).add(id))
      if (activeIdRef.current === id) {
        showList()
        if (splitLayout) setView('draft')
      } else {
        void reloadConversations()
      }
    } catch (error) {
      flash.error(errorText(error, t('common.deleteFailed')))
    }
  }

  useImperativeHandle(ref, () => ({ startConversation, showList }))

  const displayedConversation = view === 'draft' ? draftConversation : activeConversation
  const isDraft = view === 'draft'
  const displayedAiSelection = isDraft
    ? aiSelection
    : conversationAiModelSelection(activeMeta) ??
      (!activeMeta?.assistant_actor_id ? aiSelection : null)

  const listPanel = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header
        className={cn(
          'flex h-12 shrink-0 items-center border-b border-border bg-background',
          listCollapsed ? 'justify-center px-1' : 'gap-1.5 px-3.5',
        )}
      >
        {!listCollapsed ? (
          <>
            <MessagesSquare className="size-4 text-primary" />
            <h2 className="font-sans text-[13px] font-semibold text-heading">
              {t('conv.tab')}
            </h2>
          </>
        ) : null}
        {splitLayout ? (
          <button
            type="button"
            className={cn(
              'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-heading',
              !listCollapsed && 'ml-auto',
            )}
            aria-label={
              listCollapsed ? t('conv.list.expand') : t('conv.list.collapse')
            }
            aria-expanded={!listCollapsed}
            title={
              listCollapsed ? t('conv.list.expand') : t('conv.list.collapse')
            }
            onClick={() => setListCollapsed((current) => !current)}
          >
            {listCollapsed ? (
              <ChevronRight className="size-4" />
            ) : (
              <ChevronLeft className="size-4" />
            )}
          </button>
        ) : onToggleExpanded ? (
          <span className="ml-auto">
            <ConversationPanelExpandButton
              expanded={expanded}
              onToggle={onToggleExpanded}
              onClose={onClosePanel}
            />
          </span>
        ) : null}
      </header>
      {!listCollapsed && conversationsQuery.status === 'loading' && !conversationsQuery.data ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : !listCollapsed ? (
        <ConversationList
          items={conversations}
          onOpen={(id) => void openConversation(id)}
          onDelete={removeConversation}
          onNew={() => void startConversation()}
          hasUnconfirmedAnnotations={false}
          onGoAnnotations={() => undefined}
          showFooterNewAction={splitLayout ? false : showFooterNewAction}
          activeId={isDraft ? null : activeId}
          showDraftItem={splitLayout}
          draftActive={isDraft}
        />
      ) : null}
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
      topicResources={isDraft ? draftResources : topicResources}
      showTopicRefs
      isNewConversation={isDraft}
      requestedPrompt={isDraft ? requestedPrompt : null}
      onPromptApplied={() => setRequestedPrompt(null)}
      showBackAction={!splitLayout}
      onBack={showList}
      onSend={isDraft ? sendDraftMessage : sendMessage}
      onAnswerUi={answerUi}
      mentionContext={mentionContext}
      aiModelCatalog={aiModelCatalog}
      aiSelection={displayedAiSelection}
      attachmentActorId={defaults.human?.id ?? null}
      headerSlot={
        <WorkingSetReviewButton
          conversationId={displayedConversation.id}
          conversationTitle={conversationTitle(
            displayedConversation,
            t('conv.untitled'),
          )}
          disabled={isDraft}
          onCommitted={() => void reloadConversations()}
          onResolveContention={(documentId) => {
            // 全局页面没有就地裁决视图：跳到那篇文档的工作台
            navigate(`/documents/${documentId}`)
          }}
        />
      }
      onAiSelectionChange={(selection) => void changeAiSelection(selection)}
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
          'flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background',
          className,
        )}
        aria-label={t('conv.tab')}
      >
        <aside
          className={cn(
            'flex min-w-0 shrink-0 overflow-hidden border-r border-border bg-muted/20 transition-[width] duration-200',
            listCollapsed ? 'w-12' : 'w-72 lg:w-80',
          )}
        >
          {listPanel}
        </aside>
        <div className="flex min-w-0 flex-1 bg-background">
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

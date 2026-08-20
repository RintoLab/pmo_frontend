import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { PiSessionClient } from '@/api/piSession'
import {
  agentMessagesToChatItems,
  assistantFromMessage,
  lastPreviewFromItems,
  parseMessagesPayload,
  toolFromMessage,
} from '@/lib/piChatMessages'
import {
  createStoredSession,
  getActiveSessionId,
  listStoredSessions,
  previewFromText,
  removeStoredSession,
  setActiveSessionId,
  titleFromPrompt,
  upsertStoredSession,
  type StoredPiSession,
} from '@/lib/piSessionRegistry'
import type {
  ChatItem,
  PiAgentMessage,
  PiAnswerPayload,
  PiConnectionStatus,
  PiEventFrame,
  PiUiRequest,
} from '@/types/piSession'
import { PiChatContext, type PiChatContextValue } from '@/hooks/PiChatContext'
import {
  applyAssistantMessageEvent,
  extractTextContent,
  extractThinkingContent,
  extractToolCalls,
  getAssistantMessageEvent,
  mergeThinkingSegments,
  preferNonEmpty,
} from '@/types/piSession'

function now(): number {
  return Date.now()
}

function newItemId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function joinErrorMessage(reason: string): string {
  switch (reason) {
    case 'not_found':
      return 'session_expired'
    case 'pi_not_found':
      return 'pi_not_found'
    case 'timeout':
      return 'timeout'
    default:
      return reason
  }
}

type SessionCache = {
  items: ChatItem[]
  pendingUi: PiUiRequest[]
}

const PANEL_KEY = 'pmo-chat-open'

function loadPanelOpen(): boolean {
  try {
    return sessionStorage.getItem(PANEL_KEY) === '1'
  } catch {
    return false
  }
}

function mergeToolCalls(
  prev: Array<{ id: string; name: string; arguments: Record<string, unknown> }>,
  next: Array<{ id: string; name: string; arguments: Record<string, unknown> }>,
) {
  if (next.length === 0) return prev
  if (prev.length === 0) return next
  const seen = new Set(prev.map((call) => call.id))
  const merged = prev.slice()
  for (const call of next) {
    if (seen.has(call.id)) {
      const idx = merged.findIndex((item) => item.id === call.id)
      if (idx >= 0) merged[idx] = call
      continue
    }
    seen.add(call.id)
    merged.push(call)
  }
  return merged
}

export function PiChatProvider({ children }: { children: ReactNode }) {
  const clientRef = useRef<PiSessionClient | null>(null)
  const streamingIdRef = useRef<string | null>(null)
  const committedThinkingRef = useRef('')
  const thinkingSegmentSepRef = useRef(false)
  const unmountedRef = useRef(false)
  /** 当前 client 绑定的 sessionId，避免异步回调写错会话 */
  const boundSessionRef = useRef<string | null>(null)
  const cacheRef = useRef<Map<string, SessionCache>>(new Map())
  /** 切换世代：丢弃过期的 connect 结果 */
  const connectGenRef = useRef(0)

  const [sessions, setSessions] = useState<StoredPiSession[]>(() => listStoredSessions())
  const [activeSessionId, setActiveIdState] = useState<string | null>(() => {
    const saved = getActiveSessionId()
    const list = listStoredSessions()
    if (saved && list.some((s) => s.id === saved)) return saved
    return list[0]?.id ?? null
  })
  const [status, setStatus] = useState<PiConnectionStatus>('idle')
  const [errorReason, setErrorReason] = useState<string | null>(null)
  const [exitStatus, setExitStatus] = useState<unknown>(null)
  const [items, setItems] = useState<ChatItem[]>([])
  const [pendingUi, setPendingUi] = useState<PiUiRequest[]>([])
  const [busy, setBusy] = useState(false)
  const [panelOpen, setPanelOpenState] = useState(loadPanelOpen)

  const refreshSessions = useCallback(() => {
    setSessions(listStoredSessions())
  }, [])

  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenState(open)
    try {
      sessionStorage.setItem(PANEL_KEY, open ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [])

  const setActiveId = useCallback((id: string | null) => {
    setActiveIdState(id)
    setActiveSessionId(id)
  }, [])

  const writeCache = useCallback((sessionId: string, patch: Partial<SessionCache>) => {
    const prev = cacheRef.current.get(sessionId) ?? { items: [], pendingUi: [] }
    cacheRef.current.set(sessionId, { ...prev, ...patch })
  }, [])

  const touchSessionMeta = useCallback(
    (sessionId: string, patch: Partial<StoredPiSession> = {}) => {
      upsertStoredSession({ id: sessionId, ...patch, updatedAt: now() })
      refreshSessions()
    },
    [refreshSessions],
  )

  const syncItems = useCallback(
    (sessionId: string, next: ChatItem[] | ((prev: ChatItem[]) => ChatItem[])) => {
      setItems((prev) => {
        if (boundSessionRef.current !== sessionId) return prev
        const resolved = typeof next === 'function' ? next(prev) : next
        writeCache(sessionId, { items: resolved })
        const preview = previewFromText(lastPreviewFromItems(resolved))
        if (preview) touchSessionMeta(sessionId, { preview })
        return resolved
      })
    },
    [touchSessionMeta, writeCache],
  )

  const syncPending = useCallback(
    (sessionId: string, next: PiUiRequest[] | ((prev: PiUiRequest[]) => PiUiRequest[])) => {
      setPendingUi((prev) => {
        if (boundSessionRef.current !== sessionId) return prev
        const resolved = typeof next === 'function' ? next(prev) : next
        writeCache(sessionId, { pendingUi: resolved })
        return resolved
      })
    },
    [writeCache],
  )

  const applyAgentMessage = useCallback(
    (sessionId: string, message: PiAgentMessage, phase: 'start' | 'update' | 'end') => {
      if (message.role === 'user') return

      if (message.role === 'toolResult') {
        if (phase === 'start' || phase === 'end') {
          syncItems(sessionId, (prev) => {
            const exists = prev.some(
              (item) => item.kind === 'tool' && item.toolCallId === message.toolCallId,
            )
            if (exists && phase === 'end') {
              return prev.map((item) =>
                item.kind === 'tool' && item.toolCallId === message.toolCallId
                  ? toolFromMessage(message)
                  : item,
              )
            }
            if (exists) return prev
            return [...prev, toolFromMessage(message)]
          })
        }
        return
      }

      if (message.role === 'assistant') {
        const bodyFromMsg = extractTextContent(message.content)
        const thinkingFromMsg = extractThinkingContent(message.content)
        const toolCallsFromMsg = extractToolCalls(message.content)

        if (phase === 'start') {
          const existingId = streamingIdRef.current
          if (existingId) {
            // 同 turn 复用一个 assistant 气泡；若中间插入了 tool 结果，挪到末尾
            syncItems(sessionId, (prev) => {
              const idx = prev.findIndex(
                (item) => item.id === existingId && item.kind === 'assistant',
              )
              if (idx < 0) {
                const item = assistantFromMessage(message, true)
                streamingIdRef.current = item.id
                committedThinkingRef.current = ''
                thinkingSegmentSepRef.current = false
                return [...prev, item]
              }
              const existing = prev[idx]
              if (existing.kind !== 'assistant') return prev
              const committed = existing.thinking || ''
              committedThinkingRef.current = committed
              thinkingSegmentSepRef.current = Boolean(committed.trim())
              const updated = {
                ...existing,
                text: preferNonEmpty(bodyFromMsg, existing.text),
                thinking: mergeThinkingSegments(committed, thinkingFromMsg),
                toolCalls: mergeToolCalls(existing.toolCalls, toolCallsFromMsg),
                streaming: true,
                error: message.errorMessage,
              }
              if (idx === prev.length - 1) {
                return prev.map((item, i) => (i === idx ? updated : item))
              }
              return [...prev.filter((_, i) => i !== idx), updated]
            })
            return
          }

          const item = assistantFromMessage(message, true)
          streamingIdRef.current = item.id
          committedThinkingRef.current = ''
          thinkingSegmentSepRef.current = false
          syncItems(sessionId, (prev) => [...prev, item])
          return
        }

        const streamingId = streamingIdRef.current
        syncItems(sessionId, (prev) => {
          if (streamingId) {
            return prev.map((item) => {
              if (item.id !== streamingId || item.kind !== 'assistant') return item
              const thinking = thinkingFromMsg.trim()
                ? mergeThinkingSegments(committedThinkingRef.current, thinkingFromMsg)
                : item.thinking
              return {
                ...item,
                text: preferNonEmpty(bodyFromMsg, item.text),
                thinking,
                toolCalls: mergeToolCalls(item.toolCalls, toolCallsFromMsg),
                // message 结束不收起，整 turn 结束再折叠
                streaming: true,
                error: message.errorMessage,
              }
            })
          }
          const item = assistantFromMessage(message, phase !== 'end')
          if (phase !== 'end') streamingIdRef.current = item.id
          return [...prev, item]
        })

        if (phase === 'end') {
          const streamingId = streamingIdRef.current
          if (streamingId) {
            // 从当前 items 取不到时，至少用本段 snapshot 提交
            committedThinkingRef.current = mergeThinkingSegments(
              committedThinkingRef.current,
              thinkingFromMsg,
            )
          }
          thinkingSegmentSepRef.current = Boolean(committedThinkingRef.current.trim())
        }
      }
    },
    [syncItems],
  )

  const applyAssistantDelta = useCallback(
    (sessionId: string, frame: PiEventFrame) => {
      const event = getAssistantMessageEvent(frame)
      if (!event) return

      const streamingId = streamingIdRef.current
      if (!streamingId) {
        const parts = applyAssistantMessageEvent({ text: '', thinking: '' }, event)
        const id = newItemId()
        streamingIdRef.current = id
        committedThinkingRef.current = ''
        thinkingSegmentSepRef.current = false
        syncItems(sessionId, (prev) => [
          ...prev,
          {
            id,
            kind: 'assistant',
            text: parts.text,
            thinking: parts.thinking,
            toolCalls: [],
            streaming: true,
            at: now(),
          },
        ])
        return
      }

      syncItems(sessionId, (prev) =>
        prev.map((item) => {
          if (item.id !== streamingId || item.kind !== 'assistant') return item
          let baseThinking = item.thinking || ''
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
            { text: item.text, thinking: baseThinking },
            event,
          )
          return {
            ...item,
            text: parts.text,
            thinking: parts.thinking,
            streaming: true,
          }
        }),
      )
    },
    [syncItems],
  )

  const handleEvent = useCallback(
    (sessionId: string, frame: PiEventFrame) => {
      switch (frame.type) {
        case 'message_start':
          if (frame.message) applyAgentMessage(sessionId, frame.message, 'start')
          break
        case 'message_update':
          if (frame.message) applyAgentMessage(sessionId, frame.message, 'update')
          else applyAssistantDelta(sessionId, frame)
          break
        case 'message_end':
          if (frame.message) applyAgentMessage(sessionId, frame.message, 'end')
          break
        case 'turn_end':
          if (frame.message && streamingIdRef.current) {
            applyAgentMessage(sessionId, frame.message, 'end')
          }
          // 整轮结束：折叠 thinking / 去掉 streaming 标记
          if (streamingIdRef.current) {
            const doneId = streamingIdRef.current
            syncItems(sessionId, (prev) =>
              prev.map((item) =>
                item.id === doneId && item.kind === 'assistant'
                  ? { ...item, streaming: false }
                  : item,
              ),
            )
          }
          streamingIdRef.current = null
          thinkingSegmentSepRef.current = false
          if (boundSessionRef.current === sessionId) setBusy(false)
          break
        case 'turn_start':
          streamingIdRef.current = null
          committedThinkingRef.current = ''
          thinkingSegmentSepRef.current = false
          if (boundSessionRef.current === sessionId) setBusy(true)
          break
        default:
          break
      }
    },
    [applyAgentMessage, applyAssistantDelta, syncItems],
  )

  const detachCurrent = useCallback(() => {
    const client = clientRef.current
    if (client) {
      client.detach()
      clientRef.current = null
    }
    boundSessionRef.current = null
    streamingIdRef.current = null
    committedThinkingRef.current = ''
    thinkingSegmentSepRef.current = false
  }, [])

  const loadHistory = useCallback(
    async (client: PiSessionClient, sessionId: string) => {
      const result = await client.getMessages()
      if (!result.ok || boundSessionRef.current !== sessionId) return
      // 服务端是真相：成功则覆盖本地缓存（空会话也会清空过期缓存）
      const messages = parseMessagesPayload(result.messages)
      syncItems(sessionId, agentMessagesToChatItems(messages))
    },
    [syncItems],
  )

  const connectSession = useCallback(
    async (
      sessionId: string,
      { create = true, restoreHistory = true }: { create?: boolean; restoreHistory?: boolean } = {},
    ) => {
      const gen = ++connectGenRef.current

      // 先落盘 UI 到切换目标（用缓存）
      const cached = cacheRef.current.get(sessionId)
      setItems(cached?.items ?? [])
      setPendingUi(cached?.pendingUi ?? [])
      setBusy(false)
      setErrorReason(null)
      setExitStatus(null)
      setStatus('connecting')
      streamingIdRef.current = null

      detachCurrent()
      boundSessionRef.current = sessionId
      setActiveId(sessionId)
      upsertStoredSession({ id: sessionId })
      refreshSessions()

      const client = new PiSessionClient(sessionId, {
        onJoined: () => {
          if (unmountedRef.current || connectGenRef.current !== gen) return
          if (boundSessionRef.current !== sessionId) return
          setStatus('joined')
        },
        onPendingUi: (requests) => {
          if (unmountedRef.current || boundSessionRef.current !== sessionId) return
          syncPending(sessionId, (prev) => {
            const map = new Map(prev.map((r) => [r.id, r]))
            for (const req of requests) map.set(req.id, req)
            return Array.from(map.values())
          })
        },
        onEvent: (frame) => {
          if (unmountedRef.current || boundSessionRef.current !== sessionId) return
          handleEvent(sessionId, frame)
        },
        onUiRequest: (req) => {
          if (unmountedRef.current || boundSessionRef.current !== sessionId) return
          syncPending(sessionId, (prev) => {
            if (prev.some((r) => r.id === req.id)) return prev
            return [...prev, req]
          })
        },
        onUiResolved: (uiId) => {
          if (unmountedRef.current || boundSessionRef.current !== sessionId) return
          syncPending(sessionId, (prev) => prev.filter((r) => r.id !== uiId))
        },
        onExit: (statusCode) => {
          if (unmountedRef.current || boundSessionRef.current !== sessionId) return
          setExitStatus(statusCode)
          setStatus('exited')
          setBusy(false)
          streamingIdRef.current = null
          touchSessionMeta(sessionId, { dead: true })
          syncItems(sessionId, (prev) => [
            ...prev,
            {
              id: newItemId(),
              kind: 'system',
              text: 'session_exited',
              level: 'warning',
              at: now(),
            },
          ])
        },
        onError: (reason) => {
          if (unmountedRef.current || connectGenRef.current !== gen) return
          if (boundSessionRef.current !== sessionId) return
          setErrorReason(joinErrorMessage(reason))
          setStatus('error')
        },
        onClosed: () => {
          if (unmountedRef.current || connectGenRef.current !== gen) return
          if (boundSessionRef.current !== sessionId) return
          setStatus((prev) => (prev === 'exited' || prev === 'error' ? prev : 'closed'))
        },
      })

      clientRef.current = client
      const result = await client.join({ create })

      if (unmountedRef.current || connectGenRef.current !== gen) {
        client.detach()
        return result
      }

      if (!result.ok) {
        setErrorReason(joinErrorMessage(result.reason))
        setStatus('error')
        if (result.reason === 'not_found') {
          touchSessionMeta(sessionId, { dead: true })
        }
        return result
      }

      // join 成功：清 dead 标记
      touchSessionMeta(sessionId, { dead: false })

      if (restoreHistory) {
        await loadHistory(client, sessionId)
      }

      return result
    },
    [
      detachCurrent,
      handleEvent,
      loadHistory,
      refreshSessions,
      setActiveId,
      syncItems,
      syncPending,
      touchSessionMeta,
    ],
  )

  const ensureActiveConnected = useCallback(async () => {
    let id = activeSessionId
    if (!id) {
      const created = createStoredSession()
      refreshSessions()
      id = created.id
      setActiveId(id)
    }
    if (clientRef.current?.isJoined && boundSessionRef.current === id) return
    await connectSession(id, { create: true })
  }, [activeSessionId, connectSession, refreshSessions, setActiveId])

  const sendPrompt = useCallback(
    async (message: string) => {
      const text = message.trim()
      if (!text) return { ok: false as const, reason: 'empty' }

      let sessionId = activeSessionId
      if (!sessionId) {
        const created = createStoredSession()
        refreshSessions()
        sessionId = created.id
        setActiveId(sessionId)
      }

      if (!clientRef.current?.isJoined || boundSessionRef.current !== sessionId) {
        const joined = await connectSession(sessionId, { create: true })
        if (!joined.ok) return { ok: false as const, reason: joined.reason }
      }

      const client = clientRef.current
      if (!client) return { ok: false as const, reason: 'not_joined' }

      // 首条消息自动标题
      const meta = listStoredSessions().find((s) => s.id === sessionId)
      if (meta && !meta.title.trim()) {
        touchSessionMeta(sessionId, { title: titleFromPrompt(text) })
      }
      touchSessionMeta(sessionId, { preview: previewFromText(text), dead: false })

      syncItems(sessionId, (prev) => [
        ...prev,
        { id: newItemId(), kind: 'user', text, at: now() },
      ])
      setBusy(true)

      const result = await client.prompt({ message: text })
      if (boundSessionRef.current === sessionId) {
        if (!result.ok) {
          setBusy(false)
          syncItems(sessionId, (prev) => [
            ...prev,
            {
              id: newItemId(),
              kind: 'system',
              text: `prompt_failed:${result.reason}`,
              level: 'error',
              at: now(),
            },
          ])
        } else {
          // prompt 回复表示整轮结束
          setBusy(false)
        }
      }
      return result
    },
    [
      activeSessionId,
      connectSession,
      refreshSessions,
      setActiveId,
      syncItems,
      touchSessionMeta,
    ],
  )

  const answer = useCallback(
    async (payload: PiAnswerPayload) => {
      const sessionId = boundSessionRef.current
      const client = clientRef.current
      if (!client?.isJoined || !sessionId) {
        return { ok: false as const, reason: 'not_joined' }
      }
      syncPending(sessionId, (prev) => prev.filter((r) => r.id !== payload.ui_id))
      const result = await client.answer(payload)
      if (!result.ok && boundSessionRef.current === sessionId) {
        syncItems(sessionId, (prev) => [
          ...prev,
          {
            id: newItemId(),
            kind: 'system',
            text: `answer_failed:${result.reason}`,
            level: 'error',
            at: now(),
          },
        ])
      }
      return result
    },
    [syncItems, syncPending],
  )

  const createSession = useCallback(
    async (opts?: { openPanel?: boolean }) => {
      // 只 detach，不 close——旧会话保留在服务端与列表里
      const created = createStoredSession()
      refreshSessions()
      if (opts?.openPanel) setPanelOpen(true)
      await connectSession(created.id, { create: true, restoreHistory: false })
    },
    [connectSession, refreshSessions, setPanelOpen],
  )

  const switchSession = useCallback(
    async (id: string, opts?: { openPanel?: boolean }) => {
      if (opts?.openPanel) setPanelOpen(true)
      if (boundSessionRef.current === id && clientRef.current?.isJoined) {
        setActiveId(id)
        return
      }
      const stored = listStoredSessions().find((s) => s.id === id)
      // 已标记 dead 的不再 create，避免空壳误导；用户可显式新建
      const create = !stored?.dead
      await connectSession(id, { create, restoreHistory: true })
    },
    [connectSession, setActiveId, setPanelOpen],
  )

  const deleteSession = useCallback(
    async (id: string) => {
      const isActive = boundSessionRef.current === id || activeSessionId === id

      try {
        if (isActive && clientRef.current?.sessionId === id) {
          await clientRef.current.close()
          clientRef.current = null
          boundSessionRef.current = null
        } else {
          // 临时接入并 close，避免服务端孤儿进程；失败也继续清本地
          const temp = new PiSessionClient(id, {})
          const joined = await temp.join({ create: false })
          if (joined.ok) await temp.close()
          else temp.detach()
        }
      } catch {
        /* 后端异常时仍移除本地记录 */
        if (isActive) {
          clientRef.current?.detach()
          clientRef.current = null
          boundSessionRef.current = null
        }
      }

      cacheRef.current.delete(id)
      removeStoredSession(id)
      refreshSessions()

      const remaining = listStoredSessions()
      if (isActive) {
        if (remaining[0]) {
          await connectSession(remaining[0].id, {
            create: !remaining[0].dead,
            restoreHistory: true,
          })
        } else {
          setActiveId(null)
          setItems([])
          setPendingUi([])
          setStatus('idle')
          setErrorReason(null)
          setBusy(false)
        }
      }
    },
    [activeSessionId, connectSession, refreshSessions, setActiveId],
  )

  const renameSession = useCallback(
    (id: string, title: string) => {
      touchSessionMeta(id, { title: title.trim() })
    },
    [touchSessionMeta],
  )

  const reconnect = useCallback(async () => {
    const id = activeSessionId
    if (!id) {
      await createSession()
      return
    }
    await connectSession(id, { create: true, restoreHistory: true })
  }, [activeSessionId, connectSession, createSession])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      clientRef.current?.detach()
      clientRef.current = null
    }
  }, [])

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  )

  const value = useMemo<PiChatContextValue>(
    () => ({
      sessions,
      activeSessionId,
      activeSession,
      status,
      errorReason,
      exitStatus,
      items,
      pendingUi,
      busy,
      panelOpen,
      setPanelOpen,
      sendPrompt,
      answer,
      createSession,
      switchSession,
      deleteSession,
      renameSession,
      reconnect,
      ensureActiveConnected,
    }),
    [
      sessions,
      activeSessionId,
      activeSession,
      status,
      errorReason,
      exitStatus,
      items,
      pendingUi,
      busy,
      panelOpen,
      setPanelOpen,
      sendPrompt,
      answer,
      createSession,
      switchSession,
      deleteSession,
      renameSession,
      reconnect,
      ensureActiveConnected,
    ],
  )

  return <PiChatContext.Provider value={value}>{children}</PiChatContext.Provider>
}


import { useEffect, useId, useRef, useState } from 'react'
import {
  ChevronLeft,
  Circle,
  HelpCircle,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Snowflake,
  Trash2,
  X,
} from 'lucide-react'
import { ChatComposer } from '@/components/chat/ChatComposer'
import {
  ChatMessages,
  type ChatMessagesHandle,
} from '@/components/chat/ChatMessages'
import { UiRequestPanel } from '@/components/chat/UiRequestPanel'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { usePiChat } from '@/hooks/PiChatContext'
import { useI18n, useT } from '@/i18n/context'
import { formatRelativeTime } from '@/lib/format'
import type { StoredPiSession } from '@/lib/piSessionRegistry'
import { cn } from '@/lib/utils'
import type { PiConnectionStatus } from '@/types/piSession'

function statusLabel(
  status: PiConnectionStatus,
  t: ReturnType<typeof useT>,
  errorReason: string | null,
): string {
  switch (status) {
    case 'connecting':
      return t('chat.status.connecting')
    case 'joined':
      return t('chat.status.joined')
    case 'error':
      if (errorReason === 'session_expired') return t('chat.status.expired')
      if (errorReason === 'pi_not_found') return t('chat.status.piNotFound')
      if (errorReason === 'timeout') return t('chat.status.timeout')
      return t('chat.status.error', { reason: errorReason ?? 'unknown' })
    case 'exited':
      return t('chat.status.exited')
    case 'closed':
      return t('chat.status.closed')
    default:
      return t('chat.status.idle')
  }
}

function sessionLabel(session: StoredPiSession | null | undefined, t: ReturnType<typeof useT>) {
  if (!session) return t('chat.session.untitled')
  const title = session.title.trim()
  return title || t('chat.session.untitled')
}

function SessionStatusIcon({
  active,
  dead,
  status,
  busy,
  waiting,
}: {
  active: boolean
  dead?: boolean
  status: PiConnectionStatus
  busy: boolean
  waiting: boolean
}) {
  const wrap =
    'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted'

  if (active && waiting) {
    return (
      <span className={cn(wrap, 'bg-info-soft text-info')}>
        <HelpCircle className="size-3.5" />
      </span>
    )
  }
  if (active && (busy || status === 'connecting')) {
    return (
      <span className={cn(wrap, 'bg-primary-soft text-primary')}>
        <Loader2 className="size-3.5 animate-spin" />
      </span>
    )
  }
  if (dead) {
    return (
      <span className={cn(wrap, 'text-muted-foreground/70')}>
        <Snowflake className="size-3.5" />
      </span>
    )
  }
  if (active && status === 'joined') {
    return (
      <span className={cn(wrap, 'text-primary')}>
        <span className="size-2 rounded-full bg-primary" />
      </span>
    )
  }
  return (
    <span className={cn(wrap, 'text-muted-foreground')}>
      <Circle className="size-3.5" />
    </span>
  )
}

/**
 * 全局 Session 聊天面板。
 * 列表、详情、消息与输入区沿用文档审阅「话题」侧栏的交互和视觉结构。
 */
export function ChatPanel({
  className,
  autoConnect = true,
  onClose,
}: {
  className?: string
  /** 挂载时自动连接当前会话 */
  autoConnect?: boolean
  /** 浮层等场景提供关闭 */
  onClose?: () => void
}) {
  const { t, locale } = useI18n()
  const titleId = useId()
  const chat = usePiChat()
  const [view, setView] = useState<'list' | 'detail'>('detail')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const messagesRef = useRef<ChatMessagesHandle>(null)

  const {
    status,
    errorReason,
    items,
    pendingUi,
    busy,
    sessions,
    activeSession,
    activeSessionId,
    ensureActiveConnected,
    createSession,
    switchSession,
    deleteSession,
    reconnect,
    sendPrompt,
    answer,
  } = chat

  useEffect(() => {
    if (!autoConnect) return
    void ensureActiveConnected()
  }, [autoConnect, ensureActiveConnected])

  const canCompose = status === 'joined' || status === 'connecting'
  const showReconnect = status === 'error' || status === 'exited' || status === 'closed'

  async function openSession(id: string) {
    setSwitchingId(id)
    try {
      if (id === activeSessionId) await ensureActiveConnected()
      else await switchSession(id)
      setView('detail')
    } finally {
      setSwitchingId(null)
    }
  }

  async function startSession() {
    setSwitchingId('new')
    try {
      await createSession()
      setView('detail')
    } finally {
      setSwitchingId(null)
    }
  }

  async function onConfirmDelete() {
    if (!activeSessionId) return
    setDeleting(true)
    try {
      await deleteSession(activeSessionId)
      setDeleteOpen(false)
      setView('list')
    } finally {
      setDeleting(false)
    }
  }

  async function submitPrompt(message: string) {
    messagesRef.current?.followLatest()
    await sendPrompt(message)
  }

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card',
        className,
      )}
    >
      {view === 'list' ? (
        <>
          <header className="flex shrink-0 items-center gap-2 border-b border-border px-3.5 py-2.5">
            <MessageSquare className="size-4 text-primary" />
            <h2 id={titleId} className="text-[0.95rem] font-semibold text-heading">
              {t('nav.sessions')}
            </h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
              {sessions.length}
            </span>
            {pendingUi.length > 0 ? (
              <span className="inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-info px-1.5 py-0.5 text-[0.68rem] font-bold leading-none text-white">
                {pendingUi.length}
              </span>
            ) : null}
            {onClose ? (
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto"
                aria-label={t('common.close')}
                onClick={onClose}
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
            {sessions.length === 0 ? (
              <EmptyState
                title={t('chat.session.emptyShort')}
                description={t('chat.emptyDesc')}
              />
            ) : (
              sessions.map((session) => {
                const active = session.id === activeSessionId
                const state = active
                  ? `${statusLabel(status, t, errorReason)}${busy ? ` · ${t('chat.status.busy')}` : ''}`
                  : session.dead
                    ? t('chat.session.dead')
                    : formatRelativeTime(new Date(session.updatedAt).toISOString(), locale)

                return (
                  <button
                    key={session.id}
                    type="button"
                    disabled={switchingId !== null}
                    onClick={() => void openSession(session.id)}
                    className={cn(
                      'mb-1.5 flex w-full cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-input hover:bg-muted/40 disabled:cursor-wait',
                      active && pendingUi.length > 0 && 'border-info/40 bg-info-soft/20',
                      session.dead && 'opacity-80',
                    )}
                  >
                    <SessionStatusIcon
                      active={active}
                      dead={session.dead}
                      status={status}
                      busy={busy || switchingId === session.id}
                      waiting={pendingUi.length > 0}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-heading">
                        {sessionLabel(session, t)}
                      </span>
                      <span className="mt-0.5 block truncate text-[0.78rem] text-muted-foreground">
                        {session.preview || state}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[0.72rem] text-muted-foreground">
                        <span>{state}</span>
                        <span className="ml-auto">
                          {formatRelativeTime(new Date(session.updatedAt).toISOString(), locale)}
                        </span>
                      </span>
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <div className="shrink-0 border-t border-border p-2.5">
            <Button
              variant="secondary"
              className="w-full"
              loading={switchingId === 'new'}
              onClick={() => void startSession()}
            >
              <Plus className="size-3.5" />
              {t('chat.newSession')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <header className="flex shrink-0 items-center gap-1 border-b border-border px-1.5 py-1.5">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setView('list')}
              aria-label={t('chat.session.switch')}
              title={t('chat.session.switch')}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    status === 'joined' && 'bg-primary',
                    status === 'connecting' && 'animate-pulse bg-warning',
                    (status === 'error' || status === 'exited') && 'bg-destructive',
                    (status === 'idle' || status === 'closed') && 'bg-muted-foreground/50',
                  )}
                  aria-hidden
                />
                <h2
                  id={titleId}
                  className="truncate text-[0.95rem] font-semibold text-heading"
                >
                  {sessionLabel(activeSession, t)}
                </h2>
              </div>
              <p className="truncate text-[0.72rem] text-muted-foreground">
                {statusLabel(status, t, errorReason)}
                {busy ? ` · ${t('chat.status.busy')}` : ''}
              </p>
            </div>

            {showReconnect ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('chat.reconnect')}
                title={t('chat.reconnect')}
                onClick={() => void reconnect()}
              >
                <RefreshCw className="size-4" />
              </Button>
            ) : null}

            {activeSessionId ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('chat.session.delete')}
                title={t('chat.session.delete')}
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}

            {onClose ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('common.close')}
                onClick={onClose}
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </header>

          {status === 'connecting' && items.length === 0 ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span className="text-sm">{t('chat.status.connecting')}</span>
            </div>
          ) : (
            <ChatMessages
              key={activeSessionId ?? 'no-session'}
              ref={messagesRef}
              items={items}
            />
          )}

          <UiRequestPanel requests={pendingUi} onAnswer={answer} />

          {showReconnect ? (
            <div className="shrink-0 border-t border-border px-3 py-3">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  if (errorReason === 'session_expired' || status === 'exited') {
                    void startSession()
                  } else {
                    void reconnect()
                  }
                }}
              >
                {errorReason === 'session_expired' || status === 'exited'
                  ? t('chat.newSession')
                  : t('chat.reconnect')}
              </Button>
            </div>
          ) : (
            <ChatComposer disabled={!canCompose} busy={busy} onSend={submitPrompt} />
          )}
        </>
      )}

      <ConfirmDialog
        open={deleteOpen}
        title={t('chat.session.deleteTitle')}
        confirmLabel={t('common.delete')}
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteOpen(false)
        }}
        onConfirm={() => void onConfirmDelete()}
      >
        {t('chat.session.deleteConfirm', {
          name: sessionLabel(activeSession, t),
        })}
      </ConfirmDialog>
    </section>
  )
}

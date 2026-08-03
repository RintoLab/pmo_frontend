import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { ChatComposer } from '@/components/chat/ChatComposer'
import { ChatMessages } from '@/components/chat/ChatMessages'
import { UiRequestPanel } from '@/components/chat/UiRequestPanel'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { usePiChat } from '@/hooks/PiChatProvider'
import { useT } from '@/i18n/context'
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

function statusDotClass(status: PiConnectionStatus): string {
  switch (status) {
    case 'joined':
      return 'bg-success'
    case 'connecting':
      return 'bg-warning animate-pulse'
    case 'error':
    case 'exited':
      return 'bg-destructive'
    default:
      return 'bg-muted-foreground/50'
  }
}

function sessionLabel(session: StoredPiSession | null | undefined, t: ReturnType<typeof useT>) {
  if (!session) return t('chat.session.untitled')
  const title = session.title.trim()
  return title || t('chat.session.untitled')
}

/** 可嵌入任意布局的聊天主体（无浮层外壳） */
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
  const t = useT()
  const titleId = useId()
  const chat = usePiChat()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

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
  const recentSessions = sessions.slice(0, 8)

  async function onConfirmDelete() {
    if (!activeSessionId) return
    setDeleting(true)
    try {
      await deleteSession(activeSessionId)
      setDeleteOpen(false)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className={cn('flex min-h-0 flex-1 flex-col bg-card', className)}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-left hover:bg-muted"
              >
                <span
                  className={cn('size-2 shrink-0 rounded-full', statusDotClass(status))}
                  aria-hidden
                />
                <span
                  id={titleId}
                  className="truncate font-serif text-[1.05rem] font-semibold text-heading"
                >
                  {sessionLabel(activeSession, t)}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[min(320px,calc(100vw-3rem))]">
              <DropdownMenuLabel>{t('chat.session.switch')}</DropdownMenuLabel>
              {recentSessions.length === 0 ? (
                <div className="px-2.5 py-2 text-[0.85rem] text-muted-foreground">
                  {t('chat.session.emptyShort')}
                </div>
              ) : (
                recentSessions.map((session) => {
                  const active = session.id === activeSessionId
                  return (
                    <DropdownMenuItem
                      key={session.id}
                      onSelect={() => void switchSession(session.id)}
                      className={cn(active && 'bg-primary-soft')}
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 truncate">
                          {sessionLabel(session, t)}
                          {session.dead ? (
                            <span className="text-[0.72rem] font-normal text-muted-foreground">
                              {t('chat.session.dead')}
                            </span>
                          ) : null}
                        </span>
                        {session.preview ? (
                          <span className="truncate text-[0.75rem] font-normal text-muted-foreground">
                            {session.preview}
                          </span>
                        ) : null}
                      </span>
                      {active ? <Check className="size-3.5 text-primary" /> : null}
                    </DropdownMenuItem>
                  )
                })
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void createSession()}>
                <Plus className="size-4" />
                {t('chat.newSession')}
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/sessions" className="no-underline">
                  <Settings2 className="size-4" />
                  {t('chat.session.manage')}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <p className="truncate px-1.5 text-[0.72rem] text-muted-foreground">
            {statusLabel(status, t, errorReason)}
            {busy ? ` · ${t('chat.status.busy')}` : ''}
          </p>
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label={t('chat.newSession')}
          title={t('chat.newSession')}
          onClick={() => void createSession()}
        >
          <Plus className="size-4" />
        </Button>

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
        <ChatMessages items={items} />
      )}

      <UiRequestPanel requests={pendingUi} onAnswer={answer} />

      {showReconnect ? (
        <div className="shrink-0 border-t border-border px-3 py-3">
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              if (errorReason === 'session_expired' || status === 'exited') {
                void createSession()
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
        <ChatComposer disabled={!canCompose} busy={busy} onSend={sendPrompt} />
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

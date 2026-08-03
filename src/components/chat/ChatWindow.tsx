import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { MessageSquare, X } from 'lucide-react'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { Button } from '@/components/ui/button'
import { usePiChat } from '@/hooks/PiChatProvider'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

/**
 * 非首页的快速入口：右下角浮层。
 * 首页用分栏 ChatPanel，这里直接不渲染，避免双份 UI。
 */
export function ChatWindow() {
  const t = useT()
  const { pathname } = useLocation()
  const { panelOpen, setPanelOpen, pendingUi, ensureActiveConnected } = usePiChat()
  const isHome = pathname === '/'

  useEffect(() => {
    if (isHome || !panelOpen) return
    void ensureActiveConnected()
  }, [isHome, panelOpen, ensureActiveConnected])

  if (isHome) return null

  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-40 flex flex-col items-end gap-3">
      {panelOpen ? (
        <div className="pointer-events-auto flex h-[min(70vh,640px)] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border shadow-card">
          <ChatPanel autoConnect={false} onClose={() => setPanelOpen(false)} />
        </div>
      ) : null}

      <Button
        type="button"
        variant="primary"
        size="icon"
        aria-label={panelOpen ? t('chat.collapse') : t('chat.open')}
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen(!panelOpen)}
        className={cn(
          'pointer-events-auto relative size-12 shadow-card',
          pendingUi.length > 0 &&
            !panelOpen &&
            'ring-2 ring-warning ring-offset-2 ring-offset-background',
        )}
      >
        {panelOpen ? <X className="size-5" /> : <MessageSquare className="size-5" />}
        {pendingUi.length > 0 && !panelOpen ? (
          <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-warning text-[0.7rem] font-bold text-[color:var(--bg)]">
            {pendingUi.length}
          </span>
        ) : null}
      </Button>
    </div>
  )
}

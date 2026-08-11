import { useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MessageSquarePlus, X } from 'lucide-react'
import {
  ConversationChatPanel,
  type ConversationChatPanelHandle,
} from '@/components/chat/ConversationChatPanel'
import { Button } from '@/components/ui/button'
import type { ResourceMentionContext } from '@/components/docs/ConversationPanel'
import { useT } from '@/i18n/context'

function mentionContextForPath(pathname: string): ResourceMentionContext {
  if (pathname === '/') return { kind: 'home' }
  const projectMatch = pathname.match(/^\/projects\/([^/]+)$/)
  if (projectMatch) {
    return {
      kind: 'project',
      projectSlug: decodeURIComponent(projectMatch[1]!),
    }
  }
  return { kind: 'global' }
}

function isDocumentWorkspacePath(pathname: string): boolean {
  if (pathname === '/demo/annotations') return true
  if (pathname.startsWith('/documents/')) {
    const rest = pathname.slice('/documents/'.length)
    return rest.length > 0 && !rest.includes('/')
  }
  return false
}

/**
 * 全局话题入口：沿用文档审阅页 StartTopicFab 的浮动操作条。
 * 文档工作区已有自己的「新话题」入口，因此只在那里隐藏。
 */
export function ChatWindow() {
  const t = useT()
  const { pathname } = useLocation()
  const panelRef = useRef<ConversationChatPanelHandle>(null)
  const mentionContext = useMemo(() => mentionContextForPath(pathname), [pathname])
  const [starting, setStarting] = useState(false)
  const [panelOpen, setPanelOpenState] = useState(() => {
    try {
      return sessionStorage.getItem('pmo-conversation-open') === '1'
    } catch {
      return false
    }
  })
  const hidden = isDocumentWorkspacePath(pathname) || pathname === '/conversations'

  function setPanelOpen(open: boolean) {
    setPanelOpenState(open)
    try {
      sessionStorage.setItem('pmo-conversation-open', open ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  async function startTopic() {
    if (starting) return
    setPanelOpen(true)
    setStarting(true)
    try {
      await panelRef.current?.startConversation()
    } finally {
      setStarting(false)
    }
  }

  if (hidden) return null

  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-40 flex flex-col items-end gap-3">
      <div
        className={
          panelOpen
            ? 'pointer-events-auto flex h-[min(70vh,640px)] w-[min(22rem,calc(100vw-2.5rem))] flex-col shadow-card'
            : 'hidden'
        }
      >
        <ConversationChatPanel
          ref={panelRef}
          showFooterNewAction={false}
          mentionContext={mentionContext}
        />
      </div>

      <div
        role="region"
        aria-label={t('conv.new')}
        className="pointer-events-auto flex w-[min(24rem,calc(100vw-2.5rem))] items-center gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2.5 shadow-card backdrop-blur-md transition-colors"
      >
        <button
          type="button"
          aria-label={panelOpen ? t('chat.collapse') : t('chat.open')}
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen(!panelOpen)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate rounded-lg px-1 py-1 text-left text-[0.84rem] text-muted-foreground transition-colors hover:bg-muted hover:text-heading"
        >
          {panelOpen ? <X className="size-3.5 shrink-0" /> : null}
          <span className="truncate">
            {panelOpen ? t('chat.collapse') : t('conv.fab.hint')}
          </span>
        </button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          aria-label={t('conv.new')}
          onClick={() => void startTopic()}
          loading={starting}
          className="shrink-0"
        >
          <MessageSquarePlus className="size-3.5" />
          {t('conv.new')}
        </Button>
      </div>
    </div>
  )
}

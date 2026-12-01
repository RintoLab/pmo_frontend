import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { useLocation } from 'react-router-dom'
import {
  ConversationChatPanel,
  type ConversationChatPanelHandle,
} from '@/components/chat/ConversationChatPanel'
import { ConversationDock } from '@/components/chat/ConversationDock'
import type { ComposerResourceRef, ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'

export type ChatWindowHandle = {
  openWithReference: (resource: ComposerResourceRef, prompt?: string) => Promise<boolean>
}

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
    const segments = pathname.slice('/documents/'.length).split('/').filter(Boolean)
    return segments.length === 1 || (segments.length === 2 && segments[1] === 'review')
  }
  return false
}

/**
 * 全局话题入口。文档工作区复用同一状态栏停靠外壳，但使用文档自己的批注关联数据。
 */
export function ChatWindow({ ref, onOpenChange }: { ref?: Ref<ChatWindowHandle>, onOpenChange?: (open: boolean) => void }) {
  const { pathname } = useLocation()
  const panelRef = useRef<ConversationChatPanelHandle>(null)
  const mentionContext = useMemo(() => mentionContextForPath(pathname), [pathname])
  const [starting, setStarting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [panelOpen, setPanelOpenState] = useState(() => {
    try {
      return sessionStorage.getItem('pmo-conversation-open') === '1'
    } catch {
      return false
    }
  })
  const hidden = isDocumentWorkspacePath(pathname) || pathname === '/conversations'

  useEffect(() => {
    onOpenChange?.(panelOpen && !hidden)
  }, [panelOpen, hidden, onOpenChange])

  function setPanelOpen(open: boolean) {
    if (!open && panelRef.current?.showList() === false) return
    if (open) panelRef.current?.refreshList()
    setPanelOpenState(open)
    try {
      sessionStorage.setItem('pmo-conversation-open', open ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  async function startTopic() {
    if (starting) return
    setStarting(true)
    try {
      const started = await panelRef.current?.startConversation()
      if (started) setPanelOpen(true)
    } finally {
      setStarting(false)
    }
  }

  useImperativeHandle(ref, () => ({
    async openWithReference(resource, prompt) {
      if (hidden) return false
      const started = await panelRef.current?.startConversation(resource, prompt)
      if (!started) return false
      setExpanded(false)
      setPanelOpen(true)
      return true
    },
  }))

  if (hidden) return null

  return (
    <ConversationDock
      open={panelOpen}
      expanded={expanded}
      starting={starting}
      onOpenChange={setPanelOpen}
      onExpandedChange={setExpanded}
      onStart={() => void startTopic()}
    >
      <ConversationChatPanel
        ref={panelRef}
        className="rounded-[4px] bg-background"
        showFooterNewAction={false}
        mentionContext={mentionContext}
        pageResources={mentionContext.kind === 'project' ? [{
          key: `project:${mentionContext.projectSlug}`, type: 'project', id: mentionContext.projectSlug,
          title: mentionContext.projectSlug,
          ref: { type: 'project', slug: mentionContext.projectSlug },
        }] : []}
        expanded={expanded}
        onToggleExpanded={() => setExpanded((value) => !value)}
        onClosePanel={() => setPanelOpen(false)}
      />
    </ConversationDock>
  )
}

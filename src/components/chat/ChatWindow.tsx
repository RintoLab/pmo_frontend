import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { useLocation } from 'react-router-dom'
import {
  ConversationChatPanel,
  type ConversationChatPanelHandle,
} from '@/components/chat/ConversationChatPanel'
import { ConversationDock } from '@/components/chat/ConversationDock'
import type { ComposerResourceRef, ResourceMentionContext } from '@/components/chat/ResourceMentionMenu'
import { openWithDraft, type DraftLinkMatch, type OpenWithDraftRequest, type OpenWithDraftResult } from '@/lib/openWithDraft'

export type ChatWindowHandle = {
  openWithReference: (resource: ComposerResourceRef | undefined, prompt?: string) => Promise<boolean>
  openWithDraft: (request: OpenWithDraftRequest) => Promise<OpenWithDraftResult>
  clearDraftLink: (targetKey: DraftLinkMatch) => void
}

function mentionContextForPath(pathname: string): ResourceMentionContext {
  if (pathname === '/') return { kind: 'home' }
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
  const dockEpoch = useRef(0)
  const dockAvailable = useRef(false)
  useLayoutEffect(() => {
    dockAvailable.current = panelOpen && !hidden
    dockEpoch.current++
    return () => { dockAvailable.current = false }
  }, [pathname, panelOpen, hidden])

  useEffect(() => {
    onOpenChange?.(panelOpen && !hidden)
  }, [panelOpen, hidden, onOpenChange])

  function setPanelOpen(open: boolean) {
    if (!open && panelRef.current?.hideDock() === false) return
    if (!open) dockAvailable.current = false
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
    openWithDraft(request) {
      const epoch = dockEpoch.current
      const available = () => dockAvailable.current && dockEpoch.current === epoch
      return openWithDraft({
        snapshot: () => available() ? panelRef.current?.draftSnapshot() ?? null : null,
        append: (expected, link) => available() && panelRef.current?.appendDraftLink(expected, link) === true,
      }, request)
    },
    clearDraftLink: targetKey => panelRef.current?.clearDraftLink(targetKey),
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
        expanded={expanded}
        onToggleExpanded={() => setExpanded((value) => !value)}
        onClosePanel={() => setPanelOpen(false)}
      />
    </ConversationDock>
  )
}

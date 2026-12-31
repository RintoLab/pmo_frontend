import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, BookOpen, ClipboardList, Files, Layers, MessagesSquare, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import type { ChatWindowHandle } from '@/components/chat/ChatWindow'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { ConversationLauncherContext, ConversationOpenContext } from '@/hooks/ConversationLauncherContext'
import { BusinessDraftChatContext } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { clearWorksetDrafts } from '@/pages/worksets/worksetDraft'
import type { DraftLinkMatch, OpenWithDraftRequest } from '@/lib/openWithDraft'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { GlobalSearchButton } from '@/components/GlobalSearch'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { classifyAppShellPath } from '@/components/layout/appShellLayout'
import { WorkbenchTrail } from '@/components/layout/WorkbenchNavigation'
import { FlashViewport } from '@/components/ui/flash'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { DocReaderSettingsProvider } from '@/hooks/useDocReaderSettings'
import { RequirementCardsProvider } from '@/pages/requirements/RequirementCardsProvider'
import { useI18n } from '@/i18n/context'

const destinations = [
  { to: '/worksets', label: 'worksets.title', icon: Layers },
  { to: '/documents', label: 'nav.documents', icon: Files },
  { to: '/habits', label: 'knowledge.library', icon: BookOpen },
  { to: '/planning', label: 'nav.planning', icon: PanelsTopLeft },
  { to: '/conversations', label: 'nav.sessions', icon: MessagesSquare },
  { to: '/notifications', label: 'nav.notifications', icon: Bell },
  { to: '/settings', label: 'nav.settings', icon: Settings },
] as const

// Match the drawer breakpoint in workbench.css.
const drawerMedia = '(max-width: 640px)'
function subscribeToDrawerMedia(callback: () => void) {
  const media = window.matchMedia(drawerMedia)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}
const isDrawerViewport = () => window.matchMedia(drawerMedia).matches

export function AppShell() {
  const chatRef = useRef<ChatWindowHandle>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const openConversation = useCallback(async (resource: ComposerResourceRef | undefined, prompt?: string) => {
    return await chatRef.current?.openWithReference(resource, prompt) ?? false
  }, [])
  const businessDraftChat = useMemo(() => ({
    openWithDraft: async (request: OpenWithDraftRequest) => await chatRef.current?.openWithDraft(request) ?? 'unavailable' as const,
    clearDraftLink: (targetKey: DraftLinkMatch) => chatRef.current?.clearDraftLink(targetKey),
  }), [])
  const credentialLoss = useDraftBookCredentialLoss()
  useLayoutEffect(() => credentialLoss?.subscribe(() => {
    clearWorksetDrafts()
    businessDraftChat.clearDraftLink(() => true)
  }), [credentialLoss, businessDraftChat])
  const { t } = useI18n()
  const { pathname, search } = useLocation()
  const librarySibling = /^\/(facts|cases)(\/|$)/i.test(pathname)
  const draftBook = pathname.startsWith('/draft-books/')
  const destination = destinations.find(({ to }) => draftBook ? to === '/worksets' : librarySibling ? to === '/habits' : pathname === to || pathname.startsWith(to + '/'))
  const {
    isWorksetList,
    isWorksetDocument,
    isPrototype,
    isPlanning,
    isRequirementList,
    isRequirementDetail,
    isFullBleed,
    isFullHeightMain,
  } = classifyAppShellPath(pathname, search)
  const label = t(isRequirementList || isRequirementDetail ? 'requirements.title' : destination?.label
    ?? (pathname === '/demo/annotations' ? 'demo.ann.crumb' : pathname === '/demo/board' ? 'board.title' : 'nav.home'))
  const narrow = useSyncExternalStore(subscribeToDrawerMedia, isDrawerViewport, () => false)
  const [hasPanel, setHasPanel] = useState(false)
  const [desktopPreference, setDesktopPreference] = useState(true)
  const [drawerPath, setDrawerPath] = useState<string | null>(null)
  const desktopOpen = hasPanel && desktopPreference
  const mobileOpen = hasPanel && narrow && drawerPath === pathname
  const panelOpen = narrow ? mobileOpen : desktopOpen
  const toggleLabel = t(panelOpen ? 'nav.context.hide' : 'nav.context.show')
  const PanelIcon = panelOpen ? PanelLeftClose : PanelLeftOpen
  const panelToggle = useRef<HTMLButtonElement>(null)
  const topbar = useRef<HTMLElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<HTMLDivElement | null>(null)
  const [trail, setTrail] = useState<HTMLDivElement | null>(null)
  const [chatActions, setChatActions] = useState<HTMLDivElement | null>(null)
  const [statusEnd, setStatusEnd] = useState<HTMLDivElement | null>(null)

  const showMobilePanel = useCallback(() => {
    if (narrow) setDrawerPath(pathname)
  }, [narrow, pathname])

  const showPanel = useCallback(() => {
    if (narrow) showMobilePanel()
    else setDesktopPreference(true)
  }, [narrow, showMobilePanel])

  const dismissMobilePanel = useCallback(() => {
    if (!mobileOpen) return
    setDrawerPath(null)
    const active = document.activeElement
    if (active === document.body || contextPanel.current?.contains(active)) {
      panelToggle.current?.focus({ preventScroll: true })
    }
  }, [mobileOpen])

  // A return to the old route (or a resize back to mobile) must not reopen a drawer.
  useLayoutEffect(() => {
    if (!mobileOpen) setDrawerPath(null)
  }, [mobileOpen])

  useLayoutEffect(() => {
    if (mobileOpen) contextPanel.current?.focus({ preventScroll: true })
  }, [mobileOpen])

  useEffect(() => {
    if (!mobileOpen) return
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      const target = event.target
      if (!(target instanceof Node) || (target !== document.body &&
        !contextPanel.current?.contains(target) && !topbar.current?.contains(target))) return
      event.preventDefault()
      setDrawerPath(null)
      panelToggle.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [mobileOpen])

  return (
    <DocReaderSettingsProvider>
      <ConversationLauncherContext value={openConversation}>
        <BusinessDraftChatContext value={businessDraftChat}>
        <ConversationOpenContext value={chatOpen}>
          <RequirementCardsProvider>
            <WorkbenchContext value={{
              panel, setHasPanel, panelOpen, desktopPanelOpen: desktopOpen, mobilePanelOpen: mobileOpen,
              focusPanelToggle: () => panelToggle.current?.focus({ preventScroll: true }),
              status, trail, chatActions, statusEnd, showPanel, showMobilePanel, dismissMobilePanel,
            }}>
              <div className="workbench flex h-dvh flex-col overflow-hidden bg-background text-[13px]">
                <div className="flex min-h-0 flex-1">
                  <aside className="workbench-activity z-25 flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-muted">
                    <Link to="/" title={t('nav.workspace')} aria-label={`Rinto PMO · ${t('nav.workspace')}`}
                      onClick={dismissMobilePanel}
                      className="workbench-topbar flex shrink-0 items-center justify-center border-b border-border font-serif text-base font-bold tracking-wide text-primary no-underline hover:bg-muted-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                      PMO
                    </Link>
                    <nav aria-label={t('nav.main')} className="flex flex-col pb-1">
                      <NavLink to="/" end title={t('requirements.title')} className={cn('workbench-activity-item', isRequirementDetail && 'is-current')}>
                        <ClipboardList aria-hidden />
                        <span className="max-w-full truncate text-[10px]">{t('requirements.title')}</span>
                      </NavLink>
                      {destinations.map(({ to, label, icon: Icon }) => (
                        <NavLink key={to} to={to} title={t(label)} aria-label={t(label)} className={cn('workbench-activity-item', ((librarySibling && to === '/habits') || (draftBook && to === '/worksets')) && 'is-current')}>
                          <Icon aria-hidden />
                          <span>{t(label)}</span>
                        </NavLink>
                      ))}
                    </nav>
                  </aside>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <header ref={topbar} className="workbench-topbar flex shrink-0 items-center gap-0.5 bg-muted pr-2 pl-0.5 shadow-[inset_0_-1px_0_var(--border)]">
                      {hasPanel && <button ref={panelToggle} type="button" className="workbench-icon workbench-panel-toggle shrink-0"
                        aria-expanded={panelOpen} aria-controls="workbench-context" title={toggleLabel} aria-label={toggleLabel}
                        onClick={() => {
                          if (!narrow) setDesktopPreference(!desktopOpen)
                          else if (mobileOpen) dismissMobilePanel()
                          else showMobilePanel()
                        }}><PanelIcon aria-hidden /></button>}
                      <div className={cn('min-w-0 flex-1', !hasPanel && 'pl-1.5')}>
                        <div ref={setTrail} className="workbench-location-slot" data-prototype-trail={isPrototype || undefined} />
                        <div className="workbench-location-fallback"><WorkbenchTrail current={label} /></div>
                      </div>
                    </header>
                    <div className="relative flex min-h-0 min-w-0 flex-1">
                      {mobileOpen && <div aria-hidden className="absolute inset-0 z-19 bg-black/30" onClick={dismissMobilePanel} />}
                      <aside ref={contextPanel} id="workbench-context" aria-label={t('nav.context')} tabIndex={-1}
                        className={cn('workbench-context min-h-0 shrink-0 overflow-y-auto border-r border-border bg-card focus:outline-none',
                          !panelOpen && 'hidden')}>
                        <div ref={setPanel} />
                      </aside>
                      <main inert={mobileOpen} className={cn('min-h-0 min-w-0 flex-1', isFullHeightMain ? 'flex flex-col overflow-hidden' : 'overflow-y-auto')}>
                        {isFullBleed || isWorksetList ? <Outlet /> : (
                          <div className={isWorksetDocument
                            ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
                            : isPrototype
                              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-auto'
                              : cn('min-w-0 px-3 pt-4 sm:px-4', isPlanning ? 'flex h-full min-h-0 flex-col pb-4' : 'pb-12')}>
                            <Outlet />
                          </div>
                        )}
                      </main>
                    </div>
                  </div>
                </div>
                <footer className="workbench-status flex shrink-0 items-center gap-2 pl-2">
                  <FlashViewport />
                  <div ref={setStatus} className="hidden shrink-0 font-mono min-[641px]:block" />
                  <div className="workbench-status-tools ml-auto flex shrink-0 items-center">
                    <GlobalSearchButton />
                    <div ref={setChatActions} className="flex h-full items-center" />
                    <LanguageSwitcher />
                    <ThemeSwitcher />
                    <div ref={setStatusEnd} className="flex h-full items-center empty:hidden" />
                  </div>
                </footer>
                <ChatWindow ref={chatRef} onOpenChange={setChatOpen} />
              </div>
            </WorkbenchContext>
          </RequirementCardsProvider>
        </ConversationOpenContext>
        </BusinessDraftChatContext>
      </ConversationLauncherContext>
    </DocReaderSettingsProvider>
  )
}

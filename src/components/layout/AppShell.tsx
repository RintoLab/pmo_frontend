import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, BookOpen, CalendarDays, Files, Filter, Layers, MessagesSquare, PanelLeft, PanelLeftClose, PanelsTopLeft, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import type { ChatWindowHandle } from '@/components/chat/ChatWindow'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { ConversationLauncherContext, ConversationOpenContext } from '@/hooks/ConversationLauncherContext'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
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
  { to: '/calendar', label: 'nav.calendar', icon: CalendarDays },
  { to: '/conversations', label: 'nav.sessions', icon: MessagesSquare },
  { to: '/notifications', label: 'nav.notifications', icon: Bell },
] as const

function isDocumentWorkspacePath(pathname: string): boolean {
  if (pathname === '/demo/annotations') return true
  if (!pathname.startsWith('/documents/')) return false
  const segments = pathname.slice('/documents/'.length).split('/').filter(Boolean)
  return segments.length === 1 || (segments.length === 2 && segments[1] === 'review')
}

export function AppShell() {
  const chatRef = useRef<ChatWindowHandle>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const openConversation = useCallback(async (resource: ComposerResourceRef, prompt?: string) => {
    return await chatRef.current?.openWithReference(resource, prompt) ?? false
  }, [])
  const { t } = useI18n()
  const { pathname } = useLocation()
  const librarySibling = /^\/(skills|facts)(\/|$)/i.test(pathname)
  const draftBook = pathname.startsWith('/draft-books/')
  const destination = destinations.find(({ to }) => draftBook ? to === '/worksets' : librarySibling ? to === '/habits' : pathname === to || pathname.startsWith(to + '/'))
  const isSettings = pathname.startsWith('/settings')
  const isWorksetList = pathname === '/worksets' || pathname === '/worksets/'
  const isPlanning = pathname === '/planning'
  const isRequirementList = pathname === '/'
  const isRequirementDetail = /^\/requirements\/[^/]+\/?$/.test(pathname)
  const isFullBleed = isRequirementList || isRequirementDetail || isDocumentWorkspacePath(pathname) || pathname === '/conversations'
  const label = t(isSettings ? 'nav.settings' : destination?.label
    ?? (pathname === '/demo/annotations' ? 'demo.ann.crumb' : pathname === '/demo/board' ? 'board.title' : 'nav.home'))
  const [desktopPanel, setDesktopPanel] = useState<boolean | null>(null)
  const hasRouteMenu = isRequirementList || isRequirementDetail || destination?.to === '/habits' || isSettings || isPlanning || pathname === '/documents' || destination?.to === '/worksets'
  const desktopOpen = hasRouteMenu && desktopPanel !== false
  const panelLabel = isRequirementList ? t('requirements.workbench.browser') : isRequirementDetail ? t('requirements.meta.title') : label
  const [mobilePanelPath, setMobilePanelPath] = useState<string | null>(null)
  const mobileOpen = mobilePanelPath === pathname
  const mobileToggle = useRef<HTMLButtonElement>(null)
  const desktopToggle = useRef<HTMLButtonElement>(null)
  const panelHeading = useRef<HTMLHeadingElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<HTMLDivElement | null>(null)
  const [trail, setTrail] = useState<HTMLDivElement | null>(null)
  const [chatActions, setChatActions] = useState<HTMLDivElement | null>(null)
  const [statusEnd, setStatusEnd] = useState<HTMLDivElement | null>(null)

  const dismissMobilePanel = useCallback(() => {
    if (mobilePanelPath === null || !window.matchMedia('(max-width: 640px)').matches) return
    setMobilePanelPath(null)
    const toggle = mobileToggle.current
    // Let the selected control finish its native activation before returning focus.
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (toggle?.isConnected && toggle.getAttribute('aria-expanded') === 'false' &&
          (active === document.body || contextPanel.current?.contains(active))) {
        toggle.focus()
      }
    })
  }, [mobilePanelPath])

  function toggleDesktopPanel() {
    setDesktopPanel(!desktopOpen)
    desktopToggle.current?.focus()
  }

  useEffect(() => {
    setMobilePanelPath(null)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    panelHeading.current?.focus()
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!(event.target instanceof Node) || !contextPanel.current?.contains(event.target)) return
      if (!window.matchMedia('(max-width: 640px)').matches) return
      dismissMobilePanel()
      event.preventDefault()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [mobileOpen, dismissMobilePanel])

  useEffect(() => {
    if (desktopPanel && document.activeElement === desktopToggle.current) panelHeading.current?.focus()
  }, [desktopPanel])

  return (
    <DocReaderSettingsProvider>
      <ConversationLauncherContext value={openConversation}>
        <ConversationOpenContext value={chatOpen}>
          <RequirementCardsProvider>
            <WorkbenchContext value={{
              panel, desktopPanelOpen: desktopOpen, mobilePanelOpen: mobileOpen, status, trail, chatActions, statusEnd, dismissMobilePanel,
            }}>
              <div className="workbench flex h-dvh flex-col overflow-hidden bg-background text-[13px]">
                <div className="flex min-h-0 flex-1">
                  <aside className="workbench-activity z-25 flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-muted">
                    <NavLink to="/" aria-label={t('nav.home')} title={t('nav.home')} className="workbench-activity-item workbench-topbar min-h-0 shrink-0 flex-row gap-1 border-b border-border">
                      <span className="rounded-[4px] border border-input bg-card p-1 font-mono text-[10px] font-semibold text-heading">PM</span>
                      <span>{t('nav.home')}</span>
                    </NavLink>
                    <nav aria-label={t('nav.main')} className="flex flex-col py-1">
                      {destinations.map(({ to, label, icon: Icon }) => (
                        <NavLink key={to} to={to} title={t(label)} aria-label={t(label)} className={cn('workbench-activity-item', ((librarySibling && to === '/habits') || (draftBook && to === '/worksets')) && 'is-current')}>
                          <Icon aria-hidden />
                          <span>{t(label)}</span>
                        </NavLink>
                      ))}
                    </nav>
                    <div className="mt-auto py-1">
                      <NavLink to="/settings" title={t('nav.settings')} className="workbench-activity-item">
                        <Settings aria-hidden />
                        <span>{t('nav.settings')}</span>
                      </NavLink>
                    </div>
                  </aside>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <header className="workbench-topbar flex shrink-0 items-center gap-1 border-b border-border bg-muted px-2">
                      <div className="min-w-0 flex-1">
                        <div ref={setTrail} className="workbench-location-slot" />
                        <div className="workbench-location-fallback"><WorkbenchTrail current={label} /></div>
                      </div>
                      {hasRouteMenu && <div className="flex shrink-0">
                        <button ref={desktopToggle} type="button" className="workbench-icon max-[640px]:hidden" aria-expanded={desktopOpen}
                          title={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')} aria-label={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')}
                          aria-controls="workbench-context" onClick={toggleDesktopPanel}><PanelLeft aria-hidden /></button>
                        <button ref={mobileToggle} type="button" className="workbench-icon min-[641px]:hidden" aria-expanded={mobileOpen}
                          title={t(isRequirementList ? 'requirements.list.filters' : isWorksetList ? 'nav.filters' : 'nav.context')} aria-label={t(isRequirementList ? 'requirements.list.filters' : isWorksetList ? 'nav.filters' : 'nav.context')}
                          aria-controls="workbench-context" onClick={() => mobileOpen ? dismissMobilePanel() : setMobilePanelPath(pathname)}>
                          {isWorksetList || isRequirementList ? <Filter aria-hidden /> : <PanelLeft aria-hidden />}
                        </button>
                      </div>}
                    </header>
                    <div className="relative flex min-h-0 min-w-0 flex-1">
                      {mobileOpen && <div aria-hidden className="absolute inset-0 z-19 bg-black/30 min-[641px]:hidden" onClick={dismissMobilePanel} />}
                      <aside ref={contextPanel} id="workbench-context" aria-label={t('nav.context')}
                        className={cn('workbench-context min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-card',
                          mobileOpen ? 'flex' : 'hidden', desktopOpen ? 'min-[641px]:flex' : 'min-[641px]:hidden',
                        )}>
                        <div className="flex min-h-9 shrink-0 items-center justify-between gap-1 border-b border-border px-3">
                          <h2 ref={panelHeading} tabIndex={-1} className="truncate font-sans text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{panelLabel}</h2>
                          <button type="button" className="workbench-icon shrink-0" title={t('nav.context.hide')} aria-label={t('nav.context.hide')}
                            onClick={() => {
                              if (window.matchMedia('(max-width: 640px)').matches) dismissMobilePanel()
                              else toggleDesktopPanel()
                            }}><PanelLeftClose aria-hidden /></button>
                        </div>
                        <div ref={setPanel} />
                      </aside>
                      <main className={cn('min-h-0 min-w-0 flex-1', isFullBleed ? 'flex flex-col overflow-hidden' : 'overflow-y-auto')}>
                        {isFullBleed || isWorksetList ? <Outlet /> : (
                          <div className={cn('min-w-0 px-3 pt-4 sm:px-4', isPlanning ? 'flex h-full min-h-0 flex-col pb-4' : 'pb-12')}>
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
      </ConversationLauncherContext>
    </DocReaderSettingsProvider>
  )
}

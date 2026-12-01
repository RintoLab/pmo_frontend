import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CalendarDays, Files, Filter, Home, Layers, MessagesSquare, PanelLeft, PanelLeftClose, PanelsTopLeft, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import type { ChatWindowHandle } from '@/components/chat/ChatWindow'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { ConversationLauncherContext, ConversationOpenContext } from '@/hooks/ConversationLauncherContext'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { ProjectsMenu } from '@/components/layout/ProjectsMenu'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { SettingsMenu } from '@/components/SettingsMenu'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { DocReaderSettingsProvider } from '@/hooks/useDocReaderSettings'
import { RequirementCardsProvider } from '@/pages/requirements/RequirementCardsProvider'
import { useI18n } from '@/i18n/context'
import { useAsync } from '@/hooks/useAsync'
import { listProjects } from '@/api/projects'

const destinations = [
  { to: '/worksets', label: 'worksets.title', icon: Layers },
  { to: '/documents', label: 'nav.documents', icon: Files },
  { to: '/planning', label: 'nav.planning', icon: PanelsTopLeft },
  { to: '/calendar', label: 'nav.calendar', icon: CalendarDays },
  { to: '/conversations', label: 'nav.sessions', icon: MessagesSquare },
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
  const destination = destinations.find(({ to }) => pathname === to || pathname.startsWith(to + '/'))
  const isProject = pathname.startsWith('/projects/')
  const isSettings = pathname.startsWith('/settings')
  const label = t(destination?.label ?? (isProject ? 'nav.projects' : isSettings ? 'nav.settings'
    : pathname === '/demo/annotations' ? 'demo.ann.crumb' : pathname === '/demo/board' ? 'board.title' : 'nav.home'))
  const SectionIcon = destination?.icon ?? (isProject ? Files : isSettings ? Settings : Home)
  const isWorksetList = pathname === '/worksets' || pathname === '/worksets/'
  const isPlanning = pathname === '/planning'
  const isFullBleed = pathname === '/' || isDocumentWorkspacePath(pathname) || pathname === '/conversations'
  const projectsQuery = useAsync(async (signal) => (await listProjects(signal)).data, [])
  const [desktopPanel, setDesktopPanel] = useState<boolean | null>(null)
  const desktopOpen = desktopPanel ?? !isFullBleed
  const [mobilePanelPath, setMobilePanelPath] = useState<string | null>(null)
  const mobileOpen = mobilePanelPath === pathname
  const mobileToggle = useRef<HTMLButtonElement>(null)
  const desktopToggle = useRef<HTMLButtonElement>(null)
  const panelHeading = useRef<HTMLHeadingElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<HTMLDivElement | null>(null)
  const [chatActions, setChatActions] = useState<HTMLDivElement | null>(null)

  const dismissMobilePanel = useCallback(() => {
    if (mobilePanelPath === null || !window.matchMedia('(max-width: 640px)').matches) return
    setMobilePanelPath(null)
    mobileToggle.current?.focus()
  }, [mobilePanelPath])

  useEffect(() => {
    if (!mobileOpen) return
    panelHeading.current?.focus()
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!window.matchMedia('(max-width: 640px)').matches) return
      if (!(event.target instanceof Node) || !contextPanel.current?.contains(event.target)) return
      event.preventDefault()
      dismissMobilePanel()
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
            <WorkbenchContext value={{ panel, status, chatActions, dismissMobilePanel }}>
              <div className="workbench flex h-dvh flex-col overflow-hidden bg-background text-[13px]">
                <div className="relative flex min-h-0 flex-1">
                  <aside className="workbench-activity z-25 flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-muted">
                    <NavLink to="/" aria-label={t('nav.home')} title={t('nav.home')} className="workbench-activity-item shrink-0 border-b border-border">
                      <span className="rounded-[4px] border border-input bg-card p-1 font-mono text-[10px] font-semibold text-heading">PM</span>
                    </NavLink>
                    <nav aria-label={t('nav.main')} className="flex flex-col py-1">
                      <ProjectsMenu projectsQuery={projectsQuery} />
                      {destinations.map(({ to, label, icon: Icon }) => (
                        <NavLink key={to} to={to} title={t(label)} aria-label={t(label)} className="workbench-activity-item">
                          <Icon aria-hidden />
                        </NavLink>
                      ))}
                    </nav>
                    <div className="mt-auto hidden flex-col py-1 min-[641px]:flex">
                      <ThemeSwitcher variant="activity" />
                      <SettingsMenu variant="activity" />
                    </div>
                  </aside>
                  {mobileOpen && <div aria-hidden className="absolute inset-0 z-19 bg-black/30 min-[641px]:hidden" onClick={dismissMobilePanel} />}
                  <aside ref={contextPanel} id="workbench-context" aria-label={t('nav.context')}
                    className={cn('workbench-context min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-card',
                      mobileOpen ? 'flex' : 'hidden', desktopOpen ? 'min-[641px]:flex' : 'min-[641px]:hidden',
                    )}>
                    <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
                      <h2 ref={panelHeading} tabIndex={-1} className="truncate font-sans text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{label}</h2>
                      <button type="button" className="workbench-icon" title={t('nav.context.hide')} aria-label={t('nav.context.hide')}
                        onClick={() => {
                          if (window.matchMedia('(max-width: 640px)').matches) dismissMobilePanel()
                          else { setDesktopPanel(false); desktopToggle.current?.focus() }
                        }}><PanelLeftClose aria-hidden /></button>
                    </div>
                    <div className="p-2.5"><ProjectsMenu variant="context" projectsQuery={projectsQuery} /></div>
                    <div ref={setPanel} />
                  </aside>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="workbench-tabs flex h-9 shrink-0 items-center justify-between border-b border-border bg-muted">
                      <div className="flex h-full min-w-0 items-center gap-2 border-t border-r-1 border-t-ring border-r-border bg-background px-3" aria-current="page">
                        <SectionIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
                        <span className="truncate font-semibold text-heading">{label}</span>
                        <code className="hidden truncate text-[11px] text-muted-foreground min-[641px]:block">{pathname.split('/')[1] || '/'}</code>
                      </div>
                      <div className="flex shrink-0 px-1">
                        <button ref={desktopToggle} type="button" className="workbench-icon max-[640px]:hidden" aria-expanded={desktopOpen}
                          title={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')} aria-label={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')}
                          aria-controls="workbench-context" onClick={() => setDesktopPanel(!desktopOpen)}><PanelLeft aria-hidden /></button>
                        <button ref={mobileToggle} type="button" className="workbench-icon min-[641px]:hidden" aria-expanded={mobileOpen}
                          title={t(isWorksetList ? 'nav.filters' : 'nav.context')} aria-label={t(isWorksetList ? 'nav.filters' : 'nav.context')}
                          aria-controls="workbench-context" onClick={() => mobileOpen ? dismissMobilePanel() : setMobilePanelPath(pathname)}>
                          {isWorksetList ? <Filter aria-hidden /> : <PanelLeft aria-hidden />}
                        </button>
                      </div>
                    </div>
                    <main className={cn('min-h-0 min-w-0 flex-1', isFullBleed ? 'flex flex-col overflow-hidden' : 'overflow-y-auto')}>
                      {isFullBleed || isWorksetList ? <Outlet /> : (
                        <div className={cn('min-w-0 px-3 pt-4 sm:px-4', isPlanning ? 'flex h-full min-h-0 flex-col pb-4' : 'pb-12')}>
                          <Outlet />
                        </div>
                      )}
                    </main>
                  </div>
                </div>
                <footer className="workbench-status flex shrink-0 items-center gap-2 pl-2">
                  <span className="shrink-0 font-mono uppercase max-[360px]:hidden">Rinto PMO</span>
                  <span aria-hidden className="max-[360px]:hidden">/</span>
                  <span className="min-w-0 truncate">{label}</span>
                  <div ref={setStatus} className="mr-auto hidden shrink-0 font-mono min-[641px]:block" />
                  <div className="ml-auto flex h-full shrink-0 items-center">
                    <div ref={setChatActions} className="flex h-full items-center" />
                    <LanguageSwitcher />
                    <ThemeSwitcher />
                    <SettingsMenu />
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

import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { BookOpen, CalendarDays, Files, Filter, FolderKanban, Layers, MessagesSquare, PanelLeft, PanelLeftClose, PanelsTopLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import type { ChatWindowHandle } from '@/components/chat/ChatWindow'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { ConversationLauncherContext, ConversationOpenContext } from '@/hooks/ConversationLauncherContext'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { ProjectsMenu } from '@/components/layout/ProjectsMenu'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchShortPath, WorkbenchTrail } from '@/components/layout/WorkbenchNavigation'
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
  { to: '/habits', label: 'knowledge.habits', icon: BookOpen },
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
  const { pathname, key: locationKey } = useLocation()
  const skillsRoute = pathname === '/skills' || pathname.startsWith('/skills/')
  const destination = skillsRoute ? destinations.find(({ to }) => to === '/habits') : destinations.find(({ to }) => pathname === to || pathname.startsWith(to + '/'))
  const isProject = pathname.startsWith('/projects/')
  const isSettings = pathname.startsWith('/settings')
  const isWorksetList = pathname === '/worksets' || pathname === '/worksets/'
  const isPlanning = pathname === '/planning'
  const isFullBleed = pathname === '/' || isDocumentWorkspacePath(pathname) || pathname === '/conversations'
  const projectsQuery = useAsync(async (signal) => (await listProjects(signal)).data, [])
  const [projectPickerKey, setProjectPickerKey] = useState<string | null>(null)
  const projectPicker = projectPickerKey === locationKey
  const label = t(projectPicker || isProject ? 'nav.projects' : isSettings ? 'nav.settings' : destination?.label
    ?? (pathname === '/demo/annotations' ? 'demo.ann.crumb' : pathname === '/demo/board' ? 'board.title' : 'nav.home'))
  const [desktopPanel, setDesktopPanel] = useState<boolean | null>(null)
  const hasRouteMenu = destination?.to === '/habits' || isProject || isSettings || isPlanning || pathname === '/documents' || destination?.to === '/worksets'
  const showPanelToggle = hasRouteMenu || projectPicker
  const desktopOpen = projectPicker || (hasRouteMenu && desktopPanel !== false)
  const [mobilePanelPath, setMobilePanelPath] = useState<string | null>(null)
  const mobileOpen = mobilePanelPath === pathname
  const mobileToggle = useRef<HTMLButtonElement>(null)
  const desktopToggle = useRef<HTMLButtonElement>(null)
  const projectsTrigger = useRef<HTMLButtonElement>(null)
  const panelHeading = useRef<HTMLHeadingElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<HTMLDivElement | null>(null)
  const [title, setTitle] = useState<HTMLDivElement | null>(null)
  const [trail, setTrail] = useState<HTMLDivElement | null>(null)
  const [chatActions, setChatActions] = useState<HTMLDivElement | null>(null)

  const dismissMobilePanel = useCallback(() => {
    if (mobilePanelPath === null || !window.matchMedia('(max-width: 640px)').matches) return
    setMobilePanelPath(null)
    setProjectPickerKey(null)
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

  function openProjectPicker() {
    setProjectPickerKey(locationKey)
    if (window.matchMedia('(max-width: 640px)').matches) setMobilePanelPath(pathname)
    void projectsQuery.reload()
  }

  function toggleDesktopPanel() {
    if (desktopOpen) setProjectPickerKey(null)
    setDesktopPanel(!desktopOpen)
    desktopToggle.current?.focus()
  }

  useEffect(() => {
    setProjectPickerKey(null)
  }, [locationKey])

  useEffect(() => {
    setMobilePanelPath(null)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen && !projectPicker) return
    panelHeading.current?.focus()
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!(event.target instanceof Node) || !contextPanel.current?.contains(event.target)) return
      if (window.matchMedia('(max-width: 640px)').matches) dismissMobilePanel()
      else if (projectPicker) {
        setProjectPickerKey(null)
        projectsTrigger.current?.focus()
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [mobileOpen, projectPicker, dismissMobilePanel])

  useEffect(() => {
    if (desktopPanel && document.activeElement === desktopToggle.current) panelHeading.current?.focus()
  }, [desktopPanel])

  return (
    <DocReaderSettingsProvider>
      <ConversationLauncherContext value={openConversation}>
        <ConversationOpenContext value={chatOpen}>
          <RequirementCardsProvider>
            <WorkbenchContext value={{ panel, status, title, trail, chatActions, dismissMobilePanel, openProjectPicker }}>
              <div className="workbench flex h-dvh flex-col overflow-hidden bg-background text-[13px]">
                <div className="flex min-h-0 flex-1">
                  <aside className="workbench-activity z-25 flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-muted">
                    <NavLink to="/" aria-label={t('nav.home')} title={t('nav.home')} className="workbench-activity-item workbench-topbar min-h-0 shrink-0 border-b border-border">
                      <span className="rounded-[4px] border border-input bg-card p-1 font-mono text-[10px] font-semibold text-heading">PM</span>
                    </NavLink>
                    <nav aria-label={t('nav.main')} className="flex flex-col py-1">
                      <button ref={projectsTrigger} type="button" aria-label={t('nav.projects')} title={t('nav.projects')}
                        aria-expanded={projectPicker} aria-controls="workbench-context"
                        className={cn('workbench-activity-item', (projectPicker || isProject) && 'is-current')}
                        onClick={openProjectPicker}><FolderKanban aria-hidden /></button>
                      {destinations.map(({ to, label, icon: Icon }) => (
                        <NavLink key={to} to={to} title={t(label)} aria-label={t(label)} className={cn('workbench-activity-item', skillsRoute && to === '/habits' && 'is-current')}>
                          <Icon aria-hidden />
                        </NavLink>
                      ))}
                    </nav>
                    <div className="mt-auto hidden flex-col py-1 min-[641px]:flex"><SettingsMenu variant="activity" /></div>
                  </aside>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="workbench-topbar flex shrink-0 items-center justify-between border-b border-border bg-muted px-2">
                      <div className="min-w-0">
                        <div ref={setTitle} className={cn('workbench-location-slot min-w-0', projectPicker && 'hidden')} />
                        <div className="workbench-location-fallback min-w-0"><WorkbenchShortPath label={label} /></div>
                      </div>
                      {showPanelToggle && <div className="flex shrink-0">
                        <button ref={desktopToggle} type="button" className="workbench-icon max-[640px]:hidden" aria-expanded={desktopOpen}
                          title={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')} aria-label={t(desktopOpen ? 'nav.context.hide' : 'nav.context.show')}
                          aria-controls="workbench-context" onClick={toggleDesktopPanel}><PanelLeft aria-hidden /></button>
                        <button ref={mobileToggle} type="button" className="workbench-icon min-[641px]:hidden" aria-expanded={mobileOpen}
                          title={t(isWorksetList && !projectPicker ? 'nav.filters' : 'nav.context')} aria-label={t(isWorksetList && !projectPicker ? 'nav.filters' : 'nav.context')}
                          aria-controls="workbench-context" onClick={() => mobileOpen ? dismissMobilePanel() : setMobilePanelPath(pathname)}>
                          {isWorksetList && !projectPicker ? <Filter aria-hidden /> : <PanelLeft aria-hidden />}
                        </button>
                      </div>}
                    </div>
                    <div className="relative flex min-h-0 min-w-0 flex-1">
                      {mobileOpen && <div aria-hidden className="absolute inset-0 z-19 bg-black/30 min-[641px]:hidden" onClick={dismissMobilePanel} />}
                      <aside ref={contextPanel} id="workbench-context" aria-label={t('nav.context')}
                        className={cn('workbench-context min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border bg-card',
                          mobileOpen ? 'flex' : 'hidden', desktopOpen ? 'min-[641px]:flex' : 'min-[641px]:hidden',
                        )}>
                        <div className="flex min-h-9 shrink-0 items-center justify-between gap-1 border-b border-border px-3">
                          <h2 ref={panelHeading} tabIndex={-1} className="truncate font-sans text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{label}</h2>
                          <button type="button" className="workbench-icon shrink-0" title={t('nav.context.hide')} aria-label={t('nav.context.hide')}
                            onClick={() => {
                              if (window.matchMedia('(max-width: 640px)').matches) dismissMobilePanel()
                              else toggleDesktopPanel()
                            }}><PanelLeftClose aria-hidden /></button>
                        </div>
                        {projectPicker && <ProjectsMenu projectsQuery={projectsQuery} onChoose={() => {
                          setProjectPickerKey(null)
                          setDesktopPanel(true)
                          dismissMobilePanel()
                          if (!window.matchMedia('(max-width: 640px)').matches) panelHeading.current?.focus()
                        }} />}
                        <div ref={setPanel} hidden={projectPicker} />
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
                  <div ref={setTrail} className={cn('workbench-location-slot min-w-0', projectPicker && 'hidden')} />
                  <div className="workbench-location-fallback min-w-0"><WorkbenchTrail current={label} /></div>
                  <div ref={setStatus} className={cn('hidden shrink-0 font-mono', !projectPicker && 'min-[641px]:block')} />
                  <div className="workbench-status-tools ml-auto flex shrink-0 items-center">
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

import { useCallback, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CalendarDays, Files, Layers, MessagesSquare, PanelsTopLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import type { ChatWindowHandle } from '@/components/chat/ChatWindow'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { ConversationLauncherContext, ConversationOpenContext } from '@/hooks/ConversationLauncherContext'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { ProjectsMenu } from '@/components/layout/ProjectsMenu'
import { SettingsMenu } from '@/components/SettingsMenu'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { DocReaderSettingsProvider } from '@/hooks/useDocReaderSettings'
import { RequirementCardsProvider } from '@/pages/requirements/RequirementCardsProvider'
import { useI18n } from '@/i18n/context'

const destinations = [
  { to: '/worksets', label: 'worksets.title', icon: Layers },
  { to: '/documents', label: 'nav.documents', icon: Files },
  { to: '/planning', label: 'nav.planning', icon: PanelsTopLeft },
  { to: '/calendar', label: 'nav.calendar', icon: CalendarDays },
  { to: '/conversations', label: 'nav.sessions', icon: MessagesSquare },
] as const

function sectionLabel(pathname: string) {
  if (pathname.startsWith('/projects/')) return 'nav.projects'
  if (pathname.startsWith('/settings')) return 'nav.settings'
  if (pathname === '/demo/annotations') return 'demo.ann.crumb'
  if (pathname === '/demo/board') return 'board.title'
  return destinations.find(({ to }) => pathname === to || pathname.startsWith(to + '/'))?.label ?? 'nav.home'
}

function isDocumentWorkspacePath(pathname: string): boolean {
  // 文档正文与独立审阅页都需要内部面板占满剩余视口，故 full-bleed。
  if (pathname === '/demo/annotations') return true
  if (pathname.startsWith('/documents/')) {
    const segments = pathname.slice('/documents/'.length).split('/').filter(Boolean)
    return segments.length === 1 || (segments.length === 2 && segments[1] === 'review')
  }
  return false
}

export function AppShell() {
  const chatRef = useRef<ChatWindowHandle>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const openConversation = useCallback(async (resource: ComposerResourceRef, prompt?: string) => {
    return await chatRef.current?.openWithReference(resource, prompt) ?? false
  }, [])
  const { t } = useI18n()
  const { pathname } = useLocation()
  // 首页、文档工作区与全局话题页占满剩余视口；其他页保持原内容宽
  const isHome = pathname === '/'
  const isDocWorkspace = isDocumentWorkspacePath(pathname)
  const isGlobalTopics = pathname === '/conversations'
  const isPlanning = pathname === '/planning'
  const isFullBleed = isHome || isDocWorkspace || isGlobalTopics

  // Provider 挂在壳层：全局主题切换时能立刻取消文档副主题覆盖（不必在文档页）
  return (
    <DocReaderSettingsProvider>
      <ConversationLauncherContext value={openConversation}>
      <ConversationOpenContext value={chatOpen}>
      <RequirementCardsProvider>
      <div className="flex h-svh flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-14 shrink-0 flex-col overflow-y-auto border-r border-border bg-card md:w-48">
            <NavLink to="/" aria-label={t('nav.home')} title={t('nav.home')}
              className="flex h-16 shrink-0 items-center justify-center gap-2 border-b border-border font-semibold text-heading no-underline hover:no-underline md:justify-start md:px-4">
              <span className="rounded-md bg-primary-soft px-1.5 py-1 font-serif text-sm text-primary">PMO</span>
              <span className="hidden md:inline">Rinto</span>
            </NavLink>
            <nav aria-label={t('nav.main')} className="flex flex-col gap-1 p-1.5 md:p-2">
              <ProjectsMenu />
              {destinations.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={to} title={t(label)} aria-label={t(label)}
                  className={({ isActive }) => cn(
                    'flex min-h-10 items-center justify-center gap-2.5 rounded-md px-2 text-sm font-semibold text-muted-foreground no-underline hover:bg-muted hover:text-heading hover:no-underline md:justify-start',
                    isActive && 'bg-primary-soft text-primary',
                  )}>
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <span className="hidden md:inline">{t(label)}</span>
                </NavLink>
              ))}
            </nav>
          </aside>
          <main
            className={cn(
              'min-h-0 min-w-0 flex-1',
              isFullBleed ? 'flex min-h-0 flex-col overflow-hidden' : 'overflow-y-auto',
            )}
          >
            {isFullBleed ? (
              <Outlet />
            ) : (
              <div className={cn(
                'mx-auto w-[min(1360px,calc(100%-40px))] pt-7',
                isPlanning ? 'flex h-full min-h-0 flex-col pb-4' : 'pb-16',
              )}>
                <Outlet />
              </div>
            )}
          </main>
        </div>
        <footer className="flex h-10 shrink-0 items-center gap-2 border-t border-border bg-card px-2 text-xs text-muted-foreground">
          <span className="font-semibold">Rinto PMO</span>
          <span aria-hidden>/</span>
          <span className="truncate">{t(sectionLabel(pathname))}</span>
          <div className="ml-auto flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeSwitcher />
            <SettingsMenu />
          </div>
        </footer>
        <ChatWindow ref={chatRef} onOpenChange={setChatOpen} />
      </div>
      </RequirementCardsProvider>
      </ConversationOpenContext>
      </ConversationLauncherContext>
    </DocReaderSettingsProvider>
  )
}

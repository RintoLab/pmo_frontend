import { useCallback, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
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
        <header className="z-20 flex h-14 shrink-0 items-center gap-6 border-b border-border bg-card/90 px-7 backdrop-blur-[10px]">
            <div>
              <NavLink
                to="/"
                aria-label={t('nav.home')}
                title={t('nav.home')}
                className="inline-flex items-baseline gap-2 text-inherit no-underline hover:no-underline"
              >
                <span className="font-serif font-bold tracking-wide text-heading">PMO</span>
                <span className="text-[0.85rem] text-muted-foreground">Rinto</span>
              </NavLink>
            </div>
            <nav className="flex items-center gap-1" aria-label={t('nav.main')}>
              <ProjectsMenu />
              <NavLink
                to="/worksets"
                className={({ isActive }) => cn(
                  'rounded-md px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-heading hover:no-underline',
                  isActive && 'bg-primary-soft text-primary',
                )}
              >
                {t('worksets.title')}
              </NavLink>
              <NavLink
                to="/documents"
                className={({ isActive }) => cn(
                  'rounded-md px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-heading hover:no-underline',
                  isActive && 'bg-primary-soft text-primary',
                )}
              >
                {t('nav.documents')}
              </NavLink>
              <NavLink
                to="/planning"
                className={({ isActive }) => cn(
                  'rounded-md px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-heading hover:no-underline',
                  isActive && 'bg-primary-soft text-primary',
                )}
              >
                {t('nav.planning')}
              </NavLink>
              <NavLink
                to="/calendar"
                className={({ isActive }) => cn(
                  'rounded-md px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-heading hover:no-underline',
                  isActive && 'bg-primary-soft text-primary',
                )}
              >
                {t('nav.calendar')}
              </NavLink>
              <NavLink
                to="/conversations"
                className={({ isActive }) => cn(
                  'rounded-md px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-heading hover:no-underline',
                  isActive && 'bg-primary-soft text-primary',
                )}
              >
                {t('nav.sessions')}
              </NavLink>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <LanguageSwitcher />
              <ThemeSwitcher />
              <SettingsMenu />
            </div>
        </header>
        <main
            className={cn(
              'min-h-0 flex-1',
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
        <ChatWindow ref={chatRef} onOpenChange={setChatOpen} />
      </div>
      </RequirementCardsProvider>
      </ConversationOpenContext>
      </ConversationLauncherContext>
    </DocReaderSettingsProvider>
  )
}

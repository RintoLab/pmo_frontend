import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { ChatWindow } from '@/components/chat'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { SettingsMenu } from '@/components/SettingsMenu'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { DocReaderSettingsProvider } from '@/hooks/useDocReaderSettings'
import { PiChatProvider } from '@/hooks/PiChatProvider'
import { useI18n } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

const nav: { to: string; labelKey: MessageKey; end?: boolean }[] = [
  { to: '/', labelKey: 'nav.home', end: true },
  { to: '/documents', labelKey: 'nav.documents' },
  { to: '/projects', labelKey: 'nav.projects' },
  { to: '/sessions', labelKey: 'nav.sessions' },
]

function isDocumentWorkspacePath(pathname: string): boolean {
  // /documents/:id 与批注 demo：需要侧栏始终落在视口内，故 full-bleed
  if (pathname === '/demo/annotations') return true
  if (pathname.startsWith('/documents/')) {
    const rest = pathname.slice('/documents/'.length)
    return rest.length > 0 && !rest.includes('/')
  }
  return false
}

export function AppShell() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  // 首页 / 文档工作区占满剩余视口；其他页保持原内容宽
  const isHome = pathname === '/'
  const isDocWorkspace = isDocumentWorkspacePath(pathname)
  const isFullBleed = isHome || isDocWorkspace

  // Provider 挂在壳层：全局主题切换时能立刻取消文档副主题覆盖（不必在文档页）
  return (
    <DocReaderSettingsProvider>
      <PiChatProvider>
        <div className="flex h-svh flex-col overflow-hidden">
          <header className="z-20 flex h-14 shrink-0 items-center gap-6 border-b border-border bg-card/90 px-7 backdrop-blur-[10px]">
            <div>
              <NavLink to="/" className="inline-flex items-baseline gap-2 text-inherit no-underline hover:no-underline">
                <span className="font-serif font-bold tracking-wide text-heading">PMO</span>
                <span className="text-[0.85rem] text-muted-foreground">Rinto</span>
              </NavLink>
            </div>
            <nav className="flex gap-1" aria-label={t('nav.main')}>
              {nav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'rounded-full px-3 py-2 text-[0.92rem] text-muted-foreground no-underline hover:bg-muted hover:text-heading hover:no-underline',
                      isActive && 'bg-primary-soft font-semibold text-primary hover:bg-primary-soft hover:text-primary',
                    )
                  }
                >
                  {t(item.labelKey)}
                </NavLink>
              ))}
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
              <div className="mx-auto w-[min(1360px,calc(100%-40px))] pt-7 pb-16">
                <Outlet />
              </div>
            )}
          </main>
          <ChatWindow />
        </div>
      </PiChatProvider>
    </DocReaderSettingsProvider>
  )
}

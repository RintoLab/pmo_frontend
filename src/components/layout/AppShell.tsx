import { NavLink, Outlet } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { SettingsMenu } from '@/components/SettingsMenu'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { useI18n } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

const nav: { to: string; labelKey: MessageKey }[] = [
  { to: '/projects', labelKey: 'nav.projects' },
]

export function AppShell() {
  const { t } = useI18n()
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-6 border-b border-border bg-card/90 px-7 backdrop-blur-[10px]">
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
      <main className="mx-auto w-[min(1100px,calc(100%-40px))] flex-1 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  )
}

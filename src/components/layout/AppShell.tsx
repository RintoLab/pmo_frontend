import { NavLink, Outlet } from 'react-router-dom'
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
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <NavLink to="/" className="brand-link">
            <span className="brand-mark">PMO</span>
            <span className="brand-sub">Rinto</span>
          </NavLink>
        </div>
        <nav className="topbar-nav" aria-label={t('nav.main')}>
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                isActive ? 'nav-link nav-link-active' : 'nav-link'
              }
            >
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-side">
          <LanguageSwitcher />
          <ThemeSwitcher />
          <SettingsMenu />
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  )
}

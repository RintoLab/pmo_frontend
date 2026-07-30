import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useI18n } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

function UsersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function KeyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m21 2-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4" />
    </svg>
  )
}

const items: { to: string; labelKey: MessageKey; icon: ReactNode }[] = [
  { to: '/settings/actors', labelKey: 'nav.actors', icon: <UsersIcon /> },
  { to: '/settings/credentials', labelKey: 'nav.credentials', icon: <KeyIcon /> },
]

export function SettingsLayout() {
  const { t } = useI18n()
  return (
    <div className="settings-layout">
      <aside className="settings-sidebar">
        <h1 className="settings-title">{t('nav.settings')}</h1>
        <nav className="settings-nav" aria-label={t('nav.settings')}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                isActive ? 'settings-nav-item is-active' : 'settings-nav-item'
              }
            >
              <span className="settings-nav-icon">{item.icon}</span>
              <span className="settings-nav-label">{t(item.labelKey)}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="settings-content">
        <Outlet />
      </div>
    </div>
  )
}

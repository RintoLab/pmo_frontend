import { Bell, Bot, KeyRound, MessageSquareText, UserRound, Webhook } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { matchPath, NavLink, Outlet, useLocation } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { useI18n } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

const items: { to: string; labelKey: MessageKey; icon: ReactNode }[] = [
  { to: '/settings/profile', labelKey: 'nav.profile', icon: <UserRound /> },
  { to: '/settings/actors', labelKey: 'nav.actors', icon: <Bot /> },
  {
    to: '/settings/prompt-shortcuts',
    labelKey: 'nav.promptShortcuts',
    icon: <MessageSquareText />,
  },
  { to: '/settings/credentials', labelKey: 'nav.credentials', icon: <KeyRound /> },
  { to: '/settings/publish-webhooks', labelKey: 'nav.publishWebhooks', icon: <Webhook /> },
  { to: '/settings/feishu-notify', labelKey: 'nav.feishuNotify', icon: <Bell /> },
]

export function SettingsLayout() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const workbench = useContext(WorkbenchContext)
  const current = items.find((item) => matchPath(item.to, pathname))
  const section = t('nav.settings')

  return <>
    {current && <WorkbenchLocation title={section} ancestors={[{ label: section, to: '/settings' }]}
      current={t(current.labelKey)} />}
    <WorkbenchPanel>
      <nav className="flex flex-col gap-0.5 p-2" aria-label={section}>
        {items.map((item) => <NavLink key={item.to} to={item.to} className="workbench-filter" onClick={(event) => {
          if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) workbench?.dismissMobilePanel()
        }}>
          {item.icon}<span>{t(item.labelKey)}</span>
        </NavLink>)}
      </nav>
    </WorkbenchPanel>
    <Outlet />
  </>
}

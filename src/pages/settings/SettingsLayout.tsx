import { Bell, Bot, KeyRound, MessageSquareText, UserRound, Webhook } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { cn } from '@/lib/utils'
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
  return (
    <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[230px_minmax(0,1fr)] md:gap-9">
      <aside className="md:sticky md:top-[84px]">
        <h1 className="px-2.5 pb-3 text-[1.15rem]">{t('nav.settings')}</h1>
        <nav className="flex flex-row flex-wrap gap-1.5 md:flex-col md:gap-0.5" aria-label={t('nav.settings')}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-2.5 rounded-md py-[7px] pr-2.5 pl-3 text-[0.92rem] text-foreground no-underline transition-colors hover:bg-accent hover:no-underline [&_svg]:size-4 [&_svg]:text-muted-foreground',
                  isActive &&
                    'bg-muted font-semibold text-heading [&_svg]:text-primary max-md:before:hidden before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-primary',
                )
              }
            >
              {item.icon}
              <span>{t(item.labelKey)}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  )
}

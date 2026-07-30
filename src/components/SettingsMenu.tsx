import { Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/context'

export function SettingsMenu() {
  const { t } = useI18n()
  return (
    <NavLink
      to="/settings"
      className={({ isActive }) =>
        cn(
          'inline-flex size-[34px] items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-card-foreground [&_svg]:size-4',
          isActive && 'border-primary text-primary',
        )
      }
      aria-label={t('nav.settings')}
      title={t('nav.settings')}
    >
      <Settings />
    </NavLink>
  )
}

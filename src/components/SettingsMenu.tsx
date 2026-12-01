import { Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useI18n } from '@/i18n/context'

export function SettingsMenu({ variant = 'status' }: { variant?: 'status' | 'activity' }) {
  const { t } = useI18n()
  return (
    <NavLink
      to="/settings"
      className={variant === 'status' ? 'workbench-status-action' : 'workbench-activity-item'}
      aria-label={t('nav.settings')}
      title={t('nav.settings')}
    >
      <Settings aria-hidden />
      {variant === 'status' && <span className="hidden min-[641px]:inline">{t('nav.settings')}</span>}
    </NavLink>
  )
}

import { useContext, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { BookOpen, Files, ScrollText } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

const sections = [
  { to: '/habits', label: 'knowledge.habits', icon: ScrollText },
  { to: '/facts', label: 'knowledge.facts', icon: BookOpen },
  { to: '/cases', label: 'case.library', icon: Files },
] as const

export function LibraryPanel({ children }: { children?: ReactNode }) {
  const t = useT()
  const workbench = useContext(WorkbenchContext)
  return (
    <WorkbenchPanel>
      <nav aria-label={t('knowledge.library')}
        className="mx-2 my-3 grid grid-cols-3 gap-1">
        {sections.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} onClick={workbench?.dismissMobilePanel}
            className={({ isActive }) => cn(
              'flex min-h-16 flex-col items-center justify-center gap-[5px] rounded-lg text-[13px] transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              isActive
                ? 'bg-control-primary font-semibold text-control-primary-text shadow-sm'
                : 'font-medium text-muted-foreground hover:bg-muted-hover hover:text-foreground',
            )}>
            <Icon aria-hidden size={21} strokeWidth={1.8} />{t(label)}
          </NavLink>
        ))}
      </nav>
      {children}
    </WorkbenchPanel>
  )
}

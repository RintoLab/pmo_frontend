import { useContext, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { BookOpen, Layers, Notebook, ScrollText } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { useT } from '@/i18n/context'

const sections = [
  { to: '/habits', label: 'knowledge.habits', icon: ScrollText },
  { to: '/facts', label: 'knowledge.facts', icon: BookOpen },
  { to: '/skills', label: 'knowledge.skills', icon: Layers },
  { to: '/cases', label: 'cases.title', icon: Notebook },
] as const

export function LibraryPanel({ children }: { children?: ReactNode }) {
  const t = useT()
  const workbench = useContext(WorkbenchContext)
  return (
    <WorkbenchPanel>
      <nav aria-label={t('knowledge.library')} className="flex flex-col gap-0.5 p-2">
        {sections.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} className="workbench-filter" to={to} onClick={workbench?.dismissMobilePanel}>
            <Icon aria-hidden />{t(label)}
          </NavLink>
        ))}
      </nav>
      {children}
    </WorkbenchPanel>
  )
}

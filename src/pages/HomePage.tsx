import { Navigate, useSearchParams } from 'react-router-dom'
import { RequirementListPage, type RequirementListWorkbench } from '@/pages/requirements/RequirementListPage'

export function HomePage({ workbench }: { workbench: RequirementListWorkbench }) {
  const [params] = useSearchParams()
  const view = workbench.active ? params.get('view') : null
  // Keep saved links to the former home views usable after moving them.
  if (workbench.active && (view === 'board' || view === 'gantt' || (!view && params.has('task')))) {
    const next = new URLSearchParams(params)
    next.delete('view')
    next.set('tab', view === 'gantt' ? 'gantt' : 'board')
    return <Navigate to={`/planning?${next}`} replace />
  }

  return (
    <RequirementListPage workbench={workbench} />
  )
}

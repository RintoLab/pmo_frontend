import { Navigate, useSearchParams } from 'react-router-dom'
import { RequirementListPage } from '@/pages/requirements/RequirementListPage'

export function HomePage() {
  const [params] = useSearchParams()
  const view = params.get('view')
  // Keep saved links to the former home views usable after moving them.
  if (view === 'board' || view === 'gantt' || (!view && params.has('task'))) {
    const next = new URLSearchParams(params)
    next.delete('view')
    next.set('tab', view === 'gantt' ? 'gantt' : 'board')
    return <Navigate to={`/planning?${next}`} replace />
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4 sm:px-7">
      <RequirementListPage />
    </div>
  )
}

import { Navigate, useLocation } from 'react-router-dom'
import { requirementHomeLocation } from '@/lib/requirementLocation'

/** The homepage is the canonical requirements workspace. */
export function RequirementsRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={requirementHomeLocation(search, hash)} replace />
}

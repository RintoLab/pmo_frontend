import { Navigate, useLocation, useParams } from 'react-router-dom'
import { requirementHomeLocation } from '@/lib/requirementLocation'

/** The homepage is the canonical cross-project requirements workspace. */
export function RequirementsRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={requirementHomeLocation(search, hash)} replace />
}

/** Compatibility for saved detail links. New interactions open cards in place. */
export function RequirementPage() {
  const { slug = '', requirementId = '' } = useParams()
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  params.set('project', slug)
  params.set('requirement', requirementId)
  return <Navigate to={requirementHomeLocation(params.toString(), hash)} replace />
}

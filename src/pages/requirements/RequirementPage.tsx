import { Navigate, useParams } from 'react-router-dom'

/** Compatibility for saved detail links. New interactions open cards in place. */
export function RequirementPage() {
  const { slug = '', requirementId = '' } = useParams()
  const params = new URLSearchParams({ project: slug, requirement: requirementId })
  return <Navigate to={`/requirements?${params}`} replace />
}

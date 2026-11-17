import { Navigate, useLocation } from 'react-router-dom'

/** Keep shared review links, filters and document anchors working after the rename. */
export function LegacyWorksetRedirect() {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={`${pathname.replace(/^\/reviews(?=\/|$)/, '/worksets')}${search}${hash}`} replace />
}

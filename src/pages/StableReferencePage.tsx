import { Navigate, useLocation } from 'react-router-dom'
import { resolveReferenceTarget } from '@/api/references'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'

// Keep malformed /r/ links on an error page. Never mount the resource workspace
// (including its loaders) until the backend has authenticated and resolved the link.
export function StableReferencePage() {
  const { pathname, search, hash } = useLocation()
  const t = useT()
  const match = /^\/r\/([a-z_]+)\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i.exec(pathname)
  if (!match || search || hash) return <Alert variant="error">{t('error.code.not_found')}</Alert>
  return <ResolveTarget key={pathname} type={match[1]} id={match[2]} />
}

function ResolveTarget({ type, id }: { type: string; id: string }) {
  const t = useT()
  const query = useAsync(signal => resolveReferenceTarget(type, id, signal), [type, id])
  if (query.status === 'success') return <Navigate to={query.data} replace />
  if (query.error) return <Alert variant="error">{query.error.summary} <Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
  return <Spinner />
}

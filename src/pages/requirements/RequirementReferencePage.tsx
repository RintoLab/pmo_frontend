import { useContext } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { RequirementCard } from './RequirementCard'
import { requirementDetailPath, requirementListOrigin } from './requirementWorkspaceLocation'
import { getRequirementById } from '@/api/requirements'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { RequirementBodyPanel } from './RequirementBodyPanel'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { RequirementStatusBadge } from './RequirementStatusBadge'
import { RequirementLifecyclePanel } from './RequirementLifecyclePanel'

/** The stable by-ID URL is also the editable workbench view when mounted in the app shell. */
export function RequirementReferencePage() {
  const { requirementId = '' } = useParams()
  const workbench = useContext(WorkbenchContext)
  const location = useLocation()
  const navigate = useNavigate()
  const origin = requirementListOrigin(location)
  const params = new URLSearchParams(location.search)
  const revisionId = params.get('revision')
  const fixed = revisionId === null ? undefined : { revisionId, rootId: params.get('annotation') ?? undefined }
  const key = JSON.stringify([requirementId, fixed])
  if (!workbench) return <RequirementDetail key={key} id={requirementId} fixed={fixed} />
  const view = params.get('view')
  const initialSection = fixed ? 'default' : view === 'unestimated' ? 'gaps' : view === 'children' ? 'children' : 'default'
  return <RequirementCard key={`${key}:${initialSection}`} target={{ id: requirementId }} page={{
    initialSection, fixed,
    onBack: () => { if (origin) navigate(-origin.depth); else navigate('/') },
    onOpen: (id, destination) => navigate(requirementDetailPath(id, destination), { state: origin ? { requirementList: { ...origin, depth: origin.depth + 1 } } : undefined }),
  }} />
}

function RequirementDetail({ id, fixed }: { id: string; fixed?: { revisionId: string; rootId?: string } }) {
  const t = useT()
  const query = useAsync(async signal => (await getRequirementById(id, signal)).data, [id])
  if (query.error) return <Alert variant="error">{query.error.summary} <Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
  if (!query.data) return <Spinner />
  const requirement = query.data
  return <article className="space-y-4">
    <WorkbenchLocation ancestors={[]} current={requirement.title} />
    <header className="flex flex-wrap items-center gap-3">
      <h1 className="min-w-0 break-words">{requirement.title}</h1>
      <RequirementStatusBadge status={requirement.status} />
      <ReferenceCopyMenu type="requirement" id={requirement.id} />
    </header>
    {requirement.archived_at && <Alert>{t('requirements.archivedNotice')}</Alert>}
    <RequirementBodyPanel id={id} archived={!!requirement.archived_at} fixed={fixed} onSaved={() => void query.reload()} />
    <RequirementLifecyclePanel requirement={requirement} />
    {requirement.documents.length > 0 && <section>
      <h2>{t('requirements.documents.title')}</h2>
      <ul>{requirement.documents.map(doc => <li key={doc.id}>
        <Link to={`/documents/${encodeURIComponent(doc.id)}`}>{doc.latest_revision.title}</Link>
      </li>)}</ul>
    </section>}
  </article>
}

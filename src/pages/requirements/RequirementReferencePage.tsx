import { useContext } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { RequirementCard } from './RequirementCard'
import { requirementDetailPath, requirementListOrigin } from './requirementWorkspaceLocation'
import { getRequirementById } from '@/api/requirements'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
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
  if (!workbench) return <RequirementDetail key={requirementId} id={requirementId} />
  const view = new URLSearchParams(location.search).get('view')
  const initialSection = view === 'unestimated' ? 'gaps' : view === 'children' ? 'children' : 'default'
  return <RequirementCard key={`${requirementId}:${initialSection}`} target={{ slug: '', id: requirementId }} page={{
    initialSection,
    onBack: () => { if (origin) navigate(-origin.depth); else navigate('/') },
    onOpen: (id, destination) => navigate(requirementDetailPath(id, destination), { state: origin ? { requirementList: { ...origin, depth: origin.depth + 1 } } : undefined }),
  }} />
}

function RequirementDetail({ id }: { id: string }) {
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
    <MarkdownContent text={requirement.description} />
    <RequirementLifecyclePanel requirement={requirement} />
    {requirement.documents.length > 0 && <section>
      <h2>{t('requirements.documents.title')}</h2>
      <ul>{requirement.documents.map(doc => <li key={doc.id}>
        <Link to={`/documents/${encodeURIComponent(doc.id)}`}>{doc.latest_revision.title}</Link>
      </li>)}</ul>
    </section>}
  </article>
}

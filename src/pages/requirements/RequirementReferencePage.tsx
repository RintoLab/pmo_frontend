import { Link, useParams } from 'react-router-dom'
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

/** A shareable, read-only detail page, independent of the project editing workspace. */
export function RequirementReferencePage() {
  const { requirementId = '' } = useParams()
  return <RequirementDetail key={requirementId} id={requirementId} />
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
    <RequirementLifecyclePanel requirement={requirement} refreshing={query.status === 'loading'} onRefresh={() => void query.reload()} />
    {requirement.documents.length > 0 && <section>
      <h2>{t('requirements.documents.title')}</h2>
      <ul>{requirement.documents.map(doc => <li key={doc.id}>
        <Link to={`/documents/${encodeURIComponent(doc.id)}`}>{doc.latest_revision.title}</Link>
      </li>)}</ul>
    </section>}
  </article>
}

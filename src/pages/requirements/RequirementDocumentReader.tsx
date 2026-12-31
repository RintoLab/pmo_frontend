import { useState } from 'react'
import { getDocument } from '@/api/documents'
import { getRequirementById } from '@/api/requirements'
import { DocumentLabels } from '@/components/labels/ResourceLabels'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import { Alert } from '@/components/ui/alert'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { documentBlocks, documentTitle } from '@/types/docs'
import { LifecycleQuery } from './RequirementLifecycleHistory'

/** Read the latest committed revision. Never refile a document as a side effect of reading. */
export function RequirementDocumentReader({
  id,
  requirementId,
  requirementArchived = false,
  outlineTarget,
  onOutlineJump,
}: {
  id: string
  requirementId?: string
  requirementArchived?: boolean
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
}) {
  const t = useT()
  const [lost, setLost] = useState<'lost' | 'committed' | null>(null)
  const query = useAsync(async (signal) => {
    const { data } = await getDocument(id, signal)
    if (
      data.id !== id ||
      (requirementId !== undefined && data.requirement_id !== requirementId) ||
      !Array.isArray(data.latest_revision?.blocks)
    ) {
      throw new Error(t('common.loadFailed'))
    }
    return data
  }, [id, requirementId])

  if (lost) {
    return (
      <div className="p-6">
        <Alert>{t(lost === 'committed' ? 'draftBusiness.committed' : 'draftBusiness.accessLost')}</Alert>
      </div>
    )
  }

  return (
    <LifecycleQuery query={query}>
      {(doc) => {
        const blocks = documentBlocks(doc)
        const ref = { documentId: doc.id, revisionId: doc.latest_revision.id }
        const archived = doc.archived_at !== null
        return (
          <ConnectedRevisionReader
            key={`${ref.documentId}:${ref.revisionId}`}
            revisionRef={ref}
            blocks={blocks}
            title={documentTitle(doc)}
            enableReferenceResolution={true}
            readOnly={archived}
            readOnlyReason={archived ? t('docs.reader.archived') : null}
            bannerSlot={requirementId && <DocumentLabels documentId={doc.id} title={documentTitle(doc)} editable={!archived && !requirementArchived}
              recheckHost={async signal => {
                const [{ data: current }, { data: owner }] = await Promise.all([getDocument(doc.id, signal), getRequirementById(requirementId, signal)])
                return owner.id === requirementId && !owner.archived_at && current.id === doc.id &&
                  current.requirement_id === requirementId && !current.archived_at
              }} />}
            outlineTarget={outlineTarget}
            onOutlineJump={onOutlineJump}
            onAccessLost={(result) => setLost(result)}
            statusLabel={
              <span>
                {t(`docs.kind.${doc.kind}`)} · {t(`docs.status.${doc.status}`)}
              </span>
            }
            emptyBody={<p className="text-muted-foreground">{t('requirements.workbench.noBody')}</p>}
          />
        )
      }}
    </LifecycleQuery>
  )
}

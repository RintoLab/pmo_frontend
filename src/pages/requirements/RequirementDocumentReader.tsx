import { useState } from 'react'
import { getDocument } from '@/api/documents'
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
  outlineTarget,
  onOutlineJump,
}: {
  id: string
  requirementId?: string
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

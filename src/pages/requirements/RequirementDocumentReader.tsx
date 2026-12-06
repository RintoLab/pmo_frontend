import { getDocument } from '@/api/documents'
import { BlockView } from '@/components/docs/BlockView'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { documentBlocks } from '@/types/docs'
import { LifecycleQuery } from './RequirementLifecycleHistory'

/** Read the latest committed revision. Never refile a document as a side effect of reading. */
export function RequirementDocumentReader({ id, requirementId }: { id: string; requirementId?: string }) {
  const t = useT()
  const query = useAsync(async (signal) => {
    const { data } = await getDocument(id, signal)
    if (data.id !== id || (requirementId !== undefined && data.requirement_id !== requirementId) || data.archived_at || !Array.isArray(data.latest_revision?.blocks)) {
      throw new Error(t('common.loadFailed'))
    }
    return data
  }, [id, requirementId])
  return <LifecycleQuery query={query}>{(doc) => {
    const blocks = documentBlocks(doc)
    return <><p className="text-xs text-muted-foreground">{t(`docs.kind.${doc.kind}`)} · {t(`docs.status.${doc.status}`)}</p>
      <div className="doc-reader min-w-0 space-y-2 break-words border-t border-border pt-3">{blocks.length ? blocks.map((block) => <BlockView key={block.id} block={block} />) : t('requirements.workbench.noBody')}</div>
    </>
  }}</LifecycleQuery>
}

import { Link, useSearchParams } from 'react-router-dom'
import { useLayoutEffect } from 'react'
import { readKnowledgeList, readKnowledgeManagement } from '@/api/knowledgeRevisions'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useT } from '@/i18n/context'
import type { KnowledgeKind } from '@/lib/businessRevision'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { useLibraryFilters } from './useLibraryFilters'

export function KnowledgeLibrary({ kind }: { kind: KnowledgeKind }) {
  const [params] = useSearchParams()
  const management = params.get('projection') === 'management'
  return management ? <ManagementList key={`${kind}:${params.get('cursor') ?? ''}`} kind={kind} cursor={params.get('cursor')} /> : <EffectiveList key={`${kind}:${params}`} kind={kind} />
}

function EffectiveList({ kind }: { kind: KnowledgeKind }) {
  const t = useT()
  const filters = useLibraryFilters()
  const [params] = useSearchParams()
  const channel = useDraftBookCredentialLoss()
  const base = `/${kind}s`
  const query = useAsync(signal => {
    const labels = new URLSearchParams()
    if (filters.labelIds.length) {
      labels.set('label_ids', filters.labelIds.join(','))
      labels.set('label_match', filters.labelMatch)
    }
    return readKnowledgeList(kind, labels, signal)
  }, [kind, filters.query], { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(query.clear), [channel, query.clear])
  const title = t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits')
  const labels = query.data?.labels ?? (query.error?.status === 422 ? [] : null)
  return <>
    <WorkbenchLocation ancestors={[]} current={title} />
    <LibraryFilterPanel filters={filters} labels={labels} effectiveOnly />
    <PageHeader title={title} />
    <p><Link to={`${base}?projection=management`}>{t('knowledge.c.manage')}</Link></p>
    <LibraryResults filters={filters} labels={labels} title={title}>
      {query.status === 'idle' && <button onClick={() => void query.reload()}>{t('knowledge.c.reload')}</button>}
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
      {query.status === 'success' && (query.data.records.length ? <ul className="m-0 list-none divide-y divide-border rounded border border-border bg-card p-0">
        {query.data.records.map(({ revision, title, excerpt, appliesTo }) => {
          const detail = new URLSearchParams(params)
          if (kind === 'fact') detail.set('fact', revision.id)
          const path = kind === 'fact' ? base : `${base}/${encodeURIComponent(revision.id)}`
          return <li key={revision.id}><Link className="block px-3 py-2 text-inherit" to={`${path}${detail.size ? `?${detail}` : ''}`}>
            <strong className="wrap-anywhere">{title || revision.id}</strong> <Badge variant="success">{t('knowledge.confirmed')}</Badge>
            {revision.source === 'habit' && <span className="ml-2 text-sm">v{revision.contentSeq}</span>}
            {(excerpt || appliesTo) && <p className="m-0 line-clamp-2 whitespace-pre-wrap text-muted-foreground">{excerpt ?? appliesTo}</p>}
          </Link></li>
        })}
      </ul> : <EmptyState title={t(kind === 'fact' ? 'knowledge.fact.empty' : 'knowledge.habit.empty')} />)}
    </LibraryResults>
  </>
}

function ManagementList({ kind, cursor }: { kind: KnowledgeKind; cursor: string | null }) {
  const t = useT()
  const channel = useDraftBookCredentialLoss()
  const query = useAsync(signal => readKnowledgeManagement(kind, cursor, signal), [kind, cursor],
    { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(query.clear), [channel, query.clear])
  const base = `/${kind}s`
  const title = t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits')
  return <>
    <LibraryPanel />
    <WorkbenchLocation ancestors={[{ label: title, to: base }]} current={t('knowledge.c.manage')} />
    <PageHeader title={t('knowledge.c.manage')} />
    <p><Link to={base}>{title}</Link></p>
    {query.status === 'idle' && <button onClick={() => void query.reload()}>{t('knowledge.c.reload')}</button>}
    {query.status === 'loading' && <KnowledgeLoading />}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {query.status === 'success' && <>
      {query.data.rows.length ? <ul className="m-0 list-none divide-y divide-border rounded border border-border p-0">{query.data.rows.map(row => {
        const params = new URLSearchParams({ view: 'management' })
        if (kind === 'fact') params.set('fact', row.target.id)
        const path = kind === 'fact' ? base : `${base}/${encodeURIComponent(row.target.id)}`
        return <li key={row.target.id}><Link to={`${path}?${params}`} className="block px-3 py-2 text-inherit">
          <strong className="wrap-anywhere">{row.title || row.target.id}</strong> <Badge variant="warning">{t('knowledge.pending')}</Badge>
          <small className="block wrap-anywhere">{title} · {row.target.id}{row.contentSeq !== undefined && ` · v${row.contentSeq}`}</small>
        </Link></li>
      })}</ul> : <EmptyState title={t('knowledge.c.managementEmpty')} />}
      {cursor !== null && <Link to={`${base}?projection=management`}>{t('knowledge.c.reload')}</Link>}
      {query.data.next !== null && query.data.next !== cursor && <p><Link to={`${base}?${new URLSearchParams({ projection: 'management', cursor: query.data.next })}`}>{t('resolve.next')}</Link></p>}
    </>}
  </>
}

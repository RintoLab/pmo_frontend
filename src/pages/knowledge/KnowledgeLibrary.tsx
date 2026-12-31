import { Link, useSearchParams } from 'react-router-dom'
import { useContext, useLayoutEffect } from 'react'
import { ChevronDown, Folder } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { readKnowledgeList, readKnowledgeManagement, readPendingFacts } from '@/api/knowledgeRevisions'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { LibraryRow, LibraryRows } from './LibraryRows'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useT } from '@/i18n/context'
import type { KnowledgeKind } from '@/lib/businessRevision'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'

export function KnowledgeLibrary({ kind }: { kind: KnowledgeKind }) {
  const [params] = useSearchParams()
  const listParams = new URLSearchParams(params)
  listParams.delete('projection')
  listParams.delete('cursor')
  return <LibraryList key={`${kind}:${listParams}`} kind={kind} listParams={listParams} />
}

function LibraryList({ kind, listParams }: { kind: KnowledgeKind; listParams: URLSearchParams }) {
  const t = useT()
  const filters = useLibraryFilters()
  const channel = useDraftBookCredentialLoss()
  const base = `/${kind}s`
  const labelParams = new URLSearchParams()
  if (filters.labelIds.length) {
    labelParams.set('label_ids', filters.labelIds.join(','))
    labelParams.set('label_match', filters.labelMatch)
  }
  const query = useAsync(signal => readKnowledgeList(kind, labelParams, signal),
    [kind, labelParams.toString()], { clearOnError: true, onError: error => channel?.report(error) })
  const pending = useAsync(async signal => kind === 'fact' ? readPendingFacts(labelParams, signal) : null,
    [kind, labelParams.toString()], { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(query.clear), [channel, query.clear])
  useLayoutEffect(() => channel?.subscribe(pending.clear), [channel, pending.clear])
  const records = query.data?.records ?? []
  const confirmed = new Set(records.map(row => row.revision.id))
  const candidates = Array.from(pending.data ?? []).filter(([id]) => !confirmed.has(id))
  const reviewUrl = (fact: string, review: string) => `/facts?${new URLSearchParams({ fact, review })}`
  const title = t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits')
  const labels = query.data?.labels ?? (query.error?.status === 422 ? [] : null)
  return <>
    <WorkbenchLocation ancestors={[]} current={title} />
    <LibraryFilterPanel filters={filters} labels={labels} effectiveOnly>
      <ManagementPanel kind={kind} labelParams={labelParams} />
    </LibraryFilterPanel>
    <LibraryResults filters={filters} labels={labels} title={title}>
      {query.status === 'idle' && <button onClick={() => { void query.reload(); void pending.reload() }}>{t('knowledge.c.reload')}</button>}
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
      {kind === 'fact' && pending.status === 'error' && <KnowledgeError error={pending.error} retry={pending.reload} />}
      {kind === 'fact' && pending.status === 'loading' && query.status === 'success' && <KnowledgeLoading />}
      {(records.length || candidates.length) ? <LibraryRows>
        {candidates.map(([id, candidate]) => <LibraryRow key={id} to={reviewUrl(id, candidate.revisionId)}>
          {candidate.title || id} <Badge variant="warning">{t('knowledge.pending')}</Badge>
        </LibraryRow>)}
        {records.map(({ revision, title, excerpt, appliesTo }) => {
          const candidate = pending.data?.get(revision.id)
          const detail = new URLSearchParams(listParams)
          if (kind === 'fact') detail.set('fact', revision.id)
          const path = kind === 'fact' ? base : `${base}/${encodeURIComponent(revision.id)}`
          return <LibraryRow key={revision.id} to={`${path}${detail.size ? `?${detail}` : ''}`}
            summary={excerpt || appliesTo}
            action={candidate && <Link className="px-3 py-2" title={candidate.title || revision.id} to={reviewUrl(revision.id, candidate.revisionId)}>
              <Badge variant="warning">{t('knowledge.pending')}</Badge>
            </Link>}>
            {title || revision.id} <Badge variant="success">{t('knowledge.confirmed')}</Badge>
            {revision.source === 'habit' && <span className="ml-2 font-normal text-muted-foreground">v{revision.contentSeq}</span>}
          </LibraryRow>
        })}
      </LibraryRows> : query.status === 'success' && pending.status === 'success' && <EmptyState title={t(kind === 'fact' ? 'knowledge.fact.empty' : 'knowledge.habit.empty')} />}
    </LibraryResults>
  </>
}

function ManagementPanel({ kind, labelParams }: { kind: KnowledgeKind; labelParams: URLSearchParams }) {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const expanded = params.get('projection') === 'management'
  const cursor = params.get('cursor')
  const showPanel = useContext(WorkbenchContext)?.showPanel
  useLayoutEffect(() => {
    if (expanded) showPanel?.()
  }, [expanded, showPanel])

  function navigate(open: boolean, page: string | null = null) {
    const next = new URLSearchParams(params)
    if (open) next.set('projection', 'management')
    else next.delete('projection')
    if (page === null) next.delete('cursor')
    else next.set('cursor', page)
    setParams(next, { preventScrollReset: true })
  }

  return <div className="border-t border-border p-2 text-xs">
    <button type="button" className="workbench-filter" aria-expanded={expanded} onClick={() => navigate(!expanded)}>
      <Folder aria-hidden />{t('knowledge.c.manage')}
      <ChevronDown aria-hidden className={expanded ? 'ml-auto' : 'ml-auto -rotate-90'} />
    </button>
    {expanded && <ManagementList key={cursor} kind={kind} cursor={cursor} labelParams={labelParams}
      onPage={page => navigate(true, page)} />}
  </div>
}

function ManagementList({ kind, cursor, labelParams, onPage }: {
  kind: KnowledgeKind
  cursor: string | null
  labelParams: URLSearchParams
  onPage: (cursor: string | null) => void
}) {
  const t = useT()
  const dismiss = useContext(WorkbenchContext)?.dismissMobilePanel
  const channel = useDraftBookCredentialLoss()
  const query = useAsync(signal => readKnowledgeManagement(kind, cursor, signal, labelParams),
    [kind, cursor, labelParams.toString()], { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(query.clear), [channel, query.clear])
  const base = `/${kind}s`
  return <div className="mt-1 space-y-2">
    {query.status === 'idle' && <button onClick={() => void query.reload()}>{t('knowledge.c.reload')}</button>}
    {query.status === 'loading' && <p className="px-2 text-muted-foreground" role="status">{t('knowledge.loading')}</p>}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {query.status === 'success' && <>
      {query.data.rows.length ? <ul className="m-0 list-none divide-y divide-border p-0">{query.data.rows.map(row => {
        const params = new URLSearchParams({ view: 'management' })
        if (kind === 'fact') params.set('fact', row.target.id)
        const path = kind === 'fact' ? base : `${base}/${encodeURIComponent(row.target.id)}`
        return <li key={row.target.id}>
          <Link to={`${path}?${params}`} onClick={dismiss} className="block rounded px-2 py-2 wrap-anywhere text-inherit hover:bg-muted-hover">
            <strong>{row.title || row.target.id}</strong> <Badge variant="warning">{t('knowledge.pending')}</Badge>
            <small className="block text-muted-foreground">{row.target.id}{row.contentSeq !== undefined && ` · v${row.contentSeq}`}</small>
          </Link>
        </li>
      })}</ul> : <p className="px-2 text-muted-foreground">{t('knowledge.c.managementEmpty')}</p>}
      {cursor !== null && <button className="workbench-filter" onClick={() => onPage(null)}>{t('knowledge.c.reload')}</button>}
      {query.data.next !== null && query.data.next !== cursor &&
        <button className="workbench-filter" onClick={() => onPage(query.data.next)}>{t('resolve.next')}</button>}
    </>}
  </div>
}

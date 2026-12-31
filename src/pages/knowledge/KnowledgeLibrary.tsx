import { Link, useSearchParams } from 'react-router-dom'
import { useContext, useLayoutEffect } from 'react'
import { ChevronDown, Folder } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { readKnowledgePage, readKnowledgeManagement } from '@/api/knowledgeRevisions'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { FactStatusIcon } from './FactStatusIcon'
import { LibraryRow, LibraryRows } from './LibraryRows'
import { LibraryPagedList } from './LibraryPagedList'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useT } from '@/i18n/context'
import type { KnowledgeKind } from '@/lib/businessRevision'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { hasPendingFacts, useLibraryFilters } from './useLibraryFilters'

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
  const request = new URLSearchParams(labelParams)
  if (kind === 'fact' && filters.confirmed !== undefined) request.set('confirmed', String(filters.confirmed))
  const query = useAsync(signal => readKnowledgePage(kind, request, listParams, signal),
    [kind, request.toString(), listParams.get('page'), listParams.get('limit')], { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(query.clear), [channel, query.clear])
  const factsLoaded = kind === 'fact' && query.status === 'success'
  const hasPending = factsLoaded ? hasPendingFacts(filters.confirmed, query.data) : undefined
  const checkPending = factsLoaded && hasPending === undefined
  const pending = useAsync(async signal => {
    if (!checkPending) return null
    const params = new URLSearchParams(labelParams)
    params.set('confirmed', 'false')
    const page = await readKnowledgePage('fact', params, new URLSearchParams('limit=10'), signal)
    return page.total
  }, [checkPending, labelParams.toString()], { clearOnError: true, onError: error => channel?.report(error) })
  useLayoutEffect(() => channel?.subscribe(pending.clear), [channel, pending.clear])
  const pendingDisabled = hasPending === false || (checkPending && pending.status === 'success' && pending.data === 0)
  const records = query.data?.records ?? []
  function reviewUrl(fact: string, review: string) {
    const params = new URLSearchParams(listParams)
    params.set('fact', fact)
    params.set('review', review)
    return `/facts?${params}`
  }
  const title = t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits')
  const labels = query.data?.labels ?? (query.error?.status === 422 ? [] : null)
  const list = <LibraryResults filters={filters} labels={labels} title={title}>
    {query.status === 'idle' && <button onClick={query.reload}>{t('knowledge.c.reload')}</button>}
    {query.status === 'loading' && <KnowledgeLoading />}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {records.length ? <LibraryRows>
      {records.map(({ revision, title, excerpt, appliesTo, pending, updated }) => {
        const review = pending ? reviewUrl(revision.id, pending) : undefined
        const detail = new URLSearchParams(listParams)
        if (kind === 'fact') detail.set('fact', revision.id)
        if (pending === revision.revisionId) detail.set('review', pending)
        const path = kind === 'fact' ? base : `${base}/${encodeURIComponent(revision.id)}`
        return <LibraryRow key={revision.id} updated={updated} to={`${path}${detail.size ? `?${detail}` : ''}`}
          summary={excerpt || appliesTo}
          leading={kind === 'fact' && <FactStatus to={review} title={title || revision.id} />}>
          {title || revision.id}
          {kind === 'habit' && <> <Badge variant="success">{t('knowledge.confirmed')}</Badge></>}
          {revision.source === 'habit' && <span className="ml-2 font-normal text-muted-foreground">v{revision.contentSeq}</span>}
        </LibraryRow>
      })}
    </LibraryRows> : query.status === 'success' && <EmptyState title={t(kind === 'fact' ? 'knowledge.fact.empty' : 'knowledge.habit.empty')} />}
  </LibraryResults>
  return <>
    <WorkbenchLocation ancestors={[]} current={title} />
    <LibraryFilterPanel filters={filters} labels={labels} effectiveOnly facts={kind === 'fact'}
      pendingDisabled={pendingDisabled}>
      <ManagementPanel kind={kind} labelParams={labelParams} />
    </LibraryFilterPanel>
    <LibraryPagedList label={t(kind === 'fact' ? 'knowledge.fact.pagination' : 'knowledge.habit.pagination')}
      pagination={query.status === 'success' ? query.data : null}>
      {list}
    </LibraryPagedList>
  </>
}

function FactStatus({ to, title }: { to?: string; title: string }) {
  const t = useT()
  const label = t(to ? 'knowledge.pending' : 'knowledge.confirmed')
  const classes = 'flex size-10 shrink-0 items-center justify-center rounded-md'
  return to
    ? <Link to={to} title={label} aria-label={`${label} · ${title}`}
        className={`${classes} hover:bg-indigo-500/10 focus-visible:ring-2 focus-visible:ring-ring`}>
        <FactStatusIcon pending />
      </Link>
    : <span role="img" aria-label={label} title={label} className={classes}>
        <FactStatusIcon pending={false} />
      </span>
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

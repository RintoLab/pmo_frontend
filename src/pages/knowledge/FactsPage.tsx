import { Link, useSearchParams } from 'react-router-dom'
import { listKnowledge, type Fact } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { KnowledgeRecord } from './KnowledgeRecord'

function factsUrl(params: URLSearchParams) {
  return params.size ? `/facts?${params}` : '/facts'
}

const factListClass = 'm-0 divide-y divide-border rounded border border-border bg-card p-0'

function FactStatuses({ fact, pending = false }: { fact: Fact; pending?: boolean }) {
  const t = useT()
  const confirmed = fact.current_revision_id !== null
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={confirmed ? 'success' : 'warning'}>
        {t(confirmed ? 'knowledge.confirmed' : pending ? 'knowledge.pending' : 'knowledge.notConfirmed')}
      </Badge>
      {confirmed && pending && <Badge variant="warning">{t('knowledge.fact.correction')}</Badge>}
      <Badge variant="muted">{t(fact.archived_at ? 'knowledge.archived' : 'knowledge.active')}</Badge>
    </span>
  )
}

function FactListRow({ fact, to, pending }: { fact: Fact; to: string; pending?: boolean }) {
  const t = useT()
  return (
    <li>
      <Link to={to} className="flex flex-col gap-1 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 font-semibold text-heading [overflow-wrap:anywhere]">{fact.subject}</span>
          <FactStatuses fact={fact} pending={pending} />
        </div>
        <p className="m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">{fact.applies_to || t('knowledge.unspecified')}</p>
      </Link>
    </li>
  )
}

function FactsLibrary() {
  const t = useT()
  const [params] = useSearchParams()
  const filters = useLibraryFilters()
  const { confirmed, archived, labelId } = filters
  const query = useAsync(signal => listKnowledge('fact', { confirmed, archived, labelId }, signal), [confirmed, archived, labelId])
  const labels = query.data?.labels ?? []

  return (
    <>
      <LibraryFilterPanel filters={filters} labels={labels} />
      <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
      <LibraryResults filters={filters} labels={labels} title={t('knowledge.facts')}>
        {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
        {query.status === 'loading' && <KnowledgeLoading />}
        {query.status === 'success' && (query.data.records.length === 0
          ? <EmptyState title={t('knowledge.fact.empty')} />
          : (
            <ul className={factListClass}>
              {query.data.records.map(fact => {
                const detail = new URLSearchParams(params)
                detail.set('fact', fact.id)
                return <FactListRow key={fact.id} fact={fact} to={factsUrl(detail)} pending={fact.pending.length > 0} />
              })}
            </ul>
          ))}
      </LibraryResults>
    </>
  )
}

export function FactsPage() {
  const t = useT()
  const [params] = useSearchParams()
  const id = params.get('fact')
  // Retire project-scoped links without interpreting their filters as a global query.
  const retired = params.has('project') || params.has('project_id')
  if (id && !retired) return <KnowledgeRecord key={id} kind="fact" id={id} />

  return (
    <div className="space-y-4">
      <PageHeader title={t('knowledge.facts')} />
      {retired ? (
        <>
          <LibraryPanel />
          <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
          <EmptyState
            title={t('knowledge.fact.projectRetired')}
            action={<Link to="/facts">{t('knowledge.fact.openLibrary')}</Link>}
          />
        </>
      ) : <FactsLibrary />}
    </div>
  )
}

import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, GitCompareArrows, History, Stamp } from 'lucide-react'
import { getKnowledge, listKnowledge, type Fact, type FactRevision } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import {
  AuditEvent, Disclosure, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels,
  RecordSection, RecordBody, RecordText, RevisionId, SourceDetails, TimeStamp,
} from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { FactReview } from './FactReview'

function factsUrl(params: URLSearchParams) {
  return params.size ? `/facts?${params}` : '/facts'
}

function factListUrl(params: URLSearchParams) {
  const next = new URLSearchParams(params)
  next.delete('fact')
  next.delete('evidence')
  next.delete('review')
  return factsUrl(next)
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

function RevisionAudit({ revision }: { revision: FactRevision }) {
  const t = useT()
  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-3">
      <div className="space-y-1">
        <AuditEvent label={t('knowledge.fact.proposed')} timestamp={revision.proposed_at} />
        {revision.confirmed_at && <AuditEvent label={t('knowledge.confirmed')} actor={revision.confirmed_by} timestamp={revision.confirmed_at} />}
      </div>
      <SourceDetails source={revision.proposed_via} />
    </div>
  )
}

function RevisionDetails({ revision }: { revision: FactRevision }) {
  const t = useT()
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <h4 className="m-0 text-sm font-semibold text-muted-foreground">{t('knowledge.fact.statement')}</h4>
          <RecordBody text={revision.statement} />
        </div>
        <div className="min-w-0 space-y-1">
          <h4 className="m-0 text-sm font-semibold text-muted-foreground">{t('knowledge.fact.evidence')}</h4>
          <RecordBody text={revision.evidence} />
        </div>
      </div>
      <RevisionAudit revision={revision} />
    </div>
  )
}

const comparisonFields = {
  subject: 'knowledge.review.subject',
  applies_to: 'knowledge.fact.appliesTo',
  statement: 'knowledge.fact.statement',
  evidence: 'knowledge.fact.evidence',
} as const

function ComparisonPane({ current, revision, field }: { current: boolean; revision: FactRevision | null; field: keyof typeof comparisonFields }) {
  const t = useT()
  return (
    <div className={cn(
      'flex min-w-0 flex-col gap-2 border-l-2 px-3 py-2',
      current ? 'border-border bg-muted/40' : 'border-primary/40 bg-primary-soft/40',
    )}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant={current ? 'muted' : 'accent'}>{t(current ? 'knowledge.fact.current' : 'knowledge.fact.candidate')}</Badge>
        {revision && <RevisionId id={revision.id} />}
        {revision && <TimeStamp value={revision.proposed_at} />}
      </div>
      {revision
        ? (field === 'statement' || field === 'evidence' ? <RecordBody text={revision[field]} /> : <RecordText text={revision[field]} />)
        : (
          <p className="m-0 rounded-md border border-dashed border-input px-3 py-4 text-center text-sm text-muted-foreground">
            {t('knowledge.fact.noCurrent')}
          </p>
        )}
    </div>
  )
}

function Comparison({ current, candidate }: { current: FactRevision | null; candidate: FactRevision }) {
  const t = useT()
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 flex items-center gap-2">
          <GitCompareArrows aria-hidden className="size-4 text-muted-foreground" />{t('knowledge.fact.comparison')}
        </h3>
        <Badge variant="muted">{t('knowledge.fact.readonly')}</Badge>
      </div>
      {(Object.keys(comparisonFields) as (keyof typeof comparisonFields)[]).map((field) => (
        <div key={field} className="border-t border-border pt-2">
          <h4 className="m-0 mb-3 text-[0.95rem]">{t(comparisonFields[field])}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <ComparisonPane current revision={current} field={field} />
            <ComparisonPane current={false} revision={candidate} field={field} />
          </div>
        </div>
      ))}
      {current && (
        <Disclosure summary={t('knowledge.fact.currentAudit')}>
          <RevisionAudit revision={current} />
        </Disclosure>
      )}
      <Disclosure summary={t('knowledge.fact.candidateAudit')}>
        <RevisionAudit revision={candidate} />
      </Disclosure>
    </section>
  )
}

function FactRecord({ id, evidence, back, revisionUrl }: { id: string; evidence: string | null; back: string; revisionUrl: (id: string) => string }) {
  const t = useT()
  const query = useAsync(signal => getKnowledge('fact', id, signal), [id])
  const fact = query.data?.detail
  const candidate = fact?.pending.find(revision => !evidence || revision.id === evidence)

  return (
    <div className="min-w-0 max-w-5xl space-y-4">
      <WorkbenchLocation ancestors={[{ label: t('knowledge.facts'), to: back }]} current={fact?.subject ?? id} />
      <Link
        to={back}
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground no-underline transition-colors hover:text-primary hover:no-underline"
      >
        <ChevronLeft aria-hidden className="size-4" />{t('common.backToList')}
      </Link>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {query.data && fact && (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 break-words">{fact.subject}</h2>
              <FactStatuses fact={fact} pending={fact.pending.length > 0} />
            </div>
            <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <dt className="text-muted-foreground">{t('knowledge.fact.appliesTo')}</dt>
                <dd className="m-0 font-medium text-card-foreground">{fact.applies_to || t('knowledge.unspecified')}</dd>
              </div>
            </dl>
            {fact.archived_at && (
              <AuditEvent label={t('knowledge.archived')} actor={fact.archived_by} timestamp={fact.archived_at} />
            )}
          </header>
          {candidate ? <Comparison current={fact.current} candidate={candidate} /> : (
            <RecordSection title={t('knowledge.fact.current')}>
              {fact.current
                ? <RevisionDetails revision={fact.current} />
                : <p className="m-0 text-sm text-muted-foreground">{t('knowledge.fact.noCurrent')}</p>}
            </RecordSection>
          )}
          {query.status === 'success' && candidate && !fact.archived_at && (
            <Button asChild variant="primary"><Link to={revisionUrl(candidate.id)}>{t('knowledge.review.open')}</Link></Button>
          )}
          <RecordSection title={t('knowledge.fact.history')} icon={<History aria-hidden />}>
            {fact.history.length === 0
              ? <p className="m-0 text-sm text-muted-foreground">{t('knowledge.fact.noHistory')}</p>
              : (
                <div className="space-y-2">
                  {fact.history.map((revision) => {
                    const stale = revision.state === 'stale'
                    return (
                      <Disclosure
                        key={revision.id}
                        open={revision.id === evidence || undefined}
                        summary={
                          <>
                            <RevisionId id={revision.id} />
                            <TimeStamp value={revision.proposed_at} />
                            <span className="hidden min-w-0 flex-1 truncate font-normal text-muted-foreground sm:inline">
                              <MarkdownSummary text={revision.statement} />
                            </span>
                            <span className="ml-auto flex items-center gap-1.5">
                              {stale && <Badge variant="warning">{t('knowledge.review.superseded')}</Badge>}
                              {revision.state === 'rejected' && <Badge variant="muted">{t('knowledge.review.rejected')}</Badge>}
                              {revision.confirmed_at && <Badge variant="success">{t('knowledge.review.historical')}</Badge>}
                            </span>
                          </>
                        }
                      >
                        <RevisionDetails revision={revision} />
                      </Disclosure>
                    )
                  })}
                </div>
              )}
          </RecordSection>
          <RecordSection title={t('knowledge.source.title')} icon={<Stamp aria-hidden />}>
            <SourceDetails source={fact.registered_via} />
          </RecordSection>
          <RecordLabels labels={query.data.labels} />
          <RecordChanges changes={query.data.changes} />
        </>
      )}
    </div>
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
  const evidence = params.get('evidence')
  const review = params.get('review')
  const detail = new URLSearchParams(params)
  detail.delete('review')
  const revisionUrl = (revisionId: string) => {
    const next = new URLSearchParams(detail)
    next.delete('evidence')
    next.set('review', revisionId)
    return factsUrl(next)
  }
  // Retire project-scoped links without interpreting their filters as a global query.
  const retired = params.has('project') || params.has('project_id')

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
      ) : id ? (
        <>
          <LibraryPanel />
          {review !== null
            ? <FactReview key={JSON.stringify([id, review])} id={id} revisionId={review} back={factsUrl(detail)} revisionUrl={revisionUrl} />
            : <FactRecord key={JSON.stringify([id, evidence])} id={id} evidence={evidence} back={factListUrl(params)} revisionUrl={revisionUrl} />}
        </>
      ) : <FactsLibrary />}
    </div>
  )
}

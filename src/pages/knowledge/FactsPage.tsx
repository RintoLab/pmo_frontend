import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, GitCompareArrows, History, Search, Stamp } from 'lucide-react'
import { getProject } from '@/api/projects'
import { confirmFact, getKnowledge, listFacts, listKnowledge, searchFacts, type Fact, type FactRevision } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import {
  AuditEvent, ConfirmationFeedback, Disclosure, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels,
  RecordSection, RecordText, RevisionId, SourceDetails, TimeStamp,
} from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { useConfirmationAction } from './useConfirmationAction'

function factsUrl(params: URLSearchParams) {
  return params.size ? `/facts?${params}` : '/facts'
}

function factListUrl(params: URLSearchParams) {
  const next = new URLSearchParams(params)
  next.delete('fact')
  next.delete('evidence')
  next.delete('project_id')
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

// Keep saved project-scoped list and search URLs working without making them library filters.
function LegacyFactList({ projectId, params }: { projectId: string; params: URLSearchParams }) {
  const t = useT()
  const [, setParams] = useSearchParams()
  const view = params.get('facts')
  const search = view === 'search'
  const pending = !search && view !== 'all'
  const q = params.get('factQuery') ?? ''
  const [queryText, setQueryText] = useState(q)
  const entries = useAsync(async (signal) => {
    if (!search) return { facts: await listFacts(projectId, pending, signal), matches: [] }
    return { facts: [], matches: q ? await searchFacts(projectId, q, signal) : [] }
  }, [search, pending, q, projectId])

  function openFact(id: string, revisionId?: string) {
    const next = new URLSearchParams(params)
    next.set('fact', id)
    if (revisionId) next.set('evidence', revisionId)
    return `?${next}`
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextQuery = queryText.trim()
    if (!nextQuery) return
    if (nextQuery === q) void entries.reload()
    else {
      const next = new URLSearchParams(params)
      next.set('factQuery', nextQuery)
      setParams(next)
    }
  }

  return (
    <div className="space-y-3">
      <WorkbenchLocation ancestors={[{ label: t('knowledge.facts'), to: '/facts' }]}
        current={t(search ? 'knowledge.fact.search' : pending ? 'knowledge.pending' : 'knowledge.fact.all')} />
      {search && (
        <form className="flex max-w-xl flex-wrap items-end gap-2" onSubmit={submitSearch}>
          <label className="min-w-48 flex-1 space-y-1.5">
            <span className="block text-[0.86rem] font-semibold text-heading">{t('knowledge.fact.query')}</span>
            <Input value={queryText} onChange={(event) => setQueryText(event.target.value)} required />
          </label>
          <Button type="submit" variant="primary"><Search aria-hidden />{t('knowledge.fact.search')}</Button>
        </form>
      )}
      {entries.status === 'loading' && <KnowledgeLoading />}
      {entries.status === 'error' && <KnowledgeError error={entries.error} retry={() => void entries.reload()} />}
      {entries.status === 'success' && (search ? q !== '' : true) && (
        entries.data.facts.length === 0 && entries.data.matches.length === 0
          ? <EmptyState title={t(search ? 'knowledge.fact.noMatches' : 'knowledge.fact.empty')} />
          : (
            <ul className={factListClass}>
              {entries.data.facts.map(fact => <FactListRow key={fact.id} fact={fact} to={openFact(fact.id)} pending={pending} />)}
              {entries.data.matches.map((match) => (
                <li key={match.fact_id} className="flex flex-col gap-1.5 px-3 py-2">
                  <Link to={openFact(match.fact_id)} className="w-fit font-semibold [overflow-wrap:anywhere]">{match.subject}</Link>
                  <p className="m-0 line-clamp-3 whitespace-pre-wrap text-[0.95rem] leading-relaxed text-card-foreground [overflow-wrap:anywhere]">
                    {match.statement}
                  </p>
                  <p className="m-0 text-sm text-muted-foreground">{match.applies_to || t('knowledge.unspecified')}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-2.5 text-sm">
                    <span className="text-muted-foreground">{t('knowledge.fact.hitRevision')}</span>
                    <RevisionId id={match.revision_id} />
                    <Link
                      to={openFact(match.evidence.fact_id, match.evidence.revision_id)}
                      className="ml-auto inline-flex items-center gap-0.5 no-underline hover:no-underline"
                    >
                      {t('knowledge.fact.viewEvidence')}<ChevronRight aria-hidden className="size-4" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )
      )}
    </div>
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
          <RecordText text={revision.statement} />
        </div>
        <div className="min-w-0 space-y-1">
          <h4 className="m-0 text-sm font-semibold text-muted-foreground">{t('knowledge.fact.evidence')}</h4>
          <RecordText text={revision.evidence} />
        </div>
      </div>
      <RevisionAudit revision={revision} />
    </div>
  )
}

/** 对比面板：A=当前结论（中性），B=待确认候选（主色高亮）。窄屏上下排列时各自保留 A/B 标签。 */
function ComparisonPane({ side, revision, field }: { side: 'A' | 'B'; revision: FactRevision | null; field: 'statement' | 'evidence' }) {
  const t = useT()
  const isA = side === 'A'
  return (
    <div className={cn(
      'flex min-w-0 flex-col gap-2 border-l-2 px-3 py-2',
      isA ? 'border-border bg-muted/40' : 'border-primary/40 bg-primary-soft/40',
    )}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant={isA ? 'muted' : 'accent'}>{t(isA ? 'knowledge.fact.current' : 'knowledge.fact.candidate')}</Badge>
        {revision && <RevisionId id={revision.id} />}
        {revision && <TimeStamp value={revision.proposed_at} />}
      </div>
      {revision
        ? <RecordText text={revision[field]} />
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
      {(['statement', 'evidence'] as const).map((field) => (
        <div key={field} className="border-t border-border pt-2">
          <h4 className="m-0 mb-3 text-[0.95rem]">{t(field === 'statement' ? 'knowledge.fact.statement' : 'knowledge.fact.evidence')}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <ComparisonPane side="A" revision={current} field={field} />
            <ComparisonPane side="B" revision={candidate} field={field} />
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

function FactRecord({ id, evidence, back }: { id: string; evidence: string | null; back: string }) {
  const t = useT()
  const query = useAsync(signal => getKnowledge('fact', id, signal), [id])
  const action = useConfirmationAction(query.reload)
  const [candidateId, setCandidateId] = useState(evidence)
  const fact = query.data?.detail
  const candidate = fact?.pending.find((revision) => revision.id === candidateId) ?? fact?.pending[0]
  const disabled = query.status !== 'success' || action.disabled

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
          {fact.pending.length > 1 && candidate && (
            <Field label={t('knowledge.fact.selectCandidate')}>
              <Select
                className="sm:max-w-lg"
                aria-label={t('knowledge.fact.selectCandidate')}
                value={candidate.id}
                disabled={action.busy}
                onValueChange={setCandidateId}
                options={fact.pending.map((revision) => ({
                  value: revision.id,
                  label: (
                    <span className="flex flex-wrap items-center gap-2">
                      <RevisionId id={revision.id} />
                      <TimeStamp value={revision.proposed_at} />
                    </span>
                  ),
                }))}
              />
            </Field>
          )}
          {candidate ? <Comparison current={fact.current} candidate={candidate} /> : (
            <RecordSection title={t('knowledge.fact.current')}>
              {fact.current
                ? <RevisionDetails revision={fact.current} />
                : <p className="m-0 text-sm text-muted-foreground">{t('knowledge.fact.noCurrent')}</p>}
            </RecordSection>
          )}
          {candidate && !fact.archived_at && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft/30 p-4">
              <p className="m-0 flex min-w-0 flex-wrap items-center gap-2 text-sm text-card-foreground">
                {t('knowledge.fact.confirmLead')}<RevisionId id={candidate.id} />
              </p>
              <Button
                data-action-id="fact.confirm"
                variant="primary"
                disabled={disabled}
                loading={action.busy}
                onClick={() => void action.submit({
                  id: 'fact.confirm',
                  run: () => confirmFact(fact.id, candidate.id, fact.current_revision_id),
                })}
              >
                {t('knowledge.action.confirmVersion')}
              </Button>
            </div>
          )}
          <ConfirmationFeedback state={action} back={back} />
          {evidence === fact.current?.id && candidate && fact.current && (
            <Alert variant="info" title={t('knowledge.fact.matchedEvidence', { revision: fact.current.id })}>
              <RecordText text={fact.current.evidence} />
            </Alert>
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
                              {revision.statement}
                            </span>
                            <span className="ml-auto flex items-center gap-1.5">
                              {stale && <Badge variant="warning">{t('knowledge.fact.stale')}</Badge>}
                              {revision.confirmed_at && <Badge variant="success">{t('knowledge.confirmed')}</Badge>}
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

function LegacyFacts({ slug, params }: { slug: string; params: URLSearchParams }) {
  const t = useT()
  const project = useAsync(signal => getProject(slug, signal), [slug])
  if (project.status !== 'success') return <>
    <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
    {project.status === 'error'
      ? <KnowledgeError error={project.error} back="/facts" retry={project.reload} />
      : <KnowledgeLoading />}
  </>

  return <LegacyFactList key={params.get('factQuery') ?? ''} projectId={project.data.data.id} params={params} />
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
  const slug = params.get('project')
  const id = params.get('fact')
  const evidence = params.get('evidence')
  const detailOrLegacy = id
    ? <FactRecord key={JSON.stringify([id, evidence])} id={id} evidence={evidence} back={factListUrl(params)} />
    : slug ? <LegacyFacts key={slug} slug={slug} params={params} /> : null

  return (
    <div className="space-y-4">
      <PageHeader title={t('knowledge.facts')} />
      {detailOrLegacy ? <><LibraryPanel />{detailOrLegacy}</> : <FactsLibrary />}
    </div>
  )
}

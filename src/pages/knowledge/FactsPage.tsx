import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Archive, ChevronLeft, ChevronRight, FileText, GitCompareArrows, History, Inbox, Search, Stamp } from 'lucide-react'
import { getProject, listProjects } from '@/api/projects'
import { archiveFact, confirmFact, getFact, listFacts, searchFacts, type FactRevision } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Project } from '@/types/api'
import {
  AuditEvent, ConfirmationFeedback, Disclosure, KnowledgeError, KnowledgeLoading, RecordSection, RecordText,
  RevisionId, SourceDetails, TimeStamp,
} from './KnowledgeUI'
import { LibraryPanel } from './LibraryPanel'
import { useConfirmationAction } from './useConfirmationAction'

type FactsView = 'pending' | 'all' | 'search'

const factViews = [
  { id: 'pending', key: 'knowledge.pending', icon: Inbox },
  { id: 'all', key: 'knowledge.fact.all', icon: FileText },
  { id: 'search', key: 'knowledge.fact.search', icon: Search },
] as const

function factView(params: URLSearchParams): FactsView {
  const view = params.get('facts')
  return view === 'search' || view === 'all' ? view : 'pending'
}

function factListParams(params: URLSearchParams) {
  const next = new URLSearchParams(params)
  next.delete('fact')
  next.delete('evidence')
  return next
}

function factListUrl(params: URLSearchParams, view: FactsView) {
  const next = factListParams(params)
  if (view === 'pending') next.delete('facts')
  else next.set('facts', view)
  return `?${next}`
}

function FactLocation({ params, record }: { params: URLSearchParams; record?: string }) {
  const t = useT()
  const view = factView(params)
  const selected = factViews.find(({ id }) => id === view) ?? factViews[0]
  return <WorkbenchLocation ancestors={[
    { label: t('knowledge.facts'), to: factListUrl(params, 'pending') },
    ...(record ? [{ label: t(selected.key), to: `?${factListParams(params)}` }] : []),
  ]} current={record ?? t(selected.key)} />
}

function FactViews({ params }: { params: URLSearchParams }) {
  const t = useT()
  const view = factView(params)
  return (
    <nav aria-label={t('knowledge.fact.views')} className="flex flex-wrap gap-1 border-b border-border pb-2">
      {factViews.map(({ id, key, icon: Icon }) => (
        <Link key={id} to={factListUrl(params, id)} aria-current={id === view ? 'page' : undefined}
          className="workbench-filter w-auto no-underline hover:no-underline">
          <Icon aria-hidden />{t(key)}
        </Link>
      ))}
    </nav>
  )
}

function FactsList({ project, params }: { project: Project; params: URLSearchParams }) {
  const t = useT()
  const [, setParams] = useSearchParams()
  const view = factView(params)
  const search = view === 'search'
  const pending = view === 'pending'
  const q = params.get('factQuery') ?? ''
  const [queryText, setQueryText] = useState(q)
  const entries = useAsync(async (signal) => {
    if (!search) return { facts: await listFacts(project.id, pending, signal), matches: [] }
    return { facts: [], matches: q ? await searchFacts(project.id, q, signal) : [] }
  }, [view, q, project.id])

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
      <FactLocation params={params} />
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
            <ul className="m-0 divide-y divide-border rounded border border-border bg-card p-0">
              {entries.data.facts.map((fact) => (
                <li key={fact.id}>
                  <Link
                    to={openFact(fact.id)}
                    className="flex flex-col gap-1 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 font-semibold text-heading [overflow-wrap:anywhere]">{fact.subject}</span>
                      <span className="ml-auto flex flex-wrap items-center gap-1.5">
                        {pending && (
                          <Badge variant={fact.current_revision_id ? 'warning' : 'accent'}>
                            {t(fact.current_revision_id ? 'knowledge.fact.correction' : 'knowledge.fact.first')}
                          </Badge>
                        )}
                        {fact.archived_at && (
                          <Badge variant="muted" className="gap-1"><Archive aria-hidden className="size-3" />{t('knowledge.archived')}</Badge>
                        )}
                      </span>
                    </div>
                    <p className="m-0 text-sm text-muted-foreground">{fact.applies_to || t('knowledge.unspecified')}</p>
                  </Link>
                </li>
              ))}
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

function FactRecord({ project, id, evidence, back }: { project: Project; id: string; evidence: string | null; back: string }) {
  const t = useT()
  const query = useAsync((signal) => getFact(project.id, id, signal), [project.id, id])
  const action = useConfirmationAction(query.reload)
  const [params] = useSearchParams()
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const archiveButton = useRef<HTMLButtonElement>(null)
  const fact = query.data
  const candidate = fact?.pending.find((revision) => revision.id === candidateId) ?? fact?.pending[0]
  const disabled = query.status !== 'success' || action.disabled

  return (
    <div className="min-w-0 max-w-5xl space-y-4">
      <FactLocation params={params} record={fact?.subject ?? id} />
      <Link
        to={back}
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground no-underline transition-colors hover:text-primary hover:no-underline"
      >
        <ChevronLeft aria-hidden className="size-4" />{t('common.backToList')}
      </Link>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {fact && (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 break-words">{fact.subject}</h2>
              {fact.archived_at && (
                <Badge variant="muted" className="gap-1"><Archive aria-hidden className="size-3" />{t('knowledge.archived')}</Badge>
              )}
            </div>
            <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <dt className="text-muted-foreground">{t('knowledge.fact.project')}</dt>
                <dd className="m-0 font-medium text-card-foreground">{project.name}</dd>
              </div>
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
                  run: () => confirmFact(project.id, fact.id, candidate.id, fact.current_revision_id),
                })}
              >
                {t('knowledge.fact.confirm')}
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
          {!fact.archived_at && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:p-5">
              <div className="min-w-0 space-y-1">
                <h3 className="m-0 flex items-center gap-2 text-[0.95rem]">
                  <Archive aria-hidden className="size-4 text-muted-foreground" />{t('knowledge.fact.archive')}
                </h3>
                <p className="m-0 text-sm text-muted-foreground">{t('knowledge.fact.archiveDescription')}</p>
              </div>
              <Button variant="secondary" disabled={disabled} onClick={(event) => {
                archiveButton.current = event.currentTarget
                setArchiveOpen(true)
              }}>
                {t('knowledge.fact.archiveThis')}
              </Button>
            </section>
          )}
          <ConfirmDialog
            open={archiveOpen}
            title={t('knowledge.fact.archive')}
            actionId="fact.archive"
            confirmLabel={t('knowledge.fact.archiveThis')}
            onCancel={() => setArchiveOpen(false)}
            onCloseAutoFocus={(event) => {
              const trigger = archiveButton.current
              if (trigger && !trigger.disabled) {
                event.preventDefault()
                trigger.focus()
              }
            }}
            onConfirm={() => {
              setArchiveOpen(false)
              void action.submit({
                id: 'fact.archive', run: () => archiveFact(project.id, fact.id),
              })
            }}
          >
            {t('knowledge.fact.archiveDescription')}
          </ConfirmDialog>
        </>
      )}
    </div>
  )
}

// Facts still belong to projects; never broaden a missing project to an unscoped search.
export function FactsPage() {
  const t = useT()
  const [params] = useSearchParams()
  const slug = params.get('project')
  const projects = useAsync(listProjects)
  const activeProject = projects.data?.data.find(item => item.slug === slug)
  // The catalogue lists active projects only. Saved fact links may point to archived ones.
  const uncataloguedSlug = slug && !activeProject ? slug : null

  return (
    <div className="space-y-4">
      <LibraryPanel />
      <PageHeader title={t('knowledge.facts')} />
      {projects.status === 'success' ? (
        <FactsWorkspace key={uncataloguedSlug ?? ''} projects={projects.data.data} activeProject={activeProject}
          uncataloguedSlug={uncataloguedSlug} />
      ) : (
        <>
          <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
          {projects.status === 'error'
            ? <KnowledgeError error={projects.error} retry={projects.reload} />
            : <KnowledgeLoading />}
        </>
      )}
    </div>
  )
}

function FactsWorkspace({ projects, activeProject, uncataloguedSlug }: {
  projects: Project[]
  activeProject: Project | undefined
  uncataloguedSlug: string | null
}) {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const fallback = useAsync(async signal => uncataloguedSlug ? (await getProject(uncataloguedSlug, signal)).data : null,
    [uncataloguedSlug])
  const linkedProject = fallback.status === 'success' ? fallback.data : null
  const project = activeProject ?? linkedProject
  const options = linkedProject ? [...projects, linkedProject] : projects

  return (
    <>
      <div className="max-w-xs">
        <Field label={t('knowledge.fact.project')}>
          <Select aria-label={t('requirements.list.selectProject')} value={project?.slug ?? ''}
            placeholder={t('requirements.list.selectProject')} onValueChange={slug => setParams({ project: slug })}
            options={options.map(item => ({ value: item.slug, label: item.name }))} />
        </Field>
      </div>
      {project ? (
        <>
          <FactViews params={params} />
          <ScopedFacts key={project.id} project={project} params={params} />
        </>
      ) : (
        <>
          <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
          {uncataloguedSlug && (fallback.status === 'error'
            ? <KnowledgeError error={fallback.error} back="/facts" retry={fallback.reload} />
            : <KnowledgeLoading />)}
        </>
      )}
    </>
  )
}

function ScopedFacts({ project, params }: { project: Project; params: URLSearchParams }) {
  const id = params.get('fact')
  const evidence = params.get('evidence')
  if (!id) return <FactsList key={params.get('factQuery') ?? ''} project={project} params={params} />

  return <FactRecord key={id} project={project} id={id} evidence={evidence} back={`?${factListParams(params)}`} />
}

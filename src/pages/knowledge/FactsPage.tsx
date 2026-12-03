import { useContext, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Archive, ChevronLeft, ChevronRight, GitCompareArrows, History, Search, Stamp, Tag, X } from 'lucide-react'
import { getProject } from '@/api/projects'
import { archiveFact, confirmFact, getFact, listFacts, listLabels, listLibraryFacts, searchFacts, type Fact, type FactRevision } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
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
import {
  AuditEvent, ConfirmationFeedback, Disclosure, KnowledgeError, KnowledgeLoading, RecordSection, RecordText,
  RevisionId, SourceDetails, TimeStamp,
} from './KnowledgeUI'
import { LabelFilter } from './LabelFilter'
import { labelOption } from './labelOption'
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

function FactListRow({ fact, to, pending = false }: { fact: Fact; to: string; pending?: boolean }) {
  const t = useT()
  return (
    <li>
      <Link to={to} className="flex flex-col gap-1 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 font-semibold text-heading [overflow-wrap:anywhere]">{fact.subject}</span>
          {(pending || fact.archived_at) && (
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
          )}
        </div>
        <p className="m-0 text-sm text-muted-foreground">{fact.applies_to || t('knowledge.unspecified')}</p>
      </Link>
    </li>
  )
}

function LibraryFactList({ labelId }: { labelId: string }) {
  const t = useT()
  const entries = useAsync(signal => listLibraryFacts(labelId, signal), [labelId])
  if (entries.status === 'error') return <KnowledgeError error={entries.error} retry={entries.reload} />
  if (entries.status !== 'success') return <KnowledgeLoading />
  if (!entries.data.length) return <EmptyState title={t('knowledge.fact.empty')} />

  return <ul className={factListClass}>
    {entries.data.map(fact => {
      const detail = new URLSearchParams({ project_id: fact.project_id, fact: fact.id })
      if (labelId) detail.set('label_id', labelId)
      return <FactListRow key={fact.id} fact={fact} to={factsUrl(detail)} />
    })}
  </ul>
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

function FactRecord({ projectId, id, evidence, back }: { projectId: string; id: string; evidence: string | null; back: string }) {
  const t = useT()
  const query = useAsync((signal) => getFact(projectId, id, signal), [projectId, id])
  const action = useConfirmationAction(query.reload)
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const archiveButton = useRef<HTMLButtonElement>(null)
  const fact = query.data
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
                  run: () => confirmFact(projectId, fact.id, candidate.id, fact.current_revision_id),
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
                id: 'fact.archive', run: () => archiveFact(projectId, fact.id),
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

function LegacyFacts({ slug, params }: { slug: string; params: URLSearchParams }) {
  const t = useT()
  const project = useAsync(signal => getProject(slug, signal), [slug])
  if (project.status !== 'success') return <>
    <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
    {project.status === 'error'
      ? <KnowledgeError error={project.error} back="/facts" retry={project.reload} />
      : <KnowledgeLoading />}
  </>

  const projectId = project.data.data.id
  const id = params.get('fact')
  if (!id) return <LegacyFactList key={params.get('factQuery') ?? ''} projectId={projectId} params={params} />
  return <FactRecord key={id} projectId={projectId} id={id} evidence={params.get('evidence')} back={factListUrl(params)} />
}

function FactsLibrary() {
  const t = useT()
  const workbench = useContext(WorkbenchContext)
  const [params, setParams] = useSearchParams()
  const catalogue = useAsync(listLabels)
  const results = useRef<HTMLElement>(null)
  const labelId = params.get('label_id') ?? ''
  const selected = catalogue.data?.find(label => label.id === labelId)
  const label = selected ? labelOption(selected).label : labelId
  const clearLabel = t('knowledge.labels.clearFilter', { label })

  function setLabel(id: string) {
    setParams(id ? { label_id: id } : {})
  }

  return (
    <>
      <LibraryPanel>
        <div className="grid gap-3 border-t border-border px-3 py-4">
          <LabelFilter value={labelId} catalogue={catalogue} onChange={setLabel} />
        </div>
      </LibraryPanel>
      <WorkbenchLocation ancestors={[]} current={t('knowledge.facts')} />
      {labelId && (
        <div className={cn(workbench?.mobilePanelOpen && 'hidden', workbench?.desktopPanelOpen ? 'min-[641px]:hidden' : 'min-[641px]:block')}>
          <Button size="sm" className="max-w-full rounded-full" aria-label={clearLabel} title={clearLabel} onClick={() => {
            results.current?.focus()
            setLabel('')
          }}>
            <Tag aria-hidden className="size-3.5" />
            <span className="min-w-0 truncate">{label}</span>
            <X aria-hidden className="size-3.5" />
          </Button>
        </div>
      )}
      <section ref={results} aria-label={t('knowledge.facts')} tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <LibraryFactList key={labelId} labelId={labelId} />
      </section>
    </>
  )
}

export function FactsPage() {
  const t = useT()
  const [params] = useSearchParams()
  const slug = params.get('project')
  const projectId = params.get('project_id')
  const id = params.get('fact')
  const detailOrLegacy = slug ? <LegacyFacts key={slug} slug={slug} params={params} />
    : projectId && id ? <FactRecord key={`${projectId}/${id}`} projectId={projectId} id={id}
      evidence={params.get('evidence')} back={factListUrl(params)} /> : null

  return (
    <div className="space-y-4">
      <PageHeader title={t('knowledge.facts')} />
      {detailOrLegacy ? <><LibraryPanel />{detailOrLegacy}</> : <FactsLibrary />}
    </div>
  )
}

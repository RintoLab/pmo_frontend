import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { archiveFact, confirmFact, getFact, listFacts, searchFacts, type FactRevision } from '@/api/knowledge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { Project } from '@/types/api'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordSection, RecordText, SourceDetails,
} from './KnowledgeUI'
import { useConfirmationAction } from './useConfirmationAction'

function FactsList({ project, params }: { project: Project; params: URLSearchParams }) {
  const t = useT()
  const [, setParams] = useSearchParams()
  const view = params.get('facts')
  const search = view === 'search'
  const pending = view !== 'all' && !search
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

  function show(view: 'pending' | 'search' | 'all', submittedQuery?: string) {
    const next = new URLSearchParams(params)
    if (view === 'pending') next.delete('facts')
    else next.set('facts', view)
    if (submittedQuery !== undefined) next.set('factQuery', submittedQuery)
    setParams(next)
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextQuery = queryText.trim()
    if (!nextQuery) return
    if (nextQuery === q) void entries.reload()
    else show('search', nextQuery)
  }

  return (
    <div className="space-y-4">
      <h2>{t('knowledge.facts')}</h2>
      <div className="flex flex-wrap gap-2">
        <Button aria-pressed={pending} onClick={() => show('pending')}>{t('knowledge.pending')}</Button>
        <Button aria-pressed={view === 'all'} onClick={() => show('all')}>{t('knowledge.fact.all')}</Button>
        <Button aria-pressed={search} onClick={() => show('search')}>{t('knowledge.fact.search')}</Button>
      </div>
      {search && (
        <form className="flex max-w-xl flex-wrap items-end gap-2" onSubmit={submitSearch}>
          <label className="min-w-48 flex-1">
            {t('knowledge.fact.query')}
            <Input value={queryText} onChange={(event) => setQueryText(event.target.value)} required />
          </label>
          <Button type="submit" variant="primary">{t('knowledge.fact.search')}</Button>
        </form>
      )}
      {entries.status === 'loading' && <KnowledgeLoading />}
      {entries.status === 'error' && <KnowledgeError error={entries.error} retry={() => void entries.reload()} />}
      {entries.status === 'success' && (search ? q !== '' : true) && (
        entries.data.facts.length === 0 && entries.data.matches.length === 0
          ? <EmptyState title={t(search ? 'knowledge.fact.noMatches' : 'knowledge.fact.empty')} />
          : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {entries.data.facts.map((fact) => (
                <li key={fact.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3">
                  <div>
                    <Link to={openFact(fact.id)}>{fact.subject}</Link>
                    <p className="m-0 text-sm text-muted-foreground">{fact.applies_to || t('knowledge.unspecified')}</p>
                  </div>
                  {pending && <Badge>{t(fact.current_revision_id ? 'knowledge.fact.correction' : 'knowledge.fact.first')}</Badge>}
                  {fact.archived_at && <Badge>{t('knowledge.archived')}</Badge>}
                </li>
              ))}
              {entries.data.matches.map((match) => (
                <li key={match.fact_id} className="space-y-1 p-3">
                  <Link to={openFact(match.fact_id)}>{match.subject}</Link>
                  <p className="m-0 break-words">{match.statement}</p>
                  <p className="m-0 text-sm text-muted-foreground">{match.applies_to || t('knowledge.unspecified')}</p>
                  <Link to={openFact(match.fact_id, match.revision_id)}>
                    {t('knowledge.fact.matchedEvidence', { revision: match.revision_id })}
                  </Link>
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
    <div className="space-y-1 text-sm text-muted-foreground">
      <AuditEvent label={t('knowledge.fact.proposed')} timestamp={revision.proposed_at} />
      {revision.confirmed_at && <AuditEvent label={t('knowledge.confirmed')} actor={revision.confirmed_by} timestamp={revision.confirmed_at} />}
      <SourceDetails source={revision.source} />
    </div>
  )
}

function RevisionDetails({ revision }: { revision: FactRevision }) {
  const t = useT()
  return (
    <div className="space-y-3">
      <div><h4 className="m-0">{t('knowledge.fact.statement')}</h4><RecordText text={revision.statement} /></div>
      <div><h4 className="m-0">{t('knowledge.fact.evidence')}</h4><RecordText text={revision.evidence} /></div>
      <RevisionAudit revision={revision} />
    </div>
  )
}

function Comparison({ current, candidate }: { current: FactRevision | null; candidate: FactRevision }) {
  const t = useT()
  return (
    <div className="space-y-3">
      {(['statement', 'evidence'] as const).map((field) => (
        <RecordSection key={field} title={t(field === 'statement' ? 'knowledge.fact.statement' : 'knowledge.fact.evidence')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <h4 className="m-0">{t('knowledge.fact.current')}</h4>
              {current
                ? <><p className="m-0 break-all font-mono text-xs">{current.id}</p><RecordText text={current[field]} /></>
                : <p className="m-0 text-muted-foreground">{t('knowledge.fact.noCurrent')}</p>}
            </div>
            <div className="min-w-0 space-y-1">
              <h4 className="m-0">{t('knowledge.fact.candidate')}</h4>
              <p className="m-0 break-all font-mono text-xs">{candidate.id}</p>
              <RecordText text={candidate[field]} />
            </div>
          </div>
        </RecordSection>
      ))}
      {current && (
        <details>
          <summary>{t('knowledge.fact.currentAudit')}</summary>
          <RevisionAudit revision={current} />
        </details>
      )}
      <details>
        <summary>{t('knowledge.fact.candidateAudit')}</summary>
        <RevisionAudit revision={candidate} />
      </details>
    </div>
  )
}

function FactRecord({ project, id, evidence, back }: { project: Project; id: string; evidence: string | null; back: string }) {
  const t = useT()
  const query = useAsync((signal) => getFact(project.id, id, signal), [project.id, id])
  const action = useConfirmationAction(query.reload)
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const archiveButton = useRef<HTMLButtonElement>(null)
  const fact = query.data
  const candidate = fact?.pending.find((revision) => revision.id === candidateId) ?? fact?.pending[0]
  const conflict = action.feedback?.kind === 'error' && action.feedback.conflict
  const disabled = query.status !== 'success' || action.busy || Boolean(action.disabledReason) || conflict || action.rejected

  return (
    <div className="max-w-5xl space-y-4">
      <Link to={back}>{t('common.backToList')}</Link>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {fact && (
        <>
          <h2 className="break-words">{fact.subject}</h2>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)]">
            <dt>{t('knowledge.fact.project')}</dt><dd>{project.name}</dd>
            <dt>{t('knowledge.fact.appliesTo')}</dt><dd>{fact.applies_to || t('knowledge.unspecified')}</dd>
          </dl>
          {fact.archived_at && (
            <AuditEvent label={t('knowledge.archived')} actor={fact.archived_by} timestamp={fact.archived_at} />
          )}
          {fact.pending.length > 1 && (
            <label className="flex flex-wrap items-center gap-2">
              {t('knowledge.fact.selectCandidate')}
              <select className="max-w-full rounded border border-input bg-background p-1" value={candidate?.id} onChange={(event) => setCandidateId(event.target.value)}>
                {fact.pending.map((revision) => <option key={revision.id} value={revision.id}>{revision.id}</option>)}
              </select>
            </label>
          )}
          {candidate ? <Comparison current={fact.current} candidate={candidate} /> : (
            <RecordSection title={t('knowledge.fact.current')}>
              {fact.current
                ? <RevisionDetails revision={fact.current} />
                : <p className="m-0">{t('knowledge.fact.noCurrent')}</p>}
            </RecordSection>
          )}
          {candidate && !fact.archived_at && (
            <Button
              data-action-id="fact.confirm"
              variant="primary"
              disabled={disabled}
              loading={action.busy}
              onClick={(event) => void action.submit({
                id: 'fact.confirm', label: 'knowledge.fact.confirm',
                target: `${fact.subject} (${candidate.id})`,
                run: (csrf) => confirmFact(project.id, fact.id, candidate.id, fact.current_revision_id, csrf),
              }, event.currentTarget)}
            >
              {t('knowledge.fact.confirm')}
            </Button>
          )}
          {evidence === fact.current?.id && candidate && fact.current && (
            <RecordSection title={t('knowledge.fact.matchedEvidence', { revision: fact.current.id })}>
              <RecordText text={fact.current.evidence} />
            </RecordSection>
          )}
          <RecordSection title={t('knowledge.fact.history')}>
            {fact.history.length === 0 ? <p className="m-0">{t('knowledge.fact.noHistory')}</p> : fact.history.map((revision) => {
              const stale = !revision.confirmed_at && revision.base_revision_id !== fact.current_revision_id
              return (
                <details className="border-b border-border py-2" key={revision.id} open={revision.id === evidence || undefined}>
                  <summary className="cursor-pointer break-all">
                    {revision.id} {stale && <Badge>{t('knowledge.fact.stale')}</Badge>}
                  </summary>
                  <RevisionDetails revision={revision} />
                </details>
              )
            })}
          </RecordSection>
          <RecordSection title={t('knowledge.source.title')}><SourceDetails source={fact.source} /></RecordSection>
          {!fact.archived_at && (
            <Button variant="ghost" disabled={disabled} onClick={(event) => {
              archiveButton.current = event.currentTarget
              setArchiveOpen(true)
            }}>
              {t('knowledge.fact.archive')}
            </Button>
          )}
          <ConfirmDialog
            open={archiveOpen}
            title={t('knowledge.fact.archive')}
            actionId="fact.archive"
            confirmLabel={t('knowledge.fact.archiveThis')}
            onCancel={() => { setArchiveOpen(false); archiveButton.current?.focus() }}
            onConfirm={() => {
              setArchiveOpen(false)
              void action.submit({
                id: 'fact.archive', label: 'knowledge.fact.archive',
                target: fact.subject, run: (csrf) => archiveFact(project.id, fact.id, csrf),
              }, archiveButton.current)
            }}
          >
            {t('knowledge.fact.archiveDescription')}
          </ConfirmDialog>
          <ConfirmationFeedback state={action} back={back} />
        </>
      )}
    </div>
  )
}

export function ProjectFactsTab({ project }: { project: Project }) {
  const [params] = useSearchParams()
  const id = params.get('fact')
  const evidence = params.get('evidence')
  if (!id) return <FactsList key={params.get('factQuery') ?? ''} project={project} params={params} />

  const back = new URLSearchParams(params)
  back.delete('fact')
  back.delete('evidence')
  return <FactRecord key={id} project={project} id={id} evidence={evidence} back={`?${back}`} />
}

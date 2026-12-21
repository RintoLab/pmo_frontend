import { useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { BookOpen, Check, Folder, GitCompareArrows, History, X } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { confirmRevision, getKnowledge, getRevisionSnapshot, matchesSelection, rejectRevision, type FactClassification, type KnowledgeKind, type RevisionSnapshot } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import type { MessageKey } from '@/i18n'
import { useT } from '@/i18n/context'
import { habitBreadcrumbName } from './habitDisplayName'
import { AuditEvent, Disclosure, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels, RecordSection, RecordText, SourceDetails, TimeStamp } from './KnowledgeUI'
import { ResourceExploration } from './ResourceExploration'
import { RevisionComparison, SnapshotBody, SnapshotVersion } from './RevisionReader'
import { statusKeys } from './revisionStatus'

import { LinkedCases } from './LinkedCases'
import { safeCaseReturn, useCaseCopy } from '@/pages/cases/casePresentation'

const loadRecord = async (kind: KnowledgeKind, id: string, pin: string | null, signal: AbortSignal) =>
  kind === 'fact' ? getKnowledge('fact', id, signal, { revisionId: pin }) : getKnowledge('habit', id, signal, { revisionId: pin })
type RecordData = Awaited<ReturnType<typeof loadRecord>>
const factStatuses = { current: 'current_confirmed', pending: 'current_pending', historical: 'historical_confirmed', stale: 'superseded', rejected: 'rejected' } as const

export function KnowledgeRecord({ kind, id }: { kind: KnowledgeKind; id: string }) {
  const [params] = useSearchParams()
  const key = JSON.stringify([kind, id, params.get('review'), params.get('evidence'), params.get('view')])
  return <KnowledgeRecordView key={key} kind={kind} id={id} params={params} />
}

function KnowledgeRecordView({ kind, id, params }: { kind: KnowledgeKind; id: string; params: URLSearchParams }) {
  const t = useT()
  const copy = useCaseCopy()
  const location = useLocation()
  const review = params.get('review')
  const evidence = kind === 'fact' ? params.get('evidence') : null
  const pin = evidence ?? review
  const mode = params.get('view')
  const listPath = `/${kind}s`
  const recordPath = kind === 'fact' ? listPath : `${listPath}/${encodeURIComponent(id)}`
  const recordParams = new URLSearchParams(params)
  for (const key of ['review', 'evidence', 'view']) recordParams.delete(key)
  const listParams = new URLSearchParams(recordParams)
  listParams.delete('fact')
  const listBack = withQuery(listPath, listParams)
  const currentLink = withQuery(recordPath, new URLSearchParams([...recordParams, ['view', 'current']]))
  const historyLink = withQuery(recordPath, new URLSearchParams([...recordParams, ['view', 'history']]))
  const revisionLink = (rid: string) => withQuery(recordPath, new URLSearchParams([...recordParams, ['review', rid]]))
  const query = useAsync(signal => loadRecord(kind, id, pin, signal), [kind, id, pin])
  const data = query.status === 'success' ? query.data : null
  const label = data?.tab === 'fact' ? data.detail.subject : data && habitBreadcrumbName(data.detail)
  const typeLabel = t(kind === 'fact' ? 'knowledge.reader.fact' : 'knowledge.reader.habit')
  const listLabel = t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits')
  const pending = data?.tab === 'fact' ? data.detail.pending[0]?.id : data?.detail.pending_revision_id
  const current = data?.detail.current_revision_id ?? null
  const history = pin === null && mode === 'history'
  const redirectToPending = pin === null && !history && (mode !== 'current' || !current) && !data?.detail.archived_at ? pending : null
  // Archived records have no default Case selection. Their former confirmed
  // revision can still be read from the authorized, immutable revision entry.
  const archivedHead = pin === null && !history && data?.selected_revision === null && data.detail.archived_at ? current : null
  const selected = pin ?? (history || redirectToPending ? null : data?.selected_revision?.revision_id ?? archivedHead)
  const allowComparison = review !== null && evidence === null
  const snapshot = useAsync(async signal => {
    if (selected === null) return null
    const revision = await getRevisionSnapshot(kind, id, selected, signal)
    const base = allowComparison && revision.reviewable && revision.base_revision_id !== null
      ? await getRevisionSnapshot(kind, id, revision.base_revision_id, signal) : null
    return { revision, base, compared: allowComparison }
  }, [kind, id, selected, allowComparison])
  // useAsync retains the previous value while loading and until its next effect.
  // Match both the explicit pin and mode before using the snapshot to enable a write.
  const shown = snapshot.status === 'success' && snapshot.data?.revision.revision_id === selected &&
    snapshot.data.compared === allowComparison ? snapshot.data : null
  const agrees = shown !== null && query.status === 'success' && matchesSelection(data?.selected_revision, shown.revision,
    allowComparison, shown.base)
  const live = agrees ? shown?.revision : undefined
  const reloadBoth = () => Promise.all([query.reload(), snapshot.reload()])
  const archived = Boolean(live?.archived_at || data?.detail.archived_at)
  const livePending = live ? live.pending_revision_id : pending
  const liveCurrent = live ? live.current_revision_id : current
  const archivedSnapshot = archivedHead !== null && shown?.revision.current_revision_id === archivedHead &&
    shown.revision.archived_at === data?.detail.archived_at && shown.revision.classification === 'current_confirmed' &&
    !shown.revision.reviewable
  const currentChanged = shown && !agrees && !archivedSnapshot
  const view = history || (pin !== null && (evidence !== null || (live && !live.reviewable && pin !== liveCurrent))) ? 'history' :
    allowComparison && live?.reviewable ? 'pending' : 'current'

  const [decision, setDecision] = useState<{ pin: string; state: 'busy' | 'message' | 'error'; key?: MessageKey; error?: ApiError } | null>(null)
  const running = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const busy = decision?.state === 'busy'
  const feedback = decision?.pin === selected ? decision : null
  const canReview = agrees && allowComparison && live?.reviewable && !archived &&
    (live.base_revision_id === null || shown?.base?.revision_id === live.base_revision_id)

  async function decide(action: 'confirm' | 'reject') {
    if (!canReview || !live || running.current) return
    const target = live.revision_id
    running.current = true
    setDecision({ pin: target, state: 'busy' })
    let outcome: NonNullable<typeof decision>
    try {
      const status = action === 'confirm' ? await confirmRevision(kind, id, target, live.current_revision_id) : await rejectRevision(kind, id, target)
      outcome = { pin: target, state: 'message', key: action === 'reject' ? 'knowledge.review.rejectionSaved' :
        status === 'already_confirmed' ? 'knowledge.action.alreadyConfirmed' : 'knowledge.action.confirmed' }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) outcome = { pin: target, state: 'message', key: 'knowledge.review.conflict' }
      else if (error instanceof ApiError && error.status >= 400 && error.status < 500) outcome = { pin: target, state: 'error', error }
      else outcome = { pin: target, state: 'message', key: 'knowledge.action.unknown' }
    }
    // Regardless of response, re-read before offering another decision. Never resubmit
    // against a new candidate (the review URL remains pinned to the original target).
    if (mounted.current) {
      await reloadBoth()
      if (mounted.current) setDecision(outcome)
    }
    running.current = false
  }

  const workbench = useContext(WorkbenchContext)
  const dismiss = workbench?.dismissMobilePanel
  const navLink = (to: string, active: boolean, icon: React.ReactNode, text: string) => (
    <Link to={to} className="workbench-filter" aria-current={active ? 'page' : undefined} onClick={dismiss}>{icon}{text}</Link>
  )
  const status = archived ? 'knowledge.archived' : live?.classification && pin !== null ? statusKeys[live.classification] :
    livePending ? (liveCurrent ? 'knowledge.fact.correction' : 'knowledge.reader.firstPending') :
      liveCurrent ? 'knowledge.confirmed' : 'knowledge.reader.noCurrent'

  return (
    <>
      <WorkbenchLocation ancestors={[{ label: listLabel, to: listBack }]} current={label || typeLabel} />
      <WorkbenchPanel>
        <div className="space-y-3 p-2">
          {safeCaseReturn(location.state, '').startsWith('/cases/') && <Link to={safeCaseReturn(location.state, '/cases')}>{copy('Back to case', '返回案例')}</Link>}
          <nav aria-label={t('knowledge.reader.navigation')} className="flex flex-col gap-0.5">
            {livePending && !archived ? navLink(revisionLink(livePending), view === 'pending', <GitCompareArrows aria-hidden />, t('knowledge.reader.pending')) :
              <button type="button" className="workbench-filter opacity-60" disabled><GitCompareArrows aria-hidden />{t('knowledge.reader.pending')}<span className="ml-auto shrink-0 text-xs">{t('knowledge.reader.noPending')}</span></button>}
            {(liveCurrent || !livePending) && navLink(currentLink, view === 'current', <BookOpen aria-hidden />, t('knowledge.reader.current'))}
            {data && navLink(historyLink, view === 'history', <History aria-hidden />, t('knowledge.reader.history'))}
          </nav>
          {canReview && live && (
            <section aria-label={t('knowledge.reader.actions')} className="space-y-2 border-t border-border px-2 pt-3">
              <h2 className="m-0 flex flex-wrap items-center justify-between gap-1 font-sans text-sm">{t('knowledge.reader.actions')}<SnapshotVersion revision={live} /></h2>
              <Button size="sm" variant="primary" className="w-full" data-action-id={`${kind}.confirm`} disabled={busy} onClick={() => { dismiss?.(); void decide('confirm') }}><Check aria-hidden />{t('knowledge.reader.confirm')}</Button>
              <Button size="sm" variant="danger" className="w-full" data-action-id={`${kind}.reject`} disabled={busy} onClick={() => { dismiss?.(); void decide('reject') }}><X aria-hidden />{t('knowledge.reader.reject')}</Button>
            </section>
          )}
          {data && <section className="space-y-2 border-t border-border px-2 pt-3" hidden={history || evidence !== null || archived || Boolean(redirectToPending) || !(live || (pin === null && selected === null))}>
            <h2 className="m-0 font-sans text-sm">{t('knowledge.reader.followUp')}</h2>
            <ResourceExploration kind={kind} id={id} label={kind === 'fact' && label ? `${typeLabel} · ${label}` : typeLabel}
              available={query.status === 'success' && !archived && evidence === null && !history && !redirectToPending && Boolean(live || (pin === null && selected === null))} />
          </section>}
          {data && <Disclosure className="border-x-0 border-b-0 rounded-none bg-transparent" summary={<><Folder aria-hidden className="size-4" />{t('knowledge.reader.materials')}</>}>
            <RecordMaterials data={data} />
          </Disclosure>}
        </div>
      </WorkbenchPanel>
      {data && workbench?.status && createPortal(<span>{t(status)}</span>, workbench.status)}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto min-[900px]:overflow-hidden">
        {feedback?.error && <KnowledgeError error={feedback.error} />}
        {feedback?.key && <Alert variant={feedback.key === 'knowledge.review.conflict' || feedback.key === 'knowledge.action.unknown' ? 'warning' : 'success'}>{t(feedback.key)}</Alert>}
        {query.status === 'loading' && <KnowledgeLoading />}
        {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} back={listBack} />}
        {query.status === 'success' && redirectToPending && <Navigate replace to={revisionLink(redirectToPending)} state={location.state} />}
        {query.status === 'success' && !redirectToPending && (history ? (
          <ReadingPage><h1>{t('knowledge.reader.history')}</h1><RevisionHistory data={query.data} link={revisionLink} /></ReadingPage>
        ) : selected === null ? (
          <ReadingPage><h1>{t('knowledge.reader.current')}</h1><p>{t('knowledge.reader.noCurrent')}</p></ReadingPage>
        ) : snapshot.status === 'error' ? (
          <ReadingPage><KnowledgeError error={snapshot.error} retry={reloadBoth} /><ViewLinks current={currentLink} pending={livePending ? revisionLink(livePending) : undefined} /></ReadingPage>
        ) : !shown ? <KnowledgeLoading /> : currentChanged ? (
          <ReadingPage>
            <Alert variant="warning">{copy('The knowledge reads no longer agree. Reload this revision before reviewing it.', '两次知识读取不一致，请重新读取同一版本后再核对。')}</Alert>
            <Button size="sm" onClick={() => void reloadBoth()}>{t('knowledge.action.reload')}</Button>
          </ReadingPage>
        ) : allowComparison && shown.revision.reviewable && !archived ? (
          <RevisionComparison key={shown.revision.revision_id} kind={kind} candidate={shown.revision} base={shown.base} />
        ) : (
          <ReadingPage>
            {pin !== null && <h1>{t(evidence !== null ? 'knowledge.reader.evidenceBookmark' : 'knowledge.reader.snapshot')}</h1>}
            {pin === null && <h1 className="sr-only">{t('knowledge.reader.current')}</h1>}
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{t(archived ? 'knowledge.archived' : statusKeys[shown.revision.classification])}</span><SnapshotVersion revision={shown.revision} />
              {(pin !== null || archived) && <span>{t('knowledge.reader.readOnly')}</span>}
            </p>
            {pin !== null && shown.revision.classification === 'superseded' && !archived && feedback?.key !== 'knowledge.review.conflict' &&
              <Alert variant="warning">{t('knowledge.review.staleNotice')}</Alert>}
            <SnapshotBody key={selected} kind={kind} revision={shown.revision} evidenceBookmark={evidence !== null} />
            <ViewLinks current={pin !== null && liveCurrent ? currentLink : undefined} pending={livePending && livePending !== selected && !archived ? revisionLink(livePending) : undefined} />
          </ReadingPage>
        ))}
        <div className="min-h-0 shrink-0 px-4 pb-3 empty:hidden min-[900px]:max-h-[45%] min-[900px]:overflow-auto sm:px-8">
          <LinkedCases rows={agrees && !busy && !history && !redirectToPending ? data?.cases : undefined}
            kind={kind} id={id} blocked={busy} refresh={reloadBoth} />
        </div>
      </div>
    </>
  )
}

function withQuery(path: string, params: URLSearchParams) {
  return params.size ? `${path}?${params}` : path
}

function ReadingPage({ children }: { children: React.ReactNode }) {
  return <article className="min-h-0 flex-1 overflow-auto bg-card"><div className="mx-auto max-w-3xl space-y-4 px-4 py-6 [overflow-wrap:anywhere] sm:px-8 sm:py-12">{children}</div></article>
}

function ViewLinks({ current, pending }: { current?: string; pending?: string }) {
  const t = useT()
  return <div className="flex flex-wrap gap-3 pt-3 empty:hidden">
    {current && <Link to={current}>{t('knowledge.reader.current')}</Link>}
    {pending && <Link to={pending}>{t('knowledge.reader.pending')}</Link>}
  </div>
}

function RevisionHistory({ data, link }: { data: RecordData; link: (rid: string) => string }) {
  const t = useT()
  const rows: (Pick<RevisionSnapshot, 'revision_id' | 'content_seq' | 'proposed_at' | 'statement'> & { classification: FactClassification })[] = data.tab === 'habit'
    ? data.detail.revisions.map(r => ({ ...r, statement: r.body }))
    : [...(data.detail.current ? [data.detail.current] : []), ...data.detail.pending, ...data.detail.history]
      .map(r => ({ ...r, revision_id: r.id, classification: factStatuses[r.state] }))
  // Both projections return UTC timestamps; preserve sub-millisecond precision on ties.
  rows.sort((a, b) => Date.parse(b.proposed_at) - Date.parse(a.proposed_at) ||
    b.proposed_at.replace(/Z$/, '').localeCompare(a.proposed_at.replace(/Z$/, '')) || b.revision_id.localeCompare(a.revision_id))
  return rows.length ? <ul className="m-0 list-none divide-y divide-border border-y border-border p-0">
    {rows.map(row => <li key={row.revision_id}>
      <Link to={link(row.revision_id)} className="block space-y-1 py-3 text-inherit no-underline hover:bg-muted/50 hover:no-underline">
        <span className="flex flex-wrap items-center gap-2 text-sm"><strong>{t(statusKeys[row.classification])}</strong><SnapshotVersion revision={row} /><TimeStamp value={row.proposed_at} /></span>
        <span className="line-clamp-2 text-muted-foreground"><MarkdownSummary text={row.statement} /></span>
      </Link>
    </li>)}
  </ul> : <p>{t('knowledge.fact.noHistory')}</p>
}

function RecordMaterials({ data }: { data: RecordData }) {
  const t = useT()
  const record = data.detail
  return <div className="space-y-2">
    {data.tab === 'habit' && data.detail.reference && <RecordSection title={t('knowledge.habit.reference')}><RecordText text={data.detail.reference} /></RecordSection>}
    <RecordLabels labels={data.labels} />
    <RecordSection title={t('knowledge.source.title')}>
      {data.tab === 'habit' && <AuditEvent label={t('knowledge.registered')} timestamp={data.detail.registered_at} />}
      {record.archived_at && <AuditEvent label={t('knowledge.archived')} actor={record.archived_by} timestamp={record.archived_at} />}
      <SourceDetails source={record.registered_via} compact />
    </RecordSection>
    {data.tab === 'habit' && data.detail.skills.length > 0 && <RecordSection title={t('knowledge.habit.relatedSkills')}>
      <ul className="m-0 list-none space-y-1 p-0">{data.detail.skills.map(skill => <li key={skill.id}><Link to={`/skills/${encodeURIComponent(skill.id)}`}>{skill.name}</Link></li>)}</ul>
    </RecordSection>}
    <RecordChanges changes={data.changes} />
  </div>
}

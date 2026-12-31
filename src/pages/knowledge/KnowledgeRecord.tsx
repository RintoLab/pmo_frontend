import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { Link, useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom'
import { BookOpen, Folder, History, PencilLine } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { decideKnowledge, knowledgeRevisionPath, readKnowledgeApproval, readKnowledgeDirectory,
  readKnowledgeEffective, readKnowledgeExact, readManagementRecord } from '@/api/knowledgeRevisions'
import { BusinessComparison } from '@/components/docs/BusinessComparison'
import { DocumentLabels } from '@/components/labels/ResourceLabels'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import { WorkbenchAuxSection } from '@/components/docs/WorkbenchAuxSection'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { readChainProblem, sameRevision, type KnowledgeObject, type KnowledgeRevisionIdentity } from '@/lib/businessRevision'
import { KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels, RecordSection, RecordText, TimeStamp } from './KnowledgeUI'
import { KnowledgeProposalPane } from './KnowledgeProposalPane'
import { LinkedCases } from './LinkedCases'
import { ResourceExploration } from './ResourceExploration'
import { SnapshotVersion } from './RevisionReader'
import { statusKeys } from './revisionStatus'
import { useCaseCopy } from '@/pages/cases/casePresentation'

function version(revision: KnowledgeRevisionIdentity) {
  return <SnapshotVersion revision={{ revision_id: revision.revisionId, content_seq: revision.source === 'habit' ? revision.contentSeq : undefined }} />
}

function identityMatches(key: string, target: KnowledgeObject) {
  const url = new URL(key, 'https://local.invalid')
  return target.source === 'fact' ? url.pathname === '/facts' && url.searchParams.get('fact') === target.id
    : url.pathname === `/habits/${encodeURIComponent(target.id)}`
}

export function KnowledgeRecord({ kind, id }: { kind: KnowledgeObject['source']; id: string }) {
  const [params] = useSearchParams()
  const t = useT()
  const chat = useBusinessDraftChat()
  const channel = useDraftBookCredentialLoss()
  const target = { source: kind, id } as const
  const [lost, setLost] = useState<'accessLost' | 'committed' | 'resume' | null>(null)
  const [epoch, setEpoch] = useState(0)
  const [auxTarget, setAuxTarget] = useState<HTMLDivElement | null>(null)
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
  const dirty = useRef(false)
  const onDirty = useCallback((value: boolean) => { dirty.current = value }, [])
  const lose = useCallback((committed: boolean, error?: ApiError) => {
    chat?.clearDraftLink(key => identityMatches(key, { source: kind, id }))
    dirty.current = false
    setLost(committed ? 'committed' : 'accessLost')
    if (error?.status === 401) channel?.report(error)
  }, [chat, channel, kind, id])
  useLayoutEffect(() => channel?.subscribe(() => lose(false)), [channel, lose])
  useLayoutEffect(() => {
    const clear = () => { dirty.current = false; setLost('resume') }
    window.addEventListener('pagehide', clear)
    return () => window.removeEventListener('pagehide', clear)
  }, [])
  useBlocker(({ currentLocation, nextLocation }) => dirty.current && (
    currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search) && !window.confirm(t('knowledge.c.discard')))
  useBeforeUnload(event => { if (dirty.current) { event.preventDefault(); event.returnValue = '' } })

  const base = kind === 'fact' ? '/facts' : `/habits/${encodeURIComponent(id)}`
  function href(next: Record<string, string> = {}) {
    const values = new URLSearchParams(next)
    if (kind === 'fact') values.set('fact', id)
    return `${base}${values.size ? `?${values}` : ''}`
  }
  const evidence = kind === 'fact' ? params.get('evidence') : null
  const review = params.get('review')
  const pin = evidence ?? params.get('revision') ?? review
  const approval = review !== null && pin === review && evidence === null && params.get('revision') === null
  const view = pin ? 'exact' : params.get('view')
  const history = view === 'history', management = view === 'management', propose = view === 'propose'
  const list = `/${kind}s`
  const typeLabel = t(kind === 'fact' ? 'knowledge.reader.fact' : 'knowledge.reader.habit')
  const dismiss = useContext(WorkbenchContext)?.dismissMobilePanel
  const contextKey = JSON.stringify([kind, id, view, pin, approval, params.get('cursor'), params.get('discussion'), epoch])

  return <>
    <WorkbenchLocation ancestors={[{ label: t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits'), to: list }]} current={typeLabel} />
    <WorkbenchPanel>
      <nav aria-label={t('knowledge.reader.navigation')} className="flex flex-col gap-0.5 p-2">
        <Link to={href()} className="workbench-filter" onClick={dismiss}><BookOpen aria-hidden />{t('knowledge.reader.current')}</Link>
        <Link to={href({ view: 'history' })} className="workbench-filter" onClick={dismiss}><History aria-hidden />{t('knowledge.reader.history')}</Link>
        <Link to={href({ view: 'management' })} className="workbench-filter" onClick={dismiss}><Folder aria-hidden />{t('knowledge.c.manage')}</Link>
        <Link to={href({ view: 'propose' })} className="workbench-filter" onClick={dismiss}><PencilLine aria-hidden />{t('knowledge.c.propose')}</Link>
      </nav>
      <div ref={setAuxTarget} className="empty:hidden" />
      <div ref={setOutlineTarget} className="px-2 pb-3 empty:hidden" />
    </WorkbenchPanel>
    {lost ? <Page><Alert>{t(`knowledge.c.${lost}`)}</Alert><Button onClick={() => { setEpoch(x => x + 1); setLost(null) }}>{t('knowledge.c.reload')}</Button></Page>
      : history ? <HistoryPage key={contextKey} target={target} cursor={params.get('cursor')} pageUrl={next => href(next === null ? { view: 'history' } : { view: 'history', cursor: next })} onLost={lose} />
      : management ? <ManagementPage key={contextKey} target={target} approvalUrl={rid => href({ review: rid })} proposeUrl={href({ view: 'propose' })} listUrl={`${list}?projection=management`} onLost={lose} />
      : propose ? <KnowledgeProposalPane key={contextKey} target={target} onDirty={onDirty} onLost={lose} />
      : <ReadPage key={contextKey} target={target} pin={pin} approval={approval} evidence={evidence !== null} root={params.get('discussion') ?? undefined}
          approvalUrl={rid => href({ review: rid })} onDirty={onDirty} onLost={lose} auxTarget={auxTarget} outlineTarget={outlineTarget} onDismissPanel={dismiss} />}
  </>
}

type Lost = (committed: boolean, error?: ApiError) => void
function Page({ children }: { children: React.ReactNode }) {
  return <article className="min-h-0 flex-1 space-y-4 overflow-auto wrap-anywhere px-4 py-6 sm:px-8">{children}</article>
}
function HistoryPage({ target, cursor, pageUrl, onLost }: { target: KnowledgeObject; cursor: string | null; pageUrl: (cursor: string | null) => string; onLost: Lost }) {
  const t = useT()
  const query = useAsync(signal => readKnowledgeDirectory(target, cursor === null ? {} : { cursor }, signal), [], {
    clearOnError: true, onError: error => { if (readChainProblem(error) === 'access-lost') onLost(false, error) },
  })
  return <Page><h1>{t('knowledge.reader.history')}</h1>
    {query.status === 'loading' && <KnowledgeLoading />}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {query.status === 'success' && <>
      {query.data.rows.length === 0 ? <p>{t('knowledge.fact.noHistory')}</p> : <ul className="list-none divide-y divide-border p-0">
        {query.data.rows.map(row => <li key={row.revision.revisionId} className="py-3"><Link to={knowledgeRevisionPath(row.revision)}>
          {version(row.revision)} · {t(statusKeys[row.classification])}
        </Link>{row.proposedAt && <span className="ml-2"><TimeStamp value={row.proposedAt} /></span>}</li>)}
      </ul>}
      {cursor !== null && <Link to={pageUrl(null)}>{t('knowledge.c.reload')}</Link>}
      {query.data.next !== null && query.data.next !== cursor && <p><Link to={pageUrl(query.data.next)}>{t('resolve.next')}</Link></p>}
    </>}
  </Page>
}

function ManagementPage({ target, approvalUrl, proposeUrl, listUrl, onLost }: { target: KnowledgeObject; approvalUrl: (rid: string) => string; proposeUrl: string; listUrl: string; onLost: Lost }) {
  const t = useT()
  const query = useAsync(signal => readManagementRecord(target, signal), [], { clearOnError: true,
    onError: error => { if (error.status === 401) onLost(false, error) } })
  return <Page><h1>{t('knowledge.c.manage')}</h1><p><Link to={listUrl}>{t('knowledge.c.manage')} · {t('knowledge.library')}</Link></p>
    {query.status === 'loading' && <KnowledgeLoading />}
    {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
    {query.status === 'success' && <>
      <h2>{query.data.title || target.id}</h2>
      {query.data.archived && <p>{t('knowledge.archived')} · {t('knowledge.reader.readOnly')}</p>}
      {query.data.contentSeq !== undefined && <p>v{query.data.contentSeq}</p>}
      {query.data.current !== null ? <p><Link to={knowledgeRevisionPath({ ...target, revisionId: query.data.current })}>
        {t('knowledge.reader.current')} · {query.data.current}{query.data.archived ? ` · ${t('knowledge.reader.readOnly')}` : ''}
      </Link></p> : <p>{t('knowledge.c.noCurrent')}</p>}
      {query.data.pending !== null ? <p><Link to={approvalUrl(query.data.pending)}>{t('knowledge.c.approval')} · {query.data.pending}</Link></p>
        : <p>{t('knowledge.reader.noPending')}</p>}
      {!query.data.archived && (query.data.current !== null || query.data.canResubmit) && <Link to={proposeUrl}>{t('knowledge.c.propose')}</Link>}
      {query.data.current === null && query.data.pending === null && (query.data.contentDocumentId ?
        <DocumentLabels documentId={query.data.contentDocumentId} title={query.data.title || target.id} editable={!query.data.archived}
          recheckHost={async signal => {
            const current = await readManagementRecord(target, signal)
            return current.contentDocumentId === query.data?.contentDocumentId && !current.archived &&
              current.current === null && current.pending === null
          }} /> :
        <section aria-label={t('labels.body')}><h3>{t('labels.body')}</h3><p>{t('labels.denied')}</p></section>)}
    </>}
  </Page>
}

async function readPage(target: KnowledgeObject, pin: string | null, signal: AbortSignal) {
  if (pin !== null) return { exact: await readKnowledgeExact({ ...target, revisionId: pin }, signal, { includeCases: true }), effective: null }
  // Resolve the effective pointer and then read exactly that version. No management fallback.
  for (let attempt = 0; attempt < 2; attempt++) {
    const effective = await readKnowledgeEffective(target, signal)
    const exact = await readKnowledgeExact(effective.detail.revision, signal, { includeCases: true })
    if (sameRevision(exact.revision, effective.detail.revision) && exact.classification === 'current_confirmed' && !exact.archived) {
      if (effective.detail.contentDocumentId && effective.detail.contentDocumentId !== exact.contentRef.documentId) {
        throw new ApiError({ status: 200, code: 'invalid_response', message: 'Mismatched knowledge document' })
      }
      return { exact, effective }
    }
  }
  throw new ApiError({ status: 409, code: 'knowledge_read_changed', message: 'The effective version changed' })
}

function ReadPage({ target, pin, approval, evidence, root, approvalUrl, onDirty, onLost, auxTarget, outlineTarget, onDismissPanel }: {
  target: KnowledgeObject; pin: string | null
  approval: boolean; evidence: boolean; root?: string; approvalUrl: (rid: string) => string
  onDirty: (dirty: boolean) => void; onLost: Lost
  auxTarget?: HTMLElement | null; outlineTarget?: HTMLElement | null; onDismissPanel?: () => void
}) {
  const t = useT()
  const copy = useCaseCopy()
  const active = useRef(false)
  const running = useRef(false)
  const [action, setAction] = useState<'confirm' | 'reject' | null>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<'submitted' | 'changed' | 'unknown' | 'alreadyProcessed' | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [currentAfter, setCurrentAfter] = useState<KnowledgeRevisionIdentity | null>(null)
  const decisionReads = useRef<AbortController | null>(null)
  const previouslyVisible = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false; decisionReads.current?.abort() }
  }, [])
  const accessOptions = { clearOnError: true, onError: (err: ApiError) => {
    if (err.status === 401 || (previouslyVisible.current && readChainProblem(err) === 'access-lost')) onLost(false, err)
  } }
  const query = useAsync(async signal => {
    const page = await readPage(target, pin, signal)
    if (!signal.aborted) previouslyVisible.current = true
    return page
  }, [], accessOptions)
  const approvalView = useAsync(async signal => {
    if (!approval || pin === null) return null
    const grant = await readKnowledgeApproval({ ...target, revisionId: pin }, signal)
    const base = grant.canConfirm || grant.canReject ? grant.base === null ? null : await readKnowledgeExact({ ...target, revisionId: grant.base }, signal) : null
    return { grant, base }
  }, [], { clearOnError: true, onError: err => { if (err.status === 401) onLost(false, err) } })
  const exact = query.status === 'success' ? query.data.exact : null
  const grant = approvalView.status === 'success' ? approvalView.data : null
  const ready = !!(approval && grant && exact?.classification === 'current_pending' && exact.reviewable === true &&
    exact.pendingRevisionId === exact.revision.revisionId && exact.base === grant.grant.base &&
    exact.currentRevisionId === grant.grant.base && !exact.archived &&
    (grant.base === null || (grant.base.revision.revisionId === grant.grant.base &&
      grant.base.classification === 'current_confirmed' && !grant.base.archived)))
  const approvalFailed = approval && approvalView.status === 'error' && ![403, 404].includes(approvalView.error.status)
  const approvalMismatch = !!(approval && exact && (
    (grant !== null && !ready) ||
    (approvalView.status === 'error' && approvalView.error.status === 404 && exact.classification === 'current_pending' && !exact.archived)
  ))
  const canConfirm = ready && grant.grant.canConfirm
  const canReject = ready && grant.grant.canReject
  const reloadQuery = query.reload
  const reloadApproval = approvalView.reload
  const reloadBoth = useCallback(async () => {
    await Promise.all([reloadQuery(), reloadApproval()])
  }, [reloadQuery, reloadApproval])

  async function decide() {
    if (!exact || !grant || !action || (action === 'confirm' ? !canConfirm : !canReject) || running.current) return
    running.current = true; setBusy(true); setAction(null); setError(null); setOutcome(null); setCurrentAfter(null)
    decisionReads.current?.abort()
    const readback = new AbortController()
    decisionReads.current = readback
    let mayRead = true
    try {
      const result = await decideKnowledge(exact.revision, action, grant.grant.base)
      if (!active.current) return
      if (result === 'committed') { mayRead = false; onLost(true); return }
      setOutcome(result === 'already_processed' ? 'alreadyProcessed' : 'submitted')
    } catch (failure) {
      if (!active.current) return
      if (failure instanceof ApiError && failure.status === 401) { mayRead = false; onLost(false, failure); return }
      if (failure instanceof ApiError && failure.status === 409) setOutcome('changed')
      else if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500) setError(failure)
      else setOutcome('unknown')
    } finally {
      if (active.current && mayRead) {
        await Promise.all([query.reload(), approvalView.reload(), (async () => {
          try {
            const { detail } = await readKnowledgeEffective(target, readback.signal)
            if (active.current && !readback.signal.aborted) setCurrentAfter(detail.revision)
          } catch (cause) {
            if (active.current && !readback.signal.aborted && cause instanceof ApiError && cause.status === 401) onLost(false, cause)
          }
        })()])
        if (active.current) setBusy(false)
      }
      running.current = false
    }
  }
  const approvedView = ready && (canConfirm || canReject)
  const controls = approvedView ? <div className="flex flex-wrap gap-2">
    {canConfirm && <Button variant="primary" disabled={busy} data-action-id={`${target.source}.confirm`} onClick={() => setAction('confirm')}>{t('knowledge.reader.confirm')}</Button>}
    {canReject && <Button variant="danger" disabled={busy} data-action-id={`${target.source}.reject`} onClick={() => setAction('reject')}>{t('knowledge.reader.reject')}</Button>}
  </div> : null
  const feedback = <>
    {outcome && <Alert><span>{t(`knowledge.c.${outcome}`)}</span> {currentAfter && <Link to={knowledgeRevisionPath(currentAfter)}>{t('knowledge.reader.current')} · {version(currentAfter)}</Link>}</Alert>}
    {error && <KnowledgeError error={error} />}
    {approvalFailed && <KnowledgeError error={approvalView.error} retry={reloadBoth} />}
    {approvalMismatch && <Alert variant="warning">
      <span>{copy('The two knowledge reads no longer agree. Reload this revision before acting.', '两次知识读取不再一致，请先重新加载此版本再操作。')}</span>{' '}
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void reloadBoth()}>{t('knowledge.c.reload')}</Button>
    </Alert>}
  </>
  if (!exact) return <Page>{feedback}{query.error ? <KnowledgeError error={query.error} retry={query.reload} /> : <KnowledgeLoading />}</Page>

  const status = <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
    <span>{version(exact.revision)} · {t(exact.archived ? 'knowledge.archived' : statusKeys[exact.classification])}</span>
    {(pin !== null || exact.archived) && <span>· {t('knowledge.reader.readOnly')}</span>}
  </p>
  const effective = query.status === 'success' ? query.data.effective : null
  const title = exact.content.title
  const historical = exact.classification !== 'current_confirmed' && exact.classification !== 'current_pending'
  const bodyLabels = <DocumentLabels title={title || target.id} documentId={exact.contentRef.documentId}
    editable={!exact.archived && !busy} history={historical} recheckHost={async signal => {
      const current = await readKnowledgeExact(exact.revision, signal)
      return current.contentRef.documentId === exact.contentRef.documentId && !current.archived &&
        (current.classification === 'current_pending' || current.classification === 'current_confirmed')
    }} />
  const materialsSection = effective ? (
    <WorkbenchAuxSection title={t('knowledge.reader.materials')}>
      <RecordLabels labels={effective.labels} />
      {effective.detail.reference && <RecordSection title={t('knowledge.habit.reference')}><RecordText text={effective.detail.reference} /></RecordSection>}
      <RecordChanges changes={effective.changes} />
    </WorkbenchAuxSection>
  ) : null
  const exploration = effective && !exact.archived && <ResourceExploration kind={target.source} id={target.id} label={title || target.id} available
    revalidate={async () => {
      try {
        const { detail } = await readKnowledgeEffective(target, new AbortController().signal)
        return active.current && sameRevision(detail.revision, exact.revision)
      } catch (error) {
        if (active.current && error instanceof ApiError && readChainProblem(error) === 'access-lost') onLost(false, error)
        throw error
      }
    }} />
  const pendingLink = !approval && !evidence && pin !== null && exact.classification === 'current_pending' && !exact.archived
    ? <Link to={approvalUrl(pin)} className="text-sm text-primary underline">{t('knowledge.c.approval')}</Link> : null
  const dialog = action && approvedView && <ConfirmDialog open danger={action === 'reject'}
    title={t('knowledge.c.decision', { action: t(action === 'confirm' ? 'knowledge.reader.confirm' : 'knowledge.reader.reject'), id: exact.revision.revisionId })}
    onCancel={() => setAction(null)} onConfirm={() => void decide()}>{t('knowledge.c.decisionHint')}</ConfirmDialog>
  const canShowCases = !busy && !approvalMismatch && !approvalFailed && !(approval && approvalView.status === 'loading') && outcome !== 'changed'
  const linkedCases = canShowCases && exact.cases !== undefined
    ? <LinkedCases rows={exact.cases} kind={target.source} id={target.id} blocked={busy} refresh={reloadBoth} onNavigate={onDismissPanel} /> : null
  const linkedCasesSection = canShowCases && exact.cases !== undefined ? (
    <WorkbenchAuxSection title={copy('Linked cases', '关联案例')} count={exact.cases.length}>
      <LinkedCases embedded rows={exact.cases} kind={target.source} id={target.id} blocked={busy} refresh={reloadBoth} onNavigate={onDismissPanel} />
    </WorkbenchAuxSection>
  ) : null

  if (approvedView) return <Page>{feedback}{status}
    {grant.base ? <BusinessComparison view={{ kind: 'ready',
      before: { revision: grant.base.revision, title: grant.base.content.title, source: grant.base.content.markdown },
      after: { revision: exact.revision, title, source: exact.content.markdown } }} />
      : <><h1>{t('knowledge.reader.candidate')}</h1>
        <pre className="whitespace-pre-wrap wrap-anywhere">{title}{'\n'}{exact.content.markdown}</pre>
        <p>{t('knowledge.c.noCurrent')}</p>
      </>}
    {bodyLabels}{controls}{dialog}{linkedCases}
  </Page>
  const rev = exact.revision
  const auxContent = <>{materialsSection}{bodyLabels}{linkedCasesSection}</>
  return (
    <ConnectedRevisionReader
      key={`${exact.contentRef.documentId}:${exact.contentRef.revisionId}`}
      revisionRef={exact.contentRef}
      blocks={exact.blocks}
      title={title || target.id}
      enableReferenceResolution={false}
      readOnly={exact.archived}
      readOnlyReason={exact.archived ? t('knowledge.archived') : null}
      initialAnnotationId={root}
      auxTarget={auxTarget}
      auxContent={auxContent}
      outlineTarget={outlineTarget}
      onOutlineJump={onDismissPanel}
      chatTargetKey={knowledgeRevisionPath(rev)}
      reread={async (signal) => (await readPage(target, pin ?? null, signal)).exact.contentRef}
      onAccessLost={(result, err) => onLost(result === 'committed', err)}
      onDirtyChange={onDirty}
      statusLabel={rev.source === 'habit'
        ? t('knowledge.version', { version: rev.contentSeq })
        : rev.revisionId.length > 12 ? `${rev.revisionId.slice(0, 8)}…` : rev.revisionId}
      bannerSlot={<>{feedback}{!auxTarget && bodyLabels}</>}
      actionsSlot={(pendingLink || exploration) ? <>{pendingLink}{exploration}</> : undefined}
    />
  )
}

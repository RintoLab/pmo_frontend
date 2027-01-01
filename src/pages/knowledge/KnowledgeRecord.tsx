import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Check, Folder, History, PencilLine, X } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { decideKnowledge, knowledgeRevisionPath, readKnowledgeApproval, readKnowledgeDirectory,
  readKnowledgeEffective, readKnowledgeExact, readManagementRecord } from '@/api/knowledgeRevisions'
import { BusinessComparison } from '@/components/docs/BusinessComparison'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import { ReviewToolbar } from '@/components/docs/ReviewToolbar'
import { WorkbenchAuxSection } from '@/components/docs/WorkbenchAuxSection'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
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
  const [factTitle, setFactTitle] = useState('')
  const [auxTarget, setAuxTarget] = useState<HTMLDivElement | null>(null)
  const [casesTarget, setCasesTarget] = useState<HTMLDivElement | null>(null)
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
  const listParams = new URLSearchParams()
  for (const key of ['confirmed', 'label_id', 'label_ids', 'label_match', 'page', 'limit']) {
    const value = params.get(key)
    if (value !== null) listParams.set(key, value)
  }
  function href(next: Record<string, string> = {}) {
    const values = new URLSearchParams(listParams)
    for (const [key, value] of Object.entries(next)) values.set(key, value)
    if (kind === 'fact') values.set('fact', id)
    return `${base}${values.size ? `?${values}` : ''}`
  }
  const evidence = kind === 'fact' ? params.get('evidence') : null
  const review = params.get('review')
  const pin = evidence ?? params.get('revision') ?? review
  const approval = review !== null && pin === review && evidence === null && params.get('revision') === null
  const view = pin ? 'exact' : params.get('view')
  const history = view === 'history', management = view === 'management', propose = kind === 'habit' && view === 'propose'
  const list = `/${kind}s${listParams.size ? `?${listParams}` : ''}`
  const typeLabel = t(kind === 'fact' ? 'knowledge.reader.fact' : 'knowledge.reader.habit')
  const dismiss = useContext(WorkbenchContext)?.dismissMobilePanel
  const contextKey = JSON.stringify([kind, id, view, pin, approval, params.get('cursor'), params.get('discussion'), epoch])

  return <>
    <WorkbenchLocation ancestors={[{ label: t(kind === 'fact' ? 'knowledge.facts' : 'knowledge.habits'), to: list }]} current={factTitle || typeLabel} />
    <WorkbenchPanel>
      <div className={kind === 'fact' ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'}>
        <nav aria-label={t('knowledge.reader.navigation')} className="flex flex-col gap-0.5 p-2">
          {kind === 'fact' ? <div className="flex items-center gap-1">
            <Link to={list} className="workbench-filter min-w-0 flex-1" onClick={dismiss}>
              <ArrowLeft aria-hidden />{t('common.backToList')}
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="shrink-0" disabled={!!lost}
                  aria-label={t('knowledge.reader.history')} title={t('knowledge.reader.history')}>
                  <History aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              {!lost && <DropdownMenuContent align="end" collisionPadding={8}
                className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto">
                <DropdownMenuLabel>{t('knowledge.reader.history')}</DropdownMenuLabel>
                <FactHistoryItems target={target} href={href} pin={pin} onLost={lose} onNavigate={dismiss} />
              </DropdownMenuContent>}
            </DropdownMenu>
          </div> : <>
            <Link to={href()} className="workbench-filter" onClick={dismiss}><BookOpen aria-hidden />{t('knowledge.reader.current')}</Link>
            <Link to={href({ view: 'history' })} className="workbench-filter" onClick={dismiss}><History aria-hidden />{t('knowledge.reader.history')}</Link>
            <Link to={href({ view: 'management' })} className="workbench-filter" onClick={dismiss}><Folder aria-hidden />{t('knowledge.c.manage')}</Link>
            <Link to={href({ view: 'propose' })} className="workbench-filter" onClick={dismiss}><PencilLine aria-hidden />{t('knowledge.c.propose')}</Link>
          </>}
        </nav>
        <div ref={setAuxTarget} className="empty:hidden" />
        <div ref={setOutlineTarget} className={kind === 'fact'
          ? 'w-full border-t border-border py-1 empty:hidden'
          : 'px-2 pb-3 empty:hidden'} />
      </div>
      {kind === 'fact' && <div ref={setCasesTarget} className="fact-linked-cases min-h-0 shrink-0 basis-[30%] overflow-y-auto border-t border-border empty:hidden" />}
    </WorkbenchPanel>
    {lost ? <Page><Alert>{t(`knowledge.c.${lost}`)}</Alert><Button onClick={() => { setEpoch(x => x + 1); setLost(null) }}>{t('knowledge.c.reload')}</Button></Page>
      : history ? <HistoryPage key={contextKey} target={target} cursor={params.get('cursor')} pageUrl={next => href(next === null ? { view: 'history' } : { view: 'history', cursor: next })} onLost={lose} />
      : management ? <ManagementPage key={contextKey} target={target} approvalUrl={rid => href({ review: rid })} proposeUrl={kind === 'habit' ? href({ view: 'propose' }) : undefined} listUrl={`${list}${listParams.size ? '&' : '?'}projection=management`} onLost={lose} />
      : propose ? <KnowledgeProposalPane key={contextKey} target={target} onDirty={onDirty} onLost={lose} />
      : <ReadPage key={contextKey} casesTarget={casesTarget} onTitle={kind === 'fact' ? setFactTitle : undefined} target={target} pin={pin} approval={approval} evidence={evidence !== null} root={params.get('discussion') ?? undefined}
          approvalUrl={rid => href({ review: rid })} onDirty={onDirty} onLost={lose} auxTarget={auxTarget} outlineTarget={outlineTarget} onDismissPanel={dismiss} />}
  </>
}

type Lost = (committed: boolean, error?: ApiError) => void
function Page({ children }: { children: React.ReactNode }) {
  return <article className="min-h-0 flex-1 space-y-4 overflow-auto wrap-anywhere px-4 py-6 sm:px-8">{children}</article>
}
function FactHistoryItems({ target, href, pin, onLost, onNavigate }: {
  target: KnowledgeObject
  href: (params: Record<string, string>) => string
  pin: string | null
  onLost: Lost
  onNavigate?: () => void
}) {
  const t = useT()
  const [pages, setPages] = useState<string[]>([])
  const cursor = pages.at(-1)
  const query = useAsync(signal => readKnowledgeDirectory(target, { cursor }, signal), [cursor], {
    clearOnError: true, onError: error => { if (readChainProblem(error) === 'access-lost') onLost(false, error) },
  })
  if (query.status === 'error') return <DropdownMenuItem onSelect={event => {
    event.preventDefault()
    void query.reload()
  }}>{t('common.retry')}</DropdownMenuItem>
  if (query.status !== 'success') return <DropdownMenuItem disabled>{t('common.loading')}</DropdownMenuItem>
  const { rows, next } = query.data
  return <>
    {pages.length > 0 && <DropdownMenuItem onSelect={event => {
      event.preventDefault()
      setPages(pages.slice(0, -1))
    }}>{t('docs.pagination.previous')}</DropdownMenuItem>}
    {!rows.length && <DropdownMenuItem disabled>{t('knowledge.fact.noHistory')}</DropdownMenuItem>}
    {rows.map(({ revision, classification, proposedAt }) => {
      const id = revision.revisionId
      const current = pin ? pin === id : classification === 'current_confirmed'
      return <DropdownMenuItem key={id} asChild>
        <Link to={href(classification === 'current_pending' ? { review: id } : { revision: id })}
          onClick={onNavigate} aria-current={current ? 'page' : undefined}>
          <span className="min-w-0 flex-1">
            <span className="block">{version(revision)} · {t(statusKeys[classification])}</span>
            {proposedAt && <TimeStamp value={proposedAt} />}
          </span>
          {current && <Check aria-hidden />}
        </Link>
      </DropdownMenuItem>
    })}
    {next !== null && !pages.includes(next) && <DropdownMenuItem onSelect={event => {
      event.preventDefault()
      setPages([...pages, next])
    }}>{t('docs.pagination.next')}</DropdownMenuItem>}
  </>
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

function ManagementPage({ target, approvalUrl, proposeUrl, listUrl, onLost }: { target: KnowledgeObject; approvalUrl: (rid: string) => string; proposeUrl?: string; listUrl: string; onLost: Lost }) {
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
      {proposeUrl && !query.data.archived && (query.data.current !== null || query.data.canResubmit) && <Link to={proposeUrl}>{t('knowledge.c.propose')}</Link>}
    </>}
  </Page>
}

async function readPage(target: KnowledgeObject, pin: string | null, signal: AbortSignal) {
  if (pin !== null) return { exact: await readKnowledgeExact({ ...target, revisionId: pin }, signal, { includeCases: true }), effective: null }
  // Resolve the effective pointer and then read exactly that version. No management fallback.
  for (let attempt = 0; attempt < 2; attempt++) {
    const effective = await readKnowledgeEffective(target, signal)
    const exact = await readKnowledgeExact(effective.detail.revision, signal, { includeCases: true })
    if (sameRevision(exact.revision, effective.detail.revision) && exact.classification === 'current_confirmed' && !exact.archived) return { exact, effective }
  }
  throw new ApiError({ status: 409, code: 'knowledge_read_changed', message: 'The effective version changed' })
}

function ReadPage({ casesTarget, onTitle, target, pin, approval, evidence, root, approvalUrl, onDirty, onLost, auxTarget, outlineTarget, onDismissPanel }: {
  casesTarget: HTMLElement | null
  onTitle?: (title: string) => void
  target: KnowledgeObject; pin: string | null
  approval: boolean; evidence: boolean; root?: string; approvalUrl: (rid: string) => string
  onDirty: (dirty: boolean) => void; onLost: Lost
  auxTarget?: HTMLElement | null; outlineTarget?: HTMLElement | null; onDismissPanel?: () => void
}) {
  const t = useT()
  const copy = useCaseCopy()
  const [selection, setSelection] = useState<'before' | 'after' | 'both'>()
  const [annotationsOpen, setAnnotationsOpen] = useState(Boolean(root))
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
  const title = exact?.content.title ?? ''
  useLayoutEffect(() => {
    onTitle?.(title)
    return () => onTitle?.('')
  }, [onTitle, title])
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
  const isFact = target.source === 'fact'
  const visible = selection ?? (grant?.base ? 'both' : 'after')
  const beforeLabel = copy('Confirmed', '已确认版')
  const afterLabel = copy('Pending', '待审版')
  const controls = approvedView ? <div className="flex items-center gap-2">
    {canConfirm && <Button size={isFact ? 'icon' : 'md'} variant="primary" disabled={busy} data-action-id={`${target.source}.confirm`}
      title={t('knowledge.reader.confirm')} aria-label={t('knowledge.reader.confirm')} onClick={() => setAction('confirm')}>
      {isFact ? <Check aria-hidden /> : t('knowledge.reader.confirm')}
    </Button>}
    {canReject && <Button size={isFact ? 'icon' : 'md'} variant="danger" disabled={busy} data-action-id={`${target.source}.reject`}
      title={t('knowledge.reader.reject')} aria-label={t('knowledge.reader.reject')} onClick={() => setAction('reject')}>
      {isFact ? <X aria-hidden /> : t('knowledge.reader.reject')}
    </Button>}
  </div> : null
  const feedback = <>
    {outcome && <Alert><span>{t(`knowledge.c.${outcome}`)}</span> {currentAfter && (target.source !== 'fact' || currentAfter.revisionId !== exact?.revision.revisionId) && <Link to={knowledgeRevisionPath(currentAfter)}>{t(target.source === 'fact' ? 'knowledge.review.confirmedStatus' : 'knowledge.reader.current')} · {version(currentAfter)}</Link>}</Alert>}
    {error && <KnowledgeError error={error} />}
    {approvalFailed && <KnowledgeError error={approvalView.error} retry={reloadBoth} />}
    {approvalMismatch && <Alert variant="warning">
      <span>{copy('The two knowledge reads no longer agree. Reload this revision before acting.', '两次知识读取不再一致，请先重新加载此版本再操作。')}</span>{' '}
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void reloadBoth()}>{t('knowledge.c.reload')}</Button>
    </Alert>}
  </>
  if (!exact) return <Page>{feedback}{query.error ? <KnowledgeError error={query.error} retry={query.reload} /> : <KnowledgeLoading />}</Page>

  const status = <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
    <span>{version(exact.revision)} · {isFact && exact.classification === 'current_pending' && !exact.archived
      ? copy('Pending review', '待审版')
      : t(exact.archived ? 'knowledge.archived' : statusKeys[exact.classification])}</span>
    {(pin !== null || exact.archived) && <span>· {t('knowledge.reader.readOnly')}</span>}
  </p>
  const effective = query.status === 'success' ? query.data.effective : null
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
  const embeddedCases = canShowCases && exact.cases !== undefined
    ? <LinkedCases embedded rows={exact.cases} kind={target.source} id={target.id} blocked={busy} refresh={reloadBoth} onNavigate={onDismissPanel} /> : null
  const linkedCasesSection = isFact ? embeddedCases : embeddedCases && (
    <WorkbenchAuxSection title={copy('Linked cases', '关联案例')} count={exact.cases?.length}>
      {embeddedCases}
    </WorkbenchAuxSection>
  )

  const comparison = !isFact && approvedView && grant.base && <BusinessComparison view={{ kind: 'ready',
      before: { revision: grant.base.revision, title: grant.base.content.title, source: grant.base.content.markdown },
      after: { revision: exact.revision, title, source: exact.content.markdown } }} />
  if (approvedView && !isFact) return <Page>{feedback}{status}
    {comparison || <><h1>{t('knowledge.reader.candidate')}</h1>
        <pre className="whitespace-pre-wrap wrap-anywhere">{title}{'\n'}{exact.content.markdown}</pre>
        <p>{t('knowledge.c.noCurrent')}</p>
      </>}
    {controls}{dialog}{linkedCases}
  </Page>
  const rev = exact.revision
  const actions = (pendingLink || exploration) ? <>{pendingLink}{exploration}</> : undefined
  const reviewActions = isFact && approvedView ? (
    <ReviewToolbar className="w-full">
      <div role="group" aria-label={t('draftBusiness.compare')} className="flex items-center gap-1.5">
        {(['before', 'after'] as const).map(side => {
          const selected = visible === 'both' || visible === side
          const other = side === 'before' ? 'after' : 'before'
          return <Button key={side} size="sm" aria-pressed={selected} variant={selected ? 'primary' : 'secondary'}
            aria-disabled={visible === side} className="aria-disabled:cursor-default"
            onClick={() => { if (visible !== side) setSelection(selected ? other : 'both') }}>
            {side === 'before' ? beforeLabel : afterLabel}
          </Button>
        })}
      </div>
      {controls}
      {dialog}
    </ReviewToolbar>
  ) : undefined
  const auxContent = <>
    {isFact && <div className="space-y-2 border-t border-border p-3 wrap-anywhere empty:hidden">
      {!approvedView && status}
      {actions}
      {feedback}
    </div>}
    {materialsSection}
    {isFact ? casesTarget && createPortal(linkedCasesSection, casesTarget) : linkedCasesSection}
  </>
  return (
    <ConnectedRevisionReader
      key={`${exact.contentRef.documentId}:${exact.contentRef.revisionId}`}
      revisionRef={exact.contentRef}
      comparison={isFact && approvedView && visible !== 'after' ? {
        beforeOnly: visible === 'before',
        beforeLabel: copy('Confirmed version', '已确认版'),
        afterLabel: copy('Pending review', '待审版'),
        before: grant.base?.content ?? null,
        emptyLabel: copy('This is the first draft. No version has been confirmed yet.', '这是待审首稿，尚无已确认版。'),
      } : undefined}
      blocks={exact.blocks}
      title={title || target.id}
      enableReferenceResolution={false}
      readOnly={exact.archived}
      readOnlyReason={exact.archived ? t('knowledge.archived') : null}
      initialAnnotationId={root}
      railOpen={isFact ? annotationsOpen : undefined}
      onRailOpenChange={isFact ? setAnnotationsOpen : undefined}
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
      bannerSlot={isFact ? undefined : feedback}
      actionsSlot={isFact ? reviewActions : actions}
    />
  )
}

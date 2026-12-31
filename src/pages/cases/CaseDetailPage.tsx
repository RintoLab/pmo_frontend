import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { getCase, getCaseRevision, listCaseRevisions, markCase, setCaseLink, type CaseDetail, type CaseRelation } from '@/api/cases'
import { isId } from '@/api/labels'
import { DocumentLabels } from '@/components/labels/ResourceLabels'
import { readRevision } from '@/api/revisionDiscussion'
import { ConnectedRevisionReader } from '@/components/docs/ConnectedRevisionReader'
import { WorkbenchAuxSection } from '@/components/docs/WorkbenchAuxSection'
import { dismissMobilePanelBefore } from '@/components/docs/workbenchAux'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { LibraryPanel } from '@/pages/knowledge/LibraryPanel'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useAsync } from '@/hooks/useAsync'
import { newCommandId } from '@/lib/commandId'
import type { DocBlock } from '@/types/docs'
import { CaseDeletion } from './CaseDeletion'
import { CaseEditor } from './CaseEditor'
import { CasePicker, CaseRelations } from './CaseRelations'
import { CaseReadError } from './CaseUI'
import { caseErrorText, layoutClass, lostAccess, safeCaseReturn, useCaseCopy } from './casePresentation'
import { unknownWrite } from './caseCommands'

export function CaseDetailPage() {
  const { caseId } = useParams()
  const [params] = useSearchParams()
  const copy = useCaseCopy()
  if (!isId(caseId)) {
    return (
      <div className={layoutClass}>
        <p>{copy('Case is not available.', '案例不可用。')}</p>
        <Link to="/cases">{copy('Cases', '案例')}</Link>
      </div>
    )
  }
  const id = caseId.toLowerCase()
  const revision = params.get('revision')?.toLowerCase() ?? null
  const annotation = params.get('annotation') ?? undefined
  const history = params.get('view') === 'history' || revision !== null
  return <CaseAccess key={id} id={id} revision={revision} annotation={annotation} history={history} />
}

function CaseAccess({ id, revision, annotation, history }: { id: string; revision: string | null; annotation?: string; history: boolean }) {
  const channel = useDraftBookCredentialLoss()
  const copy = useCaseCopy()
  const [lost, setLost] = useState(false)
  useLayoutEffect(() => channel?.subscribe(() => setLost(true)), [channel])
  if (lost) return <div className={layoutClass}><Alert>{copy('Case access is unavailable.', '案例访问不可用。')}</Alert>
    <Button onClick={() => setLost(false)}>{copy('Reload', '重新加载')}</Button></div>
  return history
    ? <CaseHistory key={`${id}:${revision}`} id={id} revision={revision} annotation={annotation} />
    : <CaseView key={id} id={id} annotation={annotation} />
}

function CaseView({ id, annotation }: { id: string; annotation?: string }) {
  const copy = useCaseCopy()
  const location = useLocation()
  const workbench = useContext(WorkbenchContext)
  const from = safeCaseReturn(location.state, '/cases')
  const [auxTarget, setAuxTarget] = useState<HTMLDivElement | null>(null)
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
  const query = useAsync(async (signal) => {
    const detail = await getCase(id, signal)
    const rev = await readRevision(detail.contentRef, signal)
    return { detail, blocks: rev.blocks }
  }, [id])
  const visible = query.status === 'success' ? query.data.detail : null
  const blocks: readonly DocBlock[] = query.status === 'success' ? query.data.blocks : []
  const [dialog, setDialog] = useState<{ target: CaseDetail; kind: 'edit' | 'delete' | CaseRelation } | null>(null)
  const [write, setWrite] = useState(false)
  const running = useRef(false)
  const [message, setMessage] = useState<'deleted' | 'delete-unverified' | 'unavailable' | 'committed' | null>(null)
  const [error, setError] = useState<unknown>()
  const [markIntent, setMarkIntent] = useState<{ desired: boolean; key: string }>()
  const reload = query.reload
  const unavailable = useCallback(() => {
    setDialog(null)
    setMessage('unavailable')
    setMarkIntent(undefined)
    setError(undefined)
  }, [])
  const deleteUnverified = useCallback(() => {
    unavailable()
    setMessage('delete-unverified')
  }, [unavailable])
  useEffect(() => {
    if (query.status === 'error' && lostAccess(query.error)) {
      setDialog(null)
      setMarkIntent(undefined)
    }
  }, [query.status, query.error])
  useEffect(() => {
    function revalidate() {
      if (document.visibilityState === 'visible' && !running.current && !dialog && !message) void reload()
    }
    document.addEventListener('visibilitychange', revalidate)
    return () => document.removeEventListener('visibilitychange', revalidate)
  }, [reload, dialog, message])

  async function mutate(action: () => Promise<unknown>, onError?: (e: unknown) => void) {
    if (!visible || message || running.current) return
    running.current = true
    setWrite(true)
    setDialog(null)
    setError(undefined)
    try { await action() }
    catch (err) {
      onError?.(err)
      setError(err)
    } finally {
      try { await reload() }
      finally { running.current = false; setWrite(false) }
    }
  }

  function mark() {
    if (!visible || running.current) return
    const intent = markIntent ?? { desired: !visible.pending_delete, key: newCommandId() }
    void mutate(async () => {
      await markCase(id, intent.desired, intent.key)
      setMarkIntent(undefined)
    }, err => setMarkIntent(unknownWrite(err) ? intent : undefined))
  }

  function change(group: CaseRelation, peer: string, linked: boolean) {
    void mutate(() => setCaseLink(id, group, peer, linked))
  }

  const open = dismissMobilePanelBefore(workbench, (kind: NonNullable<typeof dialog>['kind']) => {
    if (visible && !running.current) setDialog({ target: visible, kind })
  })

  const relationCount = visible
    ? visible.labels.length + (visible.facts?.length ?? 0) + (visible.habits?.length ?? 0)
    : 0

  return <>
    <WorkbenchLocation ancestors={[{ to: '/cases', label: copy('Cases', '案例') }]} current={!message && visible?.title || copy('Case', '案例')} />
    <LibraryPanel>
      <div ref={setAuxTarget} className="empty:hidden" />
      <div ref={setOutlineTarget} className="px-2 pb-3 empty:hidden" />
    </LibraryPanel>

    {message ? (
      <div className={layoutClass}>
        <Link to={from}>{copy('Back', '返回')}</Link>
        <Alert>
          {message === 'deleted'
            ? copy('The case was permanently deleted.', '案例已永久删除。')
            : message === 'delete-unverified'
              ? copy('The case is not currently available. This does not establish that this request deleted it.', '案例当前不可用，不能据此确认由本次请求删除。')
              : message === 'committed'
                ? copy('The change was committed, but this record is no longer readable.', '操作已提交，但当前案例已不可读。')
                : copy('The case is not currently available.', '案例当前不可用。')}
        </Alert>
      </div>
    ) : query.status === 'loading' && !visible ? (
      <div className={layoutClass}>
        <p role="status">{copy('Loading case…', '加载案例中…')}</p>
      </div>
    ) : query.status === 'error' ? (
      <div className={layoutClass}>
        <Link to={from}>{copy('Back', '返回')}</Link>
        <CaseReadError error={query.error} retry={query.reload} />
      </div>
    ) : visible ? (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ConnectedRevisionReader
          key={`${visible.contentRef.documentId}:${visible.contentRef.revisionId}`}
          revisionRef={visible.contentRef}
          blocks={blocks}
          title={visible.title}
          enableReferenceResolution={false}
          readOnly={false}
          initialAnnotationId={annotation}
          auxTarget={auxTarget}
          auxContent={
            <WorkbenchAuxSection
              title={copy('Labels & linked knowledge', '标签与关联知识')}
              count={relationCount}
            >
              <CaseRelations detail={visible} change={change} blocked={write} open={open} />
              <DocumentLabels documentId={visible.contentRef.documentId} title={visible.title} editable={!write}
                recheckHost={async signal => (await getCase(id, signal)).contentRef.documentId === visible.contentRef.documentId} />
            </WorkbenchAuxSection>
          }
          outlineTarget={outlineTarget}
          onOutlineJump={workbench?.dismissMobilePanel}
          reread={async (signal) => (await getCase(id, signal)).contentRef}
          onAccessLost={(result) => {
            setDialog(null)
            setMarkIntent(undefined)
            setMessage(result === 'committed' ? 'committed' : 'unavailable')
          }}
          statusLabel={<span>{copy('Revision', '版本')} {visible.revision_id.slice(0, 8)}</span>}
          bannerSlot={
            <>
              {error ? <Alert variant="error" className="mb-3">{caseErrorText(error, copy)}</Alert> : null}
              {visible.pending_delete ? (
                <Alert variant="warning" className="mb-3">{copy('Pending deletion', '待删')}</Alert>
              ) : null}
            </>
          }
          actionsSlot={
            <>
              <Button size="sm" variant="secondary" disabled={write} onClick={() => open('edit')}>
                {copy('Correct case', '勘误案例')}
              </Button>
              <Link className="text-sm text-primary underline" to="?view=history" state={location.state}>
                {copy('Revision history', '版本历史')}
              </Link>
              {markIntent && visible.pending_delete === markIntent.desired ? (
                <>
                  <span className="text-xs text-muted-foreground">
                    {copy('The current mark matches the requested state.', '当前标记与请求目标一致。')}
                  </span>
                  <Button size="sm" variant="secondary" disabled={write} onClick={() => { setMarkIntent(undefined); setError(undefined) }}>
                    {copy('Acknowledge current state', '确认当前状态')}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" disabled={write} onClick={mark}>
                  {markIntent
                    ? copy('Retry the same mark request', '重试同一待删请求')
                    : visible.pending_delete
                      ? copy('Clear pending deletion', '撤销待删标记')
                      : copy('Mark pending deletion', '标记待删')}
                </Button>
              )}
              <Button size="sm" variant="danger" disabled={write} onClick={() => open('delete')}>
                {copy('Review deletion impact', '核对删除影响')}
              </Button>
            </>
          }
        />
      </div>
    ) : null}

    {dialog?.kind === 'delete' && <CaseDeletion key={`${id}:${dialog.target.revision_id}:${dialog.target.pending_delete}`} target={dialog.target}
      close={() => setDialog(null)} refresh={reload} unavailable={deleteUnverified} deleted={() => { setDialog(null); setMessage('deleted') }} />}
    {dialog?.kind === 'edit' && <CaseEditor target={dialog.target} close={() => setDialog(null)} saved={reload} inaccessible={unavailable} />}
    {dialog && dialog.kind !== 'edit' && dialog.kind !== 'delete' && <CasePicker detail={dialog.target} group={dialog.kind}
      close={() => setDialog(null)} select={peer => { if (dialog.kind !== 'edit' && dialog.kind !== 'delete') change(dialog.kind, peer, true) }} />}
  </>
}

function CaseHistory({ id, revision, annotation }: { id: string; revision: string | null; annotation?: string }) {
  const copy = useCaseCopy()
  const { state } = useLocation()
  const workbench = useContext(WorkbenchContext)
  const [cursor, setCursor] = useState<string | undefined>()
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
  const [lost, setLost] = useState<'unavailable' | 'committed' | null>(null)
  const query = useAsync(signal => revision ? Promise.resolve(null) : listCaseRevisions(id, cursor, signal), [id, revision, cursor])
  const snapshot = useAsync(async (signal) => {
    if (!isId(revision)) return null
    const revContent = await getCaseRevision(id, revision, signal)
    const rev = await readRevision(revContent.contentRef, signal)
    return { ...revContent, docBlocks: rev.blocks }
  }, [id, revision])

  if (revision !== null) {
    return <>
      <WorkbenchLocation ancestors={[{ to: '/cases', label: copy('Cases', '案例') }]} current={copy('Case history', '案例版本历史')} />
      <LibraryPanel>
        <div ref={setOutlineTarget} className="px-2 pb-3 empty:hidden" />
      </LibraryPanel>
      {lost ? (
        <div className={layoutClass}>
          <Link to={`/cases/${id}`} state={state}>{copy('Current case', '当前案例')}</Link>
          <Alert>{lost === 'committed' ? copy('The change was committed, but this revision is no longer readable.', '操作已提交，但当前版本已不可读。') : copy('Revision is not available.', '版本不可用。')}</Alert>
        </div>
      ) : !isId(revision) ? (
        <div className={layoutClass}>
          <Link to={`/cases/${id}`} state={state}>{copy('Current case', '当前案例')}</Link>
          <p>{copy('Revision is not available.', '版本不可用。')}</p>
        </div>
      ) : snapshot.status === 'loading' ? (
        <div className={layoutClass}><p role="status">{copy('Reading revision…', '正在读取版本…')}</p></div>
      ) : snapshot.status === 'error' ? (
        <div className={layoutClass}>
          <Link to={`/cases/${id}`} state={state}>{copy('Current case', '当前案例')}</Link>
          <CaseReadError error={snapshot.error} retry={snapshot.reload} />
        </div>
      ) : snapshot.data ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <ConnectedRevisionReader
            key={`${snapshot.data.contentRef.documentId}:${snapshot.data.contentRef.revisionId}`}
            revisionRef={snapshot.data.contentRef}
            blocks={snapshot.data.docBlocks}
            title={snapshot.data.title}
            enableReferenceResolution={false}
            readOnly={false}
            initialAnnotationId={annotation}
            outlineTarget={outlineTarget}
            onOutlineJump={workbench?.dismissMobilePanel}
            reread={async (signal) => (await getCaseRevision(id, revision, signal)).contentRef}
            onAccessLost={(result) => setLost(result === 'committed' ? 'committed' : 'unavailable')}
            bannerSlot={<DocumentLabels documentId={snapshot.data.contentRef.documentId} title={snapshot.data.title} editable={false} history />}
            statusLabel={<span>{copy('Read-only revision', '历史版本')} · {snapshot.data.revision_id.slice(0, 8)}</span>}
            actionsSlot={
              <>
                <Link className="text-sm text-primary underline" to={`/cases/${id}`} state={state}>
                  {copy('Current case', '当前案例')}
                </Link>
                <Link className="text-sm text-primary underline" to="?view=history" state={state}>
                  {copy('Revision history', '版本历史')}
                </Link>
              </>
            }
          />
        </div>
      ) : null}
    </>
  }

  return <>
    <WorkbenchLocation ancestors={[{ to: '/cases', label: copy('Cases', '案例') }]} current={copy('Case history', '案例版本历史')} />
    <LibraryPanel />
    <div className={`${layoutClass} min-h-0 flex-1 overflow-y-auto`}>
      <Link to={`/cases/${id}`} state={state}>{copy('Current case', '当前案例')}</Link>
      <h1>{copy('Revision history', '版本历史')}</h1>
      {query.status === 'loading' && <p role="status">{copy('Loading history…', '加载历史中…')}</p>}
      {query.status === 'error' && <CaseReadError error={query.error} retry={query.reload} />}
      {query.status === 'success' && query.data && <>
        <ul className="space-y-2 p-0">{query.data.items.map(row => <li key={row.revision_id} className="rounded border p-2">
          <Link to={`?${new URLSearchParams({ revision: row.revision_id })}`} state={state}>{row.revision_id}</Link>
          <p>{row.inserted_at} · {row.creator_id ?? '—'}</p>
          {row.parent_revision_id && <p>{copy('Parent revision', '父版')} · {row.parent_revision_id}</p>}
        </li>)}</ul>
        {query.data.next_cursor && <Button variant="secondary" onClick={() => setCursor(query.data?.next_cursor ?? undefined)}>{copy('Next page', '下一页')}</Button>}
      </>}
      {cursor && <Button variant="secondary" onClick={() => setCursor(undefined)}>{copy('First page', '第一页')}</Button>}
    </div>
  </>
}

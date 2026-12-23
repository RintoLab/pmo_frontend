import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { getCase, getCaseRevision, listCaseRevisions, markCase, setCaseLink, type CaseDetail, type ImpactGroup } from '@/api/cases'
import { isId } from '@/api/labels'
import { LibraryPanel } from '@/pages/knowledge/LibraryPanel'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { newCommandId } from '@/lib/commandId'
import { CaseDeletion } from './CaseDeletion'
import { CaseEditor } from './CaseEditor'
import { CasePicker, CaseRelations } from './CaseRelations'
import { CaseMarkdown, CaseReadError } from './CaseUI'
import { caseErrorText, layoutClass, lostAccess, safeCaseReturn, useCaseCopy } from './casePresentation'
import { unknownWrite } from './caseCommands'

export function CaseDetailPage() {
  const { caseId } = useParams()
  const [params] = useSearchParams()
  const copy = useCaseCopy()
  if (!isId(caseId)) return <main className={layoutClass}><p>{copy('Case is not available.', '案例不可用。')}</p><Link to="/cases">{copy('Cases', '案例')}</Link></main>
  const id = caseId.toLowerCase()
  const revision = params.get('revision')?.toLowerCase() ?? null
  const history = params.get('view') === 'history' || revision !== null
  return history ? <CaseHistory key={`${id}:${revision}`} id={id} revision={revision} /> : <CaseView key={id} id={id} />
}

function CaseView({ id }: { id: string }) {
  const copy = useCaseCopy()
  const location = useLocation()
  const from = safeCaseReturn(location.state, '/cases')
  const query = useAsync(signal => getCase(id, signal), [id])
  const visible = query.status === 'success' ? query.data : null
  const [dialog, setDialog] = useState<{ target: CaseDetail; kind: 'edit' | 'delete' | ImpactGroup } | null>(null)
  const [write, setWrite] = useState(false)
  const running = useRef(false)
  const [message, setMessage] = useState<'deleted' | 'delete-unverified' | 'unavailable' | null>(null)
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

  function change(group: ImpactGroup, peer: string, linked: boolean) {
    void mutate(() => setCaseLink(id, group, peer, linked))
  }

  function open(kind: NonNullable<typeof dialog>['kind']) {
    if (visible && !running.current) setDialog({ target: visible, kind })
  }

  return <>
    <WorkbenchLocation ancestors={[{ to: '/cases', label: copy('Cases', '案例') }]} current={!message && visible?.title || copy('Case', '案例')} />
    <LibraryPanel />
    <main className={layoutClass}>
      <Link to={from}>{copy('Back', '返回')}</Link>
      {message ? <Alert>{message === 'deleted' ? copy('The case was permanently deleted.', '案例已永久删除。') :
        message === 'delete-unverified' ? copy('The case is not currently available. This does not establish that this request deleted it.', '案例当前不可用，不能据此确认由本次请求删除。') :
          copy('The case is not currently available.', '案例当前不可用。')}</Alert> : <>
        {query.status === 'loading' && <p role="status">{copy('Reading case…', '正在读取案例…')}</p>}
        {query.status === 'error' && <CaseReadError error={query.error} retry={reload} />}
        {error !== undefined && <Alert variant="warning">{caseErrorText(error, copy, true)}</Alert>}
        {visible && <>
          <h1>{visible.title}</h1>
          <p className="text-sm text-muted-foreground"><code>{visible.id}</code> · {copy('Revision', '版本')} <code>{visible.revision_id}</code></p>
          {visible.pending_delete && <Alert variant="warning">{copy('Pending deletion', '待删')}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={write} onClick={() => open('edit')}>{copy('Correct case', '勘误案例')}</Button>
            <Link to="?view=history" state={location.state}>{copy('Revision history', '版本历史')}</Link>
            {markIntent && visible.pending_delete === markIntent.desired ? <>
              <span>{copy('The current mark matches the requested state.', '当前标记与请求目标一致。')}</span>
              <Button variant="secondary" disabled={write} onClick={() => { setMarkIntent(undefined); setError(undefined) }}>{copy('Acknowledge current state', '确认当前状态')}</Button>
            </> : <Button variant="secondary" disabled={write} onClick={mark}>{markIntent ? copy('Retry the same mark request', '重试同一待删请求') :
              visible.pending_delete ? copy('Clear pending deletion', '撤销待删标记') : copy('Mark pending deletion', '标记待删')}</Button>}
            <Button variant="danger" disabled={write} onClick={() => open('delete')}>{copy('Review deletion impact', '核对删除影响')}</Button>
          </div>
          <section className="rounded border bg-card p-4"><CaseMarkdown text={visible.markdown} /></section>
          <CaseRelations detail={visible} change={change} blocked={write} open={open} />
        </>}
      </>}
    </main>
    {dialog?.kind === 'delete' && <CaseDeletion key={`${id}:${dialog.target.revision_id}:${dialog.target.pending_delete}`} target={dialog.target}
      close={() => setDialog(null)} refresh={reload} unavailable={deleteUnverified} deleted={() => { setDialog(null); setMessage('deleted') }} />}
    {dialog?.kind === 'edit' && <CaseEditor target={dialog.target} close={() => setDialog(null)} saved={reload} inaccessible={unavailable} />}
    {dialog && dialog.kind !== 'edit' && dialog.kind !== 'delete' && <CasePicker detail={dialog.target} group={dialog.kind}
      close={() => setDialog(null)} select={peer => change(dialog.kind as ImpactGroup, peer, true)} />}
  </>
}

function CaseHistory({ id, revision }: { id: string; revision: string | null }) {
  const copy = useCaseCopy()
  const { state } = useLocation()
  const [cursor, setCursor] = useState<string | undefined>()
  const query = useAsync(signal => revision ? Promise.resolve(null) : listCaseRevisions(id, cursor, signal), [id, revision, cursor])
  const snapshot = useAsync(signal => isId(revision) ? getCaseRevision(id, revision, signal) : Promise.resolve(null), [id, revision])
  return <>
    <WorkbenchLocation ancestors={[{ to: '/cases', label: copy('Cases', '案例') }]} current={copy('Case history', '案例版本历史')} />
    <LibraryPanel />
    <main className={layoutClass}>
      <Link to={`/cases/${id}`} state={state}>{copy('Current case', '当前案例')}</Link>
      {revision !== null ? <>
        <Link className="ml-3" to="?view=history" state={state}>{copy('Revision history', '版本历史')}</Link>
        {!isId(revision) && <p>{copy('Revision is not available.', '版本不可用。')}</p>}
        {snapshot.status === 'loading' && <p role="status">{copy('Reading revision…', '正在读取版本…')}</p>}
        {snapshot.status === 'error' && <CaseReadError error={snapshot.error} retry={snapshot.reload} />}
        {snapshot.status === 'success' && snapshot.data && <article className="space-y-3">
          <h1>{snapshot.data.title}</h1><p>{copy('Read-only revision', '只读版本')} · <code>{snapshot.data.revision_id}</code></p>
          <CaseMarkdown text={snapshot.data.blocks.map(b => b.content).join('')} />
        </article>}
      </> : <>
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
      </>}
    </main>
  </>
}

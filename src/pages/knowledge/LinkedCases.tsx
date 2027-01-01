import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { setCaseLink, type CaseText } from '@/api/cases'
import type { KnowledgeKind } from '@/api/knowledge'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { CaseFold, CaseMarkdown } from '@/pages/cases/CaseUI'
import { caseErrorText, useCaseCopy, useCaseReturn } from '@/pages/cases/casePresentation'

export function LinkedCases({ rows, kind, id, refresh, blocked, onNavigate, embedded = false }: {
  rows: CaseText[] | undefined; kind: KnowledgeKind; id: string; refresh: () => Promise<unknown>; blocked: boolean; onNavigate?: () => void; embedded?: boolean
}) {
  const copy = useCaseCopy()
  const state = useCaseReturn()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [confirm, setConfirm] = useState<string>()
  const running = useRef(false)
  async function unlink(row: CaseText) {
    if (running.current || blocked) return
    running.current = true
    setBusy(true)
    setError(undefined)
    try { await setCaseLink(row.id, kind === 'fact' ? 'facts' : 'habits', id, false) }
    catch (err) { setError(err) }
    finally {
      setConfirm(undefined)
      await refresh()
      running.current = false
      setBusy(false)
    }
  }
  if (!rows) return null
  const factPanel = embedded && kind === 'fact'
  return <section className={factPanel ? 'space-y-2 px-4 py-3 text-xs wrap-anywhere' : embedded ? 'space-y-2' : 'space-y-2 rounded border border-border p-3'}>
    {!embedded && <h2>{copy('Linked cases', '关联案例')}</h2>}
    {factPanel ? <h2 className="flex items-center justify-between gap-2 font-sans text-[13px] font-semibold text-heading">
      {copy('Linked cases', '关联案例')}
      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">{rows.length}</span>
    </h2> : <p>{copy('Current case text. Links apply to the knowledge record, not to approval of this revision.', '此处为案例当前全文。关联整条知识，不代表为此版背书。')}</p>}
    {error !== undefined && <Alert variant="warning">{caseErrorText(error, copy, true)}</Alert>}
    {!factPanel && rows.length === 0 && <p>{copy('No visible linked cases.', '没有可见的关联案例。')}</p>}
    {rows.map(row => <CaseFold key={row.id} title={<>{row.title}{row.pending_delete ? ` · ${copy('Pending deletion', '待删')}` : ''}</>}>
      <div className="space-y-2">
        <p><code>{row.revision_id}</code></p>
        <CaseMarkdown text={row.markdown} />
        <Link to={`/cases/${row.id}`} state={state} onClick={onNavigate}>{copy('Open case', '打开案例')}</Link>
        {confirm === row.id ? <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy || blocked} onClick={() => void unlink(row)}>{copy('Confirm unlink', '确认解除关联')}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>{copy('Cancel', '取消')}</Button>
        </div> : <Button className="ml-2" size="sm" variant="ghost" disabled={busy || blocked} onClick={() => setConfirm(row.id)}>{copy('Unlink', '解除关联')}</Button>}
      </div>
    </CaseFold>)}
  </section>
}

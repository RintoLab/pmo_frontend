import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { listCases, registerCase, type Page, type CaseSummary } from '@/api/cases'
import { isId, labelCatalogue } from '@/api/labels'
import { useAsync } from '@/hooks/useAsync'
import { newCommandId } from '@/lib/commandId'
import { LibraryPanel } from '@/pages/knowledge/LibraryPanel'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { CaseReadError } from './CaseUI'
import { caseErrorText, inputClass, layoutClass, lostAccess, useCaseCopy, useCaseReturn } from './casePresentation'
import { unknownWrite, validCaseBody, validCaseTitle } from './caseCommands'

export function CasesPage() {
  const [params] = useSearchParams()
  return <CaseSearch key={params.toString()} params={params} />
}

function CaseSearch({ params }: { params: URLSearchParams }) {
  const copy = useCaseCopy()
  const state = useCaseReturn()
  const [, writeParams] = useSearchParams()
  const [create, setCreate] = useState(false)
  const q = params.get('q') ?? ''
  const ids = params.getAll('label').filter(isId)
  const match: 'any' | 'all' = params.get('match') === 'any' ? 'any' : 'all'
  const p = params.get('pending')
  const query = { q, ids, match, pending: p === 'true' ? true : p === 'false' ? false : undefined }
  const list = useAsync(signal => listCases(query, signal), [])
  const labels = useAsync(labelCatalogue, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const next = new URLSearchParams()
    const text = String(fields.get('q') ?? '').trim()
    if (text) next.set('q', text)
    for (const id of fields.getAll('label')) if (isId(id)) next.append('label', id)
    if (fields.get('match') === 'any') next.set('match', 'any')
    const pending = fields.get('pending')
    if (pending === 'true' || pending === 'false') next.set('pending', pending)
    writeParams(next)
  }

  return <>
    <WorkbenchLocation current={copy('Cases', '案例')} />
    <LibraryPanel />
    <main className={layoutClass}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h1>{copy('Cases', '案例')}</h1>
        <Button onClick={() => setCreate(true)}>{copy('Register a case', '登记案例')}</Button>
      </div>
      <form onSubmit={submit} className="space-y-2 rounded border p-3">
        <div className="flex flex-wrap gap-2">
          <label>{copy('Search title and text', '检索标题和正文')} <input name="q" defaultValue={q} className={inputClass} /></label>
          <label>{copy('Deletion mark', '待删标记')} <select name="pending" className={inputClass} defaultValue={p ?? ''}>
            <option value="">{copy('All', '全部')}</option><option value="true">{copy('Marked', '已标待删')}</option>
            <option value="false">{copy('Unmarked', '未标待删')}</option>
          </select></label>
        </div>
        <fieldset><legend>{copy('Direct labels', '直接标签')}</legend>
          <label>{copy('Match', '匹配')} <select name="match" className={inputClass} defaultValue={match}>
            <option value="all">{copy('All selected labels', '全部选中标签')}</option><option value="any">{copy('Any selected label', '任一选中标签')}</option>
          </select></label>
          <div className="flex max-h-40 flex-wrap gap-3 overflow-auto">
            {labels.status === 'success' ? labels.data.map(label => <label key={label.id}>
              <input type="checkbox" name="label" value={label.id} defaultChecked={ids.includes(label.id)} /> {label.name}: {label.value}
            </label>) : <>{ids.map(id => <input key={id} type="hidden" name="label" value={id} />)}
              {labels.status === 'error' && <CaseReadError error={labels.error} retry={labels.reload} />}</>}
          </div>
        </fieldset>
        <Button size="sm" type="submit">{copy('Apply filters', '应用筛选')}</Button>
      </form>
      {list.status === 'loading' && <p role="status">{copy('Loading cases…', '加载案例中…')}</p>}
      {list.status === 'error' && <CaseReadError error={list.error} retry={list.reload} />}
      {list.status === 'success' && <CasePage first={list.data} load={(cursor, signal) => listCases({ ...query, cursor }, signal)} state={state} />}
    </main>
    {create && <CaseRegister onClose={() => setCreate(false)} />}
  </>
}

function CasePage({ first, load, state }: { first: Page<CaseSummary>; load: (cursor: string, signal: AbortSignal) => Promise<Page<CaseSummary>>; state: unknown }) {
  const [cursor, setCursor] = useState<string | null>(null)
  const copy = useCaseCopy()
  const page = useAsync(signal => cursor ? load(cursor, signal) : Promise.resolve(first), [cursor])
  return <>
    {page.status === 'loading' && <p role="status">{copy('Loading…', '加载中…')}</p>}
    {page.status === 'error' && <CaseReadError error={page.error} retry={page.reload} />}
    {page.status === 'success' && <>
      {page.data.items.length === 0 && <p>{copy('No matching cases.', '没有匹配的案例。')}</p>}
      <ul className="list-none divide-y border-y p-0">{page.data.items.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <Link to={`/cases/${row.id}`} state={state}>{row.title}</Link>
        {row.pending_delete && <span className="text-sm text-warning">{copy('Pending deletion', '待删')}</span>}
      </li>)}</ul>
      {page.data.next_cursor !== null && <Button variant="secondary" onClick={() => setCursor(page.data.next_cursor)}>{copy('Next page', '下一页')}</Button>}
    </>}
    {cursor && <Button variant="secondary" onClick={() => setCursor(null)}>{copy('First page', '第一页')}</Button>}
  </>
}

function CaseRegister({ onClose }: { onClose: () => void }) {
  const copy = useCaseCopy()
  const navigate = useNavigate()
  const state = useCaseReturn()
  const [title, setTitle] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [intent, setIntent] = useState<{ title: string; markdown: string; request_id: string }>()
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const conflict = error instanceof ApiError && error.status === 409
  const valid = validCaseTitle(title) && validCaseBody(markdown)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || sending.current || conflict) return
    sending.current = true
    setBusy(true)
    setError(undefined)
    const body = intent ?? { request_id: newCommandId(), title, markdown }
    setIntent(body)
    try {
      const result = await registerCase(body)
      if (active.current) navigate(`/cases/${result.id}`, { state }) // A receipt is not proof of current existence.
    } catch (err) {
      if (!active.current) return
      setError(err)
      if (!unknownWrite(err) && !(err instanceof ApiError && err.status === 409)) setIntent(undefined)
      if (lostAccess(err)) { setMarkdown(''); setTitle('') }
    } finally {
      sending.current = false
      if (active.current) setBusy(false)
    }
  }
  return <Modal open title={copy('Register a case', '登记案例')} onClose={() => { if (!sending.current) onClose() }} wide>
    <form onSubmit={submit} className="space-y-3">
      <p>{copy('Only include material you can disclose to case readers. The title is one line (240 UTF-8 bytes max); the Markdown body must not be blank.', '只记录可向案例读者披露的内容。标题须单行（UTF-8 最多 240 字节），Markdown 正文不能空白。')}</p>
      {error !== undefined && <Alert variant="warning">{caseErrorText(error, copy, true)}</Alert>}
      {intent && !busy && <p>{conflict ? copy('Check the existing case before starting a new registration.', '请先核对已有案例，再开始新的登记。') :
        copy('Retry checks the same registration request, without changing its title or text.', '重试使用原登记请求号，不改变标题和正文。')}</p>}
      <details><summary>{copy('Writing suggestions (optional)', '写作提示（可选）')}</summary>
        <p>{copy('Describe the conditions, options, decision and reasons. Name who decided what and cite the exact source and version without copying private material.', '记录当时条件、候选、决定与理由，说明谁决定了什么；只留准确的来源和版本，不复制私聊或凭据。')}</p>
      </details>
      <label className="block">{copy('Title', '标题')} <input className={`${inputClass} block w-full`} value={title} readOnly={!!intent || busy} onChange={e => setTitle(e.target.value)} /></label>
      <label className="block">{copy('Markdown body', 'Markdown 正文')} <textarea className={`${inputClass} block w-full`} rows={8} value={markdown} readOnly={!!intent || busy} onChange={e => setMarkdown(e.target.value)} /></label>
      <Button type="submit" disabled={!valid || busy || conflict}>{intent ? copy('Check with the same request ID', '用原请求号核实') : copy('Register', '登记')}</Button>
    </form>
  </Modal>
}

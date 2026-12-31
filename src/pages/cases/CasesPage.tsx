import { Plus } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { listCases, registerCase, type Page, type CaseSummary } from '@/api/cases'
import { isId, labelCatalogue } from '@/api/labels'
import { useAsync } from '@/hooks/useAsync'
import { newCommandId } from '@/lib/commandId'
import { LibraryRow, LibraryRows } from '@/pages/knowledge/LibraryRows'
import { LibraryPanel } from '@/pages/knowledge/LibraryPanel'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextInput } from '@/components/ui/field'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { CaseReadError } from './CaseUI'
import { caseErrorText, inputClass, lostAccess, useCaseCopy, useCaseReturn } from './casePresentation'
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
  const ids = [...new Set(params.getAll('label').filter(isId))]
  const match: 'any' | 'all' = params.get('match') === 'any' ? 'any' : 'all'
  const p = params.get('pending')
  const query = { q, ids, match, pending: p === 'true' ? true : p === 'false' ? false : undefined }
  const dismiss = useContext(WorkbenchContext)?.dismissMobilePanel
  const [selected, setSelected] = useState(ids)
  const [mode, setMode] = useState<'all' | 'any'>(match)
  const [pending, setPending] = useState(query.pending === undefined ? '' : String(query.pending))
  const list = useAsync(signal => listCases(query, signal), [])
  const labels = useAsync(labelCatalogue, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const next = new URLSearchParams()
    const text = String(fields.get('q') ?? '').trim()
    if (text) next.set('q', text)
    for (const id of selected) next.append('label', id)
    if (mode === 'any') next.set('match', 'any')
    if (pending === 'true' || pending === 'false') next.set('pending', pending)
    dismiss?.()
    writeParams(next)
  }

  return <>
    <WorkbenchLocation current={copy('Cases', '案例')} />
    <LibraryPanel>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 border-t border-border px-3 py-4">
        <Field label={copy('Search title and text', '检索标题和正文')}>
          <TextInput name="q" type="search" defaultValue={q} />
        </Field>
        <Field label={copy('Deletion mark', '待删标记')}>
          <Select className="w-full" aria-label={copy('Deletion mark', '待删标记')} value={pending}
            onValueChange={setPending} options={[
              { value: '', label: copy('All', '全部') },
              { value: 'true', label: copy('Marked', '已标待删') },
              { value: 'false', label: copy('Unmarked', '未标待删') },
            ]} />
        </Field>
        {labels.status === 'success' && <RequirementLabelFilter candidates={labels.data}
          ids={selected} mode={mode} onIds={setSelected} onMode={setMode} />}
        {labels.status === 'error' && <CaseReadError error={labels.error} retry={labels.reload} />}
        <Button size="sm" type="submit">{copy('Apply filters', '应用筛选')}</Button>
      </form>
      <div className="border-t border-border p-2 text-xs">
        <button type="button" className="workbench-filter" onClick={() => { dismiss?.(); setCreate(true) }}>
          <Plus aria-hidden />{copy('Register a case', '登记案例')}
        </button>
      </div>
    </LibraryPanel>
    <section aria-label={copy('Cases', '案例')} className="space-y-4">
      {list.status === 'loading' && <p role="status">{copy('Loading cases…', '加载案例中…')}</p>}
      {list.status === 'error' && <CaseReadError error={list.error} retry={list.reload} />}
      {list.status === 'success' && <CasePage first={list.data} load={(cursor, signal) => listCases({ ...query, cursor }, signal)} state={state} />}
    </section>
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
      {page.data.items.length ? <LibraryRows>
        {page.data.items.map(row => <LibraryRow key={row.id} to={`/cases/${row.id}`} state={state}>
          {row.title}
          {row.pending_delete && <Badge className="ml-2" variant="warning">{copy('Pending deletion', '待删')}</Badge>}
        </LibraryRow>)}
      </LibraryRows> : <EmptyState title={copy('No matching cases.', '没有匹配的案例。')} />}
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

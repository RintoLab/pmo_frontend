import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getCaseLabels, type CaseDetail, type ImpactGroup, type KnowledgePeer, type KnowledgeTarget } from '@/api/cases'
import { knowledgeRevisionPath, readKnowledgeExact, readKnowledgeList, readKnowledgeManagement, readManagementRecord } from '@/api/knowledgeRevisions'
import { labelCatalogue } from '@/api/labels'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useAsync } from '@/hooks/useAsync'
import { CaseFold, CaseMarkdown, CaseReadError } from './CaseUI'
import { inputClass, useCaseCopy, useCaseReturn } from './casePresentation'

type Change = (group: ImpactGroup, id: string, linked: boolean) => void
const isPending = (row: KnowledgePeer) => row.status === 'pending'

export function CaseRelations({ detail, change, blocked, open }: { detail: CaseDetail; change: Change; blocked: boolean; open: (g: ImpactGroup) => void }) {
  const copy = useCaseCopy()
  const state = useCaseReturn()
  return <div className="space-y-4">
    <section className="space-y-2">
      <h2>{copy('Direct labels', '直接标签')}</h2>
      <Button size="sm" variant="secondary" disabled={blocked} onClick={() => open('labels')}>{copy('Choose label', '选择标签')}</Button>
      <ul className="space-y-1 p-0">{detail.labels.map(label => <li key={label.id} className="flex flex-wrap items-center gap-2">
        {label.name}: {label.value}
        <Button size="sm" variant="ghost" disabled={blocked} onClick={() => change('labels', label.id, false)}>{copy('Unbind', '解绑')}</Button>
      </li>)}</ul>
    </section>
    <section className="space-y-2">
      <h2>{copy('Linked knowledge', '关联知识')}</h2>
      <p>{copy('Links apply to the record, not to the approval of any individual revision.', '关联整条知识，不代表为任一版本背书。')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={blocked} onClick={() => open('facts')}>{copy('Choose fact', '选择事实')}</Button>
        <Button size="sm" variant="secondary" disabled={blocked} onClick={() => open('habits')}>{copy('Choose habit', '选择习惯')}</Button>
      </div>
      {(['facts', 'habits'] as const).map(group => {
        const rows = detail[group]
        if (rows === undefined) return null
        return <section className="space-y-2" key={group}>
          <h3>{group === 'facts' ? copy('Facts', '事实') : copy('Habits', '习惯')}</h3>
          {rows.length === 0 && <p>{copy('No visible links.', '没有可见关联。')}</p>}
          {rows.map(row => <CaseFold key={row.id} title={(row.content_source === 'dedicated' ? row.title : row.subject) || row.id}>
            <div className="space-y-2">
              <p>{isPending(row) ? copy('Pending, not effective', '待审，未生效') : copy('Effective', '已生效')} · <code>{row.revision_id}</code>{row.content_seq && ` · v${row.content_seq}`}</p>
              {row.content_source === 'dedicated' ? <CaseMarkdown text={row.markdown} /> : <>
                {row.applies_to && <CaseMarkdown text={row.applies_to} />}
                <CaseMarkdown text={row.statement} />
                {row.evidence && <CaseMarkdown text={row.evidence} />}
              </>}
              <div className="flex flex-wrap gap-2">
                <Link state={state} to={knowledgeRevisionPath({ source: group === 'facts' ? 'fact' : 'habit', id: row.id, revisionId: row.revision_id })}>{copy('Open knowledge revision', '打开知识版本')}</Link>
                <Button size="sm" variant="ghost" disabled={blocked} onClick={() => change(group, row.id, false)}>{copy('Unlink', '解除关联')}</Button>
              </div>
            </div>
          </CaseFold>)}
        </section>
      })}
    </section>
  </div>
}

export function CasePicker({ detail, group, close, select }: { detail: CaseDetail; group: ImpactGroup; close: () => void; select: (id: string) => void }) {
  const copy = useCaseCopy()
  return <Modal open title={group === 'labels' ? copy('Choose label', '选择标签') : group === 'facts' ? copy('Choose fact', '选择事实') : copy('Choose habit', '选择习惯')} onClose={close} wide>
    {group === 'labels' ? <LabelPicker caseId={detail.id} select={select} /> :
      <KnowledgePicker group={group} exclude={new Set(detail[group]?.map(x => x.id))} select={select} />}
  </Modal>
}

function LabelPicker({ caseId, select }: { caseId: string; select: (id: string) => void }) {
  const copy = useCaseCopy()
  const query = useAsync(async signal => {
    const [catalog, bound] = await Promise.all([labelCatalogue(signal), getCaseLabels(caseId, signal)])
    const taken = new Set(bound.map(row => row.id))
    return catalog.filter(row => !taken.has(row.id))
  }, [caseId])
  return <>
    {query.status === 'loading' && <p role="status">{copy('Loading labels…', '加载标签中…')}</p>}
    {query.status === 'error' && <CaseReadError error={query.error} retry={query.reload} />}
    {query.status === 'success' && (query.data.length ? <ul className="space-y-1 p-0">{query.data.map(row => <li key={row.id}>
      <Button variant="secondary" size="sm" onClick={() => select(row.id)}>{row.name}: {row.value}</Button>
    </li>)}</ul> : <p>{copy('No labels available to bind.', '没有可绑定的标签。')}</p>)}
  </>
}

function KnowledgePicker({ group, exclude, select }: { group: KnowledgeTarget; exclude: Set<string>; select: (id: string) => void }) {
  const copy = useCaseCopy()
  const [filter, setFilter] = useState('')
  const [candidate, setCandidate] = useState<string>()
  const kind = group === 'facts' ? 'fact' : 'habit'
  const query = useAsync(async signal => {
    const [effective, pending] = await Promise.all([
      readKnowledgeList(kind, new URLSearchParams(), signal),
      (async () => {
        const rows: { id: string; name: string; status: 'pending' }[] = []
        const seen = new Set<string>()
        let cursor: string | null = null
        while (true) {
          const page = await readKnowledgeManagement(kind, cursor, signal)
          for (const row of page.rows) {
            if (row.current === null && row.pending !== null && !row.archived) {
              rows.push({ id: row.target.id, name: row.title, status: 'pending' })
            }
          }
          if (page.next === null || seen.has(page.next)) break
          seen.add(page.next)
          cursor = page.next
        }
        return rows
      })(),
    ])
    const merged = new Map<string, { id: string; name: string; status: 'confirmed' | 'pending' }>()
    for (const row of effective.records) merged.set(row.revision.id, { id: row.revision.id, name: row.title, status: 'confirmed' })
    for (const row of pending) if (!merged.has(row.id)) merged.set(row.id, row)
    return [...merged.values()]
  }, [kind])
  const visible = query.status === 'success' ? query.data.filter(row => !exclude.has(row.id) &&
    `${row.name} ${row.id}`.toLowerCase().includes(filter.trim().toLowerCase())) : []
  return <div className="space-y-2">
    {query.status === 'error' && <CaseReadError error={query.error} retry={query.reload} />}
    {query.status === 'loading' && <p role="status">{copy('Loading knowledge…', '加载知识中…')}</p>}
    {query.status === 'success' && <>
      <label>{copy('Filter by text or ID', '按文字或 ID 筛选')} <input value={filter} className={inputClass} onChange={e => { setCandidate(undefined); setFilter(e.target.value) }} /></label>
      <ul className="max-h-56 space-y-1 overflow-auto p-0">{visible.map(row => <li key={row.id}>
        <Button size="sm" variant={candidate === row.id ? 'primary' : 'secondary'} title={row.id} onClick={() => setCandidate(row.id)}>
          <span className="max-w-[60vw] truncate">{row.name || row.id} · {row.status === 'pending' ? copy('Pending, not effective', '待审，未生效') : copy('Effective', '已生效')}</span>
        </Button>
      </li>)}</ul>
      {!visible.length && <p>{copy('No matching visible records.', '没有匹配的可见记录。')}</p>}
      {candidate && <CheckTarget key={candidate} group={group} id={candidate} select={select} />}
    </>}
  </div>
}

function CheckTarget({ group, id, select }: { group: KnowledgeTarget; id: string; select: (id: string) => void }) {
  const copy = useCaseCopy()
  const kind = group === 'facts' ? 'fact' : 'habit'
  const query = useAsync(async signal => {
    const meta = await readManagementRecord({ source: kind, id }, signal)
    if (meta.archived) return null
    const revisionId = meta.current ?? meta.pending
    if (revisionId === null) return null
    const exact = await readKnowledgeExact({ source: kind, id, revisionId }, signal)
    if (exact.archived) return null
    if (meta.current !== null) return exact.classification === 'current_confirmed' ? exact : null
    return exact.classification === 'current_pending' ? exact : null
  }, [id, kind])
  return <>
    {query.status === 'loading' && <p role="status">{copy('Checking visible revision…', '正在核对可见版本…')}</p>}
    {query.status === 'error' && <CaseReadError error={query.error} retry={query.reload} />}
    {query.status === 'success' && (query.data ? <>
      <p>{query.data.classification === 'current_pending' ? copy('Pending, not effective', '待审，未生效') : copy('Effective', '已生效')} · <code>{query.data.revision.revisionId}</code></p>
      <Button onClick={() => select(id)}>{copy('Link selected record', '关联所选知识')}</Button>
    </> : <p>{copy('No eligible current or pending revision is visible.', '没有符合资格的可见生效版或待审版。')}</p>)}
  </>
}

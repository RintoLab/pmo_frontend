import { useEffect, useRef, useState } from 'react'
import { deleteCase, type CaseSummary, type DeletionImpact, impactGroups } from '@/api/cases'
import { ApiError } from '@/api/errors'
import { useAsync } from '@/hooks/useAsync'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { acceptsDeleteSuffix, loadCompleteImpact, unknownWrite } from './caseCommands'
import { caseErrorText, inputClass, lostAccess, useCaseCopy } from './casePresentation'

function needsUpgrade(error: unknown) {
  return error instanceof ApiError && error.status === 422 &&
    (error.code === 'deletion_impact_upgrade_required' || error.code === 'validation_error')
}

function impactChanged(error: unknown) {
  return error instanceof ApiError && error.status === 409 && error.code === 'case_impact_changed'
}

// An instance represents one open dialog for one case, never a reusable confirmation.
export function CaseDeletion({ target, close, refresh, deleted, unavailable }: {
  target: CaseSummary; close: () => void; refresh: () => Promise<void>;
  deleted: () => void; unavailable: () => void
}) {
  const copy = useCaseCopy()
  const [step, setStep] = useState<1 | 2>(1)
  const [suffix, setSuffix] = useState('')
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState<'changed' | 'unknown' | 'invalid' | 'upgrade' | null>(null)
  const sending = useRef(false)
  const second = useRef<HTMLParagraphElement>(null)
  const active = useRef(true)
  const query = useAsync(signal => loadCompleteImpact(target.id, signal), [target.id])
  const reload = query.reload
  const impact = query.status === 'success' ? query.data : null
  const mismatch = impact && (impact.revision_id !== target.revision_id || impact.pending_delete !== target.pending_delete)

  function reset() {
    setStep(1)
    setSuffix('')
  }
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => {
    function checkVisibility() {
      if (document.visibilityState !== 'visible' || sending.current) return
      reset()
      void reload()
    }
    document.addEventListener('visibilitychange', checkVisibility)
    return () => document.removeEventListener('visibilitychange', checkVisibility)
  }, [reload])
  useEffect(() => {
    if (step === 2) second.current?.focus()
  }, [step])
  useEffect(() => {
    if (query.status === 'error' && lostAccess(query.error)) unavailable()
  }, [query.status, query.error, unavailable])

  async function remove(snapshot: DeletionImpact) {
    if (sending.current || step !== 2 || snapshot !== impact || mismatch || issue || !acceptsDeleteSuffix(snapshot, suffix)) return
    sending.current = true
    setBusy(true)
    try {
      await deleteCase(snapshot.id, snapshot.impact_version)
      if (active.current) deleted()
    } catch (err) {
      if (!active.current) return
      reset()
      if (lostAccess(err)) { unavailable(); return }
      if (needsUpgrade(err)) {
        setIssue('upgrade')
      } else if (impactChanged(err)) {
        setIssue('changed')
        await query.reload()
      } else if (unknownWrite(err) || err instanceof ApiError && err.status === 408) {
        setIssue('unknown')
        await query.reload()
      } else {
        setIssue('invalid')
      }
    } finally {
      sending.current = false
      if (active.current) setBusy(false)
    }
  }

  const groupName = {
    facts: copy('Facts', '事实'), habits: copy('Habits', '习惯'),
    labels: copy('Case labels', '案例自身标签'), document_labels: copy('Body document labels', '正文文档标签'),
  }
  const upgrade = issue === 'upgrade' || needsUpgrade(query.error)
  const changed = issue === 'changed' || impactChanged(query.error)
  const canConfirm = !busy && impact && !mismatch && issue !== 'invalid' && !upgrade
  const cancel = useRef<HTMLButtonElement>(null)
  return <Modal open title={copy('Permanently delete case', '永久删除案例')}
    onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }} onClose={() => { if (!sending.current) close() }} wide
    footer={<>
      <Button ref={cancel} variant="secondary" disabled={busy} onClick={close}>{copy('Cancel', '取消')}</Button>
      {canConfirm && step === 1 && <Button key="continue" disabled={busy} onClick={e => {
        if (e.detail > 1) return
        setIssue(null)
        setStep(2)
      }}>{copy('I reviewed the impact — continue', '已核对影响，继续')}</Button>}
      {canConfirm && step === 2 && <Button key="delete" variant="danger" disabled={!acceptsDeleteSuffix(impact, suffix)}
        onClick={e => { if (e.detail <= 1) void remove(impact) }}>{copy('Permanently delete', '永久删除')}</Button>}
    </>}>
    <div className="space-y-3 [overflow-wrap:anywhere]">
      {busy ? <p role="status">{copy('Deleting…', '正在删除…')}</p> : query.status === 'loading' && <p role="status">{copy('Checking full impact…', '正在核对完整影响…')}</p>}
      {changed && <Alert variant="warning">{copy('Impact changed. Review it again from step one.', '影响已变化，请从第一步重新核对。')}</Alert>}
      {issue === 'unknown' && <Alert variant="warning">{copy('The deletion result is unknown. If the case is still available, review the new impact before taking any action.', '删除结果未知。若案例仍可读，请核对新的影响后再操作。')}</Alert>}
      {issue === 'invalid' && <Alert variant="warning">{copy('The deletion condition was rejected.', '删除条件未通过校验。')}</Alert>}
      {upgrade && <Alert variant="warning">{copy(
        'This page could not verify the full deletion scope. Reload with compatible versions before reviewing again.',
        '未能核对完整删除范围。请确认页面与服务版本兼容后重新加载核对。',
      )}</Alert>}
      {(query.status === 'error' || mismatch || issue === 'invalid' || upgrade) && <div className="space-y-2">
        {mismatch ? <p>{copy('The case has changed since you opened it.', '案例已变化。')}</p> :
          !upgrade && !changed && query.error ? <p>{caseErrorText(query.error, copy)}</p> : null}
        <Button variant="secondary" disabled={busy} onClick={() => {
          reset(); setIssue(null)
          if (mismatch) { close(); void refresh() } else void query.reload()
        }}>{copy('Reload', '重新加载')}</Button>
      </div>}
      {impact && !mismatch && !busy && <>
        {step === 2 && <p ref={second} tabIndex={-1} className="font-semibold">{copy('Step 2 of 2 — confirm permanent deletion', '第 2 步（共两步）：确认永久删除')}</p>}
        <p><strong>{impact.title}</strong> · <code>{impact.id}</code></p>
        <p>{impact.pending_delete ? copy('Marked pending deletion', '已标待删') : copy('Not marked pending deletion', '未标待删')}</p>
        <p>{copy('The case text and all revisions are removed permanently. Links and label bindings are removed; the linked records, labels and external references remain.', '永久删除案例正文和全部版本并解除关联与标签绑定；知识记录、标签和外部引用保留。')}</p>
        <p>{copy('Revisions', '版本数')}：{impact.revision_count}</p>
        <p className="text-sm text-muted-foreground">
          {copy('Annotations', '批注')}：{impact.counts.annotations} · {copy('Replies', '回复')}：{impact.counts.annotation_replies} · {copy('Attachment references', '附件引用')}：{impact.counts.attachment_references}
        </p>
        {impactGroups.map(group => <section key={group} className="space-y-1">
          <h3 className="m-0 text-sm">{groupName[group]} ({impact.counts[group]})</h3>
          <ul className="ml-4 list-disc">{impact.groups[group].items.map(row => <li key={row.id}>
            {row.title?.trim() || row.subject?.trim() || copy('No title', '未填名称')} · <code>{row.id}</code>
            {row.status === 'pending' || row.status === 'current_pending' ? ` · ${copy('Pending, not effective', '待审，未生效')}` : ''}
          </li>)}</ul>
        </section>)}
        {step === 2 && !impact.pending_delete && <label className="block space-y-1">{copy('Enter the last 8 characters of this case ID', '输入此案例 ID 的末 8 位')}
          <input className={`${inputClass} block w-full`} spellCheck={false} autoComplete="off" value={suffix} onChange={e => setSuffix(e.target.value)} />
        </label>}
      </>}
    </div>
  </Modal>
}

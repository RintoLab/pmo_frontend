import { useEffect, useRef, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { CapabilityPicker, History } from './CapabilityPicker'
import { completion, execute, preview, type Outcome, type Review } from './changes'
import { useCapabilitySelection } from './useCapabilitySelection'
import { useCopy } from './copy'
import { project, selection } from './permissions'
import { ReviewDetails } from './Review'
import { denied, type Snapshot } from './snapshot'
import { TokenDetails, type TokenDetailsProps } from './TokenDetails'

interface Props {
  data: Snapshot
  edit?: TokenDetailsProps & { focus?: string }
  close: () => void
  refresh: () => void
  unauthorized: () => void
  restoreFocus: (e: Event) => void
}

export function EditTokenDialog({ data, edit, close, refresh, unauthorized, restoreFocus }: Props) {
  const t = useT()
  const { copy, label } = useCopy()
  const { changes, editor } = useCapabilitySelection()
  const [review, setReview] = useState<Review | null>(() => edit ? null : { data, mode: 'batch', ...preview(data) })
  const [outcomes, setOutcomes] = useState(new Map<string, Outcome>())
  const [stage, setStage] = useState<'ready' | 'pending' | 'done' | 'stale' | 'discard'>('ready')
  const request = useRef<AbortController | null>(null)
  const stop = useRef(false)
  const [stopping, setStopping] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const token = edit?.credential
  const base = token?.capability_keys ?? []
  const target = selection(base, data.cells, changes)
  const value = project(base, target, data.cells)
  const mayComplete = token && completion(data, token).reason === null
  const pending = stage === 'pending'
  const finished = stage === 'done' || stage === 'stale'

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (review || stage === 'discard' || finished) cancel.current?.focus()
    else opener.current?.focus()
  }, [review, stage, finished])

  function back() {
    if (request.current) return
    if (finished) { close(); refresh(); return }
    if (stage === 'discard') { setStage('ready'); return }
    if (review && edit) { setReview(null); return }
    if (value.changed) { setStage('discard'); return }
    close()
  }

  async function submit() {
    if (!review || !review.changes.length || request.current || stage !== 'ready') return
    const controller = new AbortController()
    request.current = controller
    setStage('pending')
    try {
      await execute(review, controller.signal, () => stop.current, (id, outcome) => {
        if (!controller.signal.aborted) setOutcomes(prev => new Map(prev).set(id, outcome))
      })
      if (!controller.signal.aborted) setStage('done')
    } catch (error) {
      if (!controller.signal.aborted) {
        if (denied(error)) unauthorized()
        else setStage('stale')
      }
    } finally {
      request.current = null
    }
  }

  const title = review?.mode === 'batch' ? copy('补全所有 Agent 权限','Complete all agent permissions') :
    review?.mode === 'single' ? copy('再次保存并补全本枚','Save again and complete this credential') : t('mcpTokens.edit')
  return <Modal open wide hideClose title={title} onClose={back} onCloseAutoFocus={restoreFocus}
    className="max-w-[900px] sm:max-w-[900px]" footerClassName="flex-wrap"
    footer={stage === 'discard' ? <>
      <Button ref={cancel} onClick={back}>{copy('继续编辑','Keep editing')}</Button>
      <Button variant="danger" onClick={close}>{copy('放弃更改','Discard changes')}</Button>
    </> : <>
      <Button ref={cancel} disabled={pending} onClick={back}>{finished || (review && !review.changes.length) ?
        t('common.close') : t('common.cancel')}</Button>
      {pending && review?.mode === 'batch' && <Button disabled={stopping} onClick={() => {
        stop.current = true
        setStopping(true)
      }}>{copy('停止后续','Stop remaining')}</Button>}
      {!finished && (review ? !!review.changes.length &&
        <Button variant="primary" aria-describedby="grant-risks" loading={pending} onClick={submit}>
          {review.mode === 'replace' ? copy('确认保存','Confirm changes') : copy('确认补全','Confirm completion')}
        </Button> : token && <>
        {mayComplete && <Button disabled={value.changed} onClick={e => {
          opener.current = e.currentTarget
          setReview({ data, mode: 'single', ...preview(data, token) })
        }}>{copy('再次保存并补全本枚','Save again and complete this credential')}</Button>}
        <Button variant="primary" disabled={!value.changed} onClick={e => {
          opener.current = e.currentTarget
          setReview({ data, mode: 'replace', changes: [{ token, target }], skipped: [] })
        }}>{t('common.save')}</Button>
      </>)}
    </>}>
    {stage === 'stale' ? <Alert variant="error">{copy('未提交。请刷新后重新核对。','Not submitted. Refresh and review again.')}</Alert> :
      stage === 'discard' ? <p>{copy('确定放弃未保存更改？','Discard unsaved changes?')}</p> :
      review ? <>
        {pending && <p role="status">{copy('正在处理','Processing')} · {[...outcomes.values()].filter(r => r.state !== 'pending').length} / {review.changes.length}</p>}
        <ReviewDetails review={review} outcomes={outcomes} done={finished} />
      </> : edit && <>
        <TokenDetails {...edit} />
        <History token={edit.credential} />
        {!data.catalog.completion_enabled && <Alert>{label('disabled')}</Alert>}
        <CapabilityPicker value={value} editor={{ ...editor, focus: edit.focus }} />
      </>}
  </Modal>
}

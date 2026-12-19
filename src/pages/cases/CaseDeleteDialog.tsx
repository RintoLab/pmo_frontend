import { useEffect, useLayoutEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { Peer } from './CaseViews'
import { useCaseDeletion, type CaseDeletionState } from './useCaseDeletion'

const groups = ['facts', 'habits', 'outbound_cases', 'inbound_cases'] as const

// A partial page need not be expanded, but it must agree with the exact count.
function consistentPreview({ impact, peerPages }: CaseDeletionState) {
  if (!impact || !peerPages) return false
  return groups.every(group => {
    const { items, nextCursor } = peerPages[group]
    return new Set(items.map(item => item.edge_id)).size === items.length &&
      (nextCursor === null ? items.length === impact.counts[group] : !!nextCursor && items.length < impact.counts[group])
  })
}

export function CaseDeleteDialog({ id, seq, disabled, refresh, onConfirming }: {
  id: string; seq: number; disabled: boolean; refresh: () => Promise<void>; onConfirming: (value: boolean) => void
}) {
  const t = useT()
  const navigate = useNavigate()
  const flow = useCaseDeletion(id, seq)
  const { phase, impact, peerPages, unknownCheck, cancel } = flow
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const second = phase === 'confirming'
  const submitting = phase === 'submitting'
  const drift = impact && (impact.case.id !== id || impact.case.seq !== seq || !consistentPreview(flow))
  const busy = submitting || unknownCheck?.status === 'checking'
  useLayoutEffect(() => {
    if (second) input.current?.focus()
    onConfirming(second || submitting)
    return () => onConfirming(false)
  }, [second, submitting, onConfirming])
  useEffect(() => {
    if (phase === 'deleted') void navigate('/cases', { replace: true, state: { deleted: true } })
  }, [phase, navigate])

  function recheck() {
    cancel()
    void refresh()
  }
  return <section className="space-y-2 border-t border-destructive/40 pt-4">
    <Button ref={trigger} variant="danger" disabled={disabled || flow.resetReason === 'unauthorized' || flow.resetReason === 'not_found'} onClick={() => void flow.open(id)}>{t('common.delete')}</Button>
    {phase === 'idle' && flow.error && <p role="alert">{flow.error.summary} <Button onClick={recheck}>{t('cases.verify')}</Button></p>}
    <Modal open={phase !== 'idle' && phase !== 'deleted'} wide hideClose={busy}
      title={t(second || submitting ? 'cases.confirmDelete' : 'cases.impact')} bodyLabel={t('cases.impact')}
      className="[overflow-wrap:anywhere]" footerClassName="flex-wrap" onClose={() => { if (!busy) cancel() }}
      onOpenAutoFocus={event => {
        event.preventDefault()
        const dialog = event.target as HTMLElement
        dialog.querySelector<HTMLElement>('[data-slot="dialog-body"]')?.focus()
      }}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
      footer={<>
        <Button disabled={busy} onClick={cancel}>{t('common.cancel')}</Button>
        {phase === 'preview_ready' && !drift && <Button key="review" className="whitespace-normal" variant="primary"
          disabled={!flow.canProceed} onClick={flow.confirmImpact}>{t('cases.confirmImpact')}</Button>}
        {second && !drift && <Button key="delete" type="button" variant="danger" className="whitespace-normal"
          disabled={!flow.canSubmit} onClick={() => void flow.submitDelete()}>{t('cases.permanent')}</Button>}
      </>}>
      <div className="space-y-3">
        {submitting ? <p role="status">{t('common.processing')}</p> : phase === 'unknown' ? <>
          <p role="alert">{t(unknownCheck?.status === 'unavailable_404' ? 'cases.unavailable' :
            unknownCheck?.status === 'still_exists' ? 'cases.stillExists' : 'cases.unknown')}</p>
          {unknownCheck?.status === 'read_failed' && <p role="alert">{unknownCheck.error.summary}</p>}
          {unknownCheck?.status === 'still_exists' ? <Button onClick={recheck}>{t('cases.verify')}</Button> :
            <Button loading={busy} onClick={flow.verifyUnknownOutcome}>{t('cases.verify')}</Button>}
        </> : phase === 'conflict' || drift ? <>
          <p role="alert">{flow.error?.summary ?? t('cases.drift')}</p>
          <Button onClick={recheck}>{t('cases.verify')}</Button>
        </> : flow.error ? <p role="alert">{flow.error.summary} <Button onClick={() => flow.open(id)}>{t('common.retry')}</Button></p> :
          !impact || !peerPages ? <p role="status">{t('common.loading')}</p> : <>
            <h3>{impact.case.title}</h3>
            <code>{impact.case.id}</code>
            {!second && <>
              <p>#{impact.case.seq} · {t(impact.case.pending_delete ? 'cases.pending_delete' : 'cases.normal')}</p>
              <p className="whitespace-pre-wrap">{impact.case.decision}</p>
              <p>{t('cases.deleteHint')}</p>
            </>}
            {groups.map(group => {
              const page = peerPages[group]
              const name = `${t(`cases.${group}`)} · ${impact.counts[group]}`
              return second || !impact.counts[group] ? <p key={group}>{name}</p> : <details key={group}>
                <summary className="cursor-pointer">{name}</summary>
                <ul>{page.items.map(item => <li key={item.edge_id}><Peer item={item} preview /></li>)}</ul>
                {page.error && <p role="alert">{page.error.summary}</p>}
                {page.nextCursor && <Button loading={page.loading} onClick={() => flow.loadMorePeers(group)}>
                  {t(page.error ? 'common.retry' : 'cases.more')}
                </Button>}
              </details>
            })}
            <p>{t('labels.title')} · {impact.counts.labels}</p>
            {second && <>
              <p className="font-semibold text-destructive">{t('cases.irreversible')}</p>
              <label className="block">{t('cases.suffix')}
                <Input ref={input} autoComplete="off" spellCheck={false} value={flow.suffixInput}
                  onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
                  onChange={event => flow.setSuffixInput(event.target.value)} />
              </label>
              {flow.suffixInput && !flow.suffixMatched && <p role="status">{t('cases.wrongSuffix')}</p>}
            </>}
          </>}
      </div>
    </Modal>
  </section>
}

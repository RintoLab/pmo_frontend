import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { confirmPendingResolution, previewPendingResolution } from '@/api/pendingResolutions'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { pendingRequestFailure } from '@/lib/documentPolicy'
import type { PendingMergeEdit, PendingResolutionPlan, PendingResolutionTarget } from '@/types/pendingResolutions'
import { ChangeText, OriginalChange, RemainingCopies, ResolutionCounts, SourceIdentity } from './ResolutionDetails'
import { markPending, type ResolutionAccess } from './useResolutionAccess'

function operationFor({ pending: item, body_block_ids }: PendingResolutionTarget) {
  if (item.operation === 'title') return 'set_title'
  if (!body_block_ids.includes(item.block_id)) return item.operation === 'delete' ? null : 'insert_block'
  if (item.operation === 'delete') return 'delete_block'
  if (item.operation === 'move') return 'move_block'
  return item.operation === 'update' ? 'update_block' : null
}

export function PendingAction({ access, target, author }: {
  access: ResolutionAccess; target: PendingResolutionTarget; author: string
}) {
  const t = useT()
  const [mode, setMode] = useState<'merge' | 'discard'>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  return <div className="mt-2 flex flex-wrap gap-2">
    {(['merge', 'discard'] as const).map(value => <Button size="sm" key={value}
      variant={value === 'discard' ? 'danger' : 'secondary'}
      disabled={access.uncertain || value === 'merge' && !operationFor(target)}
      onClick={event => { trigger.current = event.currentTarget; setMode(value) }}>{t(`resolve.${value}`)}</Button>)}
    {mode && <ResolutionDialog access={access} target={target} discard={mode === 'discard'} author={author}
      restore={() => trigger.current?.focus()} close={() => setMode(undefined)} />}
  </div>
}

function ResolutionDialog({ access, target, discard, author, close, restore }: {
  access: ResolutionAccess; target: PendingResolutionTarget; discard: boolean; author: string
  close: () => void; restore: () => void
}) {
  const t = useT()
  const { pending, preconditions: pre } = target
  const operation = operationFor(target)
  const [text, setText] = useState(pending.after ?? pending.before ?? '')
  const [position, setPosition] = useState('')
  const [plan, setPlan] = useState<PendingResolutionPlan | null>(null)
  const [busy, setBusy] = useState<'preview' | 'confirm'>()
  const [error, setError] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const sent = useRef(false)
  const request = useRef<AbortController | null>(null)
  const needsPosition = operation === 'insert_block' || operation === 'move_block'
  const editable = operation === 'insert_block' || operation === 'update_block' || operation === 'set_title'
  const ids = [pending.id]
  const note = (inFlight: boolean) => markPending(access.actor, target.document_id, pre.scope_binding_id, ids, inFlight)
  const unknown = () => access.report({ kind: 'unknown', ids, text: !discard && editable ? text : undefined })

  function dismiss() {
    request.current?.abort()
    if (sent.current) unknown()
    close()
  }
  useImperativeHandle(access.dismissDialog, () => dismiss)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (plan) {
      cancel.current?.focus()
      preview.current?.scrollIntoView({ block: 'start' })
    }
  }, [plan])

  function edit(): PendingMergeEdit | null {
    if (!operation || (needsPosition && !position)) return null
    const after_block_id = position === 'start' ? null : position
    switch (operation) {
      case 'set_title': return { operation, title: text }
      case 'update_block': return { operation, content: text }
      case 'delete_block': return { operation }
      case 'move_block': return { operation, after_block_id }
      case 'insert_block': return { operation, content: text, after_block_id, client_ref: crypto.randomUUID() }
    }
  }

  async function run() {
    if (request.current || sent.current || access.uncertain) return
    const resolution = discard ? null : edit()
    if (!discard && !resolution) return
    const generation = access.scope.capture()
    const controller = new AbortController()
    request.current = controller
    const signal = AbortSignal.any([generation, controller.signal])
    setError(false)
    setBusy(plan ? 'confirm' : 'preview')
    try {
      if (!plan) {
        const next = await previewPendingResolution(target, resolution
          ? { decision: 'merge_publish', resolution } : { decision: 'discard' }, signal)
        if (signal.aborted) return
        if (!next) setError(true)
        else setPlan(next)
        return
      }
      sent.current = true
      note(true)
      const result = await confirmPendingResolution(plan, target, signal)
      if (signal.aborted) return
      note(false)
      access.report(result ? { kind: 'success', rows: [result.resolution], remaining: result.remaining } : { kind: 'rejected', ids })
      close()
      void access.refresh()
    } catch (error) {
      if (signal.aborted) return
      const failure = pendingRequestFailure(error, plan ? 'write' : 'read')
      if (failure === 'unknown') unknown()
      else if (failure === 'clear_access') {
        if (plan) note(false)
        access.clear()
      } else if (plan || failure === 'refresh') {
        if (plan) note(false)
        access.report({ kind: 'rejected', ids, text: !discard && editable ? text : undefined })
        void access.refresh()
      } else {
        setError(true)
        return
      }
      close()
    } finally {
      request.current = null
      if (!signal.aborted) setBusy(undefined)
    }
  }

  const label = t(discard ? 'resolve.discard' : 'resolve.merge')
  const effect = plan?.preview.effect
  return <Modal open wide title={label} bodyLabel={label}
    headerExtra={<div className="text-xs [overflow-wrap:anywhere]">
      <p>{author} · {pre.working_copy_id} v{pre.working_copy_version}</p>
      <p>{t('resolve.conflict')}: {pending.id}</p>
      <p className={discard ? 'text-destructive' : 'text-muted-foreground'}>{t(discard ? 'resolve.discardHint' : 'resolve.mergeHint')}</p>
    </div>}
    onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }}
    onCloseAutoFocus={event => { event.preventDefault(); if (!sent.current) restore() }}
    onClose={dismiss}
    footer={<>
      <Button ref={cancel} onClick={dismiss}>
        {t(busy === 'confirm' ? 'common.close' : 'common.cancel')}
      </Button>
      <Button variant={plan && discard ? 'danger' : 'primary'} loading={!!busy}
        disabled={!discard && needsPosition && !position} onClick={event => { if (event.detail < 2) void run() }}>
        {plan ? label : t('resolve.preview')}
      </Button>
    </>}>
    <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
      <SourceIdentity source={pending} />
      <p>{t('resolve.operator')}: {access.actor}</p>
      <p>{t('resolve.current')}: {pre.base_revision_id}</p>
      <OriginalChange source={pending} />
      {!discard && operation && <div className="space-y-2">
        <h3 className="font-semibold">{t(`resolve.${operation}`)}</h3>
        {operation === 'insert_block' && pending.operation !== 'insert' && <p>{t('resolve.insertHint')}</p>}
        {needsPosition && <label className="block">{t('resolve.after')}
          <select className="block min-h-10 w-full rounded border bg-background" disabled={!!busy} value={position}
            onChange={event => { setPosition(event.target.value); setPlan(null) }}>
            <option value="">{t('resolve.choose')}</option><option value="start">{t('resolve.start')}</option>
            {access.head.blocks.filter(b => b.role === 'body' && b.block_id !== pending.block_id).map(b =>
              <option key={b.block_id} value={b.block_id}>{b.position} · {b.content.slice(0, 50)} · {b.block_id}</option>)}
          </select>
        </label>}
        {position && position !== 'start' && <pre className="whitespace-pre-wrap">{position} · {access.head.blocks.find(b => b.block_id === position)?.content}</pre>}
        {editable && <label className="block">{t('resolve.text')}
          <Textarea value={text} disabled={!!busy} onChange={event => { setPlan(null); setText(event.target.value) }} />
        </label>}
      </div>}
      {plan && effect && <div ref={preview} className="space-y-2 rounded border border-primary/40 p-3">
        <h3 className="font-semibold">{t('pub.preview')} · {effect.operation === 'drop_pending' ? label : t(`resolve.${effect.operation}`)}</h3>
        {'after_block_id' in effect && <p>{t('resolve.after')}: {effect.after_block_id ?? t('resolve.start')}</p>}
        <ChangeText before={plan.preview.before.title} after={plan.preview.after.title} />
        <ChangeText before={plan.preview.before.markdown} after={plan.preview.after.markdown} />
        <p>{t('resolve.impact')}: <ResolutionCounts counts={plan.preview.remaining} /></p>
        <RemainingCopies impact={plan.preview.remaining} />
      </div>}
      {error && <Alert variant="warning">{t('resolve.failed')}</Alert>}
      {busy === 'confirm' && <p role="status">{t('resolve.sent')}</p>}
    </div>
  </Modal>
}

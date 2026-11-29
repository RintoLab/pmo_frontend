import { useEffect, useState } from 'react'
import { ApiError } from '@/api/errors'
import { getPublishWebhookDelivery, listPublishWebhookDeliveries, listPublishWebhookRules, retryPublishWebhookDelivery } from '@/api/publishWebhooks'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import type { MessageKey } from '@/i18n'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type { PublishWebhookDeliveryStatus as Status } from '@/types/publishWebhooks'

const statuses = ['queued', 'sending', 'succeeded', 'failed'] as const
const statusKey = (status: Status) => `webhooks.${status}` as const
const statusVariants = { failed: 'danger', succeeded: 'success', sending: 'accent', queued: 'muted' } as const

function DeliveryDetail({ id, close, changed }: { id: string; close: () => void; changed: () => void }) {
  const { t, locale } = useI18n()
  const detail = useAsync(async signal => (await getPublishWebhookDelivery(id, signal)).data, [id])
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<MessageKey | null>(null)
  const d = detail.data
  async function retry() {
    if (busy || d?.status !== 'failed') return
    setBusy(true)
    try {
      await retryPublishWebhookDelivery(id)
      setFeedback('webhooks.retryQueued')
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      setFeedback(code === 'webhook_delivery_not_failed' ? 'webhooks.notFailed' :
        code === 'webhook_rule_unavailable' ? 'webhooks.unavailable' : 'webhooks.retryError')
    } finally {
      changed()
      await detail.reload()
      setBusy(false)
    }
  }
  return <Modal open title={t('webhooks.detail')} wide onClose={close} footer={<>
    <Button onClick={detail.reload} disabled={busy}>{t('webhooks.refresh')}</Button>
    {detail.status === 'success' && d?.status === 'failed' &&
      <Button variant="primary" loading={busy} onClick={retry}>{t('webhooks.retry')}</Button>}
  </>}>
    {detail.status === 'error' ? <Alert variant="error">{t(detail.error.status === 404 ? 'webhooks.gone' : 'webhooks.loadError')}</Alert>
      : !d ? <Spinner /> : <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2"><strong className="break-all">{d.rule_name}</strong>
          <Badge variant={statusVariants[d.status]}>{t(statusKey(d.status))}</Badge><Badge>{t(d.test ? 'webhooks.test' : 'webhooks.business')}</Badge></div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {([['webhooks.deliveryId', d.id], ['webhooks.document', d.document_id], ['webhooks.revision', d.revision_id]] as const).map(([k,v]) =>
            <div key={k} className="contents"><dt className="text-muted-foreground">{t(k)}</dt><dd className="break-all font-mono">{v}</dd></div>)}
        </dl>
        <h3>{t('webhooks.attempts')}</h3>
        {d.attempts.length === 0 && <p>{t('webhooks.noAttempts')}</p>}
        <ol className="space-y-2">{d.attempts.map(a => <li key={a.number} className="space-y-1 rounded-lg border border-border p-3 text-sm">
          <strong>#{a.number} · {a.destination_host}</strong>{a.destination_changed && <Badge className="ml-2">{t('webhooks.changed')}</Badge>}
          <div className="text-muted-foreground">{formatDateTime(a.started_at, locale)} → {formatDateTime(a.finished_at, locale)}</div>
          <div>{[a.duration_ms !== null && `${a.duration_ms} ms`, a.http_status !== null && `HTTP ${a.http_status}`, a.error].filter(Boolean).join(' · ') || '—'}</div>
        </li>)}</ol>
      </div>}
    {feedback && !(feedback === 'webhooks.retryQueued' && d?.status === 'succeeded') && <p role="status" className="mt-3">{t(feedback)}</p>}
  </Modal>
}

export default function WebhookDeliveries({ queuedId, revision }: { queuedId: string | null; revision: number }) {
  const { t, locale } = useI18n()
  const [ruleId, setRuleId] = useState('')
  const [status, setStatus] = useState<Status | ''>('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string | null>(null)
  const rules = useAsync(async signal => (await listPublishWebhookRules(signal)).data, [revision])
  const list = useAsync(signal => listPublishWebhookDeliveries({
    page, per_page: 10, rule_id: ruleId || undefined, status: status || undefined,
    test: kind ? kind === 'test' : undefined,
  }, signal), [page, ruleId, status, kind, revision, queuedId])
  useEffect(() => { if (queuedId) { setSelected(queuedId); setPage(1) } }, [queuedId])
  const all = { value: '', label: t('webhooks.all') }
  return <section aria-labelledby="delivery-heading" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 id="delivery-heading">{t('webhooks.history')}</h2><p className="text-sm text-muted-foreground">{t('webhooks.retention')}</p></div>
      <Button size="sm" onClick={() => { void rules.reload(); void list.reload() }}>{t('webhooks.refresh')}</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label={t('webhooks.rule')}><Select aria-label={t('webhooks.rule')} value={ruleId} onValueChange={v => { setRuleId(v); setPage(1) }}
        options={[all, ...(rules.data ?? []).map(r => ({ value: r.id, label: r.name })), ...(ruleId && !rules.data?.some(r => r.id === ruleId) ? [{ value: ruleId, label: ruleId }] : [])]} /></Field>
      <Field label={t('webhooks.result')}><Select aria-label={t('webhooks.result')} value={status} onValueChange={v => { setStatus(v as Status | ''); setPage(1) }}
        options={[all, ...statuses.map(s => ({ value: s, label: t(statusKey(s)) }))]} /></Field>
      <Field label={t('webhooks.kind')}><Select aria-label={t('webhooks.kind')} value={kind} onValueChange={v => { setKind(v); setPage(1) }}
        options={[all, ...(['test','business'] as const).map(v => ({ value: v, label: t(`webhooks.${v}`) }))]} /></Field>
    </div>
    {rules.status === 'error' && <Alert variant="warning">{t('webhooks.ruleFilterError')}</Alert>}
    {list.status === 'error' ? <Alert variant="error">{t('webhooks.loadError')}</Alert> : list.status !== 'success' ? <Spinner />
      : list.data.data.length === 0 ? <EmptyState title={t('webhooks.empty')} /> :
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">{list.data.data.map(d =>
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="min-w-0 space-y-1"><strong className="break-all">{d.rule_name}</strong>
            <div className="break-all text-sm text-muted-foreground">{formatDateTime(d.inserted_at, locale)} · {t(d.test ? 'webhooks.test' : 'webhooks.document')}{!d.test && `: ${d.document_id}`}</div></div>
          <div className="flex flex-wrap items-center gap-2"><Badge variant={statusVariants[d.status]}>{t(statusKey(d.status))}</Badge>
            <span className="text-sm text-muted-foreground">{t('webhooks.attempts')} · {d.attempt_count}</span>
            <Button size="sm" onClick={() => setSelected(d.id)}>{t('webhooks.detail')}</Button></div>
        </li>)}</ul>}
    {(page > 1 || list.data?.has_more) && <div className="flex items-center justify-end gap-2">
      <Button size="sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t('webhooks.prev')}</Button>
      <span>{page}</span><Button size="sm" disabled={list.status !== 'success' || !list.data.has_more} onClick={() => setPage(p => p + 1)}>{t('webhooks.next')}</Button>
    </div>}
    {selected && <DeliveryDetail key={selected} id={selected} close={() => setSelected(null)} changed={list.reload} />}
  </section>
}

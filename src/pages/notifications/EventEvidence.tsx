import { useT } from '@/i18n/context'
import type { EventIdentity } from '@/types/notifications'
import { eventName, giteaSource, sourceName } from './model'

export function EventEvidence({ identity: e, showReceipt = true }: { identity: EventIdentity; showReceipt?: boolean }) {
  const t = useT()
  const missing = t('notifications.notRecorded')
  const gitea = e.source === giteaSource
  const name = eventName(e, t)
  const ingress = e.inbound_webhook_id
    ? [e.inbound_webhook_name, e.inbound_webhook_id].filter(Boolean).join(' · ') : missing
  return (
    <dl className="grid min-w-0 gap-y-1 text-xs leading-relaxed [overflow-wrap:anywhere] sm:grid-cols-[minmax(7rem,min(30%,14rem))_minmax(0,1fr)] sm:gap-x-3 sm:gap-y-2 [&_dt]:text-muted-foreground [&_dd]:select-text max-sm:[&_dt:not(:first-child)]:mt-1.5">
      {showReceipt && <><dt>{t('notifications.receiptId')}</dt><dd><code>{e.receipt_id}</code></dd></>}
      {e.source !== 'pmo' && <><dt>{t('notifications.ingress')}</dt><dd>{ingress}</dd></>}
      <dt>{t('notifications.eventSource')}</dt><dd>{sourceName(e.source)} · <code>{e.source}</code></dd>
      <dt>{t('notifications.eventType')}</dt><dd>{name !== e.type && name + ' · '}<code>{e.type}</code></dd>
      {(gitea || e.original_event_id !== e.event_id) && <>
        <dt>{t('notifications.eventId')}{gitea && ' · ' + t('notifications.generated')}</dt>
        <dd className="font-mono whitespace-pre-wrap">{e.event_id}</dd>
      </>}
      <dt>{t(gitea ? 'notifications.workflowKey' : 'notifications.originalId')}</dt>
      <dd className="font-mono whitespace-pre-wrap">{e.original_event_id ?? missing}</dd>
    </dl>
  )
}

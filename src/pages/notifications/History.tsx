import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { notifyErrorCode } from '@/api/feishuNotify'
import { notifications } from '@/api/notifications'
import { writeUncertain } from '@/api/notificationRules'
import { canRetryDelivery, deliveryChannelLabel, eventName, isEnqueued, targetDisplayName, type InboundSource, type Rule, type Trigger, type Delivery, type Target } from './model'
import { EnqueuedHint, ReadState, Status, small } from './shared'
import { useResource } from './useResource'
import { RuleFlow } from './Rules'
import { EventEvidence } from './EventEvidence'

function TargetResult({
  row,
  eventType,
  ruleId,
  reload,
  targets,
  targetsKnown,
  busy,
}: {
  eventType: string
  row: Delivery
  ruleId: string
  reload: () => void
  targets: Target[]
  targetsKnown: boolean
  busy: boolean
}) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [working, setWorking] = useState(false)
  const retrying = useRef(false)
  const channelName = deliveryChannelLabel(row.channel, t)
  const target = targets.find(x => x.id === row.targetId)
  const missingBot = targetsKnown && row.channel === 'feishu' && !target?.ready
  const canRetry = canRetryDelivery(row, eventType, targetsKnown ? target : undefined)
  const enqueued = isEnqueued(row.channel, row.state, row.uncertain)
  async function retry() {
    if (busy || retrying.current || !canRetry) return
    retrying.current = true
    setWorking(true)
    try {
      await notifications.retry(ruleId, row.id)
      flash.success(t('notifications.queued'))
      reload()
    } catch (e) {
      const code = notifyErrorCode(e)
      flash.error(writeUncertain(e) ? t(row.channel === 'persistent' ? 'notifications.persistent.retryUnknown' : 'notifications.retryUnknown')
        : code === 'not_retryable' || code === 'not_found' ? t('notifications.retryUnavailable') : code)
      reload() // A conflicting retry may have been accepted from another session.
    } finally {
      retrying.current = false
      setWorking(false)
    }
  }
  const status = enqueued ? 'enqueued' :
    row.state === 'succeeded'
      ? row.channel === 'persistent' ? 'unknown' : 'success'
      : row.state === 'failed'
        ? 'failed'
        : row.state === 'pending'
          ? 'pending'
          : row.state === 'retrying'
            ? 'retrying'
            : 'unknown'
  return (
    <li className="min-w-0 space-y-1.5 rounded border border-border bg-card p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="break-all">
          {row.name || channelName}
        </strong>
        <Status value={working ? 'retrying' : status} />
        <span className={small}>
          {row.name && `${channelName} · `}
          {t('notifications.attempts', { n: row.attempts })}
        </span>
        {canRetry && (
          <Button
            size="sm"
            className="ml-auto"
            disabled={busy}
            loading={working}
            onClick={() => void retry()}
          >
            {t('notifications.retry')}
          </Button>
        )}
      </div>
      {!row.name && targetsKnown && target && !missingBot && (
        <p className={small}>{t('notifications.currentTargetName')} · <span className="whitespace-pre-wrap">{targetDisplayName(target)}</span></p>
      )}
      {missingBot && (
        <div className={small}>
          <p>{t('notifications.botUnavailable')}</p>
        </div>
      )}
      <p className={small}>
        {t('notifications.targetId')} · <code dir="ltr" className="select-text">{row.targetId}</code>
        <span className="block">{t('notifications.versionId')} · <code dir="ltr" className="select-text">{row.versionId}</code></span>
      </p>
      {enqueued && <EnqueuedHint />}
      {row.uncertain && <p>{t('notifications.uncertain')}</p>}
      {row.nextAttemptAt && <p>{t('notifications.nextAttempt', { time: formatDateTime(row.nextAttemptAt, locale) })}</p>}
      {row.reason && <p className={`${small} break-all`}>{row.reason}</p>}
      <ol className={`${small} space-y-1`}>
        {row.log?.map((a) => (
          <li key={a.number} className="flex flex-wrap items-center gap-2">
            <strong>#{a.number}</strong>
            <time>{formatDateTime(a.finished_at ?? a.started_at, locale)}</time>
            <span>
              {isEnqueued(row.channel, a.state) ? t('notifications.enqueued') : a.state === 'succeeded'
                ? t('notifications.success')
                : a.state === 'failed'
                  ? t('notifications.failed')
                  : a.state}
            </span>
            {a.detail?.http_status && <code>HTTP {a.detail.http_status}</code>}
            {a.reason && <span>{a.reason}</span>}
            {a.detail?.message_id && <code className="break-all">{a.detail.message_id}</code>}
          </li>
        ))}
      </ol>
    </li>
  )
}
export function History({
  rule,
  scopeKnown,
  targets,
  sources,
  targetsKnown,
  back,
}: {
  rule: Rule
  scopeKnown: boolean
  targets: Target[]
  sources: InboundSource[]
  targetsKnown: boolean
  back: () => void
}) {
  const { t, locale } = useI18n()
  const [offset, setOffset] = useState(0)
  const load = useCallback((s: AbortSignal) => notifications.history(rule.id, s, offset), [rule.id, offset])
  const state = useResource<Trigger[]>(load)
  const [filter, setFilter] = useState('all')
  const { reload } = state
  useEffect(() => {
    if (!state.loading && !state.error && state.data?.some((h) => h.state === 'pending')) {
      const timer = setTimeout(reload, 3000)
      return () => clearTimeout(timer)
    }
  }, [state.data, state.loading, state.error, reload])
  const rows = state.data?.filter((h) => filter === 'all' || h.state === filter)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => heading.current?.focus(), [])
  return (
    <section className="space-y-3">
      <Button size="sm" variant="ghost" onClick={back}>
        ← {t('notifications.back')}
      </Button>
      <h1 ref={heading} tabIndex={-1} className="m-0 font-sans text-lg [overflow-wrap:anywhere]">
        {rule.name} · {t('notifications.historyTitle')}
      </h1>
      <div className="space-y-1 rounded-md border border-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{t('notifications.currentRule')}</strong>
          {scopeKnown && <Status value={rule.enabled ? 'enabled' : 'disabled'} />}
        </div>
        {scopeKnown
          ? <RuleFlow rule={rule} targets={targets} sources={sources} />
          : <p>{t('notifications.scopeUnknown')}</p>}
      </div>
      <p className={small}>{t('notifications.historyHint')} {!rule.enabled && t('notifications.keepHistory')}</p>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t('notifications.allStates')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded border border-input bg-card px-2"
        >
          {(['all', 'succeeded', 'partial', 'failed', 'pending', 'unknown'] as const).map((k) => (
            <option key={k} value={k}>
              {t(k === 'all' ? 'notifications.allStates' : `notifications.${k}`)}
            </option>
          ))}
        </select>
        <Button size="sm" disabled={state.loading} onClick={reload}>
          {t('notifications.refresh')}
        </Button>
      </div>
      {(offset > 0 || state.data?.length === 50) && (
        <div className="flex gap-2">
          <Button size="sm" disabled={offset === 0 || state.loading} onClick={() => setOffset((n) => n - 50)}>
            {t('notifications.previous')}
          </Button>
          <Button
            size="sm"
            disabled={state.data?.length !== 50 || state.loading}
            onClick={() => setOffset((n) => n + 50)}
          >
            {t('notifications.next')}
          </Button>
        </div>
      )}
      <ReadState state={state} />
      {rows && !rows.length && (
        <EmptyState title={t(state.data?.length ? 'notifications.noMatches' : 'notifications.noHistory')} />
      )}
      {rows?.map((h) => (
        <details key={h.id} className="min-w-0 rounded-md border border-border [overflow-wrap:anywhere]">
          <summary className="cursor-pointer p-3">
            <span className="inline-flex max-w-full flex-wrap items-center gap-x-4 gap-y-1 align-middle">
              <time className={small}>{formatDateTime(h.at, locale)}</time>
              <strong>{eventName(h.identity, t)}</strong>
              <Status value={h.state} />
              <span className={small}>
                {t('notifications.successCount', {
                  n: h.succeeded,
                  total: h.total,
                })}
              </span>
            </span>
          </summary>
          <div className="space-y-2 border-t border-border p-3">
            <strong>{t('notifications.triggerEvent')}</strong>
            <EventEvidence identity={h.identity} />
          </div>
          <ul className="space-y-2 border-t border-border bg-muted p-3">
            {h.deliveries.map((d) => (
              <TargetResult
                key={d.id}
                eventType={h.identity.type}
                row={d}
                targets={targets}
                targetsKnown={targetsKnown}
                ruleId={rule.id}
                reload={reload}
                busy={state.loading || !!state.error}
              />
            ))}
          </ul>
        </details>
      ))}
    </section>
  )
}

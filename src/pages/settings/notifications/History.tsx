import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { notifyErrorCode } from '@/api/feishuNotify'
import { notifications } from '@/api/notifications'
import { eventName, result, type Rule, type Trigger, type Delivery, type Target } from './model'
import { ReadState, Status, small } from './shared'
import { useResource } from './useResource'
import { RuleFlow } from './Rules'

function TargetResult({
  row,
  ruleId,
  reload,
  targets,
  busy,
}: {
  row: Delivery
  ruleId: string
  reload: () => void
  targets: Target[]
  busy: boolean
}) {
  const { t, locale } = useI18n()
  const [working, setWorking] = useState(false),
    [error, fail] = useState(''),
    [notice, setNotice] = useState(false)
  async function retry() {
    setWorking(true)
    fail('')
    setNotice(false)
    try {
      await notifications.retry(ruleId, row.id)
      setNotice(true)
      reload()
    } catch (e) {
      fail(notifyErrorCode(e))
    } finally {
      setWorking(false)
    }
  }
  const status =
    row.state === 'succeeded'
      ? 'success'
      : row.state === 'failed'
        ? 'failed'
        : row.state === 'pending'
          ? 'pending'
          : row.state === 'retrying'
            ? 'retrying'
            : 'unknown'
  return (
    <li className="space-y-1 rounded border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="break-all">
          {row.name || targets.find((x) => x.id === row.targetId)?.name || row.targetId}
        </strong>
        <Status value={working ? 'retrying' : status} />
        <span className={small}>
          {row.channel} · {t('notifications.attempts', { n: row.attempts })}
        </span>
        {row.state === 'failed' && (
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
      {row.reason && <p className={`${small} break-all`}>{row.reason}</p>}
      {row.at && <time className={small}>{formatDateTime(row.at, locale)}</time>}
      {notice && (
        <p role="status" className={small}>
          {t('notifications.queued')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}
export function History({ rule, targets, back }: { rule: Rule; targets: Target[]; back: () => void }) {
  const { t, locale } = useI18n()
  const load = useCallback((s: AbortSignal) => notifications.history(rule.id, s), [rule.id])
  const state = useResource<Trigger[]>(load)
  const [filter, setFilter] = useState('all')
  const { reload } = state
  useEffect(() => {
    if (!state.loading && !state.error && state.data?.some((h) => result(h.deliveries) === 'pending')) {
      const timer = setTimeout(reload, 3000)
      return () => clearTimeout(timer)
    }
  }, [state.data, state.loading, state.error, reload])
  const rows = state.data?.filter((h) => filter === 'all' || result(h.deliveries) === filter)
  return (
    <section className="space-y-3">
      <Button size="sm" variant="ghost" onClick={back}>
        ← {t('notifications.back')}
      </Button>
      <h2 className="m-0 break-all text-base">
        {rule.name} · {t('notifications.historyTitle')}
      </h2>
      <RuleFlow rule={rule} targets={targets} />
      <p className={small}>{t('notifications.historyHint')}</p>
      <div className="flex gap-2">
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
      <ReadState state={state} />
      {rows && !rows.length && (
        <EmptyState title={t(state.data?.length ? 'notifications.noMatches' : 'notifications.noHistory')} />
      )}
      {rows?.map((h) => (
        <details key={h.id} className="rounded-md border border-border">
          <summary className="cursor-pointer p-3">
            <span className="inline-flex max-w-full flex-wrap items-center gap-x-4 gap-y-1 align-middle">
              <time className={small}>{formatDateTime(h.at, locale)}</time>
              <strong>{eventName(h.event, t)}</strong>
              <Status value={result(h.deliveries)} />
              <span className={small}>
                {t('notifications.successCount', {
                  n: h.deliveries.filter((d) => d.state === 'succeeded').length,
                  total: h.deliveries.length,
                })}
              </span>
            </span>
          </summary>
          <ul className="space-y-2 border-t border-border bg-muted p-3">
            {h.deliveries.map((d) => (
              <TargetResult
                key={d.id}
                row={d}
                targets={targets}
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

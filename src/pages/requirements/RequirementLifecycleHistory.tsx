import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { useI18n, useT } from '@/i18n/context'
import type { useAsync } from '@/hooks/useAsync'
import { formatDateTime } from '@/lib/format'
import { requirementTimeline } from '@/lib/requirementTimeline'
import { isTimedRequirement } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'
import type { RequirementStatusLog } from '@/types/requirementLifecycle'

export const historyPanelClass = 'rounded-lg border border-border px-3 py-2.5'
export const historySummaryClass = 'cursor-pointer rounded text-sm font-medium text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function TimelineDate({ at }: { at: string }) {
  const { locale } = useI18n()
  return <time dateTime={at}>{formatDateTime(at, locale)}</time>
}

export function LifecycleQuery<T>({ query, children }: { query: ReturnType<typeof useAsync<T | null>>; children: (data: T) => ReactNode }) {
  const t = useT()
  return <>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>
      {query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
    </Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data ? children(query.data) : null}
  </>
}

export function StatusHistory({ log }: { log: RequirementStatusLog }) {
  const t = useT()
  const minutes = useLifecycleMinutes()
  const timeline = requirementTimeline(log)
  if (!timeline) return <Alert variant="error">{t('requirements.lifecycle.previewUnavailable')}</Alert>
  return <div>
    <p>{t('requirements.lifecycle.ownEffective', { minutes: minutes(log.effective_minutes) })}</p>
    <ol className="divide-y divide-border/70">
    {timeline.rows.map(({ entry, startedAt, elapsed }) => <li key={entry.id} className="space-y-1 py-2.5 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-medium text-heading"><span className="mr-2 text-muted-foreground">#{entry.sequence}</span>
          {entry.from_status ? t('requirements.lifecycle.changeTo', { from: t(`requirements.status.${entry.from_status}`), to: t(`requirements.status.${entry.to_status}`) })
            : t('requirements.lifecycle.createdIn', { status: t(`requirements.status.${entry.to_status}`) })}
        </span>
        <span className="text-muted-foreground"><TimelineDate at={entry.occurred_at} /></span>
      </div>
      {entry.actor_id ? <p className="text-muted-foreground">{t('requirements.lifecycle.actor', { id: entry.actor_id })}</p> : null}
      <p>{entry.source.toUpperCase()}</p>
      {startedAt ? <p><TimelineDate at={startedAt} /> – <TimelineDate at={entry.occurred_at} /> · {
        !isTimedRequirement(entry.from_status) ? t('requirements.lifecycle.notTimed')
          : entry.reported_minutes === null ? t('requirements.lifecycle.byElapsed', { minutes: minutes(elapsed) })
            : t('requirements.lifecycle.previewReported', { minutes: minutes(entry.reported_minutes), elapsed: minutes(elapsed) })
      }</p> : null}
    </li>)}
    </ol>
    <p>{t('requirements.lifecycle.current', { status: t(`requirements.status.${log.status}`) })} · <TimelineDate at={timeline.last.occurred_at} /></p>
    {timeline.provisional !== null ? <p>{t('requirements.lifecycle.provisional', { minutes: minutes(timeline.provisional) })} · {t('requirements.lifecycle.asOf')} <TimelineDate at={log.as_of} /></p> : null}
  </div>
}

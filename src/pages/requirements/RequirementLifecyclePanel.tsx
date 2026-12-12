import { useId, useState } from 'react'
import { getRequirementStatusLog } from '@/api/requirementLifecycle'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { Requirement } from '@/types/requirements'
import { isTimedRequirement } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'
import { historyPanelClass, historySummaryClass, LifecycleQuery, StatusHistory, TimelineDate } from './RequirementLifecycleHistory'
import { RequirementTrackingSummary } from './RequirementTrackingSummary'

export function RequirementLifecyclePanel({ requirement }: { requirement: Requirement }) {
  const t = useT()
  const minutes = useLifecycleMinutes()
  const heading = useId()
  const { id, status_sequence: sequence, tracking } = requirement
  const aggregate = tracking.kind === 'aggregate'
  const [showStatusLog, setShowStatusLog] = useState(false)
  const readLog = showStatusLog || aggregate
  const log = useAsync(async (signal) => readLog ? (await getRequirementStatusLog(id, signal)).data : null, [id, sequence, readLog])
  const since = aggregate
    ? (log.data?.status_sequence === sequence ? log.data.entries.at(-1)?.occurred_at : null)
    : tracking.status_since
  const estimate = tracking.estimate
  const points = ['optimistic', 'likely', 'pessimistic'] as const

  return <section aria-labelledby={heading} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={heading} className="font-[family-name:var(--ui)] text-base font-semibold text-heading">{t('requirements.lifecycle.title')}</h2>
      <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.asOf')} <TimelineDate at={tracking.as_of} /></p>
    </div>
    <div className="grid gap-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-1 rounded-lg bg-muted/55 p-3">
        <p className="text-xs font-medium text-muted-foreground">{t(aggregate ? 'requirements.lifecycle.aggregateEffective' : 'requirements.lifecycle.effective')}</p>
        <p className="text-xl font-semibold tracking-tight text-heading tabular-nums">{minutes(tracking.effective_minutes)}</p>
        <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.effectiveHint')}</p>
        {isTimedRequirement(requirement.status) && !aggregate ? <p className="text-xs">{t('requirements.lifecycle.includesProvisional')}</p> : null}
      </div>
      <div className="space-y-2 rounded-lg bg-muted/55 p-3">
        <p className="text-xs font-medium text-muted-foreground">{t(aggregate ? 'requirements.lifecycle.aggregateTitle' : 'requirements.lifecycle.leafTitle')}</p>
        <RequirementTrackingSummary tracking={tracking} className="text-sm font-medium text-heading" />
        {estimate ? <dl className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-2 text-xs tabular-nums">
          {points.map((point) => <div key={point}>
            <dt className="text-muted-foreground">{t(`requirements.lifecycle.${point}`)}</dt>
            <dd className="mt-0.5 font-medium text-heading">{minutes(estimate[point])}</dd>
          </div>)}
        </dl> : null}
        {aggregate ? <>
          {tracking.cancelled_leaves > 0 ? <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.cancelledLeaves', { count: tracking.cancelled_leaves })}</p> : null}
          <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.aggregateHint')}</p>
        </> : null}
      </div>
    </div>
    {since ? <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.since')} <TimelineDate at={since} /></p> : null}
    <details className={historyPanelClass} onToggle={(event) => setShowStatusLog(event.currentTarget.open)}>
      <summary className={historySummaryClass}>{t('requirements.lifecycle.statusHistory')}</summary>
      <div className="mt-2"><LifecycleQuery query={log}>{(data) => data.status_sequence === sequence ? <StatusHistory log={data} /> : <p>{t('requirements.lifecycle.previewUnavailable')}</p>}</LifecycleQuery></div>
    </details>
  </section>
}

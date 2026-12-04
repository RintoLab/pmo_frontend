import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { RequirementTracking } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'

export function RequirementTrackingSummary({ tracking, className }: { tracking: RequirementTracking; className?: string }) {
  const { t } = useI18n()
  const minutes = useLifecycleMinutes()
  return <span className={cn('inline-flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums', className)}>
    {tracking.kind === 'aggregate' ? <>
      <span>{t('requirements.lifecycle.leafProgress', { count: tracking.completed_leaves, total: tracking.total_leaves })}</span>
      <span>{t(tracking.missing_estimates ? 'requirements.lifecycle.partialRemaining' : 'requirements.lifecycle.aggregateRemaining', { value: minutes(tracking.remaining_minutes) })}</span>
      {tracking.missing_estimates > 0 ? <span>{t('requirements.lifecycle.missing', { count: tracking.missing_estimates })}</span> : null}
    </> : <>
      {tracking.remaining_minutes === null ? <span>{t(tracking.latest_request?.state === 'pending' ? 'requirements.lifecycle.pending' : tracking.latest_request?.state === 'failed' ? 'requirements.lifecycle.failed' : 'requirements.lifecycle.unestimated')}</span>
        : <span>{t('requirements.lifecycle.leafRemaining', { value: minutes(tracking.remaining_minutes) })}</span>}
    </>}
  </span>
}

import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { RequirementTracking } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'

export function RequirementTrackingSummary({ tracking, className }: { tracking: RequirementTracking; className?: string }) {
  const { t } = useI18n()
  const minutes = useLifecycleMinutes()
  const estimate = tracking.estimate
  const aggregate = tracking.kind === 'aggregate'
  const expected = aggregate
    ? tracking.missing_estimates > 0 ? 'requirements.lifecycle.partialExpected' : 'requirements.lifecycle.aggregateExpected'
    : 'requirements.lifecycle.leafExpected'

  return <span className={cn('inline-flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums', className)}>
    {aggregate ? <><span>{t('requirements.lifecycle.leafProgress', { count: tracking.completed_leaves, total: tracking.total_leaves })}</span>
      <span>{t('requirements.lifecycle.failedLeaves', { count: tracking.failed_leaves })}</span></> : null}
    <span>{estimate === null ? t('requirements.lifecycle.unestimated') : t(expected, { value: minutes(estimate.expected) })}</span>
    {tracking.kind === 'leaf' && tracking.estimate ? <span>{t('requirements.lifecycle.difficulty', { points: tracking.estimate.difficulty })}</span> : null}
    {aggregate && tracking.missing_estimates > 0 ? <span>{t('requirements.lifecycle.missing', { count: tracking.missing_estimates })}</span> : null}
  </span>
}

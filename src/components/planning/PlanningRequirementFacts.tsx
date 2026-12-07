import { formatMinutes } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import type { RequirementTracking } from '@/types/requirementLifecycle'

export function PlanningRequirementFacts({ tracking }: { tracking: RequirementTracking }) {
  const { t } = useI18n()
  if (tracking.kind !== 'leaf') return null
  const expected = tracking.estimate?.expected
  const actual = tracking.effective_minutes
  return <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground">
    <span>{expected === undefined
      ? t('planning.skip.unestimated')
      : t('planning.requirementExpected', { minutes: formatMinutes(expected) })}</span>
    <span>{t('planning.requirementActual', { minutes: formatMinutes(actual) })}</span>
    {expected !== undefined && actual > expected &&
      <span className="text-warning">{t('planning.requirementOverEstimate', { minutes: formatMinutes(actual - expected) })}</span>}
  </span>
}

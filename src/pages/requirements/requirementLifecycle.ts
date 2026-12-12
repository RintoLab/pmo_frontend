import { useI18n } from '@/i18n/context'
import { requirementStatuses, type RequirementStatus } from '@/types/requirementLifecycle'

export function suggestedTransitions(status: RequirementStatus): RequirementStatus[] {
  return requirementStatuses.filter(value => value !== status)
}

export function useLifecycleMinutes() {
  const { t, locale } = useI18n()
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  return (value: number) => t('requirements.lifecycle.minutes', { value: format.format(value) })
}

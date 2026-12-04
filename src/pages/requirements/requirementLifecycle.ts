import { useI18n } from '@/i18n/context'
import { requirementStatuses, type RequirementStatus } from '@/types/requirementLifecycle'

const statusPath = requirementStatuses.slice(0, -1)

// Menu suggestions only; the backend authorizes commands and validates the tree and sequence.
export function suggestedTransitions(status: RequirementStatus): RequirementStatus[] {
  if (status === 'completed') return ['waiting_execution', 'executing']
  if (status === 'cancelled') return []
  const index = statusPath.indexOf(status)
  if (index < 0) return []
  return [statusPath[index + 1], ...statusPath.slice(0, index).reverse(), 'cancelled']
}

export const wholeReviewNeeded = (from: RequirementStatus, to: RequirementStatus, isLeaf: boolean) =>
  isLeaf && from === 'executing' && to === 'waiting_acceptance'

function formatLifecycleNumber(value: number, locale: string, signed = false) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto' }).format(value)
}

export function useLifecycleMinutes() {
  const { t, locale } = useI18n()
  return (value: number, signed = false) => t('requirements.lifecycle.minutes', { value: formatLifecycleNumber(value, locale, signed) })
}

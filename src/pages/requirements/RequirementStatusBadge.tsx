import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/i18n/context'
import type { RequirementStatus } from '@/types/requirements'

export function RequirementStatusBadge({ status }: { status: RequirementStatus }) {
  const { t } = useI18n()
  return <Badge variant={status === 'completed' ? 'success' : 'muted'}>{t(`requirements.status.${status}`)}</Badge>
}

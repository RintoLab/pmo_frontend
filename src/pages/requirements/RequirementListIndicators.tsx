import { ChartNoAxesColumnIncreasing, CircleCheck, CircleDashed, CircleDot, CircleSlash, ClipboardCheck } from 'lucide-react'
import { formatPriority } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement } from '@/types/requirements'
import './requirement-progress-label.css'

const statusIcons = {
  waiting_analysis: CircleDashed, analyzing: CircleDot, waiting_execution: CircleDashed, executing: CircleDot,
  waiting_acceptance: CircleDashed, accepting: ClipboardCheck, completed: CircleCheck, cancelled: CircleSlash,
}

export function RequirementStatusLabel({ status, className }: { status: Requirement['status']; className?: string }) {
  const { t } = useI18n()
  const StatusIcon = statusIcons[status]

  return <span data-status={status} className={cn('requirement-progress-label', className)}>
    <StatusIcon aria-hidden size={13} />{t(`requirements.status.${status}`)}
  </span>
}

export function RequirementDifficultyBadge({ tracking }: Pick<Requirement, 'tracking'>) {
  const { t } = useI18n()
  if (tracking.kind !== 'leaf') return null
  return <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{tracking.estimate ? t('requirements.lifecycle.difficulty', { points: tracking.estimate.difficulty }) : t('requirements.workbench.difficultyUnknown')}</span>
}

export function RequirementPriorityLabel({ priority, className }: { priority: Requirement['priority']; className?: string }) {
  const { t } = useI18n()

  return <span title={t(`task.priority.${priority}`)} className={cn('inline-flex items-center justify-center gap-1 justify-self-start rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums', priority === 1 && 'bg-destructive-soft text-destructive', className)}>
    <ChartNoAxesColumnIncreasing aria-hidden className="hidden size-3 @xl/requirements:block" />{formatPriority(priority)}
  </span>
}

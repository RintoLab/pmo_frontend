import { ChartNoAxesColumnIncreasing, CircleCheck, CircleDashed, CircleDot, CircleSlash, ClipboardCheck } from 'lucide-react'
import { formatPriority } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement } from '@/types/requirements'

const statusIcons = { draft: CircleDashed, analyzed: ClipboardCheck, active: CircleDot, completed: CircleCheck, cancelled: CircleSlash }

export function RequirementStatusLabel({ status, stage, className }: { status: Requirement['status']; stage?: Requirement['stage']; className?: string }) {
  const { t } = useI18n()
  const StatusIcon = statusIcons[status]

  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground', status === 'active' && 'text-primary', status === 'completed' && 'text-success', className)}>
    <StatusIcon aria-hidden className="size-3 shrink-0" />{t(status === 'draft' ? `requirements.stage.${stage ?? 'none'}` : `requirements.status.${status}`)}
  </span>
}

export function RequirementPriorityLabel({ priority, className }: { priority: Requirement['priority']; className?: string }) {
  const { t } = useI18n()

  return <span title={t(`task.priority.${priority}`)} className={cn('inline-flex items-center justify-center gap-1 justify-self-start rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums', priority === 1 && 'bg-destructive-soft text-destructive', className)}>
    <ChartNoAxesColumnIncreasing aria-hidden className="hidden size-3 @xl/requirements:block" />{formatPriority(priority)}
  </span>
}

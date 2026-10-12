import { ChartNoAxesColumnIncreasing, CircleCheck, CircleDashed, CircleDot, CircleSlash, ClipboardCheck, FileText, ListTodo, Route } from 'lucide-react'
import { formatPriority } from '@/components/board/format'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement } from '@/types/requirements'
import './requirement-progress-label.css'

const statusIcons = { draft: CircleDashed, analyzed: ClipboardCheck, active: CircleDot, completed: CircleCheck, cancelled: CircleSlash }
const stageIcons = { none: CircleDashed, spec: FileText, plan: Route, task: ListTodo }

export function RequirementStatusLabel({ status, stage, className }: { status: Requirement['status']; stage?: Requirement['stage']; className?: string }) {
  const { t } = useI18n()
  if (status === 'draft') {
    const currentStage = stage ?? 'none'
    const StageIcon = stageIcons[currentStage]
    return <span data-status={status} data-stage={currentStage} className={cn('requirement-progress-label', className)}>
      <StageIcon aria-hidden size={13} />{t(`requirements.stage.${currentStage}`)}
    </span>
  }
  const StatusIcon = statusIcons[status]

  return <span data-status={status} className={cn('requirement-progress-label', className)}>
    <StatusIcon aria-hidden size={13} />{t(`requirements.status.${status}`)}
  </span>
}

export function RequirementPriorityLabel({ priority, className }: { priority: Requirement['priority']; className?: string }) {
  const { t } = useI18n()

  return <span title={t(`task.priority.${priority}`)} className={cn('inline-flex items-center justify-center gap-1 justify-self-start rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums', priority === 1 && 'bg-destructive-soft text-destructive', className)}>
    <ChartNoAxesColumnIncreasing aria-hidden className="hidden size-3 @xl/requirements:block" />{formatPriority(priority)}
  </span>
}

import { useI18n } from '@/i18n/context'
import { formatPriority } from '@/components/board/format'
import { cn } from '@/lib/utils'
import type { TaskPriority } from '@/types/tasks'

/**
 * 优先级配色：1 最高（红）→ 5 最低（灰），沿用主题语义 token，
 * 因此在所有主题（含深色 / doom 系）下都自动跟随。
 */
const PRIORITY_TONE: Record<TaskPriority, string> = {
  1: 'bg-destructive-soft text-destructive',
  2: 'bg-warning-soft text-warning',
  3: 'bg-info-soft text-info',
  4: 'bg-success-soft text-success',
  5: 'bg-muted text-muted-foreground',
}

/** 任务卡片上的优先级标签。已取消 / 待规划的卡片用 muted 收声，避免抢视觉。 */
export function PriorityBadge({
  priority,
  muted = false,
  className,
}: {
  priority: TaskPriority
  muted?: boolean
  className?: string
}) {
  const { t } = useI18n()

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[0.72rem] font-semibold tabular-nums',
        muted ? 'bg-muted text-muted-foreground' : PRIORITY_TONE[priority],
        className,
      )}
      title={`${t('task.priority')} · ${t(`task.priority.${priority}`)}`}
    >
      {formatPriority(priority)}
    </span>
  )
}

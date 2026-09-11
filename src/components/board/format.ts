import type { BoardTaskStatus } from '@/types/board'
import type { TaskPriority } from '@/types/tasks'
import type { MessageKey } from '@/i18n'

/** 后台优先级保持 1～5，仅显示为 P0～P4。 */
export function formatPriority(priority: TaskPriority): string {
  return `P${priority - 1}`
}

/** `8h` / `~8h?` */
export function formatEstimate(hours: number, confirmed: boolean): string {
  const rounded =
    hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10
  const body = Number.isInteger(rounded) ? `${rounded}h` : `${rounded}h`
  return confirmed ? body : `~${body}?`
}

export function formatHours(hours: number): string {
  const rounded =
    hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10
  return Number.isInteger(rounded) ? `${rounded}h` : `${rounded}h`
}

export function formatMinutes(minutes: number): string {
  return `${Math.round(minutes)}m`
}

/** 列表预览：`30m / 60m / 120m` */
export function formatThreePointPreview(
  optimistic: number,
  likely: number,
  pessimistic: number,
): string {
  return `${formatMinutes(optimistic)} / ${formatMinutes(likely)} / ${formatMinutes(pessimistic)}`
}

export const STATUS_LABEL_KEY: Record<BoardTaskStatus, MessageKey> = {
  backlog: 'board.column.backlog',
  todo: 'board.column.todo',
  in_progress: 'board.column.in_progress',
  pending_review: 'board.column.pending_review',
  done: 'board.column.done',
  cancelled: 'board.column.cancelled',
}

export function statusBadgeVariant(
  status: BoardTaskStatus,
): 'muted' | 'success' | 'warning' | 'accent' | 'danger' {
  switch (status) {
    case 'done':
      return 'success'
    case 'in_progress':
      return 'accent'
    case 'pending_review':
      return 'warning'
    case 'cancelled':
      return 'danger'
    default:
      return 'muted'
  }
}

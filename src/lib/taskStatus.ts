import type { BoardCard } from '@/types/board'

export type TaskStatusAction = 'start' | 'complete' | 'reopen'
const SWITCHABLE_STATUSES = ['todo', 'in_progress', 'done'] as const
type SwitchableStatus = (typeof SWITCHABLE_STATUSES)[number]

type StatusOption = {
  status: SwitchableStatus
  action: TaskStatusAction | null
  autoClaim?: boolean
}

/** Only these three states expose a menu, containing the other two states. */
export function taskStatusOptions(
  task: Pick<BoardCard, 'status' | 'plannedStartOn' | 'assigneeId'>,
): StatusOption[] {
  if (!SWITCHABLE_STATUSES.some((status) => status === task.status)) return []

  return SWITCHABLE_STATUSES.filter((status) => status !== task.status).map((status) => {
    // Event endpoints do not support every pairwise transition.
    if (task.status === 'todo' && status === 'in_progress') {
      return { status, action: 'start', autoClaim: !task.assigneeId }
    }
    if (task.status === 'in_progress' && status === 'done') {
      return { status, action: 'complete', autoClaim: !task.assigneeId }
    }
    if (task.status === 'done' && status === 'todo' && task.plannedStartOn !== null) {
      return { status, action: 'reopen' }
    }
    return { status, action: null }
  })
}

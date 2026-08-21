/**
 * 扁平任务 → 看板。
 *
 * 只上 `kind=work` 的叶子；汇总节点是封面，不上板。
 * 无迭代、无前置依赖；列对齐 API 状态机（open / in_progress / done / cancelled）。
 */
import type { BoardCard, BoardTaskStatus, TaskBoard } from '@/types/board'
import type { Task, TaskStatus } from '@/types/tasks'

export function tasksToBoard(tasks: readonly Task[]): TaskBoard {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const work = tasks.filter((task) => task.kind === 'work')

  const cards: BoardCard[] = work.map((task, index) => {
    const parent = task.parent_id ? byId.get(task.parent_id) : undefined
    const estimate = task.estimate
    return {
      id: task.id,
      title: task.title,
      status: mapStatus(task.status),
      body: task.description ?? '',
      estimateOptimistic: minutesToHours(estimate?.optimistic ?? null),
      estimateLikely: minutesToHours(estimate?.likely ?? null),
      estimatePessimistic: minutesToHours(estimate?.pessimistic ?? null),
      estimateHours: minutesToHours(estimate?.expected ?? null),
      estimateConfirmed: estimate != null,
      blocked: false,
      blockedBy: [],
      dependsOn: [],
      dependents: [],
      parent: parent
        ? {
            id: parent.id,
            title: parent.title,
            status: mapStatus(parent.status),
          }
        : null,
      children: [],
      sources: [],
      sourceChanged: false,
      startedAt: task.started_at,
      completedAt: task.completed_at,
      position: index,
      documentId: task.document_id,
    }
  })

  return {
    iterationName: '',
    startsOn: '',
    endsOn: '',
    goal: null,
    progress: boardProgress(cards),
    cards,
    sample: false,
    ungrouped: true,
  }
}

function mapStatus(status: TaskStatus): BoardTaskStatus {
  return status === 'open' ? 'todo' : status
}

function minutesToHours(minutes: number | null): number {
  if (minutes == null) return 0
  return minutes / 60
}

function boardProgress(cards: BoardCard[]): number {
  let weight = 0
  let contribution = 0
  for (const card of cards) {
    if (card.status === 'cancelled') continue
    const w = card.estimateHours > 0 ? card.estimateHours : 1
    weight += w
    contribution += w * leafProgress(card.status)
  }
  return weight > 0 ? contribution / weight : 0
}

function leafProgress(status: BoardTaskStatus): number {
  switch (status) {
    case 'done':
      return 1
    case 'pending_review':
      return 0.9
    case 'in_progress':
      return 0.45
    default:
      return 0
  }
}

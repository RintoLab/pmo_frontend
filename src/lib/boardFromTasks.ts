/**
 * 扁平任务 → 看板。
 *
 * 无迭代、无前置依赖；open 且未排期的任务归入 backlog，其余列对齐 API 状态机。
 */
import type { BoardCard, BoardTaskStatus, TaskBoard } from '@/types/board'
import type { Task, TaskStatus } from '@/types/tasks'

function minutes(value: number | null | undefined): number {
  return value ?? 0
}

export function tasksToBoard(tasks: readonly Task[]): TaskBoard {
  const cards = tasks.map((task, position) => ({ ...taskDetailCard(task), position }))
  return {
    iterationName: '', startsOn: '', endsOn: '', goal: null,
    progress: boardProgress(cards), cards, sample: false, ungrouped: true,
  }
}

export function tasksToDetailCards(tasks: readonly Task[]): Map<string, BoardCard> {
  return new Map(tasks.map((task) => [task.id, taskDetailCard(task)]))
}

export function taskDetailCard(task: Task): BoardCard {
  const estimate = task.estimate
  return {
    id: task.id, projectId: task.project_id, title: task.title,
    status: mapTaskStatus(task), body: task.description ?? '',
    assigneeId: task.assignee_id,
    estimateOptimistic: minutes(estimate?.optimistic),
    estimateLikely: minutes(estimate?.likely),
    estimatePessimistic: minutes(estimate?.pessimistic),
    estimateHours: minutes(estimate?.expected), estimateConfirmed: estimate != null,
    ...taskMetrics(task), blocked: false, blockedBy: [], dependsOn: [], dependents: [],
    sources: [], sourceChanged: false,
    startedAt: task.started_at, completedAt: task.completed_at,
    position: 0, documentId: task.document_id,
  }
}

function taskMetrics(task: Task) {
  return {
    difficulty: task.difficulty,
    actualMinutes: task.actual_minutes,
    plannedStartOn: task.planned_start_on,
    firstPlannedOn: task.first_planned_on,
    priority: task.priority,
  }
}

function mapTaskStatus(
  task: Pick<Task, 'status' | 'planned_start_on'>,
): BoardTaskStatus {
  if (task.status === 'open' && task.planned_start_on === null) return 'backlog'
  return mapStatus(task.status)
}

function mapStatus(status: TaskStatus): BoardTaskStatus {
  return status === 'open' ? 'todo' : status
}

function boardProgress(cards: BoardCard[]): number {
  let weight = 0
  let contribution = 0
  for (const card of cards) {
    // backlog / cancelled 都未纳入计划，不计入进度分母
    if (
      card.status === 'cancelled' ||
      card.status === 'backlog' ||
      card.plannedStartOn === null
    ) continue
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

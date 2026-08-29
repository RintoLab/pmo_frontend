/**
 * 扁平任务 → 看板。
 *
 * 只上 `kind=work` 的叶子；汇总节点是封面，不上板。
 * 无迭代、无前置依赖；列对齐 API 状态机（open / in_progress / done / cancelled）。
 */
import type { BoardCard, BoardTaskStatus, TaskBoard } from '@/types/board'
import type { Task, TaskStatus } from '@/types/tasks'

function minutes(value: number | null | undefined): number {
  return value ?? 0
}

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
      kind: 'work',
      assigneeId: task.assignee_id,
      estimateOptimistic: minutes(estimate?.optimistic),
      estimateLikely: minutes(estimate?.likely),
      estimatePessimistic: minutes(estimate?.pessimistic),
      estimateHours: minutes(estimate?.expected),
      estimateConfirmed: estimate != null,
      ...taskMetrics(task),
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

/** 看板或 WBS 点开详情用：summary 也转成卡片，带子任务。 */
export function taskDetailCard(
  task: Task,
  tasks: readonly Task[],
): BoardCard {
  const byId = new Map(tasks.map((row) => [row.id, row]))
  const parent = task.parent_id ? byId.get(task.parent_id) : undefined
  const children = tasks.filter((row) => row.parent_id === task.id)
  const estimate = task.estimate
  return {
    id: task.id,
    title: task.title,
    status: mapStatus(task.status),
    body: task.description ?? '',
    kind: task.kind,
    assigneeId: task.assignee_id,
    estimateOptimistic: minutes(estimate?.optimistic),
    estimateLikely: minutes(estimate?.likely),
    estimatePessimistic: minutes(estimate?.pessimistic),
    estimateHours: minutes(estimate?.expected),
    estimateConfirmed: estimate != null,
    ...taskMetrics(task),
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
    children: children.map((child) => ({
      id: child.id,
      title: child.title,
      status: mapStatus(child.status),
    })),
    sources: [],
    sourceChanged: false,
    startedAt: task.started_at,
    completedAt: task.completed_at,
    position: 0,
    documentId: task.document_id,
  }
}

function taskMetrics(task: Task) {
  return {
    difficulty: task.difficulty,
    unratedTasks: task.unrated_tasks,
    unestimatedTasks: task.unestimated_tasks,
    actualMinutes: task.actual_minutes,
    unmeasuredTasks: task.unmeasured_tasks,
    plannedStartOn: task.planned_start_on,
    firstPlannedOn: task.first_planned_on,
    unscheduledTasks: task.unscheduled_tasks,
    priority: task.priority,
  }
}

function mapStatus(status: TaskStatus): BoardTaskStatus {
  // 真实状态机没有 backlog（mock 看板才有）；将来后端加状态后在这里映射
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

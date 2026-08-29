/**
 * 把扁平任务列表拼成一棵完整 WBS。
 *
 * 排期是任务字段，不是另一棵结构树。混合排期的 summary 仍必须和全部子任务
 * 留在一起，否则它的汇总指标会和可见子树不一致。每行自己展示计划日期/Backlog。
 */
import type { Task, TaskStatus } from '@/types/tasks'
import type { WbsForest, WbsNode, WbsTaskStatus } from '@/types/wbs'

export function tasksToWbsForest(tasks: readonly Task[]): WbsForest {
  return {
    iterationName: '',
    startsOn: '',
    endsOn: '',
    scheduled: [],
    // ungrouped 模式沿用这个槽位承载完整树；不是说这些任务都未排期。
    unscheduled: buildForest(tasks),
    sample: false,
    ungrouped: true,
  }
}

function buildForest(tasks: readonly Task[]): WbsNode[] {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const childrenOf = new Map<string, Task[]>()
  const roots: Task[] = []
  for (const task of tasks) {
    if (task.parent_id && byId.has(task.parent_id)) {
      const siblings = childrenOf.get(task.parent_id) ?? []
      siblings.push(task)
      childrenOf.set(task.parent_id, siblings)
    } else {
      roots.push(task)
    }
  }
  return roots.map((task) => toNode(task, childrenOf))
}

function toNode(task: Task, childrenOf: Map<string, Task[]>): WbsNode {
  const childTasks = childrenOf.get(task.id) ?? []
  const children = childTasks.map((child) => toNode(child, childrenOf))
  const isContainer = task.kind === 'summary'
  const status = mapStatus(task.status)
  const { progress, estimateHours, estimateConfirmed } = rollup(
    task,
    children,
    isContainer,
  )

  return {
    id: task.id,
    title: task.title,
    status,
    isContainer,
    hasEstimate: task.estimate != null,
    estimateOptimistic: task.estimate?.optimistic ?? 0,
    estimateLikely: task.estimate?.likely ?? 0,
    estimatePessimistic: task.estimate?.pessimistic ?? 0,
    estimateHours,
    estimateConfirmed,
    difficulty: task.difficulty,
    unratedTasks: task.unrated_tasks,
    unestimatedTasks: task.unestimated_tasks,
    actualMinutes: task.actual_minutes,
    unmeasuredTasks: task.unmeasured_tasks,
    plannedStartOn: task.planned_start_on,
    firstPlannedOn: task.first_planned_on,
    unscheduledTasks: task.unscheduled_tasks,
    priority: task.priority,
    progress,
    blocked: false,
    children,
  }
}

function mapStatus(status: TaskStatus): WbsTaskStatus {
  return status === 'open' ? 'todo' : status
}

function rollup(
  task: Task,
  children: WbsNode[],
  isContainer: boolean,
): { progress: number; estimateHours: number; estimateConfirmed: boolean } {
  if (!isContainer) {
    const minutes = task.estimate?.expected ?? 0
    return {
      progress: leafProgress(mapStatus(task.status)),
      estimateHours: minutes,
      estimateConfirmed: task.estimate != null,
    }
  }

  const minutes = task.estimate?.expected ?? 0
  const confirmed =
    task.unestimated_tasks === 0 && (task.estimate != null || children.length === 0)

  let weight = 0
  let contribution = 0
  for (const child of children) {
    const leaf = leafWeight(child)
    weight += leaf.weight
    contribution += leaf.contribution
  }

  return {
    progress: weight > 0 ? contribution / weight : 0,
    estimateHours: minutes,
    estimateConfirmed: confirmed,
  }
}

function leafProgress(status: WbsTaskStatus): number {
  switch (status) {
    case 'done':
      return 1
    case 'pending_review':
      return 0.9
    case 'in_progress':
      return 0.45
    case 'cancelled':
      return 0
    default:
      return 0
  }
}

function leafWeight(node: WbsNode): { weight: number; contribution: number } {
  if (node.status === 'cancelled') return { weight: 0, contribution: 0 }
  if (!node.isContainer) {
    const weight = node.estimateHours > 0 ? node.estimateHours : 1
    return { weight, contribution: weight * leafProgress(node.status) }
  }
  let weight = 0
  let contribution = 0
  for (const child of node.children) {
    const leaf = leafWeight(child)
    weight += leaf.weight
    contribution += leaf.contribution
  }
  return { weight, contribution }
}



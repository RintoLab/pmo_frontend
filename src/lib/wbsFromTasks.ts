/**
 * 把扁平任务列表拼成 WbsForest。
 *
 * 列表按创建时间升序（落库则按文档顺序）。父子只看 parent_id。
 * 当前没有迭代概念，全部进 unscheduled，WBS 用 ungrouped 渲染成一棵树。
 */
import type { Task, TaskStatus } from '@/types/tasks'
import type { WbsForest, WbsNode, WbsTaskStatus } from '@/types/wbs'

export function tasksToWbsForest(tasks: readonly Task[]): WbsForest {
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

  return {
    iterationName: '',
    startsOn: '',
    endsOn: '',
    scheduled: [],
    unscheduled: roots.map((task) => toNode(task, childrenOf)),
    sample: false,
    ungrouped: true,
  }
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
    estimateHours,
    estimateConfirmed,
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
    const hours = minutesToHours(task.estimate?.expected ?? null)
    return {
      progress: leafProgress(mapStatus(task.status)),
      estimateHours: hours,
      estimateConfirmed: task.estimate != null,
    }
  }

  const hours = minutesToHours(task.estimate?.expected ?? null)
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
    estimateHours: hours,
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

function minutesToHours(minutes: number | null): number {
  if (minutes == null) return 0
  return minutes / 60
}

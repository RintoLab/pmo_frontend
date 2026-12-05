import type { RequirementOverview } from '@/types/requirements'
import { isOpenRequirement } from '@/types/requirementLifecycle'
import type { Task } from '@/types/tasks'

export interface PlanningRequirementGroup {
  requirement: RequirementOverview
  tasks: Task[]
  children: PlanningRequirementGroup[]
  pendingCount: number
  estimatedMinutes: number
  unestimatedCount: number
}

/** Preview only: scheduling membership is always resolved atomically by the server. */
export function planningRequirementGroups(requirements: RequirementOverview[], backlog: Task[]) {
  const children = new Map<string | null, RequirementOverview[]>()
  for (const requirement of requirements) {
    const siblings = children.get(requirement.parent_id) ?? []
    siblings.push(requirement)
    children.set(requirement.parent_id, siblings)
  }
  const tasksByRequirement = new Map<string, Task[]>()
  for (const task of backlog) {
    if (task.planned_start_on !== null || !['open', 'in_progress'].includes(task.status)) continue
    const tasks = tasksByRequirement.get(task.requirement_id) ?? []
    tasks.push(task)
    tasksByRequirement.set(task.requirement_id, tasks)
  }
  const groupedTaskIds = new Set<string>()
  function visit(requirement: RequirementOverview): PlanningRequirementGroup | null {
    if (requirement.archived_at || requirement.project.status !== 'active' ||
      !isOpenRequirement(requirement.status)) return null
    const nested = (children.get(requirement.id) ?? [])
      .filter((child) => child.project_id === requirement.project_id)
      .map(visit).filter((group) => group !== null)
    const tasks = (tasksByRequirement.get(requirement.id) ?? [])
      .filter((task) => task.project_id === requirement.project_id)
    const pendingCount = tasks.length + nested.reduce((sum, group) => sum + group.pendingCount, 0)
    if (pendingCount === 0) return null
    for (const task of tasks) groupedTaskIds.add(task.id)
    return {
      requirement,
      tasks,
      children: nested,
      pendingCount,
      estimatedMinutes: tasks.reduce((sum, task) => sum + (task.estimate?.expected ?? 0), 0) +
        nested.reduce((sum, group) => sum + group.estimatedMinutes, 0),
      unestimatedCount: tasks.filter((task) => task.estimate === null).length +
        nested.reduce((sum, group) => sum + group.unestimatedCount, 0),
    }
  }
  // Missing ancestors (including archived parents omitted by the API) cannot be scheduled.
  const groups = (children.get(null) ?? []).map(visit).filter((group) => group !== null)
  return { groups, ungrouped: backlog.filter((task) => !groupedTaskIds.has(task.id)) }
}

import type { Requirement } from '@/types/requirements'
import type { Task } from '@/types/tasks'

export interface RequirementTaskGroup {
  requirement: Requirement
  children: RequirementTaskGroup[]
  tasks: Task[]
  taskCount: number
}

/** Requirement ancestry is the only grouping structure; legacy summary tasks add no rows. */
export function requirementTaskGroups(requirements: Requirement[], tasks: Task[]): RequirementTaskGroup[] {
  const groups = new Map(requirements.map((requirement) => [requirement.id, {
    requirement, children: [], tasks: [], taskCount: 0,
  } as RequirementTaskGroup]))
  for (const task of tasks) {
    if (task.kind !== 'work') continue
    const group = groups.get(task.requirement_id)
    if (!group) throw new Error(`Missing requirement for task ${task.id}`)
    group.tasks.push(task)
  }
  const roots: RequirementTaskGroup[] = []
  for (const group of groups.values()) {
    const parent = group.requirement.parent_id && groups.get(group.requirement.parent_id)
    if (parent) parent.children.push(group)
    else roots.push(group)
  }
  function count(group: RequirementTaskGroup): number {
    group.taskCount = group.tasks.length + group.children.reduce((sum, child) => sum + count(child), 0)
    return group.taskCount
  }
  roots.forEach(count)
  return roots
}

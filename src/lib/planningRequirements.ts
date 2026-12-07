import type { PlanningRequirement } from '@/types/requirementSchedule'
import { isOpenRequirement } from '@/types/requirementLifecycle'

export interface PlanningRequirementGroup {
  requirement: PlanningRequirement
  children: PlanningRequirementGroup[]
  pendingCount: number
  estimatedMinutes: number
  unestimatedCount: number
}

/** Backlog projection only. The backend resolves all descendants on add. */
export function planningRequirementGroups(requirements: readonly PlanningRequirement[]) {
  const children = new Map<string | null, PlanningRequirement[]>()
  for (const requirement of requirements) {
    const siblings = children.get(requirement.parent_id) ?? []
    siblings.push(requirement)
    children.set(requirement.parent_id, siblings)
  }
  function visit(requirement: PlanningRequirement): PlanningRequirementGroup | null {
    if (requirement.archived_at || requirement.project.status !== 'active' ||
      !isOpenRequirement(requirement.status)) return null

    const candidates = children.get(requirement.id) ?? []
    const nested = candidates.filter(child => child.project_id === requirement.project_id)
      .map(visit).filter(group => group !== null)
    if (requirement.child_count || candidates.length || requirement.tracking.kind !== 'leaf') {
      if (!nested.length) return null
      return {
        requirement, children: nested,
        pendingCount: nested.reduce((sum, child) => sum + child.pendingCount, 0),
        estimatedMinutes: nested.reduce((sum, child) => sum + child.estimatedMinutes, 0),
        unestimatedCount: nested.reduce((sum, child) => sum + child.unestimatedCount, 0),
      }
    }
    if (requirement.planned_start_on !== null) return null
    return {
      requirement, children: [], pendingCount: 1,
      estimatedMinutes: requirement.tracking.estimate?.expected ?? 0,
      unestimatedCount: requirement.tracking.estimate === null ? 1 : 0,
    }
  }
  // A missing ancestor is not an independent root, even if search would match the child.
  return (children.get(null) ?? []).map(visit).filter(group => group !== null)
}

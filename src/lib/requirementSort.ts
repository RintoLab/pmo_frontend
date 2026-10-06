import type { RequirementSort } from '@/types/requirements'

export const REQUIREMENT_SORT_KEY = 'rinto.requirements.sort'
export const requirementSortOptions: RequirementSort[] = ['created', 'updated', 'priority']

export function loadRequirementSort(): RequirementSort {
  try {
    const stored = localStorage.getItem(REQUIREMENT_SORT_KEY)
    return requirementSortOptions.find((value) => value === stored) ?? 'created'
  } catch {
    return 'created'
  }
}

export function saveRequirementSort(sort: RequirementSort): void {
  try {
    localStorage.setItem(REQUIREMENT_SORT_KEY, sort)
  } catch {
    // Keep the current selection usable when browser storage is unavailable.
  }
}

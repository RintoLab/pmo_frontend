import type { RequirementSearch } from '@/api/requirements'
import { requirementSortOptions } from '@/lib/requirementSort'
import { TASK_PRIORITIES } from '@/types/tasks'

const key = 'rinto.planning.backlog.v1'
export function loadBacklogFilters() {
  try {
    const params = new URLSearchParams(sessionStorage.getItem(key) ?? '')
    // Migrate older tabs without dropping their selected labels or sort.
    if (params.has('status')) {
      params.delete('status')
      saveBacklogFilters(params)
    }
    return params
  }
  catch { return new URLSearchParams() }
}
export function saveBacklogFilters(params: URLSearchParams) {
  try { sessionStorage.setItem(key, params.toString()) } catch { /* in-memory selection remains usable */ }
}
export function backlogFilters(params: URLSearchParams) {
  const filters: Omit<RequirementSearch, 'status'> = {
    name: params.get('name') ?? '',
    priority: TASK_PRIORITIES.find(p => String(p) === params.get('priority')),
    labelIds: [...new Set(params.getAll('label'))],
    match: params.get('match') === 'all' ? 'all' : 'any',
  }
  const sort = requirementSortOptions.find(s => s === params.get('sort')) ?? 'priority'
  return { filters, sort, filtered: !!(filters.name.trim() || filters.priority || filters.labelIds.length) }
}

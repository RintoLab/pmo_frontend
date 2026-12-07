import { api } from './client'
import { hasLifecycleFields, invalidLifecycleResponse, readData } from './requirementLifecycleResponse'
import { addDays, isoDay, mondayOf, parseIsoDay } from '@/lib/date'
import { TASK_PRIORITIES } from '@/types/tasks'
import type { RequirementSort } from '@/types/requirements'
import type {
  AllocatedRequirement, PlanningRequirement, RequirementAllocation, RequirementScheduleDay,
  RequirementScheduleIntent, RequirementScheduleResponse, RequirementScheduleResult, RequirementScheduleWeek,
} from '@/types/requirementSchedule'

type Window = { from: string; to: string }
type ScheduleWindow = (Partial<Window> & { weeks?: never }) | { weeks: number; from?: never; to?: never }
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const rows = <T>(check: (v: unknown) => v is T) => (v: unknown): v is T[] => Array.isArray(v) && v.every(check)
const id = (v: unknown) => typeof v === 'string' && v.length > 0
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
function date(v: unknown): v is string {
  const parsed = typeof v === 'string' ? parseIsoDay(v) : null
  return parsed !== null && isoDay(parsed) === v
}
function intent(v: unknown): v is RequirementScheduleIntent {
  return record(v) && id(v.requirement_id) && date(v.planned_start_on)
}
function skipped(v: unknown): v is RequirementScheduleResult['skipped'][number] {
  return record(v) && id(v.requirement_id) && (v.reason === 'unestimated' || v.reason === 'already_scheduled' || v.reason === 'no_capacity')
}
function result(v: unknown): v is RequirementScheduleResult {
  return record(v) && intent(v) && rows(intent)(v.added) && rows(skipped)(v.skipped) &&
    v.added_count === v.added.length && v.skipped_count === v.skipped.length
}
function allocation(v: unknown): v is RequirementAllocation {
  return record(v) && id(v.requirement_id) && date(v.day) && count(v.minutes)
}
function day(v: unknown): v is RequirementScheduleDay {
  return record(v) && date(v.day) && count(v.conflict_minutes) && count(v.capacity) && count(v.allocated) && typeof v.calendar_known === 'boolean' &&
    rows(allocation)(v.allocations) && v.allocations.every(a => a.day === v.day)
}
function week(v: unknown): v is RequirementScheduleWeek {
  return record(v) && date(v.week) && count(v.conflict_minutes) && count(v.capacity) && count(v.allocated) && typeof v.calendar_known === 'boolean' &&
    rows(day)(v.days) && v.days.length === 7
}
function requirement(v: unknown): v is PlanningRequirement {
  return record(v) && id(v.id) && id(v.project_id) && (v.parent_id === null || id(v.parent_id)) &&
    record(v.project) && v.project.id === v.project_id && typeof v.project.name === 'string' && typeof v.project.slug === 'string' &&
    (v.project.status === 'active' || v.project.status === 'archived') && count(v.child_count) && typeof v.title === 'string' &&
    TASK_PRIORITIES.some(p => p === v.priority) && (v.archived_at === null || typeof v.archived_at === 'string') &&
    hasLifecycleFields(v) && (v.planned_start_on === null || date(v.planned_start_on))
}
function allocatedRequirement(v: unknown): v is AllocatedRequirement {
  return requirement(v) && 'allocations' in v && rows(allocation)(v.allocations) &&
    v.allocations.every(a => a.requirement_id === v.id)
}

const path = (id: string) => `/requirements/${encodeURIComponent(id)}/schedule`

export function scheduleRequirement(id: string, plannedStartOn?: string, signal?: AbortSignal) {
  // No client-side nearest-day lookup: an omitted date lets the server choose.
  return readData(api.post<unknown>(path(id), plannedStartOn === undefined ? {} : { planned_start_on: plannedStartOn }, signal), result)
}
export function rescheduleRequirement(id: string, plannedStartOn: string, signal?: AbortSignal) {
  return readData(api.patch<unknown>(path(id), { planned_start_on: plannedStartOn }, signal), intent)
}
export function removeRequirementFromSchedule(id: string, signal?: AbortSignal) {
  return api.delete(path(id), signal)
}
export async function getRequirementSchedule(window: ScheduleWindow = {}, signal?: AbortSignal): Promise<RequirementScheduleResponse> {
  const params = new URLSearchParams()
  if (window.weeks !== undefined) params.set('weeks', String(window.weeks))
  if (window.from !== undefined) params.set('from', window.from)
  if (window.to !== undefined) params.set('to', window.to)
  const body = await api.get<unknown>(`/requirement-schedule${params.size ? `?${params}` : ''}`, signal)
  if (!record(body) || !date(body.today) || !rows(week)(body.data)) invalidLifecycleResponse()
  const start = mondayOf(body.today)
  if (window.weeks !== undefined && (body.data.length !== window.weeks ||
    body.data.some((row, i) => row.week !== addDays(start, i * 7)))) invalidLifecycleResponse()
  return { today: body.today, data: body.data }
}
/** Complete tree, including Backlog; server search results must not narrow a parent write. */
export function listPlanningRequirements(sort?: RequirementSort, signal?: AbortSignal) {
  const params = new URLSearchParams({ parent_id: 'all' })
  if (sort) params.set('sort', sort)
  return readData(api.get<unknown>(`/requirements?${params}`, signal), rows(requirement))
}
/** One leaf per result, with only its allocations inside this inclusive window. */
export function listAllocatedRequirements({ from, to }: Window, signal?: AbortSignal) {
  const params = new URLSearchParams({ parent_id: 'all', scheduled_from: from, scheduled_to: to })
  return readData(api.get<unknown>(`/requirements?${params}`, signal), rows(allocatedRequirement))
}

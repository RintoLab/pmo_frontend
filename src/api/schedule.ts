import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { asRecord } from '@/api/phoenixSocket'
import { parseTask } from '@/api/tasks'
import { getActiveLocale, translate } from '@/i18n'
import { TASK_DIFFICULTIES, type TaskDifficulty } from '@/types/tasks'
import type {
  CalendarDay,
  CalendarDaysResponse,
  CalendarImport,
  CalibrationData,
  CalibrationResponse,
  CalibrationRung,
  CalibrationWeek,
  HistoryRecord,
  HistoryResponse,
  ScheduleAllocation,
  ScheduleDay,
  ScheduleResponse,
  ScheduleWeek,
  TaskEdge,
  TaskEdgeListResponse,
} from '@/types/schedule'

export type DateWindow = { from?: string; to?: string }
export type ProjectDateWindow = DateWindow & { project_id?: string }

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value)
  }
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

export async function getSchedule(
  window: DateWindow = {},
  signal?: AbortSignal,
): Promise<ScheduleResponse> {
  const raw = await api.get<unknown>(withQuery('/schedule', window), signal)
  const rec = asRecord(raw)
  if (!rec || !Array.isArray(rec.data)) throw invalidResponse()
  const weeks = rec.data.map(parseScheduleWeek)
  if (weeks.some((week) => week === null)) throw invalidResponse()
  return { data: weeks as ScheduleWeek[] }
}

export async function getHistory(
  window: ProjectDateWindow = {},
  signal?: AbortSignal,
): Promise<HistoryResponse> {
  const raw = await api.get<unknown>(withQuery('/history', window), signal)
  const rec = asRecord(raw)
  if (!rec || !Array.isArray(rec.data)) throw invalidResponse()
  const rows = rec.data.map(parseHistoryRecord)
  if (rows.some((row) => row === null)) throw invalidResponse()
  return { data: rows as HistoryRecord[] }
}

export async function listDependencyEdges(
  projectId?: string,
  signal?: AbortSignal,
): Promise<TaskEdgeListResponse> {
  const raw = await api.get<unknown>(
    withQuery('/dependencies', { project_id: projectId }),
    signal,
  )
  const rec = asRecord(raw)
  if (!rec || !Array.isArray(rec.data)) throw invalidResponse()
  const rows = rec.data.map(parseTaskEdge)
  if (rows.some((row) => row === null)) throw invalidResponse()
  return { data: rows as TaskEdge[] }
}

export async function getCalibration(
  window: ProjectDateWindow = {},
  signal?: AbortSignal,
): Promise<CalibrationResponse> {
  const raw = await api.get<unknown>(withQuery('/calibration', window), signal)
  const rec = asRecord(raw)
  const data = rec ? parseCalibrationData(rec.data) : null
  if (!data) throw invalidResponse()
  return { data }
}

export async function listCalendarDays(
  window: DateWindow = {},
  signal?: AbortSignal,
): Promise<CalendarDaysResponse> {
  const raw = await api.get<unknown>(withQuery('/calendar/days', window), signal)
  const rec = asRecord(raw)
  if (!rec || !Array.isArray(rec.data) || !Array.isArray(rec.imports)) {
    throw invalidResponse()
  }
  const days = rec.data.map(parseCalendarDay)
  const imports = rec.imports.map(parseCalendarImport)
  if (days.some((day) => day === null) || imports.some((row) => row === null)) {
    throw invalidResponse()
  }
  return {
    data: days as CalendarDay[],
    imports: imports as CalendarImport[],
  }
}

export async function putCalendarLeave(
  day: string,
  minutes: number,
  name?: string | null,
  signal?: AbortSignal,
): Promise<{ data: CalendarDay }> {
  const raw = await api.put<unknown>(
    `/calendar/days/${encodeURIComponent(day)}/leave`,
    { minutes, ...(name === undefined ? {} : { name }) },
    signal,
  )
  const rec = asRecord(raw)
  const parsed = rec ? parseCalendarDay(rec.data) : null
  if (!parsed) throw invalidResponse()
  return { data: parsed }
}

export function deleteCalendarLeave(day: string, signal?: AbortSignal): Promise<void> {
  return api.delete(`/calendar/days/${encodeURIComponent(day)}/leave`, signal)
}

function parseScheduleWeek(raw: unknown): ScheduleWeek | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.week !== 'string' || typeof rec.calendar_known !== 'boolean') {
    return null
  }
  const capacity = nonNegativeInteger(rec.capacity)
  const allocated = nonNegativeInteger(rec.allocated)
  if (
    capacity === null ||
    allocated === null ||
    !Array.isArray(rec.days) ||
    !Array.isArray(rec.overflow) ||
    !Array.isArray(rec.blocked)
  ) {
    return null
  }
  const days = rec.days.map(parseScheduleDay)
  const overflow = rec.overflow.map(parseTask)
  const blocked = rec.blocked.map(parseTask)
  if (
    days.some((day) => day === null) ||
    overflow.some((task) => task === null) ||
    blocked.some((task) => task === null)
  ) {
    return null
  }
  return {
    week: rec.week,
    capacity,
    calendar_known: rec.calendar_known,
    allocated,
    days: days as ScheduleDay[],
    overflow: overflow as ScheduleWeek['overflow'],
    blocked: blocked as ScheduleWeek['blocked'],
  }
}

function parseScheduleDay(raw: unknown): ScheduleDay | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.day !== 'string' || !Array.isArray(rec.tasks)) return null
  const allocated = nonNegativeInteger(rec.allocated)
  const capacity = nonNegativeInteger(rec.capacity)
  const tasks = rec.tasks.map(parseScheduleAllocation)
  if (allocated === null || capacity === null || tasks.some((row) => row === null)) {
    return null
  }
  return { day: rec.day, allocated, capacity, tasks: tasks as ScheduleAllocation[] }
}

function parseScheduleAllocation(raw: unknown): ScheduleAllocation | null {
  const rec = asRecord(raw)
  if (!rec) return null
  const minutes = nonNegativeInteger(rec.minutes)
  const task = parseTask(rec.task)
  return minutes === null || !task ? null : { minutes, task }
}

function parseHistoryRecord(raw: unknown): HistoryRecord | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.started_on !== 'string') return null
  const task = parseTask(rec.task)
  if (!task) return null
  const slip = nullableInteger(rec.slip_weeks)
  const expected = nullableNonNegativeInteger(rec.expected_minutes)
  const actual = nullableNonNegativeInteger(rec.actual_minutes)
  if (slip === undefined || expected === undefined || actual === undefined) return null
  return {
    task,
    started_on: rec.started_on,
    completed_on: nullableString(rec.completed_on),
    planned_on: nullableString(rec.planned_on),
    first_planned_on: nullableString(rec.first_planned_on),
    slip_weeks: slip,
    expected_minutes: expected,
    actual_minutes: actual,
  }
}

function parseTaskEdge(raw: unknown): TaskEdge | null {
  const rec = asRecord(raw)
  return rec && typeof rec.task_id === 'string' && typeof rec.depends_on_id === 'string'
    ? { task_id: rec.task_id, depends_on_id: rec.depends_on_id }
    : null
}

function parseCalibrationData(raw: unknown): CalibrationData | null {
  const rec = asRecord(raw)
  if (!rec || !Array.isArray(rec.weeks) || !Array.isArray(rec.difficulty)) return null
  const weeks = rec.weeks.map(parseCalibrationWeek)
  const difficulty = rec.difficulty.map(parseCalibrationRung)
  if (weeks.some((row) => row === null) || difficulty.some((row) => row === null)) {
    return null
  }
  return {
    weeks: weeks as CalibrationWeek[],
    difficulty: difficulty as CalibrationRung[],
  }
}

function parseCalibrationWeek(raw: unknown): CalibrationWeek | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.week !== 'string') return null
  const completed = nonNegativeInteger(rec.completed)
  const comparable = nonNegativeInteger(rec.comparable)
  const expected = nonNegativeInteger(rec.expected_minutes)
  const actual = nonNegativeInteger(rec.actual_minutes)
  const unestimated = nonNegativeInteger(rec.unestimated)
  const unmeasured = nonNegativeInteger(rec.unmeasured)
  if ([completed, comparable, expected, actual, unestimated, unmeasured].some((n) => n === null)) {
    return null
  }
  return {
    week: rec.week,
    completed: completed!,
    comparable: comparable!,
    expected_minutes: expected!,
    actual_minutes: actual!,
    unestimated: unestimated!,
    unmeasured: unmeasured!,
  }
}

const DIFFICULTIES = new Set<number>(TASK_DIFFICULTIES)

function parseCalibrationRung(raw: unknown): CalibrationRung | null {
  const rec = asRecord(raw)
  if (!rec || !DIFFICULTIES.has(rec.difficulty as number)) return null
  const tasks = nonNegativeInteger(rec.tasks)
  const measured = nonNegativeInteger(rec.measured)
  const median = nullableNonNegativeInteger(rec.median_actual_minutes)
  if (tasks === null || measured === null || median === undefined) return null
  return {
    difficulty: rec.difficulty as TaskDifficulty,
    tasks,
    measured,
    median_actual_minutes: median,
  }
}

function parseCalendarDay(raw: unknown): CalendarDay | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.day !== 'string') return null
  if (rec.kind !== null && rec.kind !== 'holiday' && rec.kind !== 'workday') return null
  const baseCapacity = nonNegativeInteger(rec.base_capacity_minutes)
  const capacity = nonNegativeInteger(rec.capacity_minutes)
  const leave = rec.leave === null ? null : parseCalendarLeave(rec.leave)
  if (
    baseCapacity === null ||
    capacity === null ||
    capacity > baseCapacity ||
    (rec.leave !== null && leave === null)
  ) {
    return null
  }
  return {
    day: rec.day,
    kind: rec.kind,
    name: nullableString(rec.name),
    leave,
    base_capacity_minutes: baseCapacity,
    capacity_minutes: capacity,
    inserted_at: nullableString(rec.inserted_at),
    updated_at: nullableString(rec.updated_at),
  }
}

function parseCalendarLeave(raw: unknown): CalendarDay['leave'] {
  const rec = asRecord(raw)
  const minutes = rec ? positiveInteger(rec.minutes) : null
  if (!rec || minutes === null) return null
  return {
    minutes,
    name: nullableString(rec.name),
    inserted_at: nullableString(rec.inserted_at),
    updated_at: nullableString(rec.updated_at),
  }
}

function parseCalendarImport(raw: unknown): CalendarImport | null {
  const rec = asRecord(raw)
  if (!rec || !Number.isInteger(rec.year) || typeof rec.source !== 'string') return null
  return {
    year: rec.year as number,
    source: rec.source,
    updated_at: nullableString(rec.updated_at),
  }
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function nullableInteger(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined
}

function nullableNonNegativeInteger(value: unknown): number | null | undefined {
  if (value === null) return null
  const parsed = nonNegativeInteger(value)
  return parsed === null ? undefined : parsed
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function invalidResponse(): ApiError {
  return new ApiError({
    status: 0,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'error.network.invalidJson'),
  })
}

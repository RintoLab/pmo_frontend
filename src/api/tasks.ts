/**
 * 任务列表与写入。落库走 documents.fileBreakdownDocument，形状相同。
 *
 *   GET    /tasks | /projects/{slug}/tasks
 *   PATCH  /tasks/{id}                 局部更新（含排期；不含 status / kind）
 *   POST   /tasks/{id}/assign          {actor_id}
 *   POST   /tasks/{id}/claim           调用者由 token 决定
 *   POST   /tasks/{id}/release
 *   POST   /tasks/{id}/start|complete|cancel|reopen
 */
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { asRecord } from '@/api/phoenixSocket'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse, ListResponse } from '@/types/api'
import {
  TASK_DIFFICULTIES,
  TASK_PRIORITIES,
  type Task,
  type TaskDependencies,
  type TaskDifficulty,
  type TaskEstimate,
  type TaskKind,
  type TaskListFilter,
  type TaskPriority,
  type TaskStatus,
  type TaskUpdateInput,
} from '@/types/tasks'

const TASK_KINDS = new Set<TaskKind>(['work', 'summary'])
const TASK_STATUSES = new Set<TaskStatus>([
  'open',
  'in_progress',
  'done',
  'cancelled',
])
const DIFFICULTIES = new Set<TaskDifficulty>(TASK_DIFFICULTIES)
const PRIORITIES = new Set<TaskPriority>(TASK_PRIORITIES)

function appendListParams(params: URLSearchParams, filter: TaskListFilter): void {
  if (filter.kind) params.set('kind', filter.kind)
  if (filter.status) params.set('status', filter.status)
  if (filter.parent_id) params.set('parent_id', filter.parent_id)
  if (filter.assignee_id) params.set('assignee_id', filter.assignee_id)
  if (filter.document_id) params.set('document_id', filter.document_id)
  if (filter.repo_id) params.set('repo_id', filter.repo_id)
  if (filter.live !== undefined) params.set('live', String(filter.live))
  if (filter.overdue !== undefined) params.set('overdue', String(filter.overdue))
  if (filter.priority !== undefined) params.set('priority', String(filter.priority))
  if (filter.scheduled !== undefined) params.set('scheduled', String(filter.scheduled))
  if (filter.sort) params.set('sort', filter.sort)
}

function listPath(slug: string, filter: TaskListFilter = {}): string {
  const params = new URLSearchParams()
  appendListParams(params, filter)
  const qs = params.toString()
  const base = `/projects/${encodeURIComponent(slug)}/tasks`
  return qs ? `${base}?${qs}` : base
}

function taskPath(id: string): string {
  return `/tasks/${encodeURIComponent(id)}`
}

export async function listProjectTasks(
  slug: string,
  filter: TaskListFilter = {},
  signal?: AbortSignal,
): Promise<ListResponse<Task>> {
  return listTasksAtPath(listPath(slug, filter), signal)
}

/** 跨项目任务池；筛选与项目任务列表完全相同。 */
export async function listTasks(
  filter: TaskListFilter = {},
  signal?: AbortSignal,
): Promise<ListResponse<Task>> {
  const params = new URLSearchParams()
  appendListParams(params, filter)
  const query = params.toString()
  return listTasksAtPath(query ? `/tasks?${query}` : '/tasks', signal)
}

export async function getTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  const res = await api.get<DataResponse<unknown>>(taskPath(id), signal)
  const task = parseTask(res.data)
  if (!task) throw invalidTaskResponse()
  return { data: task }
}

export async function listTaskDependencies(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<TaskDependencies>> {
  const res = await api.get<DataResponse<unknown>>(
    `${taskPath(id)}/dependencies`,
    signal,
  )
  const data = asRecord(res.data)
  if (!data || !Array.isArray(data.depends_on) || !Array.isArray(data.dependents)) {
    throw invalidTaskResponse()
  }
  const dependsOn = data.depends_on.map(parseTask)
  const dependents = data.dependents.map(parseTask)
  if (dependsOn.some((task) => task === null) || dependents.some((task) => task === null)) {
    throw invalidTaskResponse()
  }
  return {
    data: {
      depends_on: dependsOn as Task[],
      dependents: dependents as Task[],
    },
  }
}

export async function addTaskDependency(
  id: string,
  dependsOnId: string,
  signal?: AbortSignal,
): Promise<DataResponse<TaskDependencies>> {
  const res = await api.post<DataResponse<unknown>>(
    `${taskPath(id)}/dependencies`,
    { depends_on_id: dependsOnId },
    signal,
  )
  return parseDependenciesResponse(res)
}

export function removeTaskDependency(
  id: string,
  dependsOnId: string,
  signal?: AbortSignal,
): Promise<void> {
  return api.delete(
    `${taskPath(id)}/dependencies/${encodeURIComponent(dependsOnId)}`,
    signal,
  )
}

async function listTasksAtPath(
  path: string,
  signal?: AbortSignal,
): Promise<ListResponse<Task>> {
  const res = await api.get<ListResponse<unknown>>(path, signal)
  const rows = Array.isArray(res.data) ? res.data : []
  return {
    data: rows.flatMap((row) => {
      const task = parseTask(row)
      return task ? [task] : []
    }),
  }
}

export function patchTask(
  id: string,
  input: TaskUpdateInput,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(taskPath(id), 'PATCH', input, signal)
}

export function assignTask(
  id: string,
  actorId: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/assign`, 'POST', { actor_id: actorId }, signal)
}

export function claimTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/claim`, 'POST', undefined, signal)
}

export function releaseTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/release`, 'POST', undefined, signal)
}

export function startTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/start`, 'POST', undefined, signal)
}

export function completeTask(
  id: string,
  input?: { actual_minutes?: number } | null,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/complete`, 'POST', input ?? undefined, signal)
}

export function cancelTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/cancel`, 'POST', undefined, signal)
}

export function reopenTask(
  id: string,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  return mutateTask(`${taskPath(id)}/reopen`, 'POST', undefined, signal)
}

/** Manual UI transition: claim unassigned work as the authenticated actor first. */
export async function transitionTaskWithClaim(
  id: string,
  action: 'start' | 'complete' | 'reopen',
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  const { data: task } = await getTask(id, signal)
  const expectedStatus = { start: 'open', complete: 'in_progress', reopen: 'done' } as const
  if (
    task.kind !== 'work' ||
    task.status !== expectedStatus[action] ||
    (action !== 'complete' && task.planned_start_on === null)
  ) {
    throw new ApiError({
      status: 409,
      code: 'task_state_conflict',
      message: translate(getActiveLocale(), 'error.code.task_state_conflict'),
    })
  }

  if (action === 'reopen') return reopenTask(id, signal)
  // The claim endpoint uses the token identity and refuses an existing owner.
  // If it fails, stop here; never overwrite ownership or continue the transition.
  if (task.assignee_id === null) await claimTask(id, signal)
  return action === 'start' ? startTask(id, signal) : completeTask(id, undefined, signal)
}

export function deleteTask(id: string, signal?: AbortSignal): Promise<void> {
  return api.delete(taskPath(id), signal)
}

async function mutateTask(
  path: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  signal?: AbortSignal,
): Promise<DataResponse<Task>> {
  const res =
    method === 'PATCH'
      ? await api.patch<DataResponse<unknown>>(path, body, signal)
      : await api.post<DataResponse<unknown>>(path, body, signal)
  const task = parseTask(res.data)
  if (!task) throw invalidTaskResponse()
  return { data: task }
}

export function parseTask(raw: unknown): Task | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (typeof rec.id !== 'string' || rec.id.length === 0) return null
  if (typeof rec.project_id !== 'string' || rec.project_id.length === 0) return null
  if (typeof rec.requirement_id !== 'string' || rec.requirement_id.length === 0) return null
  if (typeof rec.repo_id !== 'string' || rec.repo_id.length === 0) return null
  if (typeof rec.title !== 'string') return null

  const kind =
    typeof rec.kind === 'string' && TASK_KINDS.has(rec.kind as TaskKind)
      ? (rec.kind as TaskKind)
      : 'work'
  const status =
    typeof rec.status === 'string' && TASK_STATUSES.has(rec.status as TaskStatus)
      ? (rec.status as TaskStatus)
      : 'open'
  const parent_id =
    rec.parent_id === null || rec.parent_id === undefined
      ? null
      : typeof rec.parent_id === 'string'
        ? rec.parent_id
        : null
  const document_id =
    rec.document_id === null || rec.document_id === undefined
      ? null
      : typeof rec.document_id === 'string'
        ? rec.document_id
        : null
  const description =
    rec.description === null || rec.description === undefined
      ? null
      : typeof rec.description === 'string'
        ? rec.description
        : null
  const assignee_id =
    rec.assignee_id === null || rec.assignee_id === undefined
      ? null
      : typeof rec.assignee_id === 'string'
        ? rec.assignee_id
        : null
  const unrated_tasks = parseCount(rec.unrated_tasks)
  const unestimated_tasks = parseCount(rec.unestimated_tasks)
  const actual_minutes = parseCount(rec.actual_minutes)
  const unmeasured_tasks = parseCount(rec.unmeasured_tasks)
  const planned_start_on = optionalString(rec.planned_start_on)
  const first_planned_on = optionalString(rec.first_planned_on)
  const unscheduled_tasks = parseCount(rec.unscheduled_tasks)
  const priority = parsePriority(rec.priority)
  const due_on = optionalString(rec.due_on)
  const started_at = optionalString(rec.started_at)
  const completed_at = optionalString(rec.completed_at)
  const assigned_at = optionalString(rec.assigned_at)
  const inserted_at = optionalString(rec.inserted_at)
  const updated_at = optionalString(rec.updated_at)

  return {
    id: rec.id,
    project_id: rec.project_id,
    parent_id,
    document_id,
    title: rec.title,
    description,
    kind,
    status,
    assignee_id,
    estimate: parseEstimate(rec.estimate),
    difficulty: parseDifficulty(rec.difficulty),
    unrated_tasks,
    unestimated_tasks,
    actual_minutes,
    unmeasured_tasks,
    planned_start_on,
    first_planned_on,
    unscheduled_tasks,
    priority,
    requirement_id: rec.requirement_id,
    repo_id: rec.repo_id,
    due_on,
    started_at,
    completed_at,
    assigned_at,
    inserted_at,
    updated_at,
  }
}

function optionalString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return typeof value === 'string' ? value : null
}

function parseEstimate(raw: unknown): TaskEstimate | null {
  const rec = asRecord(raw)
  if (!rec) return null
  const optimistic = rec.optimistic
  const likely = rec.likely
  const pessimistic = rec.pessimistic
  const expected = rec.expected
  if (
    typeof optimistic !== 'number' ||
    typeof likely !== 'number' ||
    typeof pessimistic !== 'number' ||
    typeof expected !== 'number'
  ) {
    return null
  }
  return { optimistic, likely, pessimistic, expected }
}

function parseDifficulty(raw: unknown): TaskDifficulty | null {
  return typeof raw === 'number' && DIFFICULTIES.has(raw as TaskDifficulty)
    ? (raw as TaskDifficulty)
    : null
}

function parsePriority(raw: unknown): TaskPriority {
  return typeof raw === 'number' && PRIORITIES.has(raw as TaskPriority)
    ? (raw as TaskPriority)
    : 3
}

function parseDependenciesResponse(
  res: DataResponse<unknown>,
): DataResponse<TaskDependencies> {
  const data = asRecord(res.data)
  if (!data || !Array.isArray(data.depends_on) || !Array.isArray(data.dependents)) {
    throw invalidTaskResponse()
  }
  const dependsOn = data.depends_on.map(parseTask)
  const dependents = data.dependents.map(parseTask)
  if (dependsOn.some((task) => task === null) || dependents.some((task) => task === null)) {
    throw invalidTaskResponse()
  }
  return {
    data: {
      depends_on: dependsOn as Task[],
      dependents: dependents as Task[],
    },
  }
}

function invalidTaskResponse(): ApiError {
  return new ApiError({
    status: 0,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'error.network.invalidJson'),
  })
}

function parseCount(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null
}

/**
 * 任务列表。落库走 documents.fileBreakdownDocument，形状相同。
 *
 *   GET /projects/{slug}/tasks
 */
import { api } from '@/api/client'
import { asRecord } from '@/api/phoenixSocket'
import type { ListResponse } from '@/types/api'
import type {
  Task,
  TaskEstimate,
  TaskKind,
  TaskListFilter,
  TaskStatus,
} from '@/types/tasks'

const TASK_KINDS = new Set<TaskKind>(['work', 'summary'])
const TASK_STATUSES = new Set<TaskStatus>([
  'open',
  'in_progress',
  'done',
  'cancelled',
])

function listPath(slug: string, filter: TaskListFilter = {}): string {
  const params = new URLSearchParams()
  if (filter.kind) params.set('kind', filter.kind)
  if (filter.status) params.set('status', filter.status)
  if (filter.parent_id) params.set('parent_id', filter.parent_id)
  if (filter.assignee_id) params.set('assignee_id', filter.assignee_id)
  if (filter.document_id) params.set('document_id', filter.document_id)
  if (filter.live !== undefined) params.set('live', String(filter.live))
  if (filter.overdue !== undefined) params.set('overdue', String(filter.overdue))
  const qs = params.toString()
  const base = `/projects/${encodeURIComponent(slug)}/tasks`
  return qs ? `${base}?${qs}` : base
}

export async function listProjectTasks(
  slug: string,
  filter: TaskListFilter = {},
  signal?: AbortSignal,
): Promise<ListResponse<Task>> {
  const res = await api.get<ListResponse<unknown>>(listPath(slug, filter), signal)
  const rows = Array.isArray(res.data) ? res.data : []
  return { data: rows.flatMap((row) => {
    const task = parseTask(row)
    return task ? [task] : []
  }) }
}

export function parseTask(raw: unknown): Task | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (typeof rec.id !== 'string' || rec.id.length === 0) return null
  if (typeof rec.project_id !== 'string' || rec.project_id.length === 0) return null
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
  const unestimated_tasks =
    rec.unestimated_tasks === null || rec.unestimated_tasks === undefined
      ? null
      : typeof rec.unestimated_tasks === 'number'
        ? rec.unestimated_tasks
        : null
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
    unestimated_tasks,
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

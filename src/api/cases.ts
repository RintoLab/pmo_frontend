import { apiResponse } from './client'
import { ApiError } from './errors'
import { isId } from './labels'
import {
  actor,
  bytes,
  detail,
  historyRow,
  identity,
  invalid,
  nonempty,
  object,
  positive,
  record,
  relation,
  summary,
  unique,
  uuid,
  type CaseSource,
  type Relation,
  type Snapshot,
} from './caseContract'

export type CaseFilter = {
  label_ids: string[]
  label_match: 'all' | 'any'
  q: string
  workspace_id: string
  issue_id: string
}

export function validFilter(f: CaseFilter) {
  return (
    f.label_ids.length > 0 &&
    f.label_ids.length <= 32 &&
    f.label_ids.every(isId) &&
    bytes(f.q.trim()) <= 128 &&
    ((!f.workspace_id && !f.issue_id) || (isId(f.workspace_id) && isId(f.issue_id)))
  )
}

const codes: Record<number, string[]> = {
  400: ['bad_request'],
  401: ['unauthorized'],
  403: ['case_forbidden'],
  404: ['not_found'],
  409: ['case_revision_conflict', 'request_id_conflict'],
  422: ['validation_error'],
}
const fieldNames = new Set([
  'snapshot',
  'label_ids',
  'subject',
  'background',
  'conditions',
  'options',
  'selected_key',
  'decision',
  'decided_at',
  'decision_kind',
  'decider_ids',
  'attribution_basis',
  'reasons',
  'sources',
  'key',
  'summary',
  'tradeoff',
  'kind',
  'text',
  'actor_id',
  'source_key',
  'purpose',
  'anchor',
  'workspace_id',
  'issue_id',
  'description_revision',
  'comment_id',
  'comment_revision',
  'record_key',
  'record_version',
  'draft_book_id',
  'document_id',
  'version',
  'revision_id',
  'change_note',
  'participation_confirmed',
  'sharing_confirmed',
])
const fieldCodes = new Set(['required', 'invalid', 'duplicate', 'unavailable', 'too_long', 'too_large'])

function failure(status: number, body: unknown) {
  const error = record(body) && typeof body.error === 'string' ? body.error : ''
  const code = codes[status]?.includes(error) ? error : 'invalid_response'
  const fields: Record<string, string[]> = {}
  if (code === 'validation_error' && record(body) && record(body.details)) {
    for (const [path, value] of Object.entries(body.details)) {
      if (
        /^(snapshot(\.[a-z_]+(\.\d+(\.[a-z_]+)?)?)?|change_note|participation_confirmed|sharing_confirmed)$/.test(
          path
        ) &&
        path.split('.').every((k) => fieldNames.has(k) || /^\d{1,2}$/.test(k)) &&
        Array.isArray(value) &&
        value.length &&
        value.every((v) => fieldCodes.has(v))
      )
        fields[path] = value
    }
  }
  // No response body, server message, submitted values or JSON parse errors in exceptions.
  return new ApiError({ status, code, fieldErrors: fields, message: 'Case request failed' })
}

async function request(path: string, signal?: AbortSignal, body?: unknown) {
  const res = await apiResponse(path, {
    signal,
    cache: 'no-store',
    redirect: 'error',
    method: body ? 'POST' : 'GET',
    body,
  })
  const value: unknown = res.headers.get('content-type')?.includes('application/json')
    ? await res.json().catch(() => null)
    : null
  if (!res.ok) throw failure(res.status, value)
  return res.status === 200 ? object(value) : invalid()
}

export function unavailable(error: ApiError | null) {
  return !!error && [401, 403, 404].includes(error.status)
}

export type Page<T> = { items: T[]; next: string | null }

function page<T>(
  data: Record<string, unknown>,
  cursor: string | null,
  read: (item: unknown) => T,
  key: (row: T) => string
): Page<T> {
  const next = data.next_cursor === null ? null : nonempty(data.next_cursor)
  if (
    !Array.isArray(data.items) ||
    data.items.length > 50 ||
    (next && (!data.items.length || next === cursor || bytes(next) > 512))
  )
    invalid()
  return { items: unique(data.items.map(read), key), next }
}

function query(cursor: string | null, params: Record<string, string> = {}) {
  const q = new URLSearchParams(params)
  if (cursor) q.set('cursor', cursor)
  return q.size ? '?' + q : ''
}

export async function listCases(f: CaseFilter, cursor: string | null, signal?: AbortSignal) {
  if (!validFilter(f)) invalid()
  const suffix = query(cursor, {
    label_ids: f.label_ids.join(','),
    label_match: f.label_match,
    ...(f.q.trim() && { q: f.q.trim() }),
    ...(f.issue_id && { workspace_id: f.workspace_id, issue_id: f.issue_id }),
  })
  return page(await request('/cases' + suffix, signal), cursor, summary, (s) => s.case_id)
}

export async function readCase(id: string, rid?: string, signal?: AbortSignal) {
  const path = '/cases/' + uuid(id) + (rid === undefined ? '' : '/revisions/' + uuid(rid))
  return detail(await request(path, signal), id.toLowerCase(), rid?.toLowerCase())
}

export async function caseHistory(id: string, cursor: string | null, signal?: AbortSignal) {
  const data = await request('/cases/' + uuid(id) + '/revisions' + query(cursor), signal)
  if (data.case_id !== id) invalid()
  const result = page(data, cursor, historyRow, (r) => r.revision_id)
  if (result.items.some((r) => r.case_id !== id)) invalid()
  return { ...result, current: uuid(data.current_revision_id) }
}

export async function caseHabits(id: string, rid: string, cursor: string | null, signal?: AbortSignal) {
  const data = await request(
    '/cases/' + uuid(id) + '/habit-revisions' + query(cursor, { case_revision_id: uuid(rid) }),
    signal
  )
  if (data.case_id !== id || data.case_revision_id !== rid || data.all_versions !== false) invalid()
  const result = page(data, cursor, relation, (r) => r.habit_revision_id)
  if (result.items.some((r) => r.case_id !== id || r.case_revision_id !== rid)) invalid()
  return result
}

// A habit can cite at most 32 cases. Neither page size nor an early match proves equality.
export async function habitCases(id: string, rid: string, base: string | null | undefined, signal?: AbortSignal) {
  const path = '/habits/' + uuid(id) + '/revisions/' + uuid(rid) + '/cases'
  const items: Relation[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  do {
    const data = await request(path + query(cursor), signal)
    const parent = data.base_revision_id === null ? null : uuid(data.base_revision_id)
    if (base === undefined) base = parent
    if (data.habit_id !== id || data.habit_revision_id !== rid || parent !== base) invalid()
    const result: Page<Relation> = page(data, cursor, relation, (r) => r.case_id)
    if (result.items.some((r) => r.habit_id !== id || r.habit_revision_id !== rid || r.base_revision_id !== base))
      invalid()
    items.push(...result.items)
    cursor = result.next
    if (items.length > 32 || (cursor && (items.length === 32 || seen.has(cursor)))) invalid()
    if (cursor) seen.add(cursor)
  } while (cursor)
  return unique(items, (r) => r.case_id)
}

export async function participants(signal?: AbortSignal) {
  const [me, directory] = await Promise.all([request('/actors/me', signal), request('/actors', signal)])
  const myself = actor(me.data)
  if (myself.kind !== 'human' || !Array.isArray(directory.data)) invalid()
  const actors = directory.data
    .filter(
      (a: unknown) =>
        record(a) && ((a.kind === 'human' && a.source === 'human') || (a.kind === 'agent' && a.source === 'multica'))
    )
    .map(actor)
  if (!actors.some((a) => a.id === myself.id && a.kind === 'human')) invalid()
  return { myself, actors: unique(actors, (a) => a.id) }
}

export type Original = Extract<CaseSource, { kind: 'document' | 'draft_book' }>
export async function readOriginal(source: Original, signal?: AbortSignal) {
  const book = source.kind === 'draft_book' ? '/worksets/' + uuid(source.draft_book_id) : ''
  const path = book + '/documents/' + uuid(source.document_id) + '/revisions/' + uuid(source.revision_id)
  const data = object((await request(path, signal)).data)
  if (data.id !== source.revision_id || data.document_id !== source.document_id) invalid()
  if (source.kind === 'draft_book') {
    if (data.version !== source.version || typeof data.markdown !== 'string') invalid()
    return data.markdown
  }
  if (!Array.isArray(data.blocks)) invalid()
  return data.blocks
    .map((x) => {
      const b = object(x)
      if (typeof b.content !== 'string' || !Number.isSafeInteger(b.position) || typeof b.position !== 'number')
        invalid()
      return { content: b.content, position: b.position }
    })
    .sort((a, b) => a.position - b.position)
    .map((b) => b.content)
    .join('\n\n')
}

export type WriteSource =
  | Exclude<CaseSource, { kind: 'draft_book' }>
  | Omit<Extract<CaseSource, { kind: 'draft_book' }>, 'revision_id'>
export type WriteReason = { key: string } & (
  | { kind: 'unknown' }
  | { kind: 'inferred'; text: string }
  | { kind: 'stated'; text: string; actor_id: string; source_key: string }
)
export type WriteSnapshot = Omit<Snapshot, 'labels' | 'sources' | 'reasons' | 'deciders'> & {
  label_ids: string[]
  sources: WriteSource[]
  reasons: WriteReason[]
  decider_ids: string[]
}
export type Target = { case_id: string; revision_id: string; version: number }
export type CaseCommand = {
  request_id: string
  snapshot: WriteSnapshot
  revision: { target: Target; note: string } | null
}

export async function saveCase(command: CaseCommand) {
  const { request_id, snapshot, revision } = command
  const path = revision ? '/cases/' + uuid(revision.target.case_id) + '/revisions' : '/cases'
  const result = await request(path, undefined, {
    request_id,
    snapshot,
    participation_confirmed: true,
    sharing_confirmed: true,
    ...(revision && { expected_revision_id: revision.target.revision_id, change_note: revision.note }),
  })
  const ids = identity(result)
  if (!revision) {
    if (ids.version !== 1 || result.status !== 'created') invalid()
  } else {
    const target = revision.target
    const same = ids.revision_id === target.revision_id
    if (
      ids.case_id !== target.case_id ||
      ids.version !== positive(target.version) + (same ? 0 : 1) ||
      result.status !== (same ? 'unchanged' : 'revised')
    )
      invalid()
  }
  return { ...ids, unchanged: result.status === 'unchanged' }
}

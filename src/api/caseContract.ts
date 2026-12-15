import { ApiError } from './errors'
import { isId } from './labels'

export function invalid(): never {
  throw new ApiError({ status: 200, code: 'invalid_response', message: 'Invalid case response' })
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function object(x: unknown) {
  return record(x) ? x : invalid()
}

export function uuid(x: unknown) {
  return isId(x) ? x.toLowerCase() : invalid()
}

export function positive(x: unknown) {
  return typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : invalid()
}

export function nonempty(x: unknown) {
  return typeof x === 'string' && x.trim() ? x : invalid()
}

export const bytes = (s: string) => new TextEncoder().encode(s).length

export function timestamp(x: unknown) {
  const s = nonempty(x)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(s) || !Number.isFinite(Date.parse(s))) invalid()
  return s // Date.toISOString would lose microseconds
}

function oneOf<const T extends string>(x: unknown, ...values: T[]) {
  return values.find((v) => v === x) ?? invalid()
}

export function unique<T>(items: T[], key: (item: T) => string) {
  if (new Set(items.map(key)).size !== items.length) invalid()
  return items
}

function collection<T>(x: unknown, read: (v: unknown) => T, key: (item: T) => string, max = 12) {
  if (!Array.isArray(x) || !x.length || x.length > max) invalid()
  return unique(x.map(read), key)
}

export function actor(x: unknown) {
  const a = object(x)
  return { id: uuid(a.id), name: nonempty(a.name), kind: oneOf(a.kind, 'human', 'agent') }
}

export type CaseActor = ReturnType<typeof actor>
function rowKey(x: unknown) {
  const key = nonempty(x)
  return /^[a-zA-Z0-9_-]{1,64}$/.test(key) ? key : invalid()
}

function source(x: unknown) {
  const s = object(x)
  const common = {
    key: rowKey(s.key),
    summary: nonempty(s.summary),
    purpose: oneOf(s.purpose, 'conditions', 'options', 'decision'),
  }
  const kind = oneOf(s.kind, 'discussion', 'external', 'issue', 'document', 'draft_book')
  if (kind === 'discussion') return { ...common, kind }
  const base = s.anchor === undefined ? common : { ...common, anchor: nonempty(s.anchor) }
  switch (kind) {
    case 'document':
      return { ...base, kind, document_id: uuid(s.document_id), revision_id: uuid(s.revision_id) }
    case 'draft_book':
      return {
        ...base,
        kind,
        draft_book_id: uuid(s.draft_book_id),
        document_id: uuid(s.document_id),
        revision_id: uuid(s.revision_id),
        version: positive(s.version),
      }
    case 'external':
      return { ...base, kind, record_key: nonempty(s.record_key), record_version: nonempty(s.record_version) }
    case 'issue': {
      const issue = { ...base, workspace_id: uuid(s.workspace_id), issue_id: uuid(s.issue_id) }
      if ('description_revision' in s) {
        if ('comment_id' in s || 'comment_revision' in s) invalid()
        return { ...issue, kind, description_revision: positive(s.description_revision) }
      }
      return { ...issue, kind, comment_id: uuid(s.comment_id), comment_revision: positive(s.comment_revision) }
    }
  }
}

export type CaseSource = ReturnType<typeof source>

function reason(x: unknown) {
  const r = object(x)
  const key = rowKey(r.key)
  const kind = oneOf(r.kind, 'stated', 'inferred', 'unknown')
  if (kind === 'unknown') return { key, kind }
  const text = nonempty(r.text)
  if (kind === 'inferred') return { key, kind, text, inferred_by: actor(r.inferred_by) }
  return { key, kind, text, actor: actor(r.actor), source_key: rowKey(r.source_key) }
}

function choice(s: Record<string, unknown>) {
  return {
    subject: nonempty(s.subject),
    decision: nonempty(s.decision),
    selected_key: rowKey(s.selected_key),
    decided_at: s.decided_at === null ? null : timestamp(s.decided_at),
    decision_kind: oneOf(s.decision_kind, 'human', 'agent', 'joint'),
  }
}

export function snapshot(x: unknown) {
  const s = object(x)
  const selected = choice(s)
  const labels = collection(
    s.labels,
    (x) => {
      const l = object(x)
      return { id: uuid(l.id), property_id: uuid(l.property_id), name: nonempty(l.name), value: nonempty(l.value) }
    },
    (l) => l.id,
    32
  )
  const options = collection(
    s.options,
    (x) => {
      const o = object(x)
      return { key: rowKey(o.key), summary: nonempty(o.summary), tradeoff: nonempty(o.tradeoff) }
    },
    (o) => o.key
  )
  if (!options.some((o) => o.key === selected.selected_key)) invalid()
  const deciders = collection(s.deciders, actor, (a) => a.id, 8)
  const humans = deciders.filter((a) => a.kind === 'human').length
  if (
    humans !== (selected.decision_kind === 'agent' ? 0 : 1) ||
    (selected.decision_kind === 'human') !== (humans === deciders.length)
  )
    invalid()
  const sources = collection(s.sources, source, (r) => r.key)
  const reasons = collection(s.reasons, reason, (r) => r.key)
  for (const r of reasons) {
    if (
      r.kind === 'stated' &&
      (!deciders.some((d) => d.id === r.actor.id) || !sources.some((s) => s.key === r.source_key))
    )
      invalid()
  }
  return {
    ...selected,
    labels,
    options,
    reasons,
    sources,
    deciders,
    attribution_basis: nonempty(s.attribution_basis),
    background: nonempty(s.background),
    conditions: nonempty(s.conditions),
  }
}

export type Snapshot = ReturnType<typeof snapshot>

export function identity(x: unknown) {
  const r = object(x)
  return { case_id: uuid(r.case_id), revision_id: uuid(r.revision_id), version: positive(r.version) }
}

export function summary(x: unknown) {
  const r = object(x)
  return {
    ...identity(r),
    ...choice(r),
    selected_summary: nonempty(r.selected_summary),
    updated_at: timestamp(r.updated_at),
  }
}

export function historyRow(x: unknown) {
  const r = object(x)
  const ids = identity(r)
  return {
    ...ids,
    authored_by: actor(r.authored_by),
    authored_at: timestamp(r.authored_at),
    authored_via: oneOf(r.authored_via, 'http_api', 'mcp'),
    change_note: ids.version === 1 && r.change_note === null ? null : nonempty(r.change_note),
  }
}

export function detail(x: unknown, id: string, rid?: string) {
  const r = object(x)
  const row = historyRow(r)
  const current_revision_id = uuid(r.current_revision_id)
  if (row.case_id !== id || row.revision_id !== (rid ?? current_revision_id)) invalid()
  const previous_revision_id = r.previous_revision_id === null ? null : uuid(r.previous_revision_id)
  if ((row.version === 1) !== (previous_revision_id === null) || previous_revision_id === row.revision_id) invalid()
  return {
    ...row,
    current_revision_id,
    previous_revision_id,
    snapshot: snapshot(r.snapshot),
    registered_at: timestamp(r.registered_at),
    registered_by: actor(r.registered_by),
    registered_via: oneOf(r.registered_via, 'http_api', 'mcp'),
  }
}

export type CaseDetail = ReturnType<typeof detail>

export function relation(x: unknown) {
  const r = object(x)
  const habit_subject = r.habit_subject === null ? null : nonempty(r.habit_subject)
  if (habit_subject && bytes(habit_subject) > 512) invalid()
  return {
    case_id: uuid(r.case_id),
    case_revision_id: uuid(r.case_revision_id),
    case_version: positive(r.case_version),
    case_current_revision_id: uuid(r.case_current_revision_id),
    case_subject: nonempty(r.case_subject),
    conditions: nonempty(r.conditions),
    selected_key: rowKey(r.selected_key),
    selected_summary: nonempty(r.selected_summary),
    decision: nonempty(r.decision),
    habit_subject,
    habit_id: uuid(r.habit_id),
    habit_revision_id: uuid(r.habit_revision_id),
    content_seq: positive(r.content_seq),
    base_revision_id: r.base_revision_id === null ? null : uuid(r.base_revision_id),
    classification: oneOf(
      r.classification,
      'current_confirmed',
      'historical_confirmed',
      'current_pending',
      'rejected',
      'superseded'
    ),
    archived_at: r.archived_at === null ? null : timestamp(r.archived_at),
    impact_note: nonempty(r.impact_note),
    change_kind: oneOf(r.change_kind, 'condition', 'preference', 'both', 'unclear', 'initial'),
    effect: r.effect === null ? null : oneOf(r.effect, 'support', 'exception', 'narrow', 'expand', 'overturn'),
  }
}

export type Relation = ReturnType<typeof relation>

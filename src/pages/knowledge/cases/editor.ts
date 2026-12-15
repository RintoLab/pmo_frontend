import { bytes, type CaseActor, type CaseSource, type Snapshot } from '@/api/caseContract'
import { type WriteReason, type WriteSnapshot, type WriteSource } from '@/api/cases'
import { isId } from '@/api/labels'
import { newCommandId } from '@/lib/commandId'

export const locators = {
  discussion: [],
  issue: ['workspace_id', 'issue_id', 'description_revision'],
  comment: ['workspace_id', 'issue_id', 'comment_id', 'comment_revision'],
  draft_book: ['draft_book_id', 'document_id', 'version'],
  document: ['document_id', 'revision_id'],
  external: ['record_key', 'record_version'],
} as const
export type Locator = keyof typeof locators
type Field = (typeof locators)[Locator][number]
export type SourceInput = {
  key: string
  kind: Locator
  purpose: CaseSource['purpose']
  summary: string
  anchor: string
} & Partial<Record<Field, string>>
export type ReasonInput = {
  key: string
  kind: WriteReason['kind'] | ''
  actor_id: string
  source_key: string
  text: string
}

export type Draft = Omit<WriteSnapshot, 'sources' | 'reasons' | 'decision_kind' | 'decided_at'> & {
  sources: SourceInput[]
  reasons: ReasonInput[]
  decision_kind: Snapshot['decision_kind'] | ''
  decided_at: string
}
export const option = () => ({ key: newCommandId(), summary: '', tradeoff: '' })
export const reason = (key = newCommandId()): ReasonInput => ({ key, kind: '', actor_id: '', source_key: '', text: '' })
export const source = (key = newCommandId()): SourceInput => ({
  key,
  kind: 'discussion',
  summary: '',
  purpose: 'decision',
  anchor: '',
})

function editSource(s: CaseSource): SourceInput {
  const kind = s.kind === 'issue' && 'comment_id' in s ? 'comment' : s.kind
  const input: SourceInput = {
    key: s.key,
    kind,
    purpose: s.purpose,
    summary: s.summary,
    anchor: 'anchor' in s ? s.anchor : '',
  }
  for (const key of locators[kind]) input[key] = String(Reflect.get(s, key))
  return input
}

export function draft(s?: Snapshot): Draft {
  if (!s)
    return {
      label_ids: [],
      subject: '',
      background: '',
      conditions: '',
      options: [option()],
      selected_key: '',
      decision: '',
      decided_at: '',
      decision_kind: '',
      decider_ids: [],
      attribution_basis: '',
      sources: [source()],
      reasons: [reason()],
    }
  return {
    label_ids: s.labels.map((l) => l.id),
    subject: s.subject,
    background: s.background,
    conditions: s.conditions,
    options: s.options,
    selected_key: s.selected_key,
    decision: s.decision,
    decided_at: s.decided_at ?? '',
    decision_kind: s.decision_kind,
    decider_ids: s.deciders.map((d) => d.id),
    attribution_basis: s.attribution_basis,
    sources: s.sources.map(editSource),
    reasons: s.reasons.map((r) => ({
      ...reason(r.key),
      kind: r.kind,
      text: r.kind === 'unknown' ? '' : r.text,
      ...(r.kind === 'stated' && { actor_id: r.actor.id, source_key: r.source_key }),
    })),
  }
}

function projectSource(s: SourceInput): WriteSource {
  const common = { key: s.key, purpose: s.purpose, summary: s.summary }
  const anchor = s.anchor.trim() ? { anchor: s.anchor } : {}
  switch (s.kind) {
    case 'discussion':
      return { ...common, kind: 'discussion' }
    case 'issue':
      return {
        ...common,
        ...anchor,
        kind: 'issue',
        workspace_id: s.workspace_id ?? '',
        issue_id: s.issue_id ?? '',
        description_revision: Number(s.description_revision),
      }
    case 'comment':
      return {
        ...common,
        ...anchor,
        kind: 'issue',
        workspace_id: s.workspace_id ?? '',
        issue_id: s.issue_id ?? '',
        comment_id: s.comment_id ?? '',
        comment_revision: Number(s.comment_revision),
      }
    case 'draft_book':
      return {
        ...common,
        ...anchor,
        kind: s.kind,
        draft_book_id: s.draft_book_id ?? '',
        document_id: s.document_id ?? '',
        version: Number(s.version),
      }
    case 'document':
      return { ...common, ...anchor, kind: s.kind, document_id: s.document_id ?? '', revision_id: s.revision_id ?? '' }
    case 'external':
      return {
        ...common,
        ...anchor,
        kind: s.kind,
        record_key: s.record_key ?? '',
        record_version: s.record_version ?? '',
      }
  }
}

export const fieldId = (path: string) => 'case-field-' + path
export function issueKey(code: string) {
  switch (code) {
    case 'too_large':
      return 'cases.tooLarge'
    case 'too_long':
      return 'cases.tooLong'
    case 'required':
      return 'cases.required'
    default:
      return 'cases.bad'
  }
}

export type Issues = Record<string, string>
export const isVersionField = (key: Field) => ['version', 'description_revision', 'comment_revision'].includes(key)

export function prepare(d: Draft, actors: CaseActor[], labels: { id: string }[], note?: string) {
  const errors: Issues = {}
  function check(path: string, value: string, max: number) {
    const normalized = value.trim().replace(/\r\n?/g, '\n')
    if (!normalized) errors[path] = 'required'
    else if (bytes(normalized) > max) errors[path] = 'too_long'
    else if (normalized.includes('\0')) errors[path] = 'invalid'
  }
  if (note !== undefined) check('change_note', note, 1024)
  if (!d.label_ids.length || d.label_ids.length > 32 || d.label_ids.some((id) => !labels.some((l) => l.id === id)))
    errors.label_ids = 'invalid'
  check('subject', d.subject, 256)
  check('background', d.background, 2048)
  check('conditions', d.conditions, 2048)
  check('decision', d.decision, 1024)
  check('attribution_basis', d.attribution_basis, 1024)
  const time = d.decided_at.trim()
  if (
    time &&
    (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(time) ||
      !Number.isFinite(Date.parse(time)))
  )
    errors.decided_at = 'invalid'
  for (const group of ['options', 'sources', 'reasons'] as const) {
    const rows = d[group]
    if (!rows.length || rows.length > 12 || new Set(rows.map((r) => r.key)).size !== rows.length)
      errors[group] = 'invalid'
  }
  d.options.forEach((o, i) => {
    check('options.' + i + '.summary', o.summary, 512)
    check('options.' + i + '.tradeoff', o.tradeoff, 1024)
  })
  if (!d.options.some((o) => o.key === d.selected_key)) errors.selected_key = 'required'
  if (!d.decision_kind) errors.decision_kind = 'required'
  const selected = actors.filter((a) => d.decider_ids.includes(a.id))
  const humans = selected.filter((a) => a.kind === 'human').length
  if (
    !selected.length ||
    selected.length !== d.decider_ids.length ||
    selected.length > 8 ||
    humans !== (d.decision_kind === 'agent' ? 0 : 1) ||
    (selected.length === humans) !== (d.decision_kind === 'human')
  )
    errors.decider_ids = 'invalid'
  d.sources.forEach((s, i) => {
    const prefix = 'sources.' + i + '.'
    check(prefix + 'summary', s.summary, 1024)
    if (s.anchor) check(prefix + 'anchor', s.anchor, 128)
    for (const key of locators[s.kind]) {
      const value = s[key]?.trim() ?? ''
      if (isVersionField(key)) {
        if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) errors[prefix + key] = 'invalid'
      } else if (key.endsWith('_id')) {
        if (!isId(value)) errors[prefix + key] = 'invalid'
      } else check(prefix + key, value, 128)
    }
  })
  const reasons: WriteReason[] = []
  d.reasons.forEach(({ key, kind, text, actor_id, source_key }, i) => {
    const prefix = 'reasons.' + i + '.'
    if (!kind) {
      errors[prefix + 'kind'] = 'required'
      return
    }
    if (kind !== 'unknown') check(prefix + 'text', text, 1024)
    if (kind === 'stated') {
      if (!d.decider_ids.includes(actor_id)) errors[prefix + 'actor_id'] = 'invalid'
      if (!d.sources.some((s) => s.key === source_key)) errors[prefix + 'source_key'] = 'invalid'
      reasons.push({ key, kind, actor_id, source_key, text })
    } else reasons.push(kind === 'unknown' ? { key, kind } : { key, kind, text })
  })
  const snapshot: WriteSnapshot | null =
    Object.keys(errors).length || !d.decision_kind
      ? null
      : {
          ...d,
          decision_kind: d.decision_kind,
          decided_at: time || null,
          reasons,
          sources: d.sources.map(projectSource),
        }
  return { errors, snapshot }
}

export function fieldIssues(fields: Record<string, string[]>) {
  const issues: Issues = {}
  for (const [path, codes] of Object.entries(fields)) issues[path.replace(/^snapshot\./, '')] = codes[0]
  return Object.keys(issues).length ? issues : { fields: 'invalid' }
}

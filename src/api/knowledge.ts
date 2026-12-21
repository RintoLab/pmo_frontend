import { isId, isLabels, type Label } from './labels'
import { api, apiRequest } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'

import { caseText, object, type CaseText } from './cases'

export type SourceAudit = {
  channel: string
  topic_id?: string | null
  source?: string | null
}

type ConfirmationAudit = {
  confirmed_at: string | null
  confirmed_by: string | null
}

type ArchiveAudit = {
  archived_at: string | null
  archived_by: string | null
}

export type Habit = ConfirmationAudit & ArchiveAudit & {
  id: string
  content_seq: number
  body: string
  reference: string | null
  registered_at: string
  registered_via: SourceAudit
}

export type Skill = {
  id: string
  name: string
  artifact_ref: string
  recorded_at: string
  content_seq: number
  approved: boolean
  approved_at: string | null
}

export type HabitDetail = Habit & {
  current_revision_id: string | null
  pending_revision_id: string | null
  revisions: Pick<HabitApproval, 'revision_id' | 'classification' | 'content_seq' | 'proposed_at' | 'body'>[]
  skills: Skill[]
}
export type SkillDetail = Skill & {
  body: string
  approved_by: string | null
  recorded_via: SourceAudit
  sources: SkillSource[]
}

export type SkillSource = {
  habit_id: string
  content_seq: number
  fully_covered: boolean
  latest_content_seq: number
  review_needed: boolean
}

export type FactRevision = ConfirmationAudit & {
  id: string
  base_revision_id: string | null
  subject: string
  applies_to: string | null
  statement: string
  evidence: string | null
  proposed_at: string
  proposed_via: SourceAudit
  state: 'current' | 'pending' | 'historical' | 'stale' | 'rejected'
}

export type Fact = ArchiveAudit & {
  id: string
  subject: string
  applies_to: string | null
  current_revision_id: string | null
  registered_via: SourceAudit
}

export type FactDetail = Fact & {
  current: FactRevision | null
  pending: FactRevision[]
  history: FactRevision[]
}

function invalidResponse(): never {
  throw new ApiError({
    status: 200,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'knowledge.invalidResponse'),
  })
}

function isTimestampOrNull(value: unknown) {
  return value === null || typeof value === 'string'
}

type LibraryRecord = { habit: Habit; fact: FactDetail; skill: Skill }
type LibraryDetail = { habit: HabitDetail; fact: FactDetail; skill: SkillDetail }
type LibraryTab = keyof LibraryRecord
export type LabelMatch = 'any' | 'all'
export type LibraryFilters = { confirmed?: boolean; archived?: boolean } & (
  | { labelId?: string; labelIds?: never; labelMatch?: never }
  | { labelId?: never; labelIds: string[]; labelMatch?: LabelMatch }
)
export type LibraryLabel = Label
export type KnowledgeChange = {
  action: string
  version: { content_seq?: number; revision_id?: string }
  performed_at: string
  operator_id: string | null
  channel: string
  channel_subject: string | null
}

export async function listKnowledge<T extends LibraryTab>(tab: T, filters: LibraryFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({ tab })
  if (filters.labelIds?.length) {
    query.set('label_ids', filters.labelIds.join(','))
    query.set('label_match', filters.labelMatch ?? 'any')
  } else if (filters.labelId) query.set('label_id', filters.labelId)
  if (filters.confirmed !== undefined) query.set('confirmed', String(filters.confirmed))
  if (filters.archived !== undefined) query.set('archived', String(filters.archived))

  const data = await api.get<{ tab: T; records: LibraryRecord[T][]; labels: LibraryLabel[] }>(
    `/knowledge-library?${query}`, signal,
  )
  if (data?.tab !== tab || !Array.isArray(data.records) || !isLabels(data.labels)) invalidResponse()
  return data
}

export async function getKnowledge<T extends LibraryTab>(tab: T, id: string, signal?: AbortSignal,
  selection?: { revisionId: string | null }) {
  const query = new URLSearchParams({ tab, id })
  if (selection && selection.revisionId !== null) query.set('revision_id', selection.revisionId)
  const data = await apiRequest<{
    tab: T; detail: LibraryDetail[T]; labels: LibraryLabel[]; changes: KnowledgeChange[];
    selected_revision?: SelectedRevision | null; cases?: CaseText[]
  }>(`/knowledge-library?${query}`, { signal, cache: 'no-store' })
  if (data?.tab !== tab || data.detail?.id !== id || !isLabels(data.labels) ||
    !Array.isArray(data.changes) || !canDisplayDetail(tab, data.detail)) invalidResponse()
  if (selection) {
    const selected = data.selected_revision
    if (!(selected === null || isSelectedRevision(selected)) ||
      (selection.revisionId !== null && selected?.revision_id !== selection.revisionId) ||
      ('cases' in data && (!selected || !Array.isArray(data.cases)))) invalidResponse()
    if (data.cases) {
      const cases = data.cases.map(caseText)
      if (new Set(cases.map(row => row.id)).size !== cases.length) invalidResponse()
      return { ...data, cases }
    }
  }
  return data
}

function canDisplayDetail(tab: LibraryTab, detail: LibraryDetail[LibraryTab]) {
  if (tab === 'habit' && 'skills' in detail) {
    return typeof detail.body === 'string' && isVersion(detail.content_seq) &&
      isTimestampOrNull(detail.confirmed_at) && isTimestampOrNull(detail.archived_at) && Array.isArray(detail.skills) &&
      Array.isArray(detail.revisions) && detail.revisions.every(revision => revision &&
        typeof revision.revision_id === 'string' && typeof revision.body === 'string' &&
        typeof revision.proposed_at === 'string' && isVersion(revision.content_seq) && classifications.includes(revision.classification)) &&
      [detail.current_revision_id, detail.pending_revision_id].every(id => id === null ||
        typeof id === 'string' && detail.revisions.some(revision => revision.revision_id === id))
  }
  if (tab === 'skill' && 'sources' in detail) {
    return isVersion(detail.content_seq) && typeof detail.approved === 'boolean' &&
      typeof detail.body === 'string' && Array.isArray(detail.sources) &&
      detail.sources.every(source => typeof source?.habit_id === 'string' && source.habit_id.length > 0 &&
        isVersion(source.content_seq) && isVersion(source.latest_content_seq) &&
        typeof source.fully_covered === 'boolean' && typeof source.review_needed === 'boolean')
  }
  if (tab !== 'fact' || !('pending' in detail)) return false
  const fact = detail
  return isTimestampOrNull(fact.archived_at) &&
    (fact.current_revision_id === null ? fact.current === null :
      typeof fact.current_revision_id === 'string' && fact.current?.id === fact.current_revision_id) &&
    Array.isArray(fact.pending) && fact.pending.length <= 1 && Array.isArray(fact.history) &&
    fact.pending.every(revision => typeof revision?.id === 'string' && typeof revision.statement === 'string' &&
      revision.state === 'pending' && revision.confirmed_at === null && revision.base_revision_id === fact.current_revision_id)
}

function isVersion(seq: number) {
  return Number.isSafeInteger(seq) && seq > 0
}

export type ConfirmationStatus = 'confirmed' | 'already_confirmed'

async function confirm(tab: 'habit' | 'skill', id: string, body: object, version: number): Promise<ConfirmationStatus> {
  const data = await api.post<Record<string, unknown>>(
    `/${tab}s/${encodeURIComponent(id)}/confirm`, body,
  )
  const idField = tab === 'habit' ? 'id' : `${tab}_id`
  if (data?.[idField] !== id || data.content_seq !== version ||
    (data.status !== 'confirmed' && data.status !== 'already_confirmed')) invalidResponse()
  return data.status
}

export function confirmHabit(id: string, expectedContentSeq: number) {
  return confirm('habit', id, { expected_content_seq: expectedContentSeq }, expectedContentSeq)
}

export function confirmSkill(id: string, expectedContentSeq: number) {
  return confirm('skill', id, { expected_content_seq: expectedContentSeq }, expectedContentSeq)
}

export function confirmFact(id: string, revisionId: string, expectedCurrentRevisionId: string | null) {
  const body = { revision_id: revisionId, expected_current_revision_id: expectedCurrentRevisionId }
  return factReviewWrite(id, revisionId, 'confirm', body).then(data => {
    if (data.status === 'already_confirmed') return data.status
    if (data.status !== 'confirmed' || data.current_revision_id !== revisionId) invalidResponse()
    return data.status
  })
}

const classifications = ['current_confirmed', 'current_pending', 'superseded', 'historical_confirmed', 'rejected'] as const
export type FactClassification = typeof classifications[number]

export type RevisionApproval = {
  revision_id: string
  current_revision_id: string | null
  pending_revision_id: string | null
  base_revision_id: string | null
  archived_at: string | null
  classification: FactClassification
  reviewable: boolean
  subject: string
  applies_to: string | null
  statement: string
  evidence: string | null
  proposed_at: string
  proposed_by: string | null
  proposed_via: SourceAudit
  reviewed_at: string | null
  reviewed_by: string | null
  snapshot_backfilled: boolean
}

export type FactApproval = RevisionApproval & { fact_id: string }
export type HabitApproval = Omit<RevisionApproval, 'statement'> & { habit_id: string; body: string; content_seq: number }
export type RevisionSnapshot = RevisionApproval & { content_seq?: number }
export type KnowledgeKind = 'fact' | 'habit'
export const selectionFields = ['revision_id', 'classification', 'current_revision_id', 'pending_revision_id',
  'base_revision_id', 'archived_at', 'reviewable'] as const
export type SelectedRevision = Pick<RevisionSnapshot, typeof selectionFields[number]>

function isSelectedRevision(x: unknown): x is SelectedRevision {
  return object(x) && isId(x.revision_id) && classifications.some(v => v === x.classification) &&
    [x.current_revision_id, x.pending_revision_id, x.base_revision_id].every(v => v === null || isId(v)) &&
    isTimestampOrNull(x.archived_at) && typeof x.reviewable === 'boolean' &&
    (x.reviewable === (x.classification === 'current_pending')) &&
    (!x.reviewable || x.archived_at === null && x.revision_id === x.pending_revision_id) &&
    (x.classification !== 'current_confirmed' || x.revision_id === x.current_revision_id)
}

export function matchesSelection(meta: SelectedRevision | null | undefined, snapshot: RevisionSnapshot,
  compared: boolean, base: RevisionSnapshot | null) {
  return !!meta && selectionFields.every(field => meta[field] === snapshot[field]) &&
    (!compared || !snapshot.reviewable || (base?.revision_id ?? null) === snapshot.base_revision_id)
}

function checkApproval(data: RevisionApproval, revisionId: string) {
  if (data.revision_id !== revisionId || !classifications.includes(data.classification) ||
    ![data.current_revision_id, data.pending_revision_id, data.base_revision_id, data.archived_at, data.reviewed_at,
      data.proposed_by, data.reviewed_by, data.applies_to, data.evidence].every(isTimestampOrNull) ||
    typeof data.subject !== 'string' || typeof data.statement !== 'string' || typeof data.proposed_at !== 'string' ||
    typeof data.snapshot_backfilled !== 'boolean' || data.reviewable !== (data.classification === 'current_pending') ||
    (data.reviewable && (data.pending_revision_id !== revisionId || data.archived_at !== null ||
      data.base_revision_id !== data.current_revision_id))) invalidResponse()
}

function revisionPath(kind: KnowledgeKind, id: string, revisionId: string) {
  return `/${kind}s/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}`
}

export async function getFactApproval(id: string, revisionId: string, signal?: AbortSignal) {
  const data = await apiRequest<FactApproval>(`${revisionPath('fact', id, revisionId)}/approval`, { signal, cache: 'no-store' })
  if (data?.fact_id !== id) invalidResponse()
  checkApproval(data, revisionId)
  return data
}

export async function getRevisionSnapshot(kind: KnowledgeKind, id: string, revisionId: string, signal?: AbortSignal): Promise<RevisionSnapshot> {
  if (kind === 'fact') return getFactApproval(id, revisionId, signal)
  const data = await apiRequest<HabitApproval>(`${revisionPath(kind, id, revisionId)}/approval`, { signal, cache: 'no-store' })
  if (data?.habit_id !== id || !isVersion(data.content_seq)) invalidResponse()
  const snapshot = { ...data, statement: data.body }
  checkApproval(snapshot, revisionId)
  return snapshot
}

export async function confirmRevision(kind: KnowledgeKind, id: string, revisionId: string, currentId: string | null): Promise<ConfirmationStatus> {
  if (kind === 'fact') return confirmFact(id, revisionId, currentId)
  const data = await api.post<Record<string, unknown>>(`${revisionPath(kind, id, revisionId)}/confirm`, { expected_current_revision_id: currentId })
  if (data?.habit_id !== id || data.revision_id !== revisionId) invalidResponse()
  if (data.status === 'already_confirmed') return data.status
  if (data.status !== 'confirmed' || data.current_revision_id !== revisionId) invalidResponse()
  return data.status
}

export async function rejectRevision(kind: KnowledgeKind, id: string, revisionId: string) {
  if (kind === 'fact') return rejectFact(id, revisionId)
  const data = await api.post<Record<string, unknown>>(`${revisionPath(kind, id, revisionId)}/reject`, {})
  if (data?.habit_id !== id || data.revision_id !== revisionId || data.status !== 'rejected') invalidResponse()
}

export async function requestResourceExploration(kind: KnowledgeKind, id: string, requestId: string, actorId: string, guidance: string) {
  const data = await api.post<{ receipt_id: string; status: string }>(`/${kind}s/${encodeURIComponent(id)}/exploration-requests`, {
    request_id: requestId, target_actor_id: actorId, guidance,
  })
  if (data?.status !== 'submitted' || typeof data.receipt_id !== 'string' || !data.receipt_id) invalidResponse()
}

async function factReviewWrite(id: string, revisionId: string, action: 'confirm' | 'reject' | 'explorations', body: object) {
  const data = await api.post<Record<string, unknown>>(`/facts/${encodeURIComponent(id)}/${action}`, body)
  if (data?.fact_id !== id || data.revision_id !== revisionId) invalidResponse()
  return data
}

export async function rejectFact(id: string, revisionId: string) {
  const data = await factReviewWrite(id, revisionId, 'reject', { revision_id: revisionId })
  if (data.status !== 'rejected') invalidResponse()
}

export async function requestFactExploration(id: string, revisionId: string, requestId: string, question: string) {
  const data = await factReviewWrite(id, revisionId, 'explorations', {
    revision_id: revisionId, request_id: requestId, question,
  })
  if (typeof data.exploration_request_id !== 'string' || !data.exploration_request_id) invalidResponse()
}
